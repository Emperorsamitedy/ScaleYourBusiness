// One turn of Lex: what the page sent is added to the talk, the money is
// worked out, the model is asked, and its words and calls go back as they
// come. The page runs the calls and sends what they gave; that is the next
// turn. Nothing in here waits for a person, so the same loop can run on its own.
//
//   POST body                          what it is
//   {say, ready?, version}             a new request
//   {talk_id, results, say?, version}  what the calls gave, and words typed meanwhile
//   {talk_id, check, version}          the finished video, for the second reader
//   {talk_id, again, version}          the line broke: the same question once more
//   {talk_id, stop}                    over; what is done stays
//   {cards}                            stills of clips, for their cards
//
//   Lines of the answer (one JSON object each)
//   {t: "talk", id}  {t: "text", s}  {t: "tool", id, name}  {t: "calls", calls}
//   {t: "check"}  {t: "done", text}  {t: "fail", code, params, again}

import { eq } from "drizzle-orm";
import { db } from "../../../db";
import { clipTalks } from "../../../db/schema";
import { QuotaError, assertWithinQuota } from "../../billing/usage";
import { logSafeError } from "../../core/log-safe";
import { readAnswer, textOf } from "../../llm/answer";
import { buildCallRecord, recordLlmCall } from "../../llm/cost-log";
import { CLIP_EDITOR } from "../../llm/models";
import type { UsageTokens } from "../../llm/pricing";
import { promptTokens } from "../../llm/pricing";
import type { ClipErrorCode } from "../error";
import { ClipError } from "../error";
import type { ProjectRow } from "../files";
import { projectOf } from "../files";
import { LEX_LIMITS } from "../rules";
import type { Card } from "./cards";
import { cardsOf, makeCards } from "./cards";
import type { Look } from "./check";
import {
  CHECK_MAX_TOKENS,
  checkParams,
  lookOf,
  lookTokens,
  notesTurn,
  passes,
  verdictOf,
} from "./check";
import type { LexLlm, Params, Reply } from "./model";
import { CutCall, usageOf } from "./model";
import { CHECK_WORKLOAD, EDIT_WORKLOAD, holdMoney, inputCost, isWarm, textTokens } from "./money";
import { pictureOf, pictureTokens } from "./picture";
import { FIXED_CHARS, LEX_SYSTEM, LEX_TOOLS, isReady } from "./prompt";
import type { Block, Call, TalkRow, Turn } from "./talk";
import {
  addTurn,
  answersTurn,
  changesMade,
  claimTalk,
  earlierTalks,
  endTalk,
  letTalkGo,
  openCalls,
  sayOf,
  startTalk,
  stopTalk,
  talkOf,
  turnsOf,
} from "./talk";

export type Line =
  | { t: "talk"; id: string }
  | { t: "text"; s: string }
  | { t: "tool"; id: string; name: string }
  | { t: "calls"; calls: Call[] }
  | { t: "check" }
  | { t: "done"; text: string }
  | { t: "fail"; code: ClipErrorCode; params?: Record<string, number>; again?: true };
export type Emit = (line: Line) => void;

export interface LexArgs {
  profileId: string;
  accountId: string;
  userId: string | null;
  projectId: string;
  body: Record<string, unknown>;
  llm: LexLlm;
  signal: AbortSignal;
  now?: () => Date;
}
export type LexAnswer =
  | { kind: "json"; body: Record<string, unknown> }
  | { kind: "stream"; run: (emit: Emit) => Promise<void> };

/* ── the request to the model ── */

const WARM = { cache_control: { type: "ephemeral" as const } };
/** Marks are put on copies: what is stored stays as it was said. */
function marked(turns: readonly Turn[]): Params["messages"] {
  const users = turns.filter((t) => t.role === "user").slice(-2);
  return turns.map((t) => ({
    role: t.role,
    content: (users.includes(t)
      ? t.content.map((b, i) => (i === t.content.length - 1 ? { ...b, ...WARM } : b))
      : t.content) as never,
  }));
}
export function editParams(
  turns: readonly Turn[],
  effort: "low" | "medium",
  max_tokens: number,
): Params {
  return {
    model: CLIP_EDITOR.model,
    max_tokens,
    system: LEX_SYSTEM,
    tools: LEX_TOOLS,
    output_config: { effort },
    messages: marked(turns),
  };
}

