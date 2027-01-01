// Feature 36 - the simulator screen's words and geometry. A gap reads as a
// worded flag, never a number; the picker holds the side by side to four;
// the first picks are priced options of different kinds; the headline
// counts real options; the whiskers share one axis that includes zero.

import { describe, expect, it } from "vitest";
import type { AdsChartModel } from "../../lib/charts/small";
import { bare, full } from "../../lib/simulate/fixtures";
import { firstPlan } from "../../lib/simulate/first";
import type { Cell, SimOption } from "../../lib/simulate/model";
import { SIM, compareOptions, simulateOption } from "../../lib/simulate/model";
import {
  adsDays,
  allOptions,
  basisWords,
  cellView,
  headline,
  plainProfit,
  planGaps,
  shareSteps,
  sharedBasis,
  togglePick,
  whiskerChart,
} from "./view";
import { catalogOf } from "../../lib/simulate/model";
import bank from "../../specs/question-bank-v1.json";

const EMAIL: SimOption = { kind: "email", segment: "lapsed" };
const RAISE: SimOption = { kind: "ads", change: "raise", campaign_ref: "120000001", share: 0.2 };
const CONTENT: SimOption = { kind: "content" };

describe("a cell in words", () => {
  it("a range prints low – high with the basis of what it rests on", () => {
    const r = simulateOption(EMAIL, full());
    expect(cellView(r.measures.revenue, "money", "EUR")).toMatchObject({
      figure: "€400 to €1,020",
      basis: "Measured",
      flag: null,
    });
    // A cost the option sets is one figure, not a forecast.
    expect(cellView(r.measures.cost, "money", "EUR")).toMatchObject({
      figure: "€0",
      basis: "Set by the option",
    });
  });

  it("a missing input reads MISSING with what fills it - never a number", () => {
    const r = simulateOption(EMAIL, bare());
    const v = cellView(r.measures.revenue, "money", "EUR");
    expect(v.figure).toBe("-");
    expect(v.flag).toBe("MISSING");
    expect(v.detail).toMatch(/^needs /);
    expect(v.figure).not.toMatch(/\d/);
    expect(cellView(simulateOption(RAISE, full()).measures.orders, "count", "EUR").flag).toBe(
      "NOT READ",
    );
  });
});

describe("what the figures rest on, said once", () => {
  const cell = (basis: string, flag: "MISSING" | null = null) => ({
    figure: "€1",
    basis,
    flag,
    detail: "",
  });

  it("names every basis in plain words, never a code", () => {
    expect(basisWords(["OBSERVED", "STATED", "ASSUMED"])).toBe("Measured · from you · assumed");
    expect(basisWords([])).toBe("");
  });

  it("is said for the list only when every figure rests on the same", () => {
    expect(sharedBasis([cell("Measured"), cell("Measured")])).toBe("Measured");
    // A gap has no basis of its own and hides nobody else's.
    expect(sharedBasis([cell("Measured"), cell("Measured"), cell("", "MISSING")])).toBe("Measured");
    expect(sharedBasis([cell("Measured"), cell("Assumed")])).toBeNull();
    expect(sharedBasis([cell(""), cell("")])).toBeNull();
    expect(sharedBasis([cell("Measured")])).toBeNull();
  });
});

describe("what a plan still needs from the owner (TASKS-TEDI 70)", () => {
  it("names each missing fact with where it is given", () => {
    expect(planGaps(bare())).toEqual([
      { key: "margin", href: "/intake?ask=5.3a" },
      { key: "orders", href: "/intake?ask=4.1b" },
      { key: "customers", href: "/customers" },
      { key: "channel", href: "/intake?ask=7.1" },
    ]);
  });

  it("asks for the revenue when the orders are known, and for neither once a shop measures them", () => {
    const x = bare();
    x.site.stated_orders_monthly = 40;
    expect(planGaps(x).map((g) => g.key)).toContain("revenue");
    expect(planGaps(x).map((g) => g.key)).not.toContain("orders");
    x.aov.measured_daily_minor = Array.from({ length: SIM.site_min_days }, () => 4_000);
    expect(planGaps(x).map((g) => g.key)).toEqual(["margin", "customers", "channel"]);
  });

  it("links each question to the one that writes that fact", () => {
    const writes = new Map(
      (bank as { questions: { id: string; writes_to: string }[] }).questions.map((q) => [
        q.id,
        q.writes_to,
      ]),
    );
    expect(writes.get("5.3a")).toBe("costs.gross_margin");
    expect(writes.get("4.1a")).toBe("revenue.monthly_revenue");
    expect(writes.get("4.1b")).toBe("revenue.order_count_monthly");
    expect(writes.get("7.1")).toBe("channels");
  });

  it("asks for nothing when every input is there", () => {
    const x = full();
    x.email.contacts = 60;
    expect(planGaps(x)).toEqual([]);
  });
});

