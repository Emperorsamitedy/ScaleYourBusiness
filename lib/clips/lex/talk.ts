// A talk: one request of a person, from their words to Lex's answer, kept turn
// by turn and only ever added to. The model is sent its own turns back exactly
// as they were written, thinking included, so nothing here changes one.
//
// The page can add two things: words of the person, and answers to the calls
// that are open. It can't name a call that isn't, answer one twice, or reach a
// talk of another project or business.

import { and, asc, desc, eq, inArray, lt, sql } from "drizzle-orm";
import { db } from "../../../db";
import { clipTalks, clipTalkTurns } from "../../../db/schema";
import { ClipError } from "../error";
import type { ProjectRow } from "../files";
import { isId } from "../files";
import { LEX_LIMITS } from "../rules";
import { BUSY_MS } from "./money";
import type { Ready } from "./prompt";
import { FIXED_HASH } from "./prompt";
import type { Picture } from "./picture";
import { cutTo, material, pictureBlock, pictureOf } from "./picture";

export type TalkRow = typeof clipTalks.$inferSelect;
export interface Turn {
  n: number;
  role: "user" | "assistant";
  content: Block[];
  stop_reason: string | null;
}
/** A block as it was sent or came. Only these fields are ever looked at; the rest is carried. */
export interface Block {
  type: string;
  id?: string;
  name?: string;
  input?: unknown;
  text?: string;
  tool_use_id?: string;
  content?: unknown;
  is_error?: boolean;
  [more: string]: unknown;
}

export async function turnsOf(talkId: string): Promise<Turn[]> {
  const rows = await db
    .select()
    .from(clipTalkTurns)
    .where(eq(clipTalkTurns.talk_id, talkId))
    .orderBy(asc(clipTalkTurns.n));
  return rows.map((r) => ({
    n: r.n,
    role: r.role as Turn["role"],
    content: r.content as Block[],
    stop_reason: r.stop_reason,
  }));
}

/** Adds a turn at the end. Two at once: the second finds its place taken, and is refused. */
export async function addTurn(
  talkId: string,
  turn: Omit<Turn, "stop_reason"> & { stop_reason?: string | null },
): Promise<void> {
  const made = await db
    .insert(clipTalkTurns)
    .values({
      talk_id: talkId,
      n: turn.n,
      role: turn.role,
      content: turn.content,
      stop_reason: turn.stop_reason ?? null,
    })
    .onConflictDoNothing()
    .returning({ id: clipTalkTurns.id });
  if (made.length === 0) throw new ClipError("lexBusy", 409);
}

/** What a person typed: plain text of a sane length, or nothing. */
export function sayOf(raw: unknown): string | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== "string") throw new ClipError("request", 422);
  // eslint-disable-next-line no-control-regex
  const text = raw.replace(/[\u0000-\u0008\u000b-\u001f\u007f]+/g, " ").trim();
  return cutTo(text, LEX_LIMITS.say) || null;
}

/* ── starting one ── */

const SMALL = 120;
/** One small change after a finished request needs little thought. A ready request is a whole job. */
export const effortFor = (say: string, ready: Ready | null, before: boolean): "low" | "medium" =>
  before && ready === null && say.length <= SMALL ? "low" : "medium";

/** What was asked and answered here before, oldest first. */
export async function earlierTalks(
  projectId: string,
  most = 6,
): Promise<{ say: string; answer: string | null; state: string; at: string }[]> {
  const rows = await db
    .select({
      say: clipTalks.say,
      answer: clipTalks.answer,
      state: clipTalks.state,
      at: clipTalks.created_at,
    })
    .from(clipTalks)
    .where(eq(clipTalks.project_id, projectId))
    .orderBy(desc(clipTalks.created_at))
    .limit(most);
  return rows.reverse();
}

/** The words a talk opens with. Nothing out of the project is in here: that only comes from tools. */
export function openingOf(args: {
  say: string;
  ready: Ready | null;
  earlier: readonly { say: string; answer: string | null }[];
}): Block[] {
  const said = args.earlier.map(
    (t) => `The person: ${t.say}\nYou: ${t.answer ?? "(this one was stopped or didn't end)"}`,
  );
  return [
    ...(said.length > 0
      ? [
          {
            type: "text",
            text: `Earlier requests in this project, all over now:\n${said.join("\n")}`,
          },
        ]
      : []),
    {
      type: "text",
      text: `The person's request now${args.ready ? ` [${args.ready}]` : ""}:\n${args.say}`,
    },
  ];
}

