// The v2 landing page's illustrative store: every figure the page prints
// is either typed once in landing-v2.ts or worked out from those, and
// the sums the page shows have to hold.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SNAPSHOT, cellIndex, isValue } from "../benchmarks/snapshot";
import { BUNDLES, pairMargin } from "../bundles/pairs";
import { LOCALES } from "../i18n/locales";
import {
  V2,
  V2_CURRENCY,
  adLost_minor,
  adMonthly_minor,
  adReturnPerEuro_minor,
  adSplitPct,
  chartSeries,
  checkBeside,
  firmRowsSorted,
  mugAfter_minor,
  mugLeaves_minor,
  salesToCover,
  scanLeaks,
  scanTotal,
  setLeaves_minor,
  setPrice_minor,
} from "./landing-v2";

const isMinor = (n: number) => Number.isInteger(n) && n >= 0;

describe("the ad campaign's loss, as the page works it out", () => {
  it("is the spend minus what came back, then a month's worth to the whole euro", () => {
    expect(adLost_minor()).toBe(8_874);
    // 88.74 × 30 ÷ 14 = 190.157… → €190
    expect(adMonthly_minor()).toBe(19_000);
    expect(adMonthly_minor() % 100).toBe(0);
  });

  it("returns 79 cents for every euro, and the split bar sums to the whole spend", () => {
    expect(adReturnPerEuro_minor()).toBe(79);
    const { back, lost } = adSplitPct();
    expect(back + lost).toBeCloseTo(100, 10);
    expect(lost).toBeGreaterThan(0);
  });

  it("would not call a campaign that pays back a leak (the check itself)", () => {
    // A campaign is a leak only while less comes back than was spent.
    expect(V2.ad.back_minor).toBeLessThan(V2.ad.spent_minor);
    expect(V2.ad.back_minor).not.toBeGreaterThanOrEqual(V2.ad.spent_minor);
  });
});

describe("the price rise", () => {
  it("is the mug's price plus eight percent, to the cent", () => {
    expect(mugAfter_minor()).toBe(3_672);
    expect(mugAfter_minor()).toBeGreaterThan(V2.mug.now_minor);
  });
});

describe("the plan: advertise the gift set, not the mug", () => {
  const spent = V2.ad.spent_minor;

  it("takes 18 mugs to pay for the ads: 17 do not", () => {
    expect(mugLeaves_minor()).toBe(2_420);
    expect(salesToCover(spent, mugLeaves_minor())).toBe(18);
    expect(18 * mugLeaves_minor()).toBeGreaterThanOrEqual(spent);
    expect(17 * mugLeaves_minor()).toBeLessThan(spent);
  });

  it("takes 4 gift sets: 3 do not", () => {
    expect(setPrice_minor()).toBe(16_600);
    expect(setLeaves_minor()).toBe(11_700);
    expect(salesToCover(spent, setLeaves_minor())).toBe(4);
    expect(4 * setLeaves_minor()).toBeGreaterThanOrEqual(spent);
    expect(3 * setLeaves_minor()).toBeLessThan(spent);
  });

  it("keeps the set at 4 once shipping is taken off, but not the mug at 18: 18 is not its break-even", () => {
    const after = (leaves: number) =>
      [V2.shippingLow_minor, V2.shippingHigh_minor].map((ship) =>
        salesToCover(spent, leaves - ship),
      );
    expect(after(setLeaves_minor())).toEqual([4, 4]);
    expect(after(mugLeaves_minor())).toEqual([28, 35]);
  });

  it("counts an exact cover as covered, and has no answer for a sale that leaves nothing", () => {
    expect(salesToCover(10_000, 2_500)).toBe(4);
    expect(salesToCover(10_001, 2_500)).toBe(5);
    expect(salesToCover(spent, 0)).toBeNull();
    expect(salesToCover(spent, -100)).toBeNull();
  });

  it("is the pair and the margin the product itself would work out", () => {
    const item = (name: string, i: { price_minor: number; cost_minor: number }) => ({
      name,
      economics: { ...i, currency: V2_CURRENCY },
    });
    expect(
      pairMargin(item("Coffee set", V2.set.coffee), item("Bud vases", V2.set.vases)),
    ).toMatchObject({
      known: true,
      price_minor: setPrice_minor(),
      contribution_minor: setLeaves_minor(),
    });
    expect(V2.set.both).toBeGreaterThanOrEqual(BUNDLES.min_together);
    expect(V2.set.both).toBeLessThanOrEqual(V2.set.orders);
  });

  it("uses the demo shop's own prices and costs", () => {
    const seed = readFileSync("scripts/seed-demo-data.ts", "utf8");
    const of = (key: string) => {
      const m = seed.match(
        new RegExp(`key: "${key}",[\\s\\S]*?price_minor: (\\d+),\\s*cost_minor: (\\d+),`),
      );
      return { price_minor: Number(m?.[1]), cost_minor: Number(m?.[2]) };
    };
    expect(of("mug")).toEqual({
      price_minor: V2.mug.now_minor,
      cost_minor: V2.mug.cost_minor,
    });
    expect(of("pourover")).toEqual(V2.set.coffee);
    expect(of("vase")).toEqual(V2.set.vases);
  });
});

