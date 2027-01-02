// What the ads chart says at its head, and where it sends the owner next. Pure,
// and types only, so the screen carries nothing more for it.

import type { AdsChartModel } from "./small";

/** The sentence in charts.told.ads. */
export type AdsTitle = "earned" | "lost" | "losing" | "unknown" | "uncounted" | "even";

/** Pure: an ad here can't be judged until a cost of each sale is known. */
const waitsOnCost = (m: Pick<AdsChartModel, "campaigns">): boolean =>
  m.campaigns.some((c) => c.call === "uncounted");

/** Pure: "none of them loses" is only said when every cost of a sale is counted. */
export function adsTitle(
  m: Pick<AdsChartModel, "campaigns" | "losing" | "margin" | "total">,
): AdsTitle {
  if (m.total !== null && m.total.earned_minor !== 0) {
    return m.total.earned_minor > 0 ? "earned" : "lost";
  }
  if (m.losing > 0) return "losing";
  if (m.margin === null) return "unknown";
  return waitsOnCost(m) ? "uncounted" : "even";
}

/** Pure: the question that is missing an answer, else trying a change on paper. */
export function adsNext(m: Pick<AdsChartModel, "campaigns" | "margin">): {
  href: string;
  label: "answer" | "answerCost" | "next";
} {
  if (m.margin === null) return { href: "/intake?ask=5.3a", label: "answer" };
  return waitsOnCost(m)
    ? { href: "/intake?ask=5.2", label: "answerCost" }
    : { href: "/simulate", label: "next" };
}
