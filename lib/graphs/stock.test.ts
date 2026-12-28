import { describe, expect, it } from "vitest";
import type { StockItem } from "../stock/assess";
import type { LeadTime, SeasonBoost } from "../stock/cover";
import { assessCover, leadTimeFor } from "../stock/cover";
import { addDays, daysApart } from "./maths";
import { STOCK_FIGURE, pastOf, pickItem, shapeOf, stockFigure, type StockFigure } from "./stock";

const TODAY = "2026-10-27";
const MID = STOCK_FIGURE.quantiles.indexOf(0.5);

function item(on_hand: number, sold: (day: string, i: number) => number, over = {}): StockItem {
  const daily = new Map<string, number>();
  for (let i = 1; i <= 120; i++) daily.set(addDays(TODAY, -i), sold(addDays(TODAY, -i), i));
  return {
    provider: "shopify",
    connection_id: "c1",
    ref: "p1",
    name: "Mug set",
    as_of: TODAY,
    on_hand,
    value_at_cost: null,
    value_at_price: null,
    currency: "EUR",
    cost_basis: null,
    offer_id: "o1",
    sales: { kind: "series", covered_days: 120, daily },
    ...over,
  };
}
const supplier = (days: number | null) =>
  leadTimeFor({ offer_id: "o1" }, [
    { id: "s1", name: "Clay Co", lead_time_days: days, moq: null, offer_ids: ["o1"] },
  ]);
const lead = (days: number): LeadTime => supplier(days);
function fig(i: StockItem, l: LeadTime, boost: SeasonBoost | null = null) {
  const cover = assessCover(i, TODAY, l, boost, "Shopify");
  const f = stockFigure({ item: i, cover, today: TODAY, source: "Shopify", counts: [] });
  return { cover, f: f as StockFigure };
}
/** The day the middle of the runs reaches nothing, in days from the count, between days. */
function empty(f: StockFigure): number {
  const mid = f.bands[MID]!;
  const d = mid.findIndex((v) => v <= 0);
  return d < 0 ? Infinity : d;
}

