// The v2 landing page's illustrative store: every figure the page prints
// is either typed once in landing-v2.ts or worked out from those, and
// the sums the page shows have to hold.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SNAPSHOT, cellIndex, isValue } from "../benchmarks/snapshot";
import {
  V2,
  adLost_minor,
  adMonthly_minor,
  adReturnPerEuro_minor,
  adSplitPct,
  chartSeries,
  checkBeside,
  firmRowsSorted,
  mugAfter_minor,
  scanLeaks,
  scanTotal,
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