describe("the diagnosis scan", () => {
  it("finds five leaks in scan order, two of them without a price", () => {
    const leaks = scanLeaks();
    expect(leaks.map((l) => l.key)).toEqual(["breakage", "ads", "pricing", "bowl", "repeat"]);
    expect(leaks.map((l) => l.at)).toEqual([...leaks.map((l) => l.at)].sort((a, b) => a - b));
    expect(leaks.filter((l) => l.low_minor === null).length).toBe(2);
    for (const l of leaks) {
      if (l.low_minor === null || l.high_minor === null) continue;
      expect(isMinor(l.low_minor) && isMinor(l.high_minor)).toBe(true);
      expect(l.low_minor).toBeLessThanOrEqual(l.high_minor);
    }
  });

  it("totals only what it has found so far", () => {
    expect(scanTotal(0)).toEqual({ found: 0, unpriced: 0, low_minor: 0, high_minor: 0 });
    expect(scanTotal(0.2)).toEqual({ found: 1, unpriced: 1, low_minor: 0, high_minor: 0 });
    expect(scanTotal(0.45)).toEqual({
      found: 2,
      unpriced: 1,
      low_minor: 19_000,
      high_minor: 19_000,
    });
    // 190 + 134 + 461 = 785; 190 + 1,238 + 895 = 2,323
    expect(scanTotal(1)).toEqual({ found: 5, unpriced: 2, low_minor: 78_500, high_minor: 232_300 });
  });

  it("never counts an unpriced leak as money", () => {
    const all = scanTotal(1);
    const priced = scanLeaks().filter((l) => l.high_minor !== null);
    expect(all.high_minor).toBe(priced.reduce((s, l) => s + (l.high_minor ?? 0), 0));
    expect(all.found - all.unpriced).toBe(priced.length);
  });
});

describe("the sixty-day chart", () => {
  const s = chartSeries();

  it("has one candle a day, in whole euros, the same on every load", () => {
    expect(s.length).toBe(V2.chartDays);
    expect(chartSeries()).toEqual(s);
    for (const c of s) {
      for (const v of [c.open_minor, c.high_minor, c.low_minor, c.close_minor, c.slipped_minor]) {
        expect(isMinor(v) && v % 100 === 0).toBe(true);
      }
    }
  });

  it("keeps every candle's high above and low below its open and close", () => {
    for (const c of s) {
      expect(c.high_minor).toBeGreaterThanOrEqual(Math.max(c.open_minor, c.close_minor));
      expect(c.low_minor).toBeLessThanOrEqual(Math.min(c.open_minor, c.close_minor));
      expect(c.slipped_minor).toBeGreaterThan(c.close_minor);
    }
  });

  it("opens each day where the day before closed", () => {
    for (let i = 1; i < s.length; i++) expect(s[i]?.open_minor).toBe(s[i - 1]?.close_minor);
  });
});

