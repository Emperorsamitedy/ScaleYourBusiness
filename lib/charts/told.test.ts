// The charts that say what they mean (specs/chart-screens-v1.md): what each
// one's sentence rests on, state by state.

import { describe, expect, it } from "vitest";
import { shiftDay } from "../anomaly/baseline";
import type { AdMargin } from "../ads/margin";
import { campaignWindows } from "./opportunity";
import { adsNext, adsTitle } from "./ads-title";
import { adRow, buildAdsChart } from "./small";
import { usualModel } from "./usual";
import { lastFullWeek, weekChange } from "./week-change";

/** `n` days ending on `to`, oldest first, by the day's place from the end (0 is the last). */
const run = (to: string, n: number, at: (fromEnd: number) => number) =>
  Array.from({ length: n }, (_, i) => ({
    date: shiftDay(to, i - n + 1),
    value: at(n - 1 - i),
  }));
/** A steady shop: 10,000 a day, a little up and down. */
const steady = (i: number) => 10_000 + (i % 2 === 0 ? 300 : -300);

describe("sales against a usual day", () => {
  it("an ordinary fortnight is usual, with a band around every day and nothing marked", () => {
    const m = usualModel(run("2027-01-17", 60, steady), 14)!;
    expect(m.state).toEqual({ kind: "usual" });
    expect(m.points).toHaveLength(14);
    expect(m.points.every((p) => p.low !== null && p.low < p.value && p.high! > p.value)).toBe(
      true,
    );
    expect(m.points.some((p) => p.off !== null)).toBe(false);
    expect(m.week.days).toBe(7);
  });

  it("one low day is ordinary; two in a row are under usual, with what they missed", () => {
    const one = usualModel(
      run("2027-01-17", 60, (i) => (i === 0 ? 4_000 : steady(i))),
      14,
    )!;
    expect(one.state.kind).toBe("usual");
    const two = usualModel(
      run("2027-01-17", 60, (i) => (i < 2 ? 4_000 : steady(i))),
      14,
    )!;
    expect(two.state).toMatchObject({
      kind: "under",
      days: 2,
      from: "2027-01-16",
      to: "2027-01-17",
    });
    if (two.state.kind === "under") {
      expect(two.state.amount).toBeGreaterThan(11_000);
      expect(two.state.amount).toBeLessThan(13_000);
    }
    expect(two.points.filter((p) => p.off === "under")).toHaveLength(2);
  });

  it("two quiet days this week that ended are back to usual; long ago, just usual", () => {
    const back = usualModel(
      run("2027-01-17", 60, (i) => (i === 3 || i === 4 ? 4_000 : steady(i))),
      14,
    )!;
    expect(back.state).toMatchObject({ kind: "back", days: 2, to: "2027-01-14" });
    const old = usualModel(
      run("2027-01-17", 60, (i) => (i === 10 || i === 11 ? 4_000 : steady(i))),
      14,
    )!;
    expect(old.state.kind).toBe("usual");
  });

  it("over usual is said as over", () => {
    const m = usualModel(
      run("2027-01-17", 60, (i) => (i < 3 ? 20_000 : steady(i))),
      14,
    )!;
    expect(m.state).toMatchObject({ kind: "over", days: 3 });
  });

  it("with too few days it is learning, says when, and draws no band", () => {
    const m = usualModel(run("2027-01-17", 9, steady), 14)!;
    expect(m.state).toEqual({ kind: "learning", ready_on: "2027-01-23" });
    expect(m.points.every((p) => p.low === null && p.off === null)).toBe(true);
    // On that day the fourteen days before it are there.
    const then = usualModel(run("2027-01-23", 15, steady), 14)!;
    expect(then.state.kind).toBe("usual");
    expect(usualModel([], 14)).toBeNull();
  });
});

