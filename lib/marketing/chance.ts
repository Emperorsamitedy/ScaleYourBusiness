// What chance alone does to a count of orders (specs/evidence-marketing-v1.md,
// Change 2). A shop that usually gets 37 orders in four weeks gets 32 in one
// and 41 in the next with nothing changed, so a line set at the usual number
// says "stop" about half the time for no reason. These lines sit where chance
// alone seldom gets: at most one time in ten on either side. Between them the
// test says nothing yet.
//
// Orders are taken as Poisson around the usual number: exact sums, no
// approximation. Real orders swing at least this much (seasons, a busy week),
// so the lines are the narrowest that are honest, not a promise. Pure.

import type { PlanTest, TestResult } from "./types";

/** An assumption, shown to the owner as ours: how often chance alone may cross a line. */
export const CHANCE_AT_MOST = 0.1;

export interface CallLines {
  /** This many or more is enough to call it: chance alone gets here at most one time in ten. */
  pass: number;
  /** This many or fewer is clearly worse; null when even none at all could be chance. */
  fall: number | null;
}

/** Pure: the chance of `n` or fewer when `usual` is usual. */
export function atMost(usual: number, n: number): number {
  if (n < 0) return 0;
  if (!(usual > 0)) return 1;
  // Each term from the one before it, in logarithms: e^-usual alone is 0 past about 745.
  let log = -usual;
  let sum = Math.exp(log);
  for (let k = 1; k <= n; k++) {
    log += Math.log(usual / k);
    sum += Math.exp(log);
  }
  return Math.min(1, sum);
}

/** Pure: the two lines around a usual number of orders in the days a test runs. */
export function callLines(usual: number): CallLines {
  if (!(usual > 0) || !Number.isFinite(usual)) return { pass: 1, fall: null };
  let log = -usual;
  let sum = Math.exp(log); // the chance of k or fewer
  let fall: number | null = null;
  let k = 0;
  while (1 - sum > CHANCE_AT_MOST) {
    if (sum <= CHANCE_AT_MOST) fall = k;
    k += 1;
    log += Math.log(usual / k);
    sum += Math.exp(log);
  }
  return { pass: k + 1, fall };
}

/** Pure: under this many is clearly worse; 0 when no number is few enough to say so. */
export const stopBelow = (usual: number): number => (callLines(usual).fall ?? -1) + 1;

/** Pure: a test that stopped for being too close to call a second time, not for falling clearly short. */
export function closeTwice(
  test: Pick<PlanTest, "stop_below" | "again">,
  result: Pick<TestResult, "orders" | "verdict">,
): boolean {
  return (
    test.again === true &&
    result.verdict === "stop" &&
    result.orders !== null &&
    result.orders >= test.stop_below
  );
}