describe("the free-check demo beside Eurostat's average", () => {
  it("shares the month's sales between the team and takes a twelfth of the year's average", () => {
    // 25 000 € ÷ 3 = 8 333 €; 158 600 € ÷ 12 = 13 217 €
    expect(checkBeside("shop", V2.check.start_minor)).toEqual({
      own_minor: 833_300,
      average_minor: 1_321_700,
      estimated: false,
    });
    expect(checkBeside("salon", V2.check.min_minor)).toMatchObject({ estimated: true });
  });

  it("types Eurostat's figures as the dated snapshot has them", () => {
    const at = cellIndex(SNAPSHOT);
    for (const [kind, nace] of [
      ["shop", "G479"],
      ["salon", "S96"],
      ["cafe", "I56"],
    ] as const) {
      const v = at("EU27_2020", nace, "0-9")?.values.NETTUR_EMP_TEUR;
      if (!isValue(v)) throw new Error(`${nace}: no value in the snapshot`);
      expect(Math.round(v.value * 100_000), kind).toBe(V2.check.eurostat.year_minor[kind]);
      expect(v.year, kind).toBe(V2.check.eurostat.year);
      expect(v.flag === "e", kind).toBe(checkBeside(kind, 1).estimated);
    }
  });
});

describe("the client book", () => {
  it("sorts by money leaking, most first, without touching the stored order", () => {
    const sorted = firmRowsSorted();
    expect(sorted.map((r) => r.key)).toEqual(["ceramics", "salon", "cafe", "bike"]);
    expect(V2.firm.rows.map((r) => r.key)).toEqual(["bike", "ceramics", "salon", "cafe"]);
    expect(V2.firm.rows.length).toBeLessThan(V2.firm.clients);
  });
});

/** Selectors that set a button's fill or words from outside `.lx .btn` and its own states. */
function strayButtonColours(css: string): string[] {
  const rules = css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g);
  return [...rules].flatMap(([, selectors = "", body = ""]) =>
    /(^|[;\s])(background|background-color|color):/.test(body)
      ? selectors
          .split(",")
          .map((s) => s.trim())
          .filter((s) => /\.btn[^\s]*$/.test(s) && !/^\.lx \.btn(\.go)?(:hover|:active)?$/.test(s))
      : [],
  );
}

describe("a button's fill and words change together", () => {
  it('lets nothing outrank the hover, which left "See how it works" dark on dark', () => {
    expect(strayButtonColours(readFileSync("app/landing-v2.css", "utf8"))).toEqual([]);
  });

  it("catches the rule that did", () => {
    expect(strayButtonColours(".lx .hero .btn.lx-ghost { background: #070b14; }")).toEqual([
      ".lx .hero .btn.lx-ghost",
    ]);
  });
});

/** The widest window, in px, at which the pinned cards' bar gives the screen's name up for its count. */
const nameGoesAt = (css: string): number =>
  Math.max(
    0,
    ...[...css.matchAll(/@media \(max-width: (\d+)px\) \{([\s\S]*?)\n\}/g)]
      .filter(([, , body = ""]) => /\.win \.bar \.scr \{\s*display: none;/.test(body))
      .map(([, px]) => Number(px)),
  );

describe("the count in a pinned card's bar", () => {
  const file = (l: string) => JSON.parse(readFileSync(`messages/${l}.json`, "utf8"));

  it("has the bar to itself on every phone", () => {
    expect(nameGoesAt(readFileSync("app/landing-v2.css", "utf8"))).toBeGreaterThanOrEqual(430);
  });

  it("catches the rule that stopped at 360px", () => {
    const css = "@media (max-width: 360px) {\n  .lx .win .bar .scr {\n    display: none;\n  }\n}\n";
    expect(nameGoesAt(css)).toBe(360);
  });

  it.each(LOCALES)("is short enough to be whole at 320px in %s", (l) => {
    const { s2, s5 } = file(l).landingV2;
    expect(s2.scanned.replace("{pct}", "100%").length).toBeLessThanOrEqual(16);
    expect(s5.dayOf.replace("{day}", "60").replace("{days}", "60").length).toBeLessThanOrEqual(16);
  });
});