describe("what changed since last week", () => {
  const today = "2027-01-18"; // a Monday
  const flat = (perDay: number, weeks = 2, lastWeek = perDay) =>
    new Map(
      run("2027-01-17", weeks * 7, (i) => (i < 7 ? lastWeek : perDay)).map((d) => [
        d.date,
        d.value,
      ]),
    );

  it("reads full weeks, Monday to Sunday, on any day", () => {
    expect(lastFullWeek("2027-01-18")).toBe("2027-01-11");
    expect(lastFullWeek("2027-01-17")).toBe("2027-01-04");
    expect(lastFullWeek("2027-01-20")).toBe("2027-01-11");
  });

  it("splits the change into parts that add up to it exactly", () => {
    const w = weekChange({
      today,
      currency: "EUR",
      sales: flat(27_543, 2, 31_257),
      orders: flat(7, 2, 8),
      visits: flat(143, 2, 186),
    })!;
    expect(w.before).toBe(27_543 * 7);
    expect(w.now).toBe(31_257 * 7);
    expect(w.parts.map((p) => p.key)).toEqual(["visits", "share", "size"]);
    expect(w.parts.reduce((n, p) => n + p.amount, 0)).toBe(w.now - w.before);
    expect(w.verdict).toBe("up");
    expect(w.because).toBe("visits");
    expect(w.against).toBe("share");
  });

  it("without visits it has two parts; with a day missing it says nothing", () => {
    const two = weekChange({
      today,
      currency: "EUR",
      sales: flat(20_000, 2, 10_000),
      orders: flat(10, 2, 5),
      visits: null,
    })!;
    expect(two.parts.map((p) => [p.key, p.amount])).toEqual([
      ["orders", -70_000],
      ["size", 0],
    ]);
    expect(two.verdict).toBe("down");
    const gap = flat(20_000);
    gap.delete("2027-01-13");
    expect(
      weekChange({ today, currency: "EUR", sales: gap, orders: null, visits: null }),
    ).toBeNull();
  });

  it("a week like the others is ordinary, from eight weeks", () => {
    const like = (weeks: number) =>
      new Map(
        run("2027-01-17", weeks * 7, (i) => 10_000 + (Math.floor(i / 7) % 4) * 100).map((d) => [
          d.date,
          d.value,
        ]),
      );
    expect(
      weekChange({ today, currency: "EUR", sales: like(8), orders: null, visits: null })!.usual,
    ).toBeNull();
    const w = weekChange({
      today,
      currency: "EUR",
      sales: new Map(
        run("2027-01-17", 14 * 7, (i) =>
          i < 14 ? 10_150 : 10_000 + (Math.floor(i / 7) % 4) * 100,
        ).map((d) => [d.date, d.value]),
      ),
      orders: null,
      visits: null,
    })!;
    expect(w.usual!.weeks).toBe(13);
    expect(w.verdict).toBe("usual");
  });
});

