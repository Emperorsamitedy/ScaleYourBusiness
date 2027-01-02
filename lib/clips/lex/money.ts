// What Lex may still spend, worked out before each call to the model. The most
// the call can cost is written down first (clip_money), one call at a time for
// everybody, and a limit that leaves no room for it stops the call, not the
// bill. Four limits: this request, this project this month, this business this
// month, all of ScaleX this month (LEX_LIMITS). The plan's own allowance stands
// above them.
//
// When the call is over, its line gets what it really cost, once. A call whose
// function died never gets there, so its line stays as it was: money that may
// have been spent is counted as spent, until the month turns.

import type { SQL } from "drizzle-orm";
import { and, eq, gte, isNull, lt, or, sql } from "drizzle-orm";
import { db } from "../../../db";
import { clipMoney } from "../../../db/schema";
import { QuotaError, assertWithinQuota } from "../../billing/usage";
import type { LlmCallRecord } from "../../llm/cost-log";
import { buildCallRecord, recordLlmCall } from "../../llm/cost-log";
import { CLIP_EDITOR } from "../../llm/models";
import type { UsageTokens } from "../../llm/pricing";
import { costEur, promptTokens } from "../../llm/pricing";
import type { ClipErrorCode } from "../error";
import { ClipError } from "../error";
import { LEX_LIMITS } from "../rules";
import type { Reply } from "./model";
import { CutCall, usageOf } from "./model";

export const EDIT_WORKLOAD = "clip_edit";
export const CHECK_WORKLOAD = "clip_check";
export const CARD_WORKLOAD = "clip_cards";

/** A call that is still going after this has died with its function (which lives 300 seconds). */
export const BUSY_MS = 6 * 60_000;

/**
 * Tokens of a text, counted high: about 2.6 letters each. English is nearer 4,
 * JSON and Hungarian nearer 3, so the real call is cheaper than what is held.
 */
export const textTokens = (letters: number): number => Math.ceil(letters / 2.6);

const tokensIn = (n: number): UsageTokens => ({
  input_tokens: 0,
  output_tokens: 0,
  cache_creation_input_tokens: n,
  cache_read_input_tokens: 0,
});
/**
 * The most the input of a call can cost in EUR. All of it is priced as new text
 * written to the cache: what was there a moment ago can be gone when the call
 * arrives, and then it costs 25 times as much.
 */
export const inputCost = (model: string, tokens: number): number =>
  costEur(model, tokensIn(tokens));
const outEur = (model: string): number =>
  costEur(model, { ...tokensIn(0), output_tokens: 1_000_000 }) / 1_000_000;

export interface Spent {
  request: number;
  project: number;
  business: number;
  all: number;
}

/** What is left under the tightest limit, and which one that is. Pure. */
export function roomOf(spent: Spent): { eur: number; limit: ClipErrorCode } {
  const left: [ClipErrorCode, number][] = [
    ["lexRequest", LEX_LIMITS.request_eur - spent.request],
    ["lexProject", LEX_LIMITS.project_eur - spent.project],
    ["lexMonth", LEX_LIMITS.business_month_eur - spent.business],
    ["lexAll", LEX_LIMITS.all_month_eur - spent.all],
  ];
  const [limit, eur] = left.reduce((a, b) => (b[1] < a[1] ? b : a));
  return { eur, limit };
}

/** The longest answer there is money for, or the limit that is reached. Pure. */
export function affordable(
  spent: Spent,
  input_eur: number,
  most: number = LEX_LIMITS.max_tokens,
  model: string = CLIP_EDITOR.model,
): { max_tokens: number; hold_eur: number } {
  const room = roomOf(spent);
  const tokens = Math.min(most, Math.floor((room.eur - input_eur) / outEur(model)));
  if (!(tokens >= Math.min(LEX_LIMITS.least_tokens, most))) throw new ClipError(room.limit, 429);
  return { max_tokens: tokens, hold_eur: input_eur + tokens * outEur(model) };
}

