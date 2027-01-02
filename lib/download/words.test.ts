import { describe, expect, it } from "vitest";
import type { AppLocale } from "../i18n/locales";
import { LOCALES } from "../i18n/locales";
import { cash, date, gap, number, percent, sample, text } from "./sample.test-util";
import {
  cellWords,
  checkDoc,
  columnAlign,
  decimalsOf,
  DownloadError,
  FILE_WORDS,
  madeLine,
} from "./words";

const plain = (s: string) => s.replace(/[\u00a0\u202f]/g, " ");

describe("a cell in words", () => {
  it("writes each kind as the reader's language does", () => {
    const say = (l: AppLocale) =>
      [cash(123_456, "EUR"), number(12_345.5), percent(12.5), date("2026-11-06T22:00:00Z")].map(
        (c) => plain(cellWords(c, l)),
      );
    expect(say("en")).toEqual(["€1,234.56", "12,345.5", "12.5%", "6 Nov 2026"]);
    expect(say("hu-HU")).toEqual(["1234,56 EUR", "12 345,5", "12,5%", "2026. nov. 6."]);
    expect(say("de-DE")).toEqual(["1.234,56 €", "12.345,5", "12,5 %", "6. Nov. 2026"]);
    expect(say("es-ES")).toEqual(["1234,56 €", "12.345,5", "12,5 %", "6 nov 2026"]);
    expect(say("fr-FR")).toEqual(["1 234,56 €", "12 345,5", "12,5 %", "6 nov. 2026"]);
    expect(say("ru-RU")).toEqual(["1 234,56 €", "12 345,5", "12,5 %", "6 нояб. 2026 г."]);
    expect(say("zh-Hans")).toEqual(["€1,234.56", "12,345.5", "12.5%", "2026年11月6日"]);
  });

  it("keeps a month a month and a gap its own words, never a zero", () => {
    expect(cellWords(date("2026-11"), "en")).toBe("Nov 2026");
    expect(cellWords(gap("Not asked yet"), "en")).toBe("Not asked yet");
    expect(cellWords(number(0), "en")).toBe("0");
  });

  it("shows the decimals a figure has, two at most, or those asked for", () => {
    expect(decimalsOf({ value: 3 })).toBe(0);
    expect(decimalsOf({ value: 3.14159 })).toBe(2);
    expect(decimalsOf({ value: 3, decimals: 1 })).toBe(1);
    expect(() => decimalsOf({ value: 3, decimals: 1.5 })).toThrow(DownloadError);
  });
});

describe("a doc before it becomes a file", () => {
  it("takes a whole doc", () => {
    expect(() => checkDoc(sample())).not.toThrow();
    expect(() => checkDoc(sample({ sections: [] }))).not.toThrow();
  });

  it("refuses a missing cell, an unsaid gap and a figure that isn't one", () => {
    const columns = [
      { key: "a", label: "A" },
      { key: "b", label: "B" },
    ];
    const bad = (row: Parameters<typeof cellWords>[0][]) => () =>
      checkDoc(sample({ sections: [{ columns, rows: [row] }] }));
    expect(bad([text("one")])).toThrow(/1 cells for 2 columns/);
    expect(bad([text("one"), gap(" ")])).toThrow(/said in words/);
    expect(bad([text("one"), number(Number.NaN)])).toThrow(/not a figure/);
    expect(bad([text("one"), cash(10.5, "EUR")])).toThrow(/whole minor units/);
    expect(() => checkDoc(sample({ sections: [{ columns: [], rows: [] }] }))).toThrow(/no columns/);
    expect(() => checkDoc(sample({ facts: [{ label: "x", value: gap("") }] }))).toThrow(/fact "x"/);
  });

  it("sets figures to the right, words and days to the left, gaps aside", () => {
    const s = sample().sections[0]!;
    expect([0, 1, 2].map((i) => columnAlign(s, i))).toEqual(["left", "left", "right"]);
    const asked = { ...s, columns: s.columns.map((c) => ({ ...c, align: "left" as const })) };
    expect(columnAlign(asked, 2)).toBe("left");
    expect(columnAlign({ ...s, rows: [] }, 2)).toBe("left");
  });

  it("has every word in every language", () => {
    for (const l of LOCALES) {
      const w = FILE_WORDS[l];
      expect(w.empty.length, l).toBeGreaterThan(2);
      expect(w.page(2, 7), l).toMatch(/2.*7/);
      expect(madeLine(sample({ locale: l })), l).toMatch(/^November 2026 · .*2026/);
      if (l !== "en") expect(w.empty).not.toBe(FILE_WORDS.en.empty);
    }
    expect(madeLine(sample({ period: "" }))).toBe("Made on 28 Dec 2026");
  });
});