describe("ads against break-even", () => {
  const W = { from: "2027-01-04", to: "2027-01-17" };
  const M: AdMargin = {
    low_bp: 4660,
    high_bp: 4660,
    offer: null,
    sale_costs_bp: 1840,
    stated_bp: null,
    computed_bp: 6500,
  };
  const ad = (ref: string, spend: number, value: number, margin: AdMargin | null = M, days = 14) =>
    campaignWindows(
      [
        {
          campaign_ref: ref,
          campaign_name: ref,
          currency: "EUR",
          margin,
          days: run(W.to, days, () => 0).map((d, i) => ({
            date: d.date,
            spend_minor: i === 0 ? spend : 0,
            value_minor: i === 0 ? value : 0,
          })),
        },
      ],
      W,
    )[0]!;

  it("an ad that brings back more than it cost can still lose money", () => {
    const row = adRow(ad("a", 10_000, 15_000));
    expect(row.earned_minor).toBe(-3_010);
    expect(row.losing).toBe(true);
    expect(row.call).toBe("pause");
    expect(row.even).toBeCloseTo(2.146, 3);
  });

  it("says one word an ad, by the proposals' own lines", () => {
    expect(adRow(ad("more", 30_000, 102_000)).call).toBe("more");
    expect(adRow(ad("leave", 24_000, 54_000)).call).toBe("leave");
    expect(adRow(ad("early", 30_000, 102_000, M, 13)).call).toBe("early");
    expect(adRow(ad("unknown", 30_000, 102_000, null)).call).toBe("unknown");
    // Under a return of one it loses at any margin.
    expect(adRow(ad("sure", 30_000, 20_000, null)).call).toBe("pause");
  });

  it("adds the ads up to the cent, and only when every one is known", () => {
    const rows = [ad("a", 30_000, 102_000), ad("b", 24_000, 54_000), ad("c", 18_000, 23_000)];
    const chart = buildAdsChart(rows, W, undefined, M)!;
    expect(chart.losing).toBe(1);
    expect(chart.total).toEqual({
      currency: "EUR",
      earned_minor: chart.campaigns.reduce((n, c) => n + c.earned_minor!, 0),
    });
    expect(chart.summary).toContain("Losing means a return below 2.15");
    expect(
      buildAdsChart([...rows, ad("d", 1_000, 5_000, null)], W, undefined, M)!.total,
    ).toBeNull();
  });

  it("with a margin under zero no return pays, and the summary says so", () => {
    const none = { ...M, low_bp: -340, high_bp: -340, computed_bp: 1500 };
    const chart = buildAdsChart([ad("a", 10_000, 50_000, none)], W, undefined, none)!;
    // 50,000 × −3.4% − 10,000 = −11,700.
    expect(chart.total?.earned_minor).toBe(-11_700);
    expect(chart.summary).toContain("At your margin no return pays for an ad.");
  });

  it("two margins that disagree about an ad give it no figure", () => {
    const two = { ...M, low_bp: 4000, high_bp: 6000 };
    const row = adRow(ad("between", 10_000, 20_000, two));
    expect(row.earned_minor).toBeNull();
    expect(row.call).toBe("leave");
  });
});

describe("an ad whose sales have a cost that isn't counted", () => {
  const margin: AdMargin = { low_bp: 5_000, high_bp: 5_000, uncounted: "Gift box" } as AdMargin;
  const row = (value_minor: number, m: AdMargin) =>
    adRow({
      ...{ campaign_ref: "1", campaign_name: "Mugs", currency: "EUR", measured_days: 14 },
      ...{ spend_minor: 10_000, value_minor, roas: value_minor / 10_000, losing: false },
      margin: m,
    } as Parameters<typeof adRow>[0]);
  it("states no profit and asks for the cost, and still states a loss", () => {
    expect(row(90_000, margin)).toMatchObject({ call: "uncounted", earned_minor: null });
    expect(row(10_000, margin)).toMatchObject({ call: "pause", earned_minor: -5_000 });
  });
  it("with every cost counted, states the profit", () => {
    const known = { low_bp: 5_000, high_bp: 5_000 } as AdMargin;
    expect(row(90_000, known)).toMatchObject({ earned_minor: 35_000 });
  });
  it("draws no line it pays for itself at, except past one that loses anyway", () => {
    expect(row(25_000, margin).even).toBeNull();
    expect(row(10_000, margin).even).toBe(2);
    expect(row(25_000, { low_bp: 5_000, high_bp: 5_000 } as AdMargin).even).toBe(2);
  });
  it("never says none loses while a cost is missing, and asks for that cost", () => {
    const chart = (values: number[], m: AdMargin | null) => {
      const campaigns = values.map((v) => row(v, m ?? margin));
      const losing = campaigns.filter((c) => c.call === "pause").length;
      return { campaigns, losing, margin: m, total: null };
    };
    expect(adsTitle(chart([25_000], margin))).toBe("uncounted");
    expect(adsNext(chart([25_000], margin))).toEqual({
      ...{ href: "/intake?ask=5.2", label: "answerCost" },
    });
    expect(adsTitle(chart([25_000, 10_000], margin))).toBe("losing");
    const known = { low_bp: 5_000, high_bp: 5_000 } as AdMargin;
    expect(adsTitle(chart([20_000], known))).toBe("even");
    expect(adsNext(chart([20_000], known)).label).toBe("next");
    expect(adsTitle(chart([25_000], null))).toBe("unknown");
    expect(adsNext(chart([25_000], null)).label).toBe("answer");
    const total = { earned_minor: 500, currency: "EUR" };
    expect(adsTitle({ ...chart([90_000], known), total })).toBe("earned");
  });
});
