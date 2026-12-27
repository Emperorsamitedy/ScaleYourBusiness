// Queueing and sending phone alerts — idea 53 (I-53.4).
//
//   enqueuePush       called by createProposal, the one place a proposal is
//                     born pending, inside its transaction and a savepoint
//                     of its own. It writes an outbox row only when the
//                     account has a device switched on, and it never throws:
//                     a push problem can't fail a proposal.
//   schedulePushFlush after the response of the request that made the
//                     proposal (next/server `after`), so a run that makes
//                     three proposals sends one alert for all three.
//   flushPushes       one account: read its outbox, let pushPlan decide,
//                     send once to each device, delete a dead subscription.
//   flushHeldPushes   every account with something held, for the hourly beat
//                     (app/api/cron/push-held) that sends what quiet hours
//                     and the daily cap kept back.
//
// I-45d: review alerts too. The inbound path that files a review may not
// reach this file (rule 21), so a review's row is its own queue: one whose
// alert was claimed (alerted_at) and whose phone alert isn't settled
// (push_settled_at null) is picked up here, by the account's next flush
// (after a proposal is made) or the hourly beat, and settled when sent or
// dropped. pushPlan decides for both together.
//
// Warnings sent at once (2026-11-20): a warning that looks ahead waits in
// warning_alerts (lib/warnings/alerts writes the row when the watch logs the
// line) and is picked up here the same way: read with the rest, planned with
// the rest, settled when sent or dropped.
//
// No retry anywhere: an alert that fails is logged with the account id and
// is not sent again. The proposal is still in the queue, and still in the
// weekly email.

import { and, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { after } from "next/server";
import { db } from "../../db";
import type { DbOrTx } from "../../db";
import {
  accounts,
  businessProfiles,
  executionHalts,
  proposals,
  pushOutbox,
  pushSubscriptions,
  reviews,
  warningAlerts,
} from "../../db/schema";
import { logSafeError } from "../core/log-safe";
import { isOwnersAnswer } from "../core/source-ref";
import { COUNTRY_KEY, TIMEZONE_KEY, isValidZone, zoneForCountry } from "../hours/timezone";
import { readCurrentField } from "../profile/field-store";
import type { PushPlan, QueuedReview, QueuedWarning } from "./plan";
import { pushPlan, pushWords } from "./plan";
import type { QuietHours } from "./quiet-hours";
import { DEFAULT_QUIET, parseQuiet } from "./quiet-hours";
import { deliverAll, wordsByLocale } from "./deliver";
import type { PushService } from "./send";
import { pushConfig } from "./send";
import type { SealedDevice } from "./subscriptions";
import { openDevices } from "./subscriptions";

export type { DeviceOutcome } from "./deliver";
export { TEST_PAYLOAD, sendTestPush } from "./deliver";

/**
 * Queue a pending proposal's alert. Inside the caller's transaction, in a
 * savepoint, so a failure here rolls back only this insert. True when a row
 * was written (the account has a device).
 */
export async function enqueuePush(
  tx: DbOrTx,
  proposal: { id: string; profile_id: string; status: string },
): Promise<boolean> {
  if (proposal.status !== "pending") return false;
  try {
    return await tx.transaction(async (sp) => {
      const res = await sp.execute(sql`
        INSERT INTO ${pushOutbox} (proposal_id, profile_id)
        SELECT ${proposal.id}::uuid, ${proposal.profile_id}::uuid
        WHERE EXISTS (
          SELECT 1 FROM ${pushSubscriptions} ps
          JOIN ${businessProfiles} bp ON bp.account_id = ps.account_id
          WHERE bp.id = ${proposal.profile_id}::uuid
        )
        ON CONFLICT DO NOTHING
        RETURNING proposal_id`);
      return res.rows.length > 0;
    });
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "push_enqueue_failed",
        profile_id: proposal.profile_id,
        proposal_id: proposal.id,
        ...logSafeError(error),
      }),
    );
    return false;
  }
}

/** Flush this account after the response. Outside a request (a script, a test) the hourly beat sends it. */
export function schedulePushFlush(profileId: string): void {
  try {
    after(async () => {
      try {
        await flushPushes(profileId);
      } catch (error) {
        console.error(
          JSON.stringify({
            event: "push_flush_failed",
            profile_id: profileId,
            ...logSafeError(error),
          }),
        );
      }
    });
  } catch {
    /* not inside a request */
  }
}

/** The business's own zone: the owner's, or the one a single-zone country gives. Reads only. */
export async function businessZone(profileId: string): Promise<string | null> {
  const tz = await readCurrentField<string>(profileId, TIMEZONE_KEY);
  if (tz && typeof tz.value === "string" && isValidZone(tz.value)) return tz.value;
  const country = await readCurrentField<string>(profileId, COUNTRY_KEY);
  if (isOwnersAnswer(country) && typeof country.value === "string") {
    const found = zoneForCountry(country.value);
    if (found.zone) return found.zone;
  }
  return null;
}

