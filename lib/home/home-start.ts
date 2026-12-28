// Whether Home opens on the first day's content, and which of its own parts
// already have something to draw. Read on the server before Home's first
// response, so no part of the page is drawn one way and then another.
//
// The rule is the figures' own: the cash forecast needs eight full weeks of
// measured sales (lib/cash/model.ts) and the sales chart fourteen days
// (lib/charts/model.ts). Under the first the money picture could only refuse,
// so the first day's lead stands there; under the second there is no chart.

import { and, count, countDistinct, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { db } from "../../db";
import { connections, diagnosisReports, metricObservations, proposals } from "../../db/schema";
import { CASH } from "../cash/model";
import { HISTORY_DAYS, MIN_DRAWN_DAYS } from "../charts/model";
import { isGrade } from "../core/grade";
import { logSafeError } from "../core/log-safe";
import { headlineMoneyAllowed } from "../diagnosis/diagnosis-grade";
import type { FigureKey } from "../graphs/kinds";
import { loadFigures } from "../graphs/load";
import { addDays } from "../graphs/maths";
import type { AnyReady } from "../graphs/model";
import type { FirstDay } from "./first-day";
import { loadFirstDay } from "./first-day-load";

/** The figures the owner's answers alone can draw, the most telling first. */
export const FIRST_DAY_FIGURES = ["flow", "map", "moves"] as const satisfies readonly FigureKey[];

/** What the server hands Home on a business's first days. */
export interface HomeStart {
  day: FirstDay;
  /** The first of the figures the owner's answers alone can draw; null when none is ready. */
  figure: AnyReady | null;
  /** The finding's range may stand as the large figure (moneyMayLead). */
  money_leads: boolean;
  /** The sales chart has the days it needs. */
  sales: boolean;
  /** Google Analytics is connected, so the visitors' line has something to read. */
  visitors: boolean;
  /** A decision waits for the owner now. */
  waits: boolean;
}

/**
 * Pure: the report's own gate (v1 build spec §6.2, headlineMoneyAllowed) for
 * the grade its diagnosis was given. No grade recorded reads as D, as the
 * report reads it.
 */
export function moneyMayLead(grade: string | null | undefined): boolean {
  return headlineMoneyAllowed(isGrade(grade) ? grade : "D");
}

/** Pure: which of Home's parts the measured days can fill. */
export function partsOf(measuredDays: number): { first: boolean; sales: boolean } {
  return {
    first: measuredDays < CASH.min_weeks * 7,
    sales: measuredDays >= MIN_DRAWN_DAYS,
  };
}

/** The most days of sales any one connection has measured, one series at a time as the charts read them. */
async function measuredSalesDays(accountId: string, today: string): Promise<number> {
  const rows = await db
    .select({ n: countDistinct(metricObservations.period_date) })
    .from(metricObservations)
    .innerJoin(connections, eq(connections.id, metricObservations.connection_id))
    .where(
      and(
        eq(connections.account_id, accountId),
        inArray(metricObservations.metric_key, ["revenue.daily", "booking_revenue.daily"]),
        // A row sliced by product or channel is not the business's day.
        sql`${metricObservations.dimensions} - 'currency' = '{}'::jsonb`,
        gte(metricObservations.period_date, addDays(today, -HISTORY_DAYS)),
      ),
    )
    .groupBy(metricObservations.connection_id, metricObservations.metric_key);
  return Math.max(0, ...rows.map((r) => Number(r.n)));
}

/**
 * The first day's content for a business that is set up but has too little
 * measured to fill Home; null for every other one, which costs one count.
 * A read that fails leaves Home as it is without it.
 */
export async function loadHomeStart(
  accountId: string,
  profileId: string,
  now: Date = new Date(),
): Promise<HomeStart | null> {
  try {
    const today = now.toISOString().slice(0, 10);
    const parts = partsOf(await measuredSalesDays(accountId, today));
    if (!parts.first) return null;
    const [day, figures, waiting, analytics, graded] = await Promise.all([
      loadFirstDay(accountId, profileId, now),
      loadFigures(FIRST_DAY_FIGURES, {
        account_id: accountId,
        profile_id: profileId,
        now,
        today,
      }),
      db
        .select({ n: count() })
        .from(proposals)
        .where(and(eq(proposals.profile_id, profileId), eq(proposals.status, "pending"))),
      db
        .select({ id: connections.id })
        .from(connections)
        .where(
          and(
            eq(connections.account_id, accountId),
            eq(connections.provider, "ga4"),
            eq(connections.status, "connected"),
          ),
        )
        .limit(1),
      db
        .select({ grade: diagnosisReports.diagnosis_grade })
        .from(diagnosisReports)
        .where(eq(diagnosisReports.profile_id, profileId))
        .orderBy(desc(diagnosisReports.generated_at))
        .limit(1),
    ]);
    return {
      day,
      figure: figures.find((f): f is AnyReady => f.status === "ready") ?? null,
      money_leads: moneyMayLead(graded[0]?.grade),
      sales: parts.sales,
      visitors: analytics.length > 0,
      waits: Number(waiting[0]?.n ?? 0) > 0,
    };
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "home_first_day_failed",
        account_id: accountId,
        ...logSafeError(error),
      }),
    );
    return null;
  }
}