/** Tokens of blocks that were never sent, counted high: letters, and the sides of each picture. */
export function freshTokens(content: readonly Block[]): number {
  let n = 0;
  for (const b of content) {
    if (b.type === "tool_result" && Array.isArray(b.content)) {
      n += 12 + freshTokens(b.content as Block[]);
    } else if (b.type === "image") {
      const p = pictureOf((b.source as { data?: unknown } | undefined)?.data);
      n += p ? pictureTokens(p) : 3_000;
    } else n += 4 + textTokens((b.text ?? JSON.stringify(b)).length);
  }
  return n;
}
/** What the next call has to send: what the last one left in the cache, and what came since. Pure. */
export function nextInput(
  talk: Pick<TalkRow, "tokens" | "called_at">,
  turns: readonly Turn[],
  now: Date,
) {
  const last = turns.map((t) => t.role).lastIndexOf("assistant");
  const since = turns.slice(last + 1).flatMap((t) => t.content);
  const first = talk.tokens === 0;
  return {
    known: first ? 0 : talk.tokens,
    fresh: freshTokens(since) + (first ? textTokens(FIXED_CHARS) : 0),
    warm: isWarm(talk.called_at, now),
  };
}

/* ── what came in ── */

/** The plan's own AI allowance stands above Lex's limits here, as it does for every other answer. */
async function withinPlan(args: LexArgs): Promise<void> {
  try {
    await assertWithinQuota(args.accountId, args.profileId, "llm_tokens");
  } catch (error) {
    if (error instanceof QuotaError) throw new ClipError("lexPlan", 429);
    throw error;
  }
}

export async function lexTurn(args: LexArgs): Promise<LexAnswer> {
  const { body } = args;
  const now = args.now ?? (() => new Date());
  // Another business's project is no project: nothing below is reached.
  const project = await projectOf(args.profileId, args.projectId);
  if (body.stop === true) {
    await stopTalk(project, body.talk_id);
    return { kind: "json", body: { stopped: true } };
  }
  if (body.cards !== undefined) {
    await withinPlan(args);
    const cards = await makeCards({
      project,
      accountId: args.accountId,
      sheets: body.cards,
      llm: args.llm,
      signal: args.signal,
      now: now(),
    });
    return { kind: "json", body: { cards } };
  }
  // The page has to be looking at the video everybody else has.
  if (body.version !== project.version) {
    throw new ClipError(
      "changedMeanwhile",
      409,
      {},
      {
        version: project.version,
        updated_at: project.updated_at,
      },
    );
  }
  const say = sayOf(body.say);
  if (body.talk_id === undefined) {
    if (!say) throw new ClipError("request", 422);
    await withinPlan(args);
    const talk = await startTalk({
      project,
      userId: args.userId,
      say,
      ready: isReady(body.ready) ? body.ready : null,
      now: now(),
    });
    return go(args, project, talk, null, now);
  }
  let look = body.check === undefined ? null : lookOf(body.check);
  const say_again = (line: Line): LexAnswer => ({
    kind: "stream",
    run: async (emit) => {
      emit({ t: "talk", id: String(body.talk_id) });
      emit(line);
    },
  });
  // The line broke after the answer was whole: what was lost is said again, and nothing is asked twice.
  if (body.again === true) {
    const was = await talkOf(project, body.talk_id);
    if (was?.state === "done") return say_again({ t: "done", text: was.answer ?? "" });
    if (was?.state === "checking" && !look) return say_again({ t: "check" });
    // The notes of the second reader are in the talk already: Lex goes on from them.
    if (was?.state === "open") look = null;
  }
  const talk = await claimTalk(project, body.talk_id, [look ? "checking" : "open"], now());
  try {
    const turns = look ? [] : await turnsOf(talk.id);
    const calls = openCalls(turns);
    if (calls.length > 0) {
      const given = Array.isArray(body.results) ? (body.results as { id?: unknown }[]) : [];
      const theirs = given.length > 0 && given.every((r) => calls.some((c) => c.id === r?.id));
      if (body.again === true && !theirs) {
        await letTalkGo(talk.id);
        return say_again({ t: "calls", calls });
      }
      if (body.results === undefined) throw new ClipError("request", 422);
      const { content, pictures } = answersTurn({
        calls,
        results: body.results,
        say,
        pictures: talk.pictures,
        turns_left: LEX_LIMITS.turns - talk.calls,
      });
      await addTurn(talk.id, { n: turns.length, role: "user", content });
      if (pictures.length > 0) {
        talk.pictures += pictures.length;
        await db
          .update(clipTalks)
          .set({ pictures: talk.pictures })
          .where(eq(clipTalks.id, talk.id));
      }
    }
    // With none open, these answers are here already and their reply got lost: ask again.
  } catch (error) {
    await letTalkGo(talk.id);
    throw error;
  }
  return go(args, project, talk, look, now);
}

