import { describe, expect, it } from "vitest";
import { TODAY, baseInputs, cost, daily, eur, offer } from "../cash/fixtures";
import { forecastCash, type CashInputs, type CashReady } from "../cash/model";
import { howOften } from "../economics/how-often";
import { flowFigure, shareOut, type FlowFigure, type FlowInputs } from "./flow";
import type { NotYet } from "./model";

/**
 * Worked by hand. TODAY is 27 Oct 2026, so the month is September: 30 days at
 * €1,000 = €30,000. One product at €50 that costs €20: 40% of sales, €12,000.
 * Card fees 2% : €600. Rent €3,000 a month; insurance €2,400 a year = €200.
 * Out: 12,000 + 600 + 3,000 + 200 = €15,800. Kept: €14,200, 47.3 of each 100.
 */
const cash = (over: Partial<CashInputs> = {}): CashInputs =>
  baseInputs({
    offers: [offer("Mug", 50, 20, 600)],
    costs: [
      cost("Card fees", 0, "per_unit", {
        amount: null,
        cadence: null,
        share_pct: 2,
        category: "payment_fees",
      }),
      cost("Shop", 3000, "monthly", { category: "rent" }),
      cost("Cover", 2400, "annual", { category: "insurance" }),
    ],
    ...over,
  });
const run = (over: Partial<CashInputs> = {}, more: Partial<FlowInputs> = {}) =>
  flowFigure({ cash: cash(over), no_bills: false, units: [], ads: [], ...more });
const ready = (r: FlowFigure | NotYet): FlowFigure => {
  expect("status" in r).toBe(false);
  return r as FlowFigure;
};
const of = (f: FlowFigure, code: string) => f.costs.find((b) => b.code === code)?.amount_minor;
const total = (xs: readonly { amount_minor: number }[]) =>
  xs.reduce((n, x) => n + x.amount_minor, 0);
const balanced = (f: FlowFigure) => {
  expect(total(f.sources)).toBe(f.sales_minor);
  expect(total(f.costs) + f.kept_minor).toBe(f.sales_minor);
  for (const b of [...f.sources, ...f.costs]) {
    expect(Number.isSafeInteger(b.amount_minor)).toBe(true);
    expect(b.amount_minor).toBeGreaterThan(0);
  }
};
const days = (n: number, from = "2026-09-01") =>
  Array.from({ length: n }, (_, i) => `${from.slice(0, 8)}${String(i + 1).padStart(2, "0")}`);