/**
 * Quiet hours are kept in the business's timezone. When it isn't known,
 * the zone the owner's own phone reported when it was switched on, the
 * newest first; failing that, null: nobody has said yet.
 */
export function quietZone(
  business: string | null,
  devices: readonly SealedDevice[],
): string | null {
  if (business) return business;
  const reported = [...devices].reverse().find((d) => d.time_zone && isValidZone(d.time_zone));
  return reported?.time_zone ?? null;
}

/** The business's quiet hours (TASKS-TEDI 80): the usual ones until an owner sets others. */
export async function readQuietHours(accountId: string, tx: DbOrTx = db): Promise<QuietHours> {
  const [row] = await tx
    .select({ from: accounts.push_quiet_from, until: accounts.push_quiet_until })
    .from(accounts)
    .where(eq(accounts.id, accountId));
  return parseQuiet(row?.from, row?.until) ?? DEFAULT_QUIET;
}

export async function saveQuietHours(accountId: string, quiet: QuietHours): Promise<void> {
  await db
    .update(accounts)
    .set({ push_quiet_from: quiet.from, push_quiet_until: quiet.until })
    .where(eq(accounts.id, accountId));
}

/**
 * What the card shows: the two hours, and the clock they are read on (the
 * flush's own). Null while no country, zone or phone has said which.
 */
export async function quietView(
  accountId: string,
  profileId: string,
): Promise<QuietHours & { zone: string | null }> {
  const business = await businessZone(profileId);
  return {
    ...(await readQuietHours(accountId)),
    zone: business ?? quietZone(null, await openDevices(accountId)),
  };
}

export interface FlushResult {
  plan: PushPlan["act"] | "nothing" | "not_configured";
  why?: string;
  /** For a hold: when the next try can send. */
  until?: string;
  sent: number;
  gone: number;
  failed: number;
}

export async function flushPushes(
  profileId: string,
  opts: { service?: PushService; now?: Date } = {},
): Promise<FlushResult> {
  let service = opts.service;
  if (!service) {
    const cfg = pushConfig();
    if (!cfg.ok) return { plan: "not_configured", sent: 0, gone: 0, failed: 0 };
    service = cfg.service;
  }
  const now = opts.now ?? new Date();
  const [profile] = await db
    .select({ account_id: businessProfiles.account_id })
    .from(businessProfiles)
    .where(eq(businessProfiles.id, profileId));
  if (!profile) return { plan: "nothing", sent: 0, gone: 0, failed: 0 };
  const accountId = profile.account_id;

  const decided = await db.transaction(async (tx) => {
    // One flush per account at a time: two after() callbacks of one run
    // can't both send. The second finds the outbox already emptied.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`push:${accountId}`}))`);
    const queued = await tx
      .select({
        proposal_id: pushOutbox.proposal_id,
        status: proposals.status,
        kind: sql<string | null>`${proposals.action}->>'kind'`,
        expires_at: proposals.expires_at,
      })
      .from(pushOutbox)
      .innerJoin(proposals, eq(proposals.id, pushOutbox.proposal_id))
      .where(eq(pushOutbox.profile_id, profileId))
      .orderBy(pushOutbox.created_at);
    // I-45d: review alerts whose phone alert isn't settled yet.
    const waitingReviews: QueuedReview[] = await tx
      .select({
        review_id: reviews.id,
        platform: reviews.platform,
        stars: reviews.stars,
        source: reviews.source,
        alerted_at: sql<string>`${reviews.alerted_at}`,
      })
      .from(reviews)
      .where(reviewPushPending(profileId))
      .orderBy(reviews.alerted_at);
    // Warnings whose phone alert isn't settled yet.
    const waitingWarnings: QueuedWarning[] = await tx
      .select({
        alert_id: warningAlerts.id,
        kind: warningAlerts.kind,
        created_at: sql<string>`${warningAlerts.created_at}`,
      })
      .from(warningAlerts)
      .where(warningPushPending(profileId))
      .orderBy(warningAlerts.created_at);
    if (queued.length === 0 && waitingReviews.length === 0 && waitingWarnings.length === 0) {
      return null;
    }
    const devices = await openDevices(accountId);
    const [halt] = await tx
      .select({ account_id: executionHalts.account_id })
      .from(executionHalts)
      .where(eq(executionHalts.account_id, accountId));
    const lastSentAt =
      devices
        .map((d) => d.last_sent_at)
        .filter((x): x is string => x !== null)
        .sort()
        .at(-1) ?? null;
    const plan = pushPlan({
      now,
      zone: quietZone(await businessZone(profileId), devices) ?? "UTC",
      quiet: await readQuietHours(accountId, tx),
      halted: halt !== undefined,
      devices: devices.length,
      lastSentAt,
      queued,
      reviews: waitingReviews,
      warnings: waitingWarnings,
    });
    const settled = plan.act === "send" ? [...plan.send, ...plan.drop] : plan.drop;
    if (settled.length > 0) {
      await tx.delete(pushOutbox).where(inArray(pushOutbox.proposal_id, settled));
    }
    if (plan.reviews_done && plan.reviews_done.length > 0) {
      await tx
        .update(reviews)
        .set({ push_settled_at: now.toISOString() })
        .where(inArray(reviews.id, plan.reviews_done));
    }
    if (plan.warnings_done && plan.warnings_done.length > 0) {
      await tx
        .update(warningAlerts)
        .set({ push_settled_at: now.toISOString() })
        .where(inArray(warningAlerts.id, plan.warnings_done));
    }
    if (plan.act === "send") {
      // Counted when decided, not when delivered: a failed alert still uses the day's one.
      await tx
        .update(pushSubscriptions)
        .set({ last_sent_at: now.toISOString() })
        .where(eq(pushSubscriptions.account_id, accountId));
    }
    console.log(
      JSON.stringify({
        event: "push_plan",
        account_id: accountId,
        act: plan.act,
        ...(plan.act === "send" ? { count: plan.send.length } : { why: plan.why }),
        ...(plan.act === "hold" ? { until: plan.until, count: plan.keep.length } : {}),
        dropped: plan.drop.length,
        ...(plan.act === "send" && plan.reviews ? { reviews: plan.reviews.length } : {}),
        ...(plan.reviews_done ? { reviews_settled: plan.reviews_done.length } : {}),
        ...(plan.act === "send" && plan.warnings ? { warnings: plan.warnings.length } : {}),
        ...(plan.warnings_done ? { warnings_settled: plan.warnings_done.length } : {}),
      }),
    );
    return { plan, devices };
  });

  if (!decided) return { plan: "nothing", sent: 0, gone: 0, failed: 0 };
  const { plan, devices } = decided;
  if (plan.act === "hold") {
    return { plan: "hold", why: plan.why, until: plan.until, sent: 0, gone: 0, failed: 0 };
  }
  if (plan.act !== "send") return { plan: plan.act, why: plan.why, sent: 0, gone: 0, failed: 0 };
  // L-6: each device's alert in its person's language (lock-screen words only, as before).
  const words = await wordsByLocale(devices, "push");
  const carried = plan.reviews ?? [];
  const reviewWords = carried.length > 0 ? await wordsByLocale(devices, "reviewPush") : null;
  const warned = plan.warnings ?? [];
  const warningWords = warned.length > 0 ? await wordsByLocale(devices, "warningPush") : null;
  const tally = await deliverAll(
    accountId,
    devices,
    (d) =>
      pushWords(
        plan.waiting,
        words.get(d.locale),
        carried,
        reviewWords?.get(d.locale),
        warned,
        warningWords?.get(d.locale),
      ),
    service,
    "proposals",
  );
  return { plan: "send", ...tally };
}

