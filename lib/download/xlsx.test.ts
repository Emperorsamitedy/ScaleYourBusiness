import { describe, expect, it } from "vitest";
import { ALL_LOCALES, LOCALES } from "../i18n/locales";
import { markPng } from "./brand";
import { all, one, parseXml, readXlsx, unzip } from "./read-xlsx.test-util";
import { cash, date, gap, number, percent, sample, text } from "./sample.test-util";
import type { Cell } from "./types";
import {
  columnName,
  dateSerial,
  moneyFormat,
  percentValue,
  sheetName,
  toXlsx,
  xmlText,
} from "./xlsx";
import { crc32, zip } from "./zip";

/** One table of one column, and the cell under its heading. */
function only(cell: Cell, locale = sample().locale) {
  const book = readXlsx(
    toXlsx(
      sample({ locale, sections: [{ columns: [{ key: "a", label: "Head" }], rows: [[cell]] }] }),
    ),
  );
  const sheet = book.sheets[0]!;
  const row = Number(sheet.find("Head")!.slice(1)) + 1;
  return sheet.cells.get(`A${row}`)!;
}

describe("the zip and the XML", () => {
  it("counts the known checksum and reads back what it wrote", () => {
    expect(crc32(Buffer.from("123456789"))).toBe(0xcbf43926);
    const bytes = zip([{ name: "a/b.txt", data: Buffer.from("árvíz") }], new Date("2026-12-28"));
    expect(unzip(bytes).get("a/b.txt")!.toString()).toBe("árvíz");
    bytes[bytes.length - 30]! ^= 0xff;
    expect(() => unzip(bytes)).toThrow();
    expect(() => zip([{ name: "á", data: Buffer.from("") }], new Date())).toThrow(/ASCII/);
  });

  it("escapes what XML would read, and drops what it forbids", () => {
    expect(xmlText(`<a & "b">`)).toBe("&lt;a &amp; &quot;b&quot;&gt;");
    expect(xmlText("a\u0000b\u000bc\ud800d\uffff\r\ne\tf😀")).toBe("abcd\ne\tf😀");
  });

  it("the reader these tests use refuses broken XML", () => {
    expect(() => parseXml("<a><b></a></b>")).toThrow();
    expect(() => parseXml("<a>1 & 2</a>")).toThrow();
    expect(() => parseXml('<a b="1" b="2"/>')).toThrow();
  });
});

describe("money", () => {
  it("is a number from the integer's own digits, in its currency's format", () => {
    const huf = only(cash(412_350_000, "HUF"));
    expect([huf.raw, huf.format]).toEqual(["4123500", '#,##0"\u00a0"[$Ft]']);
    const eur = only(cash(-12_050, "EUR"));
    expect([eur.raw, eur.format]).toEqual(["-120.5", "[$€]#,##0.00"]);
    const jpy = only(cash(45_000, "JPY"));
    expect([jpy.raw, jpy.format]).toEqual(["45000", "[$¥]#,##0"]);
    expect(only(cash(1_234_567, "KWD")).raw).toBe("1234.567");
    expect(only(cash(5, "EUR")).raw).toBe("0.05");
    // As a float divided by a hundred this would lose its last digit.
    expect(only(cash(9_007_199_254_740_991, "EUR")).raw).toBe("90071992547409.91");
  });

  it("puts the sign where the reader's language does, unless the currency has its own way", () => {
    expect(ALL_LOCALES.map((l) => moneyFormat("EUR", l))).toEqual([
      "[$€]#,##0.00",
      '#,##0.00"\u00a0"[$EUR]',
      '#,##0.00"\u00a0"[$€]',
      '#,##0.00"\u00a0"[$€]',
      '#,##0.00"\u00a0"[$€]',
      '#,##0.00"\u00a0"[$€]',
      "[$€]#,##0.00",
    ]);
    expect(new Set(ALL_LOCALES.map((l) => moneyFormat("HUF", l))).size).toBe(1);
  });

  it("keeps each currency its own in one column", () => {
    const book = readXlsx(
      toXlsx(
        sample({
          sections: [
            {
              columns: [{ key: "a", label: "Head" }],
              rows: [[cash(100, "HUF")], [cash(100, "EUR")], [cash(100, "JPY")]],
            },
          ],
        }),
      ),
    );
    const cells = [...book.sheets[0]!.cells.values()].filter((c) => typeof c.value === "number");
    expect(cells.map((c) => c.value)).toEqual([1, 1, 100]);
    expect(new Set(cells.map((c) => c.format)).size).toBe(3);
  });

  it("refuses a currency that isn't one", () => {
    expect(() => toXlsx(sample({ facts: [{ label: "x", value: cash(1, "zz") }] }))).toThrow();
  });
});

