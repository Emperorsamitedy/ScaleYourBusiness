// The daily pass over the questions handed to Lex (TASKS-TEDI 101, 102):
// those a cap or a failure left waiting, and those nothing was found for
// once there is a new website or connection to look at. The watch runs it
// every morning (lib/warnings/daily, and the weekly beat on Mondays).

import { eq } from "drizzle-orm";
import { db } from "../../../db";
import { businessProfiles } from "../../../db/schema";
import { logSafeError } from "../../core/log-safe";
import { ownerLanguage } from "../../llm/language-of";
import type { Seams } from "./run";
import { businessesWaiting, runLookUps } from "./run";

/** Most businesses here cost two reads: only one with something to look for is looked for. */
const MAX_BUSINESSES = 500;
/** No new business is started after this, so the beat's other steps have their time. */
const RUN_MS = 90_000;

export interface DailyLookUps {
  businesses: number;
  found: number;
  not_found: number;
  waiting: number;
  failed: number;
}

export async function runDailyLookUps(
  now: Date = new Date(),
  opts: { profileIds?: readonly string[] } & Omit<Seams, "now"> = {},
): Promise<DailyLookUps> {
  const { profileIds, ...seams } = opts;
  const out: DailyLookUps = { businesses: 0, found: 0, not_found: 0, waiting: 0, failed: 0 };
  const until = Date.now() + RUN_MS;
  for (const profileId of await businessesWaiting(MAX_BUSINESSES, now, profileIds)) {
    if (Date.now() > until) break;
    const [p] = await db
      .select({ account_id: businessProfiles.account_id })
      .from(businessProfiles)
      .where(eq(businessProfiles.id, profileId));
    if (!p) continue;
    try {
      const locale = await ownerLanguage(p.account_id);
      const did = await runLookUps(
        { accountId: p.account_id, profileId, locale },
        { ...seams, now },
      );
      out.businesses += 1;
      out.found += did.found;
      out.not_found += did.not_found;
      out.waiting += did.waiting;
    } catch (error) {
      out.failed += 1;
      console.error(
        JSON.stringify({
          event: "daily_look_up_failed",
          account_id: p.account_id,
          ...logSafeError(error),
        }),
      );
    }
  }
  return out;
}