/** I-45d: a review alert claimed and not yet sent or dropped as a phone alert. */
function reviewPushPending(profileId?: string) {
  return and(
    ...(profileId ? [eq(reviews.profile_id, profileId)] : []),
    isNotNull(reviews.alerted_at),
    isNull(reviews.push_settled_at),
  );
}

/** A warning whose phone alert is not yet sent or dropped. */
function warningPushPending(profileId?: string) {
  return and(
    ...(profileId ? [eq(warningAlerts.profile_id, profileId)] : []),
    isNull(warningAlerts.push_settled_at),
  );
}

/** Every account holding something: the hourly beat. One account's failure doesn't stop the rest. */
export async function flushHeldPushes(
  opts: { service?: PushService; now?: Date } = {},
): Promise<{ accounts: number; sent: number; held: number; failed: number }> {
  const outbox = await db.selectDistinct({ profile_id: pushOutbox.profile_id }).from(pushOutbox);
  // I-45d: and every business with a review alert still to send or drop.
  const reviewed = await db
    .selectDistinct({ profile_id: reviews.profile_id })
    .from(reviews)
    .where(reviewPushPending());
  // And every business with a warning still to send or drop.
  const warned = await db
    .selectDistinct({ profile_id: warningAlerts.profile_id })
    .from(warningAlerts)
    .where(warningPushPending());
  const rows = [...new Set([...outbox, ...reviewed, ...warned].map((r) => r.profile_id))].map(
    (profile_id) => ({
      profile_id,
    }),
  );
  let sent = 0;
  let held = 0;
  let failed = 0;
  for (const r of rows) {
    try {
      const out = await flushPushes(r.profile_id, opts);
      sent += out.sent;
      failed += out.failed;
      if (out.plan === "hold") held += 1;
    } catch (error) {
      failed += 1;
      console.error(
        JSON.stringify({
          event: "push_flush_failed",
          profile_id: r.profile_id,
          ...logSafeError(error),
        }),
      );
    }
  }
  return { accounts: rows.length, sent, held, failed };
}

/** For tests and the cron: what the outbox holds for an account. */
export async function queuedFor(profileId: string): Promise<string[]> {
  const rows = await db
    .select({ id: pushOutbox.proposal_id })
    .from(pushOutbox)
    .where(eq(pushOutbox.profile_id, profileId));
  return rows.map((r) => r.id);
}