describe("dates, percents and numbers", () => {
  it("counts days as Excel does", () => {
    expect(dateSerial("2026-11-03")).toBe(46_329);
    expect(dateSerial("1900-03-01")).toBe(61);
    expect(dateSerial("2026-11-03T23:59:00Z")).toBe(46_329);
  });

  it("isn't fooled by what isn't one whole real day", () => {
    for (const s of ["2026-11", "2026", "2026-02-31", "1899-01-01", "soon", ""]) {
      expect(dateSerial(s), s).toBeNull();
    }
    expect(only(date("2026-11")).value).toBe("Nov 2026");
    expect(only(date("soon")).value).toBe("soon");
  });

  it("writes a day the way each language does", () => {
    for (const l of ALL_LOCALES) {
      const c = only(date("2026-11-03"), l);
      expect(c.value, l).toBe(46_329);
      expect(c.format, l).toMatch(/y{4}/);
      expect(c.format.indexOf("y") < c.format.indexOf("m"), l).toBe(
        l === "hu-HU" || l === "zh-Hans",
      );
    }
  });

  it("moves a percent's mark without a float's tail", () => {
    expect([12.5, 14.3, 7, 100, 0, -3.25, 0.5, 250].map(percentValue)).toEqual([
      "0.125",
      "0.143",
      "0.07",
      "1",
      "0",
      "-0.0325",
      "0.005",
      "2.5",
    ]);
    expect(only(percent(12.5))).toMatchObject({ raw: "0.125", format: "0.0%" });
    expect(only(number(1234.5))).toMatchObject({ raw: "1234.5", format: "#,##0.0" });
    expect(only(number(3, 2))).toMatchObject({ raw: "3", format: "#,##0.00" });
  });
});

describe("text and gaps", () => {
  it("never lets text become a formula", () => {
    for (const s of ["=1+1", "+36 1 234", "-5", "@SUM(A1)", '=HYPERLINK("http://x","y")']) {
      expect(only(text(s)), s).toMatchObject({ value: s, quoted: true });
    }
    expect(only(text("Bread")).quoted).toBe(false);
    const xml = unzip(toXlsx(sample({ title: "=1+1" }))).get("xl/worksheets/sheet1.xml")!;
    expect(xml.toString()).not.toContain("<f");
  });

  it("says a gap in grey words, and leaves a zero a zero", () => {
    const c = only(gap("Not known yet"));
    expect(c.value).toBe("Not known yet");
    expect(c.color).not.toBe(only(text("x")).color);
    expect(only(number(0)).value).toBe(0);
  });

  it("keeps text that looks like Excel's own code, and cuts at Excel's limit", () => {
    expect(only(text("_x0041_")).value).toBe("_x005F_x0041_");
    const long = only(text("é".repeat(40_000))).value as string;
    expect(long).toHaveLength(32_767);
    expect(long.endsWith("…")).toBe(true);
  });
});