/** What the editor's tab opens with: the cards there are, and what was said before. */
export async function lexOpen(
  profileId: string,
  projectId: string,
): Promise<{
  cards: Record<string, Card>;
  talks: { say: string; answer: string | null; state: string; at: string }[];
}> {
  const project = await projectOf(profileId, projectId);
  return { cards: await cardsOf(project.id), talks: await earlierTalks(project.id, 10) };
}

/* ── the turn ── */

/** How often a running call looks whether somebody pressed Stop. */
const STOP_LOOK_MS = 2_000;

function go(
  args: LexArgs,
  project: ProjectRow,
  talk: TalkRow,
  look: Look | null,
  now: () => Date,
): LexAnswer {
  const who = {
    accountId: args.accountId,
    profileId: args.profileId,
    projectId: project.id,
    talkId: talk.id,
  };
  /** Writes down what a call cost: in the log all limits count from, and on the talk. */
  const settle = async (
    workload: string,
    started: number,
    usage: UsageTokens,
    more: Partial<typeof clipTalks.$inferInsert> = {},
  ) => {
    const record = buildCallRecord({
      workload,
      account_id: args.accountId,
      model: CLIP_EDITOR.model,
      duration_ms: Date.now() - started,
      usage,
    });
    await recordLlmCall(record);
    talk.spent_eur = (Number(talk.spent_eur) + record.cost_eur).toFixed(6);
    await db
      .update(clipTalks)
      .set({ spent_eur: talk.spent_eur, held_eur: "0", updated_at: now().toISOString(), ...more })
      .where(eq(clipTalks.id, talk.id));
    return record;
  };
  const stateNow = async () => {
    const [row] = await db
      .select({ state: clipTalks.state })
      .from(clipTalks)
      .where(eq(clipTalks.id, talk.id));
    return row?.state;
  };

  /** Stop, pressed while a call runs, reaches it through the talk's row: the press comes in on its own request. */
  const watched = async <R>(call: (signal: AbortSignal) => Promise<R>): Promise<R> => {
    const stop = new AbortController();
    const end = () => stop.abort();
    args.signal.addEventListener("abort", end);
    if (args.signal.aborted) end();
    const look = setInterval(() => {
      stateNow().then(
        (s) => s !== "open" && s !== "checking" && end(),
        () => undefined,
      );
    }, STOP_LOOK_MS);
    try {
      return await call(stop.signal);
    } finally {
      clearInterval(look);
      args.signal.removeEventListener("abort", end);
    }
  };

  /** The second reader. True when Lex has something to put right. */
  const check = async (seen: Look): Promise<boolean> => {
    const known = { known: 0, fresh: lookTokens(seen), warm: false };
    const max_tokens = await holdMoney(who, inputCost(known), now(), CHECK_MAX_TOKENS);
    const started = Date.now();
    const reply = await watched((s) => args.llm.ask(checkParams(seen, max_tokens), s));
    const record = await settle(CHECK_WORKLOAD, started, usageOf(reply.usage));
    const { text, refusal } = readAnswer(reply, record);
    const verdict = refusal === null && reply.stop_reason === "end_turn" ? verdictOf(text) : null;
    if (!verdict || passes(verdict) || talk.rounds >= LEX_LIMITS.rounds) return false;
    const turns = await turnsOf(talk.id);
    await addTurn(talk.id, { n: turns.length, role: "user", content: notesTurn(verdict) });
    talk.rounds += 1;
    await db
      .update(clipTalks)
      .set({ state: "open", rounds: talk.rounds })
      .where(eq(clipTalks.id, talk.id));
    return true;
  };

  const edit = async (emit: Emit): Promise<void> => {
    const turns = await turnsOf(talk.id);
    let reply: Reply | null = null;
    // One that broke its own shape is billed and worth one more try (the docs' own advice), no more.
    for (let tries = 0; tries < 2 && reply === null; tries++) {
      if (talk.calls >= LEX_LIMITS.turns) {
        throw new ClipError("lexTurns", 429, { count: LEX_LIMITS.turns });
      }
      const max_tokens = await holdMoney(who, inputCost(nextInput(talk, turns, now())), now());
      talk.calls += 1;
      const started = Date.now();
      const heard = {
        text: (s: string) => emit({ t: "text", s }),
        tool: (id: string, name: string) => emit({ t: "tool", id, name }),
      };
      const effort = talk.effort === "low" ? CLIP_EDITOR.small : CLIP_EDITOR.edit;
      let got: Reply;
      try {
        got = await watched((s) => args.llm.edit(editParams(turns, effort, max_tokens), heard, s));
      } catch (error) {
        if (error instanceof CutCall) {
          await settle(EDIT_WORKLOAD, started, error.usage, { calls: talk.calls });
        }
        throw error;
      }
      const usage = usageOf(got.usage);
      talk.tokens = promptTokens(usage) + usage.output_tokens;
      talk.called_at = new Date(started).toISOString();
      const record = await settle(EDIT_WORKLOAD, started, usage, {
        calls: talk.calls,
        tokens: talk.tokens,
        called_at: talk.called_at,
      });
      if (readAnswer(got, record).refusal !== null) {
        await endTalk(talk.id, "failed");
        return emit({ t: "fail", code: "lexDeclined" });
      }
      if (got.stop_reason !== "schema_enforcement_failed") reply = got;
    }
    if (reply === null) throw new Error("two answers in a row broke their shape");
    // Stopped while it was answering: nothing of it is kept, and nothing of it is run.
    if ((await stateNow()) !== "open") return letTalkGo(talk.id);
    const keep = () =>
      addTurn(talk.id, {
        n: turns.length,
        role: "assistant",
        content: reply.content as unknown as Block[],
        stop_reason: reply.stop_reason,
      });
    if (reply.stop_reason === "tool_use") {
      await keep();
      await letTalkGo(talk.id);
      const all = [
        ...turns,
        {
          n: turns.length,
          role: "assistant" as const,
          content: reply.content as unknown as Block[],
          stop_reason: reply.stop_reason,
        },
      ];
      return emit({ t: "calls", calls: openCalls(all) });
    }
    if (reply.stop_reason === "end_turn" || reply.stop_reason === "stop_sequence") {
      await keep();
      const text = textOf(reply.content).trim();
      const whole = changesMade(turns) >= LEX_LIMITS.whole_edit && talk.rounds < LEX_LIMITS.rounds;
      await endTalk(talk.id, whole ? "checking" : "done", { answer: text });
      return emit(whole ? { t: "check" } : { t: "done", text });
    }
    // Cut off by its own length: a call in it may be half a call, so none is run.
    await endTalk(talk.id, "failed");
    emit({ t: "fail", code: "lexLong" });
  };

  const run = async (emit: Emit): Promise<void> => {
    emit({ t: "talk", id: talk.id });
    try {
      if (look) {
        let more = false;
        try {
          more = await check(look);
        } catch (error) {
          // No second look (no money left, or the line broke): the edit is done all the same.
          if (!(error instanceof ClipError)) log(args, error);
        }
        if (!more) {
          const text = talk.answer ?? "";
          if ((await stateNow()) === "checking") await endTalk(talk.id, "done");
          return emit({ t: "done", text });
        }
      }
      await edit(emit);
    } catch (error) {
      if (error instanceof ClipError) {
        // A limit: the request ends here, and what is on the timeline stays.
        await endTalk(talk.id, "failed");
        return emit({ t: "fail", code: error.code, params: error.params });
      }
      await letTalkGo(talk.id);
      if (args.signal.aborted || (error instanceof CutCall && error.stopped)) return;
      log(args, error);
      // The talk is whole up to the last question, so that can be asked again.
      emit({ t: "fail", code: "lexBroke", again: true });
    }
  };
  return { kind: "stream", run };
}

const log = (args: LexArgs, error: unknown) =>
  console.error(
    JSON.stringify({ event: "clip_lex_error", account_id: args.accountId, ...logSafeError(error) }),
  );
