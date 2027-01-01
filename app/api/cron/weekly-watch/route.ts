// GET /api/cron/weekly-watch — the P1-46 weekly job's trigger.
//
// Vercel cron calls this with `Authorization: Bearer ${CRON_SECRET}`
// when CRON_SECRET is set in the environment; nothing else may run it.
// No job queue until Phase 2 (CLAUDE.md), and a weekly snapshot+diff
// completes in seconds — a cron-hit route is the whole requirement.

import { bearerMatches } from "../../../../lib/core/secret-compare";
import { logSafeError } from "../../../../lib/core/log-safe";
import { type NextRequest, NextResponse } from "next/server";
import { runProgressChecks } from "../../../../lib/care/progress";
import { runAdProposals } from "../../../../lib/ads/proposals";
import { runAdSuggestions } from "../../../../lib/ads/suggest-ad";
import { runForecastGrading } from "../../../../lib/forecasts/run";
import { runHoursTrials } from "../../../../lib/hours/trials";
import { runStockProposals } from "../../../../lib/stock/propose";
import { runSeasonPushes } from "../../../../lib/content/season-push";
import { runSeasonWarnings } from "../../../../lib/seasons/warnings";
import { runStockWarnings } from "../../../../lib/stock/warnings";
import { runWeeklySummaries } from "../../../../lib/summary/run";
import { raiseDueWarningAlerts } from "../../../../lib/warnings/sweep";
import { runDailyLookUps } from "../../../../lib/intake/look-up/daily";
import { runDailyNearest } from "../../../../lib/intake/nearest-daily";
import { runWeeklyWatch } from "../../../../lib/watch/job";
import { pruneExpiredReviews } from "../../../../lib/reviews/store";
import { pruneExpiredCarts } from "../../../../lib/carts/store";
import { runMonthlyRediagnosis } from "../../../../lib/diagnosis/monthly";
import { runGuaranteeQuarter } from "../../../../lib/billing/guarantee-run";
import { paymentsConfigured } from "../../../../lib/billing/stripe";
import { runDormantCheck } from "../../../../lib/billing/subscribe";

/**
 * Review 2026-10-30: one step that throws is logged and reported as null,
 * and the steps after it (the owner's weekly summary above all) still run.
 * Each step logs its own per-business failures with the account id; what
 * reaches here is a step failing as a whole, which has no one account.
 */
async function isolated<T>(step: string, run: () => Promise<T>): Promise<T | null> {
  try {
    return await run();
  } catch (error) {
    console.error(
      JSON.stringify({ event: "weekly_watch_step_failed", step, ...logSafeError(error) }),
    );
    return null;
  }
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  const secret = process.env.CRON_SECRET;
  if (!bearerMatches(request.headers.get("authorization"), secret)) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }
  try {
    const result = await runWeeklyWatch();
    // P3-44: goal progress rides the same weekly beat.
    const progress = await runProgressChecks();
    // P3-41: this month's trading-hours signals become trial proposals.
    const trials = await runHoursTrials();
    // P3-22a: measured campaigns become pause / raise / resume proposals — never executed here.
    const ads = await runAdProposals();
    // P3-54b: where paid reach measurably pays, the newest ready post proposed as a paused ad.
    const ad_suggestions = await isolated("ad_suggestions", () => runAdSuggestions());
    // P5-02: items whose cover falls below their delivery time, into the watch log.
    const stock_warnings = await runStockWarnings();
    // Feature 34: slow stock becomes ways to clear it, and P5-03 low stock a
    // reorder note — proposals only, never executed here, never an order.
    const stock = await runStockProposals();
    // I-46a: a busy stretch two to three weeks out becomes one content-calendar
    // proposal — never drafted or published here.
    const season_push = await isolated("season_push", () => runSeasonPushes());
    // W-6: a busy or quiet stretch of last year two to three weeks out, into the
    // watch log; the sweep below decides whether it is news.
    const season_warnings = await isolated("season_warnings", () => runSeasonWarnings());
    // Idea 54: SYB's own forecasts whose window has closed, graded from
    // measured rows — before the summary, so the week's grades are in it.
    const forecasts = await isolated("forecast_grading", () => runForecastGrading());
    // Idea 45: reviews (and the reviewer names on them) don't outlive their year,
    // even for a business that gets no new review and never opens /reviews.
    const reviews_expired = await isolated("reviews_prune", () => pruneExpiredReviews(new Date()));
    // Idea 47 (review 2026-10-30): nor carts their 90 days, for a store whose syncs stopped.
    const carts_expired = await isolated("carts_prune", () => pruneExpiredCarts(new Date()));
    // P7-53: a business whose report is a month old is re-diagnosed, as a diff
    // against it — at no cost when nothing changed since.
    const rediagnosis = await isolated("rediagnosis", () => runMonthlyRediagnosis(new Date()));
    // P7-74: the quarterly guarantee, once per quarter, credited unasked (§8.4).
    const guarantee = await isolated("guarantee", () => runGuaranteeQuarter(new Date()));
    // §8.5: a business whose connectors have gone silent stops being billed.
    const dormant = paymentsConfigured()
      ? await isolated("dormant", () => runDormantCheck(new Date()))
      : null;
    // Idea 42: last, so it reports everything above — the owner's week, by email, once.
    const summaries = await runWeeklySummaries();
    // Warnings sent at once (2026-11-20): a cash or stock warning this beat
    // logged as new is told now, by phone and by email. After the summaries,
    // so a warning the summary has just carried gets no second email.
    const warning_alerts = await isolated("warning_alerts", () => raiseDueWarningAlerts());
    // TASKS-TEDI 101: Monday's turn at the questions handed to Lex, last, so nothing waits for it.
    const look_ups = await isolated("look_ups", () => runDailyLookUps());
    // TASKS-TEDI 188: and at the answers in own words from before their nearest was kept.
    const own_words = await isolated("own_words", () => runDailyNearest());
    console.log(
      JSON.stringify({
        event: "weekly_watch",
        ...result,
        progress,
        trials,
        ads,
        ad_suggestions,
        stock_warnings,
        stock,
        season_push,
        season_warnings,
        forecasts,
        reviews_expired,
        carts_expired,
        look_ups,
        own_words,
        rediagnosis,
        guarantee,
        dormant,
        summaries,
        warning_alerts,
      }),
    );
    return NextResponse.json({
      ...result,
      progress,
      trials,
      ads,
      ad_suggestions,
      stock_warnings,
      stock,
      season_push,
      season_warnings,
      forecasts,
      reviews_expired,
      carts_expired,
      rediagnosis,
      guarantee,
      dormant,
      summaries,
      warning_alerts,
    });
  } catch (error) {
    console.error(JSON.stringify({ event: "weekly_watch_failed", ...logSafeError(error) }));
    return NextResponse.json({ error: "job failed" }, { status: 500 });
  }
}