describe("the picker", () => {
  it("offers 5%–50% in 5% steps", () => {
    expect(shareSteps()).toEqual([0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.35, 0.4, 0.45, 0.5]);
  });

  it("holds the side by side to four, and a second press removes", () => {
    let picks: SimOption[] = [];
    for (const o of allOptions(catalogOf(full()))) picks = togglePick(picks, o);
    expect(picks).toHaveLength(SIM.max_options);
    expect(togglePick(picks, picks[0]!)).toHaveLength(SIM.max_options - 1);
  });

  it("the headline says what to do first, or that nothing can be worked out yet", () => {
    const results = (x: ReturnType<typeof full>) =>
      allOptions(catalogOf(x)).map((o) => simulateOption(o, x));
    const all = results(full());
    const first = firstPlan(all, "EUR");
    expect(headline(first, all)).toMatch(/^(Do this first|Worth a try first): /);
    expect(headline(null, all)).toBe("Nothing I can try looks likely to earn you more right now");
    const none = results(bare());
    expect(headline(firstPlan(none, "EUR"), none)).toBe(
      "None of your 3 campaign ideas can be priced yet",
    );
  });

  it("says an expected profit in one plain sentence, both ends of it", () => {
    const cell = (low: number, high: number): Cell => ({
      status: "range",
      range: { low, high },
      bases: [],
      formula: "",
      exact: false,
    });
    const say = (low: number, high: number) => plainProfit(cell(low, high), "EUR", "a month");
    expect(say(2_000, 6_000)).toBe("It should bring you €20 to €60 more profit a month.");
    expect(say(-6_000, -2_000)).toBe("It would likely cost you €20 to €60 of profit a month.");
    expect(say(-2_000, 6_000)).toBe(
      "It could bring you €60 more profit a month, or leave you with €20 less.",
    );
    expect(say(-40, 60)).toBe("It would hardly change your profit.");
    expect(plainProfit({ status: "missing", needs: ["x"] }, "EUR", "a month")).not.toMatch(/\d/);
  });
});

describe("the whiskers", () => {
  it("share one axis that includes zero, low left of high, worst inside the axis", () => {
    const cmp = compareOptions([EMAIL, RAISE, CONTENT], full());
    const chart = whiskerChart(cmp.options)!;
    expect(chart.zero).toBeGreaterThanOrEqual(0);
    expect(chart.zero).toBeLessThanOrEqual(100);
    for (const r of chart.rows) {
      if (r.low === null || r.high === null) continue;
      expect(r.low).toBeLessThanOrEqual(r.high);
      expect(r.low).toBeGreaterThanOrEqual(0);
      expect(r.high).toBeLessThanOrEqual(100);
    }
    expect(chart.ticks[0]!.at).toBe(0);
    expect(chart.ticks.at(-1)!.at).toBeCloseTo(100);
  });

  it("a profit that wasn't worked out has no whisker; two currencies have no shared axis", () => {
    const x = full();
    x.margin = { computed_pct: null, computed_formula: null, stated_pct: null, stated_basis: null };
    const chart = whiskerChart(compareOptions([EMAIL, RAISE], x).options)!;
    expect(chart.rows.every((r) => r.low === null && r.text === "not worked out")).toBe(true);
    expect(
      whiskerChart(
        compareOptions(
          [EMAIL, { kind: "ads", change: "new", daily_budget_minor: 500_000, currency: "HUF" }],
          full(),
        ).options,
      ),
    ).toBeNull();
  });
});

describe("the ads chart beside the options", () => {
  const ads: AdsChartModel = {
    window: { from: "2026-10-12", to: "2026-10-25", days: 14 },
    campaigns: [
      {
        campaign_ref: "120000001",
        campaign_name: "Autumn glazes",
        currency: "EUR",
        measured_days: 14,
        spend_minor: 42_000,
        value_minor: 30_000,
        roas: 30_000 / 42_000,
        losing: true,
        even: null,
        earned_minor: null,
        call: "unknown",
      },
      {
        platform: "google",
        campaign_ref: "77",
        campaign_name: "Search · mugs",
        currency: "EUR",
        measured_days: 5,
        spend_minor: 9_000,
        value_minor: 21_000,
        roas: 21_000 / 9_000,
        losing: false,
        even: null,
        earned_minor: null,
        call: "unknown",
      },
    ],
    platforms: ["meta", "google"],
    losing: 1,
    margin: null,
    total: null,
    summary: "",
  };

  it("lists each campaign's measured days of the chart's window", () => {
    expect(adsDays(ads)).toEqual([
      { key: "meta:120000001", name: "Autumn glazes", days: 14, window: 14 },
      { key: "google:77", name: "Search · mugs", days: 5, window: 14 },
    ]);
  });

  it("lists nothing without ads data", () => {
    expect(adsDays(null)).toEqual([]);
    expect(adsDays(undefined)).toEqual([]);
    expect(adsDays({ ...ads, campaigns: [] })).toEqual([]);
  });
});
