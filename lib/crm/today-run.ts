// Lex's morning round of the customers (TASKS-TEDI 125), on the daily watch:
// for every business in care that keeps customers, who is on the list today
// is worked out in code, and the messages they need are written if they are
// not there yet. Nothing is approved and nothing is sent: that is the
// owner's yes on /customers. A model is called only for a reason that has
// somebody on it and no message, so four times in all for most businesses.

import { and, eq, exists } from "drizzle-orm";
import { db } from "../../db";
import { businessProfiles, contacts, modeDecisions } from "../../db/schema";
import type { DraftLlm } from "../content/draft";
import { logSafeError } from "../core/log-safe";
import type { LimitLlm } from "../proposals/hard-limits";
import { outboundPosture } from "./contacts";
import { peopleToday } from "./today";
import { prepareMessages } from "./today-messages";

export async function prepareToday(
  who: { profileId: string; accountId: string },
  opts: { now?: Date; draftLlm?: DraftLlm; limitLlm?: LimitLlm } = {},
): Promise<{ people: number; ready: number; failed: number }> {
  // Their own answer was "no consent": nothing is prepared that can't be sent.
  if ((await outboundPosture(who.profileId)) === "disabled")
    return { people: 0, ready: 0, failed: 0 };
  const list = await peopleToday(who, opts.now);
  const reasons = [...new Set(list.people.map((p) => p.why.reason))];
  return {
    people: list.people.length,
    ...(await prepareMessages({ ...who, ...opts, reasons })),
  };
}

/** The daily beat. One business's failure doesn't stop the rest. */
export async function runCustomersToday(
  now: Date = new Date(),
  opts: { draftLlm?: DraftLlm; limitLlm?: LimitLlm } = {},
): Promise<{ businesses: number; people: number; ready: number; failed: number }> {
  const inCare = await db
    .selectDistinct({ profile_id: businessProfiles.id, account_id: businessProfiles.account_id })
    .from(businessProfiles)
    .innerJoin(modeDecisions, eq(modeDecisions.profile_id, businessProfiles.id))
    .where(
      exists(
        db
          .select({ id: contacts.id })
          .from(contacts)
          .where(
            and(
              eq(contacts.account_id, businessProfiles.account_id),
              eq(contacts.consent_status, "explicit_consent"),
            ),
          ),
      ),
    );
  const total = { businesses: inCare.length, people: 0, ready: 0, failed: 0 };
  for (const b of inCare) {
    try {
      const one = await prepareToday(
        { profileId: b.profile_id, accountId: b.account_id },
        { now, ...opts },
      );
      total.people += one.people;
      total.ready += one.ready;
      total.failed += one.failed;
    } catch (error) {
      total.failed += 1;
      console.error(
        JSON.stringify({
          event: "customers_today_failed",
          account_id: b.account_id,
          ...logSafeError(error),
        }),
      );
    }
  }
  return total;
}
