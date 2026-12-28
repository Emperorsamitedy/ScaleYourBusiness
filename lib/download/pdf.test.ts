import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { CURRENCY_ROWS } from "../core/currency-table";
import { LOCALES } from "../i18n/locales";
import { pdfText } from "../purchasing/pdf-text.test-util";
import { isChinese, shareWidth, toPdf, wrap } from "./pdf";
import { cash, date, gap, number, sample, text } from "./sample.test-util";
import { cellWords, FILE_WORDS } from "./words";

const wide = (ch: string) => (ch > "\u2e80" ? 2 : 1);
const [section] = sample().sections;

describe("breaking text into lines", () => {
  it("breaks at spaces and keeps every word", () => {
    expect(wrap("one two three", 7, wide)).toEqual(["one two", "three"]);
    expect(wrap("a\nb", 7, wide)).toEqual(["a", "b"]);
    expect(wrap("", 7, wide)).toEqual([""]);
  });

  it("cuts a word only when it is longer than a line", () => {
    expect(wrap("ab abcdefgh", 4, wide)).toEqual(["ab", "abcd", "efgh"]);
  });

  it("breaks between Chinese characters, never before a closing mark", () => {
    expect(wrap("婚礼蛋糕送到", 6, wide)).toEqual(["婚礼蛋", "糕送到"]);
    expect(wrap("婚礼蛋，糕", 6, wide)).toEqual(["婚礼", "蛋，糕"]);
  });
});

describe("sharing a page's width", () => {
  it("follows what is wanted, and nothing goes under what it needs", () => {
    expect(
      shareWidth(100, [
        { need: 10, want: 3 },
        { need: 10, want: 1 },
      ]),
    ).toEqual([75, 25]);
    expect(
      shareWidth(100, [
        { need: 10, want: 9 },
        { need: 40, want: 1 },
      ]),
    ).toEqual([60, 40]);
  });

  it("says when it can't be done", () => {
    expect(
      shareWidth(100, [
        { need: 60, want: 1 },
        { need: 60, want: 1 },
      ]),
    ).toBeNull();
  });
});