describe("the sheets", () => {
  it("names them as Excel allows, each unlike the others", () => {
    const none = new Set<string>();
    expect(sheetName("Money: in/out [2026]?", none, "x")).toBe("Money in out 2026");
    expect(sheetName("'quoted'", none, "x")).toBe("quoted");
    expect(sheetName("  ", none, "Fallback")).toBe("Fallback");
    expect(sheetName("History", none, "x")).toBe("ScaleX History");
    const long = "A very long name that goes on and on";
    expect(sheetName(long, none, "x")).toHaveLength(31);
    const second = sheetName(long, new Set([sheetName(long, none, "x").toLowerCase()]), "x");
    expect(second.length).toBeLessThanOrEqual(31);
    expect(second).toMatch(/ \(2\)$/);
    expect(sheetName("MONEY", new Set(["money"]), "x")).toBe("MONEY (2)");
    expect(sheetName("😀".repeat(20), none, "x")).toBe("😀".repeat(15));
  });

  it("counts columns past Z", () => {
    expect([0, 25, 26, 701, 702].map(columnName)).toEqual(["A", "Z", "AA", "ZZ", "AAA"]);
  });

  it("carries the brand, the title, the business, the period and the day it was made", () => {
    const book = readXlsx(toXlsx(sample()));
    const s = book.sheets[0]!;
    expect(book.sheets).toHaveLength(1);
    expect([1, 3, 4, 5].flatMap((n) => s.row(n))).toEqual([
      "ScaleX",
      "Money in and out",
      "Kovács Pékség Kft.",
      "November 2026 · Made on 28 Dec 2026",
    ]);
    expect(book.parts.get("xl/media/mark.png")!.subarray(1, 4).toString()).toBe("PNG");
    expect(Buffer.from(markPng()).equals(book.parts.get("xl/media/mark.png")!)).toBe(true);
  });

  it("freezes the heading, filters the rows without the total, and prints on A4's width", () => {
    const book = readXlsx(toXlsx(sample()));
    const s = book.sheets[0]!;
    const head = Number(s.find("Day")!.slice(1));
    expect(one(s.xml, "pane")!.attrs).toMatchObject({ ySplit: String(head), state: "frozen" });
    expect(one(s.xml, "autoFilter")!.attrs.ref).toBe(`A${head}:C${head + 2}`);
    expect(s.find("Total")).toBe(`A${head + 3}`);
    expect(one(s.xml, "pageSetup")!.attrs).toMatchObject({
      paperSize: "9",
      fitToWidth: "1",
      fitToHeight: "0",
    });
    expect(book.names.map((n) => n.name)).toEqual(["_xlnm._FilterDatabase", "_xlnm.Print_Titles"]);
    expect(book.names[1]!.value).toBe(`'Money in and out'!$${head}:$${head}`);
  });

  it("gives several sections a sheet each, and many facts one of their own", () => {
    const [section] = sample().sections;
    const facts = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ label: `Fact ${i}`, value: number(i) }));
    const two = [
      { ...section!, title: "In & out" },
      { ...section!, title: "in & OUT" },
    ];
    const few = readXlsx(toXlsx(sample({ sections: two, facts: facts(3) })));
    expect(few.sheets.map((s) => s.name)).toEqual(["In & out", "in & OUT (2)"]);
    expect(few.sheets[0]!.find("Fact 2")).toBeDefined();
    expect(few.sheets[1]!.find("Fact 2")).toBeUndefined();
    const many = readXlsx(toXlsx(sample({ sections: two, facts: facts(9) })));
    expect(many.sheets.map((s) => s.name)).toEqual([
      "Money in and out",
      "In & out",
      "in & OUT (2)",
    ]);
    expect(one(many.sheets[0]!.xml, "pane")).toBeUndefined();
  });

  it("says so when there are no rows, with nothing to filter", () => {
    const [section] = sample().sections;
    const s = readXlsx(toXlsx(sample({ sections: [{ columns: section!.columns, rows: [] }] })))
      .sheets[0]!;
    expect(s.find("Nothing here yet")).toBeDefined();
    expect(one(s.xml, "autoFilter")).toBeUndefined();
  });

  it("writes 5,000 rows, each cell in its place", () => {
    const [section] = sample().sections;
    const rows = Array.from({ length: 5_000 }, (_, i) => [
      date("2026-11-03"),
      text(`Sale ${i}`),
      cash(i, "EUR"),
    ]);
    const bytes = toXlsx(sample({ sections: [{ ...section!, rows }] }));
    const s = readXlsx(bytes).sheets[0]!;
    expect(all(s.xml, "row").length).toBeGreaterThan(5_000);
    const last = s.find("Sale 4999")!;
    expect(s.cells.get(last.replace("B", "C"))!.raw).toBe("49.99");
    expect(bytes.length).toBeLessThan(600_000);
  });

  it("holds a very long name within its column and the row's tallest height", () => {
    const [section] = sample().sections;
    const name = "Hand-made walnut serving board ".repeat(200);
    const s = readXlsx(
      toXlsx(sample({ sections: [{ ...section!, rows: [[gap("?"), text(name), number(1)]] }] })),
    ).sheets[0]!;
    expect(s.find(name)).toBeDefined();
    expect(Math.max(...all(s.xml, "col").map((c) => Number(c.attrs.width)))).toBeLessThan(60);
    expect(Math.max(...all(s.xml, "row").map((r) => Number(r.attrs.ht)))).toBeLessThanOrEqual(409);
  });

  it("makes a whole file in every language, the same one twice", () => {
    for (const locale of LOCALES) {
      const doc = sample({ locale });
      const bytes = toXlsx(doc);
      expect(readXlsx(bytes).sheets, locale).toHaveLength(1);
      expect(Buffer.from(toXlsx(doc)).equals(Buffer.from(bytes)), locale).toBe(true);
    }
  });
});