export async function startTalk(args: {
  project: ProjectRow;
  userId: string | null;
  say: string;
  ready: Ready | null;
  now: Date;
}): Promise<TalkRow> {
  const earlier = await earlierTalks(args.project.id);
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`lex:${args.project.id}`}))`);
    const [busy] = await tx
      .select({ id: clipTalks.id })
      .from(clipTalks)
      .where(
        and(
          eq(clipTalks.project_id, args.project.id),
          // One that was stopped may still be ending. Its money is held, and it is in nobody's way.
          inArray(clipTalks.state, ["open", "checking"]),
          sql`${clipTalks.busy_until} > ${args.now.toISOString()}::timestamptz`,
        ),
      );
    if (busy) throw new ClipError("lexBusy", 409);
    // One that was left open, by a closed page or a stop, is over.
    await tx
      .update(clipTalks)
      .set({ state: "stopped", busy_until: null })
      .where(
        and(
          eq(clipTalks.project_id, args.project.id),
          inArray(clipTalks.state, ["open", "checking"]),
        ),
      );
    const [row] = await tx
      .insert(clipTalks)
      .values({
        project_id: args.project.id,
        profile_id: args.project.profile_id,
        created_by: args.userId,
        fixed: FIXED_HASH,
        effort: effortFor(
          args.say,
          args.ready,
          earlier.some((t) => t.state === "done"),
        ),
        say: args.say,
        busy_until: new Date(args.now.getTime() + BUSY_MS).toISOString(),
        created_at: args.now.toISOString(),
        updated_at: args.now.toISOString(),
      })
      .returning();
    await tx.insert(clipTalkTurns).values({
      talk_id: row!.id,
      n: 0,
      role: "user",
      content: openingOf({ say: args.say, ready: args.ready, earlier }),
    });
    return row!;
  });
}

/* ── going on with one ── */

/** This project's talk of that id, or nothing. */
export async function talkOf(project: ProjectRow, talkId: unknown): Promise<TalkRow | null> {
  if (!isId(talkId)) return null;
  const [row] = await db
    .select()
    .from(clipTalks)
    .where(and(eq(clipTalks.id, talkId), eq(clipTalks.project_id, project.id)));
  return row ?? null;
}

/** The talk, if it is this project's and it is waiting for the page. Nobody else can take it until it is let go. */
export async function claimTalk(
  project: ProjectRow,
  talkId: unknown,
  states: readonly string[],
  now: Date,
): Promise<TalkRow> {
  const mine = isId(talkId)
    ? and(eq(clipTalks.id, talkId), eq(clipTalks.project_id, project.id))
    : undefined;
  if (!mine) throw new ClipError("lexOver", 404);
  const [row] = await db
    .update(clipTalks)
    .set({ busy_until: new Date(now.getTime() + BUSY_MS).toISOString() })
    .where(
      and(
        mine,
        inArray(clipTalks.state, [...states]),
        sql`(${clipTalks.busy_until} IS NULL OR ${clipTalks.busy_until} <= ${now.toISOString()}::timestamptz)`,
      ),
    )
    .returning();
  if (row) {
    // ScaleX was renewed meanwhile: what Lex was told at the start isn't what it would be told now.
    if (row.fixed === FIXED_HASH) return row;
    await endTalk(row.id, "stopped");
    throw new ClipError("lexOver", 409);
  }
  const [there] = await db.select({ state: clipTalks.state }).from(clipTalks).where(mine);
  if (!there) throw new ClipError("lexOver", 404);
  if (states.includes(there.state)) throw new ClipError("lexBusy", 409, {}, { busy: true });
  throw new ClipError("lexOver", 409);
}

export async function letTalkGo(talkId: string): Promise<void> {
  await db.update(clipTalks).set({ busy_until: null }).where(eq(clipTalks.id, talkId));
}

/** One that the person stopped stays stopped, whatever its last call still comes to say. */
export async function endTalk(
  talkId: string,
  state: "done" | "stopped" | "failed" | "checking",
  more: { answer?: string } = {},
): Promise<void> {
  await db
    .update(clipTalks)
    .set({
      state: sql`case when ${clipTalks.state} = 'stopped' then 'stopped' else ${state} end`,
      busy_until: null,
      updated_at: sql`now()`,
      ...more,
    })
    .where(eq(clipTalks.id, talkId));
}

/** Stop: whatever runs is over, and nothing it still says is kept. What is on the timeline stays. */
export async function stopTalk(project: ProjectRow, talkId: unknown): Promise<void> {
  if (!isId(talkId)) return;
  await db
    .update(clipTalks)
    .set({ state: "stopped", updated_at: sql`now()` })
    .where(
      and(
        eq(clipTalks.id, talkId),
        eq(clipTalks.project_id, project.id),
        inArray(clipTalks.state, ["open", "checking"]),
      ),
    );
}

/** Talks leave with their pictures 30 days after their last word. Called by the clips' daily round. */
export async function forgetOldTalks(now = new Date()): Promise<number> {
  const before = new Date(now.getTime() - LEX_LIMITS.keep_days * 86_400_000).toISOString();
  const gone = await db
    .delete(clipTalks)
    .where(lt(clipTalks.updated_at, before))
    .returning({ id: clipTalks.id });
  return gone.length;
}

/* ── what the page answers ── */

export interface Call {
  id: string;
  name: string;
  input: unknown;
}
/** The calls of the last answer that nobody has answered yet. */
export function openCalls(turns: readonly Turn[]): Call[] {
  const last = turns.at(-1);
  if (last?.role !== "assistant" || last.stop_reason !== "tool_use") return [];
  return last.content.flatMap((b) =>
    b.type === "tool_use" && b.id && b.name ? [{ id: b.id, name: b.name, input: b.input }] : [],
  );
}

/**
 * The page's answers as one turn: every open call answered once, in the order
 * they were asked, then what the person said meanwhile. Pictures only from
 * `look`, and only as many as a request may have. Pure.
 */
export function answersTurn(args: {
  calls: readonly Call[];
  results: unknown;
  say: string | null;
  pictures: number;
  turns_left: number;
}): { content: Block[]; pictures: Picture[] } {
  if (!Array.isArray(args.results) || args.results.length > args.calls.length) {
    throw new ClipError("request", 422);
  }
  const given = new Map<string, { text: string; picture?: unknown; error?: unknown }>();
  for (const r of args.results as unknown[]) {
    const { id, text, picture, error } = (r ?? {}) as Record<string, unknown>;
    if (typeof id !== "string" || typeof text !== "string" || given.has(id)) {
      throw new ClipError("request", 422);
    }
    if (!args.calls.some((c) => c.id === id)) throw new ClipError("request", 422);
    given.set(id, { text, picture, error });
  }
  const pictures: Picture[] = [];
  const content: Block[] = args.calls.map((call) => {
    const r = given.get(call.id);
    const result = (blocks: Block[], is_error: boolean): Block => ({
      type: "tool_result",
      tool_use_id: call.id,
      content: blocks,
      ...(is_error ? { is_error: true } : {}),
    });
    if (!r) return result([{ type: "text", text: "This one was not run." }], true);
    const said: Block[] = [{ type: "text", text: material(call.name, r.text) }];
    if (r.picture === undefined || r.picture === null) return result(said, r.error === true);
    const p = call.name === "look" ? pictureOf(r.picture) : null;
    if (!p) throw new ClipError("request", 422);
    if (args.pictures + pictures.length >= LEX_LIMITS.pictures) {
      said.push({
        type: "text",
        text: "No more pictures in this request. Go on with what you have seen and the numbers.",
      });
      return result(said, true);
    }
    pictures.push(p);
    return result([...said, pictureBlock(p)], r.error === true);
  });
  if (args.say) {
    content.push({ type: "text", text: `The person says while you work:\n${args.say}` });
  }
  if (args.turns_left <= 3) {
    content.push({
      type: "text",
      text: `ScaleX: ${args.turns_left} more answers are left in this request. Finish, then say what is done.`,
    });
  }
  return { content, pictures };
}

/** How many changes of this request were really made: an edit that was refused counts for nothing. Pure. */
export function changesMade(turns: readonly Turn[]): number {
  const edits = new Set(
    turns.flatMap((t) =>
      t.role === "assistant"
        ? t.content.flatMap((b) =>
            b.type === "tool_use" && /^edit_/.test(b.name ?? "") ? [b.id] : [],
          )
        : [],
    ),
  );
  const asked = new Map(
    turns.flatMap((t) =>
      t.content.flatMap((b) => {
        const list = (b.input as { changes?: unknown } | undefined)?.changes;
        return b.type === "tool_use" && b.id
          ? [[b.id, Array.isArray(list) ? list.length : 0] as const]
          : [];
      }),
    ),
  );
  let n = 0;
  for (const t of turns) {
    for (const b of t.content) {
      if (b.type === "tool_result" && edits.has(b.tool_use_id) && !b.is_error) {
        n += asked.get(b.tool_use_id ?? "") ?? 0;
      }
    }
  }
  return n;
}
