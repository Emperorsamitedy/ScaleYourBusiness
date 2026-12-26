// A goal's weekly check in words, from its stored figures. Apart from
// lib/care/progress (which reads the database) so the weekly summary's pure
// composer can say a logged check again in its reader's language.

import type { Words } from "../i18n/request-words";
import { countText, dayText, goalEnglish, levelText, metricWords, shareText } from "./goal-words";

export type ProgressVerdict =
  "achieved" | "on_track" | "lagging" | "off_track" | "too_early" | "unmeasured";

/** Which case the arithmetic states, with the figures it states — stored with the check. */
export type ProgressExplain =
  | { kind: "not_in_care" }
  | { kind: "under_care"; since: string; from: string; weeks: number }
  | { kind: "watching"; until: string }
  | { kind: "goal_new"; set_on: string; days: number; ends: string }
  | { kind: "no_baseline"; metric: string; set_on: string }
  | { kind: "few_days"; measured: number; window: number; min: number }
  | { kind: "no_current"; metric: string; window: number }
  | {
      kind: "path";
      /** reached: at the target; away: moving away from it; plain: anything else. */
      lead: "reached" | "away" | "plain";
      metric: string;
      currency: string | null;
      actual: number;
      days_measured: number;
      expected: number;
      today: string;
      baseline: number;
      baseline_to: string;
      target: number;
      deadline: string;
      ratio: number;
      shortfall: number;
    };

/** Days in one unit of a goal's level: "per 30 days". */
const UNIT_DAYS = 30;

/** Pure: the arithmetic in words, from what the check found. English by default. */
export function progressArithmetic(e: ProgressExplain, w: Words = goalEnglish()): string {
  const { tr } = w;
  switch (e.kind) {
    case "not_in_care":
      return tr("check.notInCare");
    case "under_care":
      return tr("check.underCare", {
        since: dayText(e.since, w),
        from: dayText(e.from, w),
        count: e.weeks,
        n: countText(e.weeks, w),
      });
    case "watching":
      return tr("check.watching", { day: dayText(e.until, w) });
    case "goal_new":
      return tr("check.goalNew", {
        day: dayText(e.set_on, w),
        days: countText(e.days, w),
        ends: dayText(e.ends, w),
      });
    case "no_baseline":
      return tr("check.noBaseline", {
        metric: metricWords(e.metric, w),
        day: dayText(e.set_on, w),
      });
    case "few_days":
      return tr("check.fewDays", {
        count: e.measured,
        n: countText(e.measured, w),
        window: countText(e.window, w),
        min: countText(e.min, w),
      });
    case "no_current":
      return tr("check.noCurrent", {
        metric: metricWords(e.metric, w),
        days: countText(e.window, w),
      });
    case "path": {
      const amount = (perThirtyDays: number) =>
        tr("check.amount", {
          value: levelText(perThirtyDays, e.currency, w),
          metric: metricWords(e.metric, w),
          days: countText(UNIT_DAYS, w),
        });
      const path = tr("check.path", {
        actual: amount(e.actual),
        days: countText(e.days_measured, w),
        expected: amount(e.expected),
        today: dayText(e.today, w),
        baseline: amount(e.baseline),
        baselineDay: dayText(e.baseline_to, w),
        target: amount(e.target),
        deadline: dayText(e.deadline, w),
      });
      if (e.lead === "reached") return tr("check.reached", { path });
      const detail = tr("check.progress", {
        path,
        ratio: shareText(e.ratio, w),
        shortfall: shareText(Math.max(0, e.shortfall), w),
      });
      return e.lead === "away" ? tr("check.away", { detail }) : detail;
    }
  }
}

/** Pure: a weekly check's detail line, "On track: …." — what the watch log stores, in `w`'s words. */
export function checkDetail(
  verdict: ProgressVerdict,
  e: ProgressExplain,
  w: Words = goalEnglish(),
): string {
  return w.tr("check.detail", {
    verdict: w.tr(`check.verdict.${verdict}`),
    arithmetic: progressArithmetic(e, w),
  });
}
