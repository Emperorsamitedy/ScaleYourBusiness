// The posting service's calls a minute are shared by everything ScaleX does
// there — TASKS-TEDI 189: few while it holds up to two accounts, many from the
// third. A daily run stays well under either, so a post going out at the same
// moment is never the one that is turned away.

import { inArray, sql } from "drizzle-orm";
import { db } from "../../db";
import { connections } from "../../db/schema";
import { SERVICE_PROVIDER } from "../execution/posting-service-route";

export const CALLS_A_MINUTE = { few_accounts: 40, many_accounts: 400, few_up_to: 2 } as const;

/** Pure: how many calls a run may make in a minute, by the accounts the service holds. */
export function callsAMinute(accounts: number): number {
  return accounts <= CALLS_A_MINUTE.few_up_to
    ? CALLS_A_MINUTE.few_accounts
    : CALLS_A_MINUTE.many_accounts;
}

/** Waits before a call that would be one too many in the last minute. */
export function pacer(
  limit: number,
  clock: { now: () => number; sleep: (ms: number) => Promise<void> } = {
    now: () => Date.now(),
    sleep: (ms) => new Promise<void>((r) => setTimeout(r, ms)),
  },
): () => Promise<void> {
  const at: number[] = [];
  return async () => {
    const oldest = at.length >= limit ? at[at.length - limit] : undefined;
    const wait = oldest === undefined ? 0 : oldest + 60_000 - clock.now();
    if (wait > 0) await clock.sleep(wait);
    at.push(clock.now());
    if (at.length > limit) at.shift();
  };
}

/** Accounts connected through the service, over every business. */
export async function serviceAccounts(): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(connections)
    .where(
      sql`${inArray(connections.provider, Object.values(SERVICE_PROVIDER))} AND ${connections.status} <> 'disconnected'`,
    );
  return row?.n ?? 0;
}
