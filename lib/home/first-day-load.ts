// Reads what lib/home/first-day.ts is worked out from: the current facts, the
// latest diagnosis, the plan and the decision that wait, and what is connected.
// Every query is scoped to the business (the caller has already asked the one
// door). No model is called and no fact is written.

import { and, asc, desc, eq, inArray, ne } from "drizzle-orm";
import { db } from "../../db";
import {
  accounts,
  businessProfiles,
  connections,
  diagnosisReports,
  proposals,
} from "../../db/schema";
import { BALANCE_IMPORT_PROVIDER } from "../balance/source";
import { BOOKINGS_IMPORT_PROVIDER } from "../bookings/source";
import { connectReminders } from "../connectors/named-tools";
import { REVENUE_SOURCES } from "../diagnosis/diagnosis-grade";
import type { AppLocale } from "../i18n/locales";
import { isAppLocale } from "../i18n/locales";
import { requestLocale } from "../i18n/server";
import { currentPlan } from "../marketing/plan-service";
import { planInputs } from "../marketing/plan-inputs";
import { ensureSnapshot, readSnapshot } from "../profile/snapshot";
import { confirmedKeys } from "../validation/engine";
import type { FirstDay, FirstDayReport } from "./first-day";
import { firstDay } from "./first-day";

/** What brings in sales or bookings: once one is held, the page asks for no other. */
const MEASURING = [...REVENUE_SOURCES, BOOKINGS_IMPORT_PROVIDER, BALANCE_IMPORT_PROVIDER];

async function report(profileId: string): Promise<FirstDayReport | null> {
  const [row] = await db
    .select({
      language: diagnosisReports.language,
      findings: diagnosisReports.findings,
      recommendations: diagnosisReports.recommendations,
    })
    .from(diagnosisReports)
    .where(eq(diagnosisReports.profile_id, profileId))
    .orderBy(desc(diagnosisReports.generated_at))
    .limit(1);
  if (!row) return null;
  return {
    language: isAppLocale(row.language) ? row.language : "en",
    findings: row.findings as FirstDayReport["findings"],
    recommendations: row.recommendations as FirstDayReport["recommendations"],
  };
}

/** The oldest decision still waiting for the owner, as the queue words it. */
async function firstDecision(profileId: string, now: Date): Promise<{ summary: string } | null> {
  const rows = await db
    .select({ action: proposals.action, expires_at: proposals.expires_at })
    .from(proposals)
    .where(and(eq(proposals.profile_id, profileId), eq(proposals.status, "pending")))
    .orderBy(asc(proposals.created_at));
  const row = rows.find((r) => r.expires_at === null || Date.parse(r.expires_at) > now.getTime());
  if (!row) return null;
  const summary = (row.action as { summary?: unknown } | null)?.summary;
  return { summary: typeof summary === "string" ? summary : "" };
}

/**
 * Home's first day for one business. `locale` is the reader's language; left
 * out, it is this request's.
 */
export async function loadFirstDay(
  accountId: string,
  profileId: string,
  now: Date = new Date(),
  locale?: AppLocale,
): Promise<FirstDay> {
  const [profile] = await db
    .select({ currency: accounts.reporting_currency })
    .from(businessProfiles)
    .innerJoin(accounts, eq(accounts.id, businessProfiles.account_id))
    .where(and(eq(businessProfiles.id, profileId), eq(businessProfiles.account_id, accountId)));
  if (!profile) throw new Error("no such business");
  // One after the other: both read the current snapshot, taken once.
  const plan = await planInputs(profileId, now);
  const view = await readSnapshot((await ensureSnapshot(profileId)).id);
  const [found, decision, running, named, held, reader, costsNothing] = await Promise.all([
    report(profileId),
    firstDecision(profileId, now),
    currentPlan(profileId, now),
    connectReminders(accountId, profileId),
    db
      .select({ id: connections.id })
      .from(connections)
      .where(
        and(
          eq(connections.account_id, accountId),
          ne(connections.status, "disconnected"),
          ne(connections.purpose, "execute"),
          inArray(connections.provider, MEASURING),
        ),
      )
      .limit(1),
    locale ?? requestLocale(),
    confirmedKeys(profileId, "product_costs_nothing"),
  ]);
  return firstDay({
    locale: reader,
    currency: profile.currency,
    view,
    plan,
    plan_status:
      running === null || running.over || running.status === "ended"
        ? null
        : running.status === "draft"
          ? "draft"
          : running.status === "approved"
            ? "approved"
            : null,
    report: found,
    decision,
    named,
    measuring: held.length > 0,
    costs_nothing: costsNothing,
  });
}
