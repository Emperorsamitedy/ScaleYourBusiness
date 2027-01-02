// What Lex may still spend, worked out before each call to the model: the most
// the call can cost is held first, and a limit that leaves no room for it stops
// the call, not the bill. Four limits: this request, this project this month,
// this business this month, all of ScaleX this month (LEX_LIMITS).

import { and, eq, gte, inArray, ne, sql } from "drizzle-orm";
import { db } from "../../../db";
import { clipTalks, llmCalls } from "../../../db/schema";
import { CLIP_EDITOR } from "../../llm/models";
import { costEur } from "../../llm/pricing";
import type { ClipErrorCode } from "../error";
import { ClipError } from "../error";
import { LEX_LIMITS } from "../rules";

export const EDIT_WORKLOAD = "clip_edit";
export const CHECK_WORKLOAD = "clip_check";
export const CARD_WORKLOAD = "clip_cards";
const WORKLOADS = [EDIT_WORKLOAD, CHECK_WORKLOAD, CARD_WORKLOAD];

/** A call that is still going after this has died with its function (which lives 300 seconds). */
export const BUSY_MS = 6 * 60_000;
/** Cached text is there for five minutes after it was last read. Half a minute is left for the road. */
const WARM_MS = 4.5 * 60_000;

/**
 * Tokens of a text, counted high: about 2.6 letters each. English is nearer 4,
 * JSON and Hungarian nearer 3, so the real call is cheaper than what is held.
 */
export const textTokens = (letters: number): number => Math.ceil(letters / 2.6);

/** The input side of a call in EUR: what is cached already, and what is new. New text is written to the cache. */
export function inputCost(call: {
  /** Sent before, in this talk or as the fixed part. */
  known: number;
  fresh: number;
  warm: boolean;
}): number {
  return costEur(CLIP_EDITOR.model, {
    input_tokens: 0,
    output_tokens: 0,
    cache_read_input_tokens: call.warm ? call.known : 0,
    cache_creation_input_tokens: call.fresh + (call.warm ? 0 : call.known),
  });
}
export const isWarm = (calledAt: string | null, now: Date): boolean =>
  calledAt !== null && now.getTime() - Date.parse(calledAt) < WARM_MS;

const OUT_EUR = () =>
  costEur(CLIP_EDITOR.model, {
    input_tokens: 0,
    output_tokens: 1_000_000,
    cache_creation_input_tokens: 0,
    cache_read_input_tokens: 0,
  }) / 1_000_000;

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
  least: number = LEX_LIMITS.least_tokens,
): { max_tokens: number; hold_eur: number } {
  const room = roomOf(spent);
  const tokens = Math.min(most, Math.floor((room.eur - input_eur) / OUT_EUR()));
  if (!(tokens >= Math.min(least, most))) throw new ClipError(room.limit, 429);
  return { max_tokens: tokens, hold_eur: input_eur + tokens * OUT_EUR() };
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
const num = (v: string | null | undefined) => Number(v ?? 0);

/** Everything spent and held that the four limits look at. `talkId` null: no request of its own (a clip's card). */
export async function spentNow(
  tx: Tx | typeof db,
  who: { accountId: string; profileId: string; projectId: string; talkId: string | null },
  now: Date,
): Promise<Spent> {
  const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
  const calls = async (account?: string) => {
    const [row] = await tx
      .select({ eur: sql<string>`coalesce(sum(${llmCalls.cost_eur}), 0)` })
      .from(llmCalls)
      .where(
        and(
          inArray(llmCalls.workload, WORKLOADS),
          gte(llmCalls.at, month),
          account ? eq(llmCalls.account_id, account) : undefined,
        ),
      );
    return num(row?.eur);
  };
  // Held by calls that run right now, in other talks. This one's own hold is over when it asks again.
  const held = async (profile?: string) => {
    const [row] = await tx
      .select({ eur: sql<string>`coalesce(sum(${clipTalks.held_eur}), 0)` })
      .from(clipTalks)
      .where(
        and(
          sql`${clipTalks.busy_until} > ${now.toISOString()}::timestamptz`,
          who.talkId ? ne(clipTalks.id, who.talkId) : undefined,
          profile ? eq(clipTalks.profile_id, profile) : undefined,
        ),
      );
    return num(row?.eur);
  };
  const [project] = await tx
    .select({ eur: sql<string>`coalesce(sum(${clipTalks.spent_eur}), 0)` })
    .from(clipTalks)
    .where(and(eq(clipTalks.project_id, who.projectId), gte(clipTalks.created_at, month)));
  const [own] = who.talkId
    ? await tx
        .select({ eur: clipTalks.spent_eur })
        .from(clipTalks)
        .where(eq(clipTalks.id, who.talkId))
    : [];
  return {
    request: num(own?.eur),
    project: num(project?.eur),
    business: (await calls(who.accountId)) + (await held(who.profileId)),
    all: (await calls()) + (await held()),
  };
}

/** Holds the most a call can cost, one at a time for everybody, and says how long its answer may be. */
export async function holdMoney(
  who: { accountId: string; profileId: string; projectId: string; talkId: string },
  input_eur: number,
  now: Date,
  most?: number,
): Promise<number> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('lex-money'))`);
    const { max_tokens, hold_eur } = affordable(await spentNow(tx, who, now), input_eur, most);
    await tx
      .update(clipTalks)
      .set({ held_eur: hold_eur.toFixed(6) })
      .where(eq(clipTalks.id, who.talkId));
    return max_tokens;
  });
}
