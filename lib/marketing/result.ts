// Reading a plan's one test on its day (TASKS-MARKETING M-6). The lines were
// set before it started (types.ts PlanTest) and the plan's row can't be
// rewritten, so this only compares: at the pass line or over it, keep; under
// the stop line, stop; between them, change one thing and test again, unless
// the plan said before it started that this was the second try: then stop. The
// orders are measured where a connection counted every day of the test, and
// the owner's own number where none did. Never an estimate. Pure.

import { shiftDay } from "../anomaly/baseline";
import type { MarketingPlanBody, PlanTest, TestResult, TestVerdict } from "./types";

/** Pure: what a number of orders means by the lines set before the test. */
export function verdictOf(
  test: Pick<PlanTest, "pass_at_least" | "stop_below" | "again">,
  orders: number,
): Exclude<TestVerdict, "not_run"> {
  if (orders >= test.pass_at_least) return "keep";
  return orders < test.stop_below || test.again === true ? "stop" : "change";
}

/** Pure: the days a test is counted over: its first, to the day before it is read. */
export function testDays(body: Pick<MarketingPlanBody, "from" | "test">): string[] {
  const readOn = body.test?.value.read_on;
  const days: string[] = [];
  for (let d = body.from; readOn !== undefined && d < readOn; d = shiftDay(d, 1)) days.push(d);
  return days;
}

/** Pure: whether the test's day has come and nobody has read it. */
export const testDue = (
  body: Pick<MarketingPlanBody, "test">,
  result: TestResult | null,
  today: string,
): boolean => body.test !== null && result === null && today >= body.test.value.read_on;

/** One day's figure; a day no connection read is not in the map. */
export type Days = ReadonlyMap<string, number>;

export interface TestFigures {
  /** The business's orders a day. */
  orders: Days | null;
  /** Orders the ad platforms count, and what was spent, a day. */
  ad_orders: Days | null;
  ad_spend: Days | null;
  /** Ads were already running before this test, so the platforms' counts aren't this ad's alone. */
  ads_before: boolean;
}

const sumOver = (days: readonly string[], of: Days): number =>
  days.reduce((n, d) => n + (of.get(d) ?? 0), 0);
const everyDay = (days: readonly string[], of: Days | null): of is Days =>
  of !== null && days.length > 0 && days.every((d) => of.has(d));

/** Pure: the result the measurements give, or null when they can't say and the owner is asked. */
export function measuredResult(
  body: Pick<MarketingPlanBody, "from" | "test">,
  f: TestFigures,
): TestResult | null {
  const test = body.test?.value;
  if (!test || test.measure !== "orders") return null;
  const days = testDays(body);
  if (test.what === "main_channel") {
    if (!everyDay(days, f.orders)) return null;
    const orders = Math.round(sumOver(days, f.orders));
    return { orders, verdict: verdictOf(test, orders), source: "measured" };
  }
  if (f.ads_before || !everyDay(days, f.ad_spend)) return null;
  if (sumOver(days, f.ad_spend) <= 0) {
    return { orders: null, verdict: "not_run", source: "measured" };
  }
  if (f.ad_orders === null) return null;
  const orders = Math.round(sumOver(days, f.ad_orders));
  return { orders, verdict: verdictOf(test, orders), source: "measured" };
}