/** Whose money it is. `talkId` null: no request of its own (a clip's card). */
export interface Who {
  accountId: string;
  profileId: string;
  projectId: string;
  talkId: string | null;
}
export interface Priced {
  workload: string;
  model: string;
  /** Tokens that go in, counted high. */
  tokens: number;
  /** The longest answer it is worth. */
  most: number;
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Everything the four limits look at: what was spent, and what running and dead calls may have cost. */
export async function spentNow(tx: Tx | typeof db, who: Who, now: Date): Promise<Spent> {
  const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
  const thisMonth = gte(clipMoney.at, month);
  // A request that runs into a new month is still the same request.
  const own = who.talkId ? eq(clipMoney.talk_id, who.talkId) : sql`false`;
  const sum = (w: SQL | undefined) =>
    sql<string>`coalesce(sum(${clipMoney.eur}) filter (where ${w}), 0)`;
  const [row] = await tx
    .select({
      request: sum(own),
      project: sum(and(thisMonth, eq(clipMoney.project_id, who.projectId))),
      business: sum(and(thisMonth, eq(clipMoney.profile_id, who.profileId))),
      all: sum(thisMonth),
    })
    .from(clipMoney)
    .where(or(thisMonth, own));
  return {
    request: Number(row?.request ?? 0),
    project: Number(row?.project ?? 0),
    business: Number(row?.business ?? 0),
    all: Number(row?.all ?? 0),
  };
}

/** Holds the most a call can cost, one at a time for everybody, and says how long its answer may be. */
export async function holdMoney(
  who: Who,
  call: Priced,
  now: Date,
): Promise<{ id: string; max_tokens: number }> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('lex-money'))`);
    const { max_tokens, hold_eur } = affordable(
      await spentNow(tx, who, now),
      inputCost(call.model, call.tokens),
      call.most,
      call.model,
    );
    const [row] = await tx
      .insert(clipMoney)
      .values({
        profile_id: who.profileId,
        project_id: who.projectId,
        talk_id: who.talkId,
        workload: call.workload,
        eur: hold_eur.toFixed(6),
        at: now.toISOString(),
      })
      .returning({ id: clipMoney.id });
    return { id: row!.id, max_tokens };
  });
}

/** Puts what the call really cost in place of what was held. Once: a second time changes nothing. */
export async function settleMoney(id: string, eur: number): Promise<boolean> {
  const done = await db
    .update(clipMoney)
    .set({ eur: eur.toFixed(6), settled_at: sql`now()` })
    .where(and(eq(clipMoney.id, id), isNull(clipMoney.settled_at)))
    .returning({ id: clipMoney.id });
  return done.length > 0;
}

/** The plan's own AI allowance stands above Lex's limits here, as it does for every other answer. */
export async function withinPlan(who: Pick<Who, "accountId" | "profileId">): Promise<void> {
  try {
    await assertWithinQuota(who.accountId, who.profileId, "llm_tokens");
  } catch (error) {
    if (error instanceof QuotaError) throw new ClipError("lexPlan", 429);
    throw error;
  }
}

/**
 * The only way to the model: nothing is asked before its money is held, and
 * however the call ends, its line is settled with what it cost.
 */
export async function paid(
  who: Who,
  call: Priced,
  now: Date,
  ask: (max_tokens: number) => Promise<Reply>,
): Promise<{ reply: Reply; record: LlmCallRecord }> {
  await withinPlan(who);
  const { id, max_tokens } = await holdMoney(who, call, now);
  const started = Date.now();
  const settle = async (usage: UsageTokens) => {
    const record = buildCallRecord({
      workload: call.workload,
      account_id: who.accountId,
      model: call.model,
      duration_ms: Date.now() - started,
      usage,
    });
    // Refused at the door: there is nothing to write in the log of calls.
    if (promptTokens(usage) + usage.output_tokens > 0) await recordLlmCall(record);
    await settleMoney(id, record.cost_eur);
    return record;
  };
  let reply: Reply;
  try {
    reply = await ask(max_tokens);
  } catch (error) {
    // Nobody knows what it cost: what went in counts as read. An error nobody foresaw counts in full.
    const unknown = tokensIn(call.tokens);
    await settle(
      error instanceof CutCall
        ? (error.usage ?? unknown)
        : { ...unknown, output_tokens: max_tokens },
    );
    throw error;
  }
  return { reply, record: await settle(usageOf(reply.usage)) };
}

/** Lines no limit looks at any more. Called by the clips' daily round. */
export async function forgetOldMoney(now = new Date()): Promise<void> {
  await db
    .delete(clipMoney)
    .where(lt(clipMoney.at, new Date(now.getTime() - 62 * 86_400_000).toISOString()));
}