describe("when it runs out", () => {
  it("a worked example: 120 on hand, 4 a day, 10 days to arrive", () => {
    // 112 sold in 28 days: 4 a day, give or take √112 / 28 = 0.378. The fast end,
    // 4.378 a day, empties 120 in 27.4 days: 27 days from now. Less 10 days: day 17.
    const { f } = fig(
      item(120, () => 4),
      lead(10),
    );
    expect(f.case).toBe("by");
    expect(f.out).toEqual({ first: addDays(TODAY, 27), last: addDays(TODAY, 33) });
    expect(f.lead).toMatchObject({
      days: 10,
      order_by: addDays(TODAY, 17),
      arrives: addDays(TODAY, 27),
    });
    expect(Math.abs(empty(f) - 30)).toBeLessThanOrEqual(1);
  });

  it("agrees with the Stock screen for every item: its days, its delivery time, its warning", () => {
    const shape = [0.8, 0.8, 0.85, 1, 1.2, 1.4, 0.95];
    for (const on_hand of [3, 12, 40, 90, 200, 340]) {
      for (const days of [2, 7, 14, 30]) {
        const { f, cover } = fig(
          item(on_hand, (_, i) => Math.round(4.6 * shape[i % 7]! * (1 + ((i * 7) % 5) / 10))),
          lead(days),
        );
        expect(f.per_day).toBe(cover.rate!.per_day);
        expect(f.out?.first).toBe(cover.runs_out!.earliest);
        expect(f.lead!.days).toBe(cover.lead.days);
        // Warned there is "order today" here, and never otherwise.
        if (cover.warning) expect(["today", "late"]).toContain(f.case);
        else expect(daysApart(TODAY, f.lead!.order_by)).toBeGreaterThanOrEqual(0);
        if (f.case === "late") expect(cover.warning!.level).toBe("before_restock");
        if (f.case === "by") expect(cover.warning).toBeNull();
        // The runs reach nothing where the screen's middle does, within two days or a tenth.
        expect(Math.abs(empty(f) - Math.ceil(cover.cover!.mid))).toBeLessThanOrEqual(
          Math.max(2, cover.cover!.mid * 0.1),
        );
      }
    }
  });

  it("about two in three runs end inside the screen's days when sales are steady", () => {
    const { f, cover } = fig(
      item(120, () => 4),
      lead(10),
    );
    const at = (d: number) => f.bands.map((b) => b[d]!);
    // One deviation each side: at the first day 80% of runs still hold stock, at the last 80% don't.
    expect(at(Math.floor(cover.cover!.low))[1]!).toBeGreaterThan(0);
    expect(at(Math.ceil(cover.cover!.high!) + 1)[5]!).toBe(0);
  });

  it("order today when the fast end is under the delivery time; late when the slow end is too", () => {
    const four = () => 4;
    expect(fig(item(120, four), lead(29)).f.case).toBe("today");
    expect(fig(item(120, four), lead(29)).f.lead!.order_by).toBe(TODAY);
    expect(fig(item(120, four), lead(40)).f.case).toBe("late");
    expect(fig(item(120, four), lead(27)).f.case).toBe("today");
    expect(fig(item(120, four), lead(26)).f.case).toBe("by");
  });

  it("no hurry past the drawing, and no order line without a stated delivery time", () => {
    const easy = fig(
      item(600, () => 4),
      lead(10),
    ).f;
    expect(easy).toMatchObject({ case: "easy", out: null, lead: null, months: 4 });
    expect(easy.ahead).toBe(STOCK_FIGURE.max_ahead);
    const none = fig(
      item(120, () => 4),
      supplier(null),
    ).f;
    expect(none).toMatchObject({ case: "no_lead", lead: null });
    expect(none.out).not.toBeNull();
  });

  it("months of stock are no comfort when the delivery takes as long: it orders when the Stock screen warns", () => {
    // 420 at 4 a day is 96 days at the fast end; by sea it takes 120.
    const sea = fig(
      item(420, () => 4),
      lead(120),
    );
    expect(sea.cover.warning?.level).toBe("before_restock");
    expect(sea.f.case).toBe("late");
    expect(sea.f.lead!.order_by).toBe(TODAY);
    expect(sea.f.ahead).toBeGreaterThan(sea.cover.cover!.low);
    // 95 days to arrive: ordering can't wait. 40 days: eight weeks still to go.
    expect(
      fig(
        item(420, () => 4),
        lead(95),
      ).f.case,
    ).toBe("today");
    expect(
      fig(
        item(420, () => 4),
        lead(40),
      ).f.case,
    ).toBe("easy");
  });

  it("a busy stretch empties the shelf sooner, by the screen's own multiple", () => {
    const boost = {
      from_day: 5,
      to_day: 40,
      multiple: { low: 1.8, mid: 2, high: 2.2 },
      ends_on: addDays(TODAY, 40),
      starts_on: addDays(TODAY, 5),
      in_progress: false,
      stretch_index: 2,
      recent_index: 1,
      read_from: "",
      sentence: "",
    } satisfies SeasonBoost;
    const four = () => 4;
    const quiet = fig(item(120, four), lead(3)).f;
    const busy = fig(item(120, four), lead(3), boost);
    // 20 gone in five days, the other 100 at 8 a day: 17.5 days.
    expect(Math.abs(empty(busy.f) - 18)).toBeLessThanOrEqual(1);
    expect(empty(busy.f)).toBeLessThan(empty(quiet));
    expect(busy.f.out!.first).toBe(busy.cover.runs_out!.earliest);
  });

  it("says nothing for an item with no rate or nothing on hand", () => {
    expect(
      fig(
        item(0, () => 4),
        lead(10),
      ).f,
    ).toBeNull();
    expect(
      fig(
        item(50, () => 0),
        lead(10),
      ).f,
    ).toBeNull();
  });

  it("recovers a known weekday pattern", () => {
    const known = [0.5, 0.5, 1, 1, 1, 2, 1];
    const { daily } = item(1, (day) => 40 * known[(new Date(day).getUTCDay() + 6) % 7]!)
      .sales as Extract<StockItem["sales"], { kind: "series" }>;
    shapeOf(daily, TODAY, 120).week.forEach((v, i) => expect(v).toBeCloseTo(known[i]!, 6));
  });

  it("is the same every time, whole and small", () => {
    const one = () =>
      fig(
        item(340, (_, i) => (i % 3) + 2),
        lead(10),
      ).f;
    expect(one()).toEqual(one());
    expect(JSON.stringify(one()).length).toBeLessThan(40_000);
    for (const b of one().bands)
      b.forEach((v, d) => expect(v).toBeLessThanOrEqual(b[d - 1] ?? 1e9));
  });
});

describe("the counts so far", () => {
  const sales = item(10, () => 4).sales;
  const c = (back: number, units: number) => ({ day: addDays(TODAY, -back), units });

  it("joins two counts when the sales between explain them", () => {
    const lines = pastOf([c(10, 100), c(0, 62)], sales, TODAY);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toHaveLength(11);
    expect(lines[0]![5]!.units).toBe(80);
  });
  it("leaves them as two dots when a delivery came on a day nobody recorded", () => {
    expect(pastOf([c(10, 100), c(0, 160)], sales, TODAY)).toEqual([[c(10, 100)], [c(0, 160)]]);
  });
  it("joins counts a day apart whatever happened, and never without measured sales otherwise", () => {
    expect(pastOf([c(1, 20), c(0, 140)], sales, TODAY)).toHaveLength(1);
    const file = {
      kind: "file",
      window_days: 30,
      units_in_window: 120,
      days_since_sale: 0,
    } as const;
    expect(pastOf([c(10, 100), c(0, 62)], file, TODAY)).toHaveLength(2);
  });
});

describe("which item", () => {
  const row = (name: string, on_hand: number, days: number) => {
    const it_ = item(on_hand, () => 4, { name, ref: name.toLowerCase() });
    return { name, item: it_, cover: assessCover(it_, TODAY, lead(days), null, "Shopify") };
  };
  const rows = [row("Plate", 400, 10), row("Bowl", 200, 10), row("Vase", 0, 10)];
  it("the one to order soonest, or the one asked for", () => {
    expect(pickItem(rows, [])!.name).toBe("Bowl");
    expect(pickItem(rows, [rows[0]!])!.name).toBe("Plate");
    expect(pickItem(rows, [], "plate")!.name).toBe("Plate");
  });
  it("falls back to the soonest for a name it doesn't know, and to nothing with no stock", () => {
    expect(pickItem(rows, [], "goal-1")!.name).toBe("Bowl");
    expect(pickItem([rows[2]!], [])).toBeNull();
  });
});
