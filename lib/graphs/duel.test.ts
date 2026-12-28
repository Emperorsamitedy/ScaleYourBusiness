// Two ads, one winner: the chance is exact, the pair is the one with the most
// orders in the weeks both ran, and nothing is called on too few orders.

import { describe, expect, it } from "vitest";
import {
  type DuelCampaign,
  type DuelFigure,
  chanceAbove,
  duelFigure,
  gammaCurve,
  likelyRange,
  peakOf,
  perUnitOf,
} from "./duel";
import { addDays, rng } from "./maths";

const START = "2026-11-02"; // a Monday
/** `n` days from a start, `spend` each, `orders` spread over them one a day. */
function ad(
  name: string,
  orders: number | null,
  over: Partial<DuelCampaign> & { n?: number; spend?: number; start?: string } = {},
): DuelCampaign {
  const { n = 28, spend = 1_000, start = START, ...rest } = over;
  return {
    platform: "Meta",
    name,
    currency: "EUR",
    days: Array.from({ length: n }, (_, i) => ({
      date: addDays(start, i),
      spend_minor: spend,
      orders: orders === null ? null : Math.floor(orders / n) + (i < orders % n ? 1 : 0),
    })),
    ...rest,
  };
}
const of = (...c: DuelCampaign[]) => duelFigure(c) as DuelFigure;

describe("the chance, exactly", () => {
  it("by hand: shapes 2 and 1 at one rate is at least 1 of 2 even tries, 3/4", () => {
    expect(chanceAbove({ shape: 2, rate: 1 }, { shape: 1, rate: 1 })).toBeCloseTo(0.75, 9);
    expect(chanceAbove({ shape: 1, rate: 1 }, { shape: 2, rate: 1 })).toBeCloseTo(0.25, 9);
    // One order each, but a cost three times as much for it: 3 in 4.
    expect(chanceAbove({ shape: 1, rate: 1 }, { shape: 1, rate: 3 })).toBeCloseTo(0.75, 9);
  });

  it("the two chances add up to one, and match the area over the diagonal", () => {
    const a = { shape: 15, rate: 3 };
    const b = { shape: 8, rate: 3 };
    expect(chanceAbove(a, b) + chanceAbove(b, a)).toBeCloseTo(1, 9);
    const [f, g] = [gammaCurve(a), gammaCurve(b)];
    let won = 0;
    let all = 0;
    for (let x = 0.02; x < 14; x += 0.04) {
      for (let y = 0.02; y < 14; y += 0.04) {
        const v = f(x) * g(y);
        all += v;
        won += x > y ? v : x === y ? v / 2 : 0;
      }
    }
    expect(chanceAbove(a, b)).toBeCloseTo(won / all, 2);
  });

  it("stays finite with thousands of orders", () => {
    const p = chanceAbove({ shape: 5_001, rate: 100 }, { shape: 4_801, rate: 100 });
    expect(p).toBeGreaterThan(0.95);
    expect(p).toBeLessThan(1);
  });

  it("the curve peaks at 1 where its likeliest value is, also with no order at all", () => {
    const s = { shape: 6, rate: 2 };
    expect(peakOf(s)).toBe(2.5);
    expect(gammaCurve(s)(2.5)).toBeCloseTo(1, 9);
    expect(gammaCurve(s)(2)).toBeLessThan(1);
    expect(gammaCurve({ shape: 1, rate: 2 })(0)).toBe(1);
    expect(gammaCurve(s)(-1)).toBe(0);
  });
});

it("the likely range: by hand for one order's curve, 1 − e^(−x) is a tenth at 0.105 and nine tenths at 2.303", () => {
  const [low, high] = likelyRange({ shape: 1, rate: 1 });
  expect(low).toBeCloseTo(0.105, 1);
  expect(high).toBeCloseTo(2.303, 1);
});

describe("what is said", () => {
  it("40 orders against 14 on the same money is over 99%; 24 against 14 clear; 18 against 14 leaning; 15 against 14 too close", () => {
    expect(of(ad("A", 40), ad("B", 14)).variant).toBe("over");
    const clear = of(ad("A", 24), ad("B", 14));
    expect(clear.variant).toBe("clear");
    expect(clear.chance).toBeGreaterThan(0.9);
    expect(of(ad("A", 18), ad("B", 14)).variant).toBe("leaning");
    expect(of(ad("A", 15), ad("B", 14)).variant).toBe("close");
  });

  it("the winner is the one with more orders for its money, whichever came first and whichever has more orders", () => {
    const f = of(ad("Big", 30, { spend: 3_000 }), ad("Small", 24));
    expect(f.a.name).toBe("Small");
    expect(f.b.name).toBe("Big");
    expect(f.chance).toBeGreaterThan(0.99);
  });

  it("a known truth: with rates of 6 and 3 an order count drawn from them names the right ad nearly always", () => {
    const r = rng(5);
    const drawn = (each: number) => ({
      ...ad("", 0),
      days: ad("", 0).days.map((d) => ({ ...d, orders: r() < each ? 1 : 0 })),
    });
    let right = 0;
    for (let i = 0; i < 60; i++) {
      const f = duelFigure([
        { ...drawn(0.6), name: "six" },
        { ...drawn(0.3), name: "three" },
      ]);
      if ("chance" in f && f.a.name === "six") right += 1;
    }
    expect(right).toBeGreaterThanOrEqual(54);
  });
});

describe("which two, and when none", () => {
  it("the pair with the most orders in the weeks both ran; orders outside them don't count", () => {
    const f = of(
      ad("Always on", 56, { n: 56, start: addDays(START, -28) }),
      ad("Gift video", 20),
      ad("Old", 90, { start: addDays(START, -200) }),
    );
    expect([f.a.name, f.b.name].sort()).toEqual(["Always on", "Gift video"]);
    expect([f.a.orders, f.b.orders].sort()).toEqual([20, 28]);
    expect(f.from).toBe(START);
  });

  it("never two currencies, never two platforms' counts", () => {
    expect(duelFigure([ad("A", 20), ad("B", 20, { currency: "HUF" })])).toEqual({
      reason: "one_ad",
    });
    expect(duelFigure([ad("A", 20), ad("B", 20, { platform: "TikTok" })])).toEqual({
      reason: "one_ad",
    });
    expect(duelFigure([ad("A", 20)])).toEqual({ reason: "one_ad" });
  });

  it("orders not counted yet: how many days are; too few orders: how many there are", () => {
    expect(duelFigure([ad("A", null), ad("B", null)])).toEqual({
      reason: "measure",
      have: 0,
      need: 14,
    });
    const from = (c: DuelCampaign, k: number) => ({
      ...c,
      days: c.days.map((d, i) => ({ ...d, orders: i < k ? null : d.orders })),
    });
    expect(duelFigure([from(ad("A", 28), 21), from(ad("B", 28), 21)])).toMatchObject({
      reason: "measure",
      have: 7,
    });
    expect(duelFigure([ad("A", 5), ad("B", 4)])).toEqual({ reason: "orders", have: 9, need: 10 });
    expect(of(ad("A", 5), ad("B", 5)).variant).toBe("close");
  });
});

it("orders are counted per €100, and per as much of a small unit as it takes", () => {
  expect(perUnitOf(21, 60_000, "EUR")).toBe(10_000);
  expect(perUnitOf(20, 24_000_000, "HUF")).toBe(1_000_000); // 20 orders on 240,000 Ft: per 10,000 Ft
});