describe("where your money goes", () => {
  it("the month worked by hand", () => {
    const f = ready(run());
    expect(f.period).toEqual({ kind: "month", from: "2026-09-01" });
    expect(f.sales_minor).toBe(3_000_000);
    expect([of(f, "make"), of(f, "fees"), of(f, "rent"), of(f, "insurance")]).toEqual([
      1_200_000, 60_000, 300_000, 20_000,
    ]);
    expect(f.kept_minor).toBe(1_420_000);
    expect(f.kept_per_100).toBe(47);
    balanced(f);
  });

  it("says what the Cash flow forecast says: the same share of a sale, the same bills a month", () => {
    const over: Partial<CashInputs> = {
      offers: [offer("Mug", 34, 9.8, 711), offer("Bowl", 89, 26, 109)],
      volume: {
        noun: "orders",
        metric: "orders.daily",
        values: daily(TODAY, 120, () => 21).values,
      },
      costs: [
        cost("Clay", 3.2, "per_unit", { category: "materials" }),
        cost("Courier", 7.4, "per_job", { category: "shipping" }),
        cost("Card fees", 0.3, "per_job", { category: "payment_fees", share_pct: 1.9 }),
        cost("VAT", 4800, "quarterly"),
        cost("Kiln loan", 450, "monthly", { category: "loan_payments" }),
      ],
    };
    const f = ready(run(over));
    const c = forecastCash(cash(over)) as CashReady;
    expect(c.status).toBe("ready");
    const bills = c.fixed_monthly + c.debt_monthly;
    expect(f.costs_minor).toBe(Math.round(f.sales_minor * c.variable.ratio) + bills);
    expect(f.costs.find((b) => b.code === "own")).toMatchObject({
      name: "VAT",
      amount_minor: 160_000,
    });
    balanced(f);
  });

  it("the same for orders a month as stated, where no source counts them", () => {
    const over: Partial<CashInputs> = {
      orders_month: { value: 500, basis: "STATED", source: "as you told me" },
      costs: [cost("Courier", 6, "per_job"), cost("Shop", 900, "monthly", { category: "rent" })],
    };
    const c = forecastCash(cash(over)) as CashReady;
    expect(ready(run(over)).costs_minor).toBe(Math.round(3_000_000 * c.variable.ratio) + 90_000);
    expect(run({ ...over, orders_month: null })).toMatchObject({ reason: "orders" });
  });

  it("a month that cost more than it brought keeps nothing and says how much was missing", () => {
    const f = ready(run({ costs: [cost("Shop", 25_000, "monthly", { category: "rent" })] }));
    expect(f.kept_minor).toBe(-700_000);
    expect(f.kept_per_100).toBeNull();
    balanced(f);
  });

  it("never rounds in the owner's favour", () => {
    // Kept: 18,000 − 15,001 = €2,999 of €30,000: 9.997 of each 100, said as 9.
    const f = ready(run({ costs: [cost("Shop", 15_001, "monthly", { category: "rent" })] }));
    expect(f.kept_minor).toBe(299_900);
    expect(f.kept_per_100).toBe(9);
    // Under one in a hundred is 0, which the title says as "less than 1".
    const thin = ready(run({ costs: [cost("Shop", 17_900, "monthly", { category: "rent" })] }));
    expect(thin.kept_minor).toBe(10_000);
    expect(thin.kept_per_100).toBe(0);
  });

  it("in equals out whatever the figures are", () => {
    for (let i = 1; i <= 60; i++) {
      const f = ready(
        run(
          {
            revenue: daily(TODAY, 120, (_, n) => 31_337 + ((n * 7919 * i) % 90_001)),
            offers: [offer("A", 9.99 + i, 3.33, 7 * i), offer("B", 19.95, 7.77, 13)],
            costs: [
              cost("Bags", 0.17 * i, "per_unit", { category: "packaging" }),
              cost("Fees", 0, "monthly", {
                amount: null,
                share_pct: 1.37,
                category: "payment_fees",
              }),
              cost("Cover", 1000.01, "annual", { category: "insurance" }),
              cost("Tax", 333.34, "quarterly"),
            ],
          },
          {
            units: days(30).flatMap((day) => [
              { day, name: "A", price_minor: 999 + i * 100, units: i % 9 },
              { day, name: "B", price_minor: 1995, units: 3 },
            ]),
            ads: days(30).map((day) => ({
              day,
              source: "Meta Ads",
              currency: "EUR",
              amount_minor: 1003 + i,
            })),
          },
        ),
      );
      balanced(f);
    }
  });

  describe("the month", () => {
    const without = (gone: readonly string[], n = 120) => {
      const revenue = daily(TODAY, n, () => 90_000);
      return {
        ...revenue,
        values: new Map([...revenue.values].filter(([d]) => !gone.includes(d))),
      };
    };
    it("last month, whole; a gap in another month changes nothing", () => {
      const f = ready(run({ revenue: without(["2026-08-15"]) }));
      expect(f.period).toEqual({ kind: "month", from: "2026-09-01" });
      expect(f.sales_minor).toBe(2_700_000);
    });
    it("with a day of it missing, a typical month from the full weeks there are", () => {
      // 12 full weeks at €6,300 a week, times 52 and over 12: €27,300 a month.
      const f = ready(run({ revenue: without(["2026-09-10"]) }));
      expect(f.period).toEqual({ kind: "typical", weeks: 12 });
      expect(f.sales_minor).toBe(2_730_000);
      balanced(f);
    });
    it("too few full weeks says how many there are", () => {
      expect(run({ revenue: without([], 21) })).toMatchObject({
        status: "not_yet",
        reason: "weeks",
        have: 3,
        need: 8,
      });
    });
  });

  describe("what isn't known is asked for, never left out of the sum", () => {
    it.each([
      ["sales", { revenue: null }],
      ["sold_nothing", { revenue: daily(TODAY, 120, () => 0) }],
      ["offers", { offers: [] }],
      ["offers", { offers: [offer("Mug", 50, null, 600)] }],
      ["offers", { offers: [offer("Mug", 50, 20, null)] }],
      ["bills", { costs: [] }],
      ["bill", { costs: [cost("Rent", 1, "monthly", { amount: null })] }],
      ["bill", { costs: [cost("Rent", 900, "monthly", { cadence: null })] }],
      [
        "currency",
        { costs: [cost("Rent", 900, "monthly", { amount: { ...eur(900), currency: "HUF" } })] },
      ],
    ] as [string, Partial<CashInputs>][])("%s", (reason, over) => {
      expect(run(over)).toMatchObject({ status: "not_yet", reason });
    });
    it("no regular bills is an answer when the owner said none", () => {
      expect(ready(run({ costs: [] }, { no_bills: true })).kept_minor).toBe(1_800_000);
    });
  });

  describe("ads", () => {
    const ads = (minor: number, currency = "EUR") =>
      days(30).map((day) => ({ day, source: "Meta Ads", currency, amount_minor: minor }));
    it("are what the accounts measured in the month, and only then", () => {
      const f = ready(
        run(
          {},
          { ads: [...ads(1_000), { ...ads(1)[0]!, day: "2026-10-05", amount_minor: 9_999 }] },
        ),
      );
      expect(of(f, "ads")).toBe(30_000);
      expect(f.ads_from).toEqual(["Meta Ads"]);
      expect(f.kept_minor).toBe(1_390_000);
      expect(ready(run()).ads_from).toEqual([]);
    });
    it("a marketing bill of the owner's own isn't counted twice", () => {
      const costs = [cost("Marketing", 500, "monthly", { category: "marketing" })];
      const f = ready(run({ costs }, { ads: ads(1_000) }));
      expect([of(f, "ads"), of(f, "marketing")]).toEqual([30_000, 20_000]);
      const less = ready(run({ costs }, { ads: ads(2_000) }));
      expect([of(less, "ads"), of(less, "marketing")]).toEqual([60_000, undefined]);
    });
    it("in another currency can't be added", () => {
      expect(run({}, { ads: ads(1_000, "USD") })).toMatchObject({ reason: "currency" });
    });
  });

  describe("where sales come from", () => {
    const sold = (name: string | null, price: number | null, units: number) =>
      days(30).map((day) => ({ day, name, price_minor: price, units }));
    it("by product, and what the pieces don't explain is the rest", () => {
      const f = ready(run({}, { units: [...sold("Mug", 5_000, 10), ...sold("Bowl", 9_000, 5)] }));
      expect(f.sources).toEqual([
        { code: "own", name: "Mug", amount_minor: 1_500_000 },
        { code: "own", name: "Bowl", amount_minor: 1_350_000 },
        { code: "rest_sales", amount_minor: 150_000 },
      ]);
      balanced(f);
    });
    it("sold under the listed price: each gives way alike", () => {
      const f = ready(run({}, { units: [...sold("Mug", 5_000, 20), ...sold("Bowl", 10_000, 10)] }));
      expect(f.sources.map((s) => s.amount_minor)).toEqual([1_500_000, 1_500_000]);
    });
    it("one source when the pieces can't explain the sales", () => {
      const more = [...sold("Mug", 5_000, 20), ...sold("Bowl", 10_000, 10), ...sold(null, null, 1)];
      for (const units of [more, sold("Mug", 5_000, 5), []])
        expect(ready(run({}, { units })).sources).toEqual([
          { code: "sales", amount_minor: 3_000_000 },
        ]);
    });
    it("many products: the biggest by name, the rest together", () => {
      const units = Array.from({ length: 12 }, (_, i) => sold(`P${i}`, 100 * (i + 1), 1)).flat();
      const f = ready(run({}, { units }));
      expect(f.sources).toHaveLength(4);
      expect(f.sources.slice(0, 3).map((s) => s.name)).toEqual(["P11", "P10", "P9"]);
      balanced(f);
    });
  });

  it("many bills: the biggest by name, the rest as one with its count", () => {
    const costs = Array.from({ length: 11 }, (_, i) => cost(`Bill ${i}`, 100 + i, "monthly"));
    const f = ready(run({ costs }));
    expect(f.costs).toHaveLength(7);
    expect(f.costs.at(-1)).toMatchObject({ code: "rest_costs", count: 6 });
    balanced(f);
  });

  it("shares out whole minor units exactly", () => {
    expect(shareOut(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(shareOut(0, [1, 2])).toEqual([0, 0]);
    expect(shareOut(7, [0, 0])).toEqual([0, 0]);
  });
});

describe("a bill in the owner's own words", () => {
  const often = (words: string) => howOften({ code: "other", label_raw: words });
  const cleaner = (words: string) =>
    cost("Cleaner", 60, "monthly", { category: "other", cadence: null, often: often(words) });
  const costs = (words: string) => [
    cost("Shop", 3000, "monthly", { category: "rent" }),
    cleaner(words),
  ];

  it("is a band of its own name, by the interval read from them", () => {
    const f = ready(run({ costs: costs("every week") }));
    expect(f.costs.find((b) => b.name === "Cleaner")?.amount_minor).toBe(26_000);
  });
  it("that can't be read keeps the figure back", () => {
    expect(run({ costs: costs("now and then") })).toMatchObject({ reason: "bill" });
  });
});