describe("the PDF", () => {
  it("carries the brand, title, business, period, rows, total and page count", async () => {
    const { runs, pages, title, producer, creationDate } = await pdfText(await toPdf(sample()));
    for (const s of [
      "ScaleX",
      "Money in and out",
      "Kovács Pékség Kft.",
      "November 2026 · Made on 28 Dec 2026",
      "3 Nov 2026",
      "Counter sales",
      "You skipped this",
      "Total",
      "Page 1 of 1",
    ]) {
      expect(runs, s).toContain(s);
    }
    expect(runs.filter((r) => r === cellWords(cash(1_234_500, "HUF"), "en"))).toHaveLength(2);
    expect([pages, title, producer]).toEqual([1, "Money in and out", "ScaleX"]);
    expect(creationDate?.toISOString()).toBe("2026-12-28T09:30:00.000Z");
  });

  it("prints every language's letters, none as a question mark", async () => {
    const words = {
      en: "Bread & butter",
      "hu-HU": "Őszi árvíztűrő tükörfúrógép",
      "de-DE": "Größe übermäßig",
      "es-ES": "¿Señal pequeña?",
      "fr-FR": "Où êtes-vous, cœur",
      "ru-RU": "Съешь ещё булок",
      "zh-Hans": "婚礼蛋糕，三层（上海）",
    } as const;
    for (const locale of LOCALES) {
      const { runs } = await pdfText(
        await toPdf(sample({ locale, title: words[locale], period: "" })),
      );
      const whole = runs.join("");
      expect(whole, locale).toContain(words[locale]);
      expect(whole.replaceAll(words[locale], ""), locale).not.toMatch(/[?�]/);
      expect(whole, locale).toContain(FILE_WORDS[locale].page(1, 1));
    }
  });

  it("prints a Chinese name in an English file, and an emoji as a question mark", async () => {
    const rows = [[date("2026-11-03"), text("晨光面包店 😀 café"), number(1)]];
    const { runs } = await pdfText(await toPdf(sample({ sections: [{ ...section!, rows }] })));
    expect(runs.join("")).toContain("晨光面包店 ? café");
    expect(isChinese("晨")).toBe(true);
    expect(isChinese("a")).toBe(false);
    expect(isChinese("한")).toBe(false);
  });

  it("can write every currency there is", async () => {
    const rows = CURRENCY_ROWS.map((c) => [
      date("2026-11-03"),
      text("Sale"),
      cash(123_456, c.code),
    ]);
    const { runs } = await pdfText(await toPdf(sample({ sections: [{ ...section!, rows }] })));
    expect(runs.filter((r) => r.includes("?"))).toEqual([]);
  });

  it("repeats the heading on each page and keeps every row whole", async () => {
    const name = "A longer line about what this was for, so that it takes two lines in its column";
    const rows = Array.from({ length: 90 }, (_, i) => [
      date("2026-11-03"),
      text(`${i}: ${name}, and where it went after that, and who asked for it in the first place`),
      cash(100 * i, "EUR"),
    ]);
    const { pages, placed } = await pdfText(
      await toPdf(sample({ sections: [{ columns: section!.columns, rows }] })),
    );
    expect(pages).toBeGreaterThan(2);
    const heads = placed.filter((r) => r.text === "What for").map((r) => r.page);
    expect(heads).toEqual(Array.from({ length: pages }, (_, i) => i + 1));
    for (let p = 1; p <= pages; p++) {
      const on = placed.filter((r) => r.page === p).map((r) => r.text);
      expect(on.at(-1)).toBe(`Page ${p} of ${pages}`);
      // A row's first line and its last are on the same page.
      expect(on.filter((t) => /^\d+: A longer/.test(t)).length).toBe(
        on.filter((t) => t.endsWith("first place")).length,
      );
    }
    // Nothing is drawn below the foot or above the page.
    expect(Math.min(...placed.map((r) => r.y))).toBeGreaterThan(20);
    expect(Math.max(...placed.map((r) => r.y))).toBeLessThan(842);
  });

  it("never leaves the last row alone on a page, whatever the length", async () => {
    for (let n = 24; n <= 34; n++) {
      const rows = Array.from({ length: n }, (_, i) => [
        date("2026-11-03"),
        text(`Sale ${i}`),
        cash(i, "EUR"),
      ]);
      const { pages, placed } = await pdfText(
        await toPdf(sample({ sections: [{ columns: section!.columns, rows }] })),
      );
      const last = placed.filter((r) => r.page === pages && r.text.startsWith("Sale "));
      expect(last.length, `${n} rows`).toBeGreaterThanOrEqual(3);
    }
  });

  it("carries a row taller than a page over to the next, losing none of it", async () => {
    const name = Array.from({ length: 900 }, (_, i) => `word${i}`).join(" ");
    const { pages, runs } = await pdfText(
      await toPdf(
        sample({ sections: [{ ...section!, rows: [[gap("?"), text(name), number(1)]] }] }),
      ),
    );
    expect(pages).toBeGreaterThan(1);
    const whole = runs.join(" ");
    for (const i of [0, 450, 899]) expect(whole).toContain(`word${i}`);
  });

  it("turns on its side for a table too wide to stand", async () => {
    const columns = Array.from({ length: 12 }, (_, i) => ({ key: `${i}`, label: `Column ${i}` }));
    const rows = [columns.map(() => cash(123_456_789_00, "EUR"))];
    const size = async (bytes: Uint8Array) =>
      (await PDFDocument.load(bytes)).getPages()[0]!.getSize();
    const turned = await size(await toPdf(sample({ sections: [{ columns, rows }] })));
    expect(turned.width).toBeGreaterThan(turned.height);
    const upright = await size(await toPdf(sample()));
    expect(upright.width).toBeLessThan(upright.height);
  });

  it("says so when there are no rows, and shows facts with their gaps", async () => {
    const { runs } = await pdfText(
      await toPdf(
        sample({
          facts: [
            { label: "Money in", value: cash(0, "EUR") },
            { label: "Money out", value: gap("Not known yet") },
            { label: "Notes", value: text("A long answer. ".repeat(20)) },
          ],
          sections: [{ columns: section!.columns, rows: [] }],
        }),
      ),
    );
    for (const s of ["Nothing here yet", "€0.00", "Not known yet", "Notes"]) {
      expect(runs).toContain(s);
    }
  });

  it("writes 5,000 rows, and the same bytes for the same doc", async () => {
    const rows = Array.from({ length: 5_000 }, (_, i) => [
      date("2026-11-03"),
      text(`Sale ${i}`),
      cash(i, "EUR"),
    ]);
    const bytes = await toPdf(sample({ sections: [{ ...section!, rows }] }));
    const { runs } = await pdfText(bytes);
    expect(runs.filter((r) => r.startsWith("Sale "))).toHaveLength(5_000);
    expect(Buffer.from(await toPdf(sample())).equals(Buffer.from(await toPdf(sample())))).toBe(
      true,
    );
  }, 60_000);

  it("refuses a doc with a cell missing", async () => {
    await expect(
      toPdf(sample({ sections: [{ ...section!, rows: [[text("one")]] }] })),
    ).rejects.toThrow(/cells for 3 columns/);
  });
});
