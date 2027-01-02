// The posting service's calls a minute are shared by everything ScaleX does
// there — TASKS-TEDI 189: few while it holds up to two accounts, many from the
// third. The readings stay well under either, so a post going out at the same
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

/**
 * Waits before a call that would be one too many in the last minute. `at` is
 * when each call goes, taken before the wait, so two runs on one list never
 * take the same place.
 */
export function pacer(
  limit: number,
  clock: { now: () => number; sleep: (ms: number) => Promise<void> } = {
    now: () => Date.now(),
    sleep: (ms) => new Promise<void>((r) => setTimeout(r, ms)),
  },
  at: number[] = [],
): () => Promise<void> {
  return async () => {
    const now = clock.now();
    const oldest = at.length >= limit ? at[at.length - limit] : undefined;
    const when = oldest === undefined ? now : Math.max(now, oldest + 60_000);
    at.push(when);
    if (at.length > CALLS_A_MINUTE.many_accounts) at.shift();
    if (when > now) await clock.sleep(when - now);
  };
}

const minute: number[] = [];

/** The one pace of every reading in this process: the daily run's and the ones people press for. */
export async function sharedPacer(): Promise<() => Promise<void>> {
  return pacer(callsAMinute(await serviceAccounts()), undefined, minute);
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
