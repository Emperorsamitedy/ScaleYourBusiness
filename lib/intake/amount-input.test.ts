// L-2: figures typed the person's way are read exactly, and an ambiguous
// one is never guessed (lib/intake/amount-input.ts).

import { describe, expect, it } from "vitest";
import { num } from "../../components/sheet/num";
import { LOCALES } from "../i18n/locales";
import {
  decimalsOf,
  readBoxFigure,
  readFormFigure,
  readTypedAmount,
  typedDecimal,
} from "./amount-input";

describe("readTypedAmount — every unambiguous convention, in any language", () => {
  it("reads German, French (spaces of every kind), Hungarian and English writing exactly", () => {
    expect(readTypedAmount("1.234,56")).toEqual({ kind: "value", decimal: "1234.56" });
    expect(readTypedAmount("1 234,56")).toEqual({ kind: "value", decimal: "1234.56" });
    expect(readTypedAmount("1 234,56")).toEqual({ kind: "value", decimal: "1234.56" });
    expect(readTypedAmount("1 234,56")).toEqual({ kind: "value", decimal: "1234.56" });
    expect(readTypedAmount("1,234.56")).toEqual({ kind: "value", decimal: "1234.56" });
    expect(readTypedAmount("12,5")).toEqual({ kind: "value", decimal: "12.5" });
    expect(readTypedAmount("12.50")).toEqual({ kind: "value", decimal: "12.5" });
    expect(readTypedAmount("1.234.567")).toEqual({ kind: "value", decimal: "1234567" });
    expect(readTypedAmount("€ 1.234,50")).toEqual({ kind: "value", decimal: "1234.5" });
    expect(readTypedAmount("4 090 Ft")).toEqual({ kind: "value", decimal: "4090" });
    expect(readTypedAmount("-3")).toEqual({ kind: "value", decimal: "-3" });
    expect(readTypedAmount("0")).toEqual({ kind: "value", decimal: "0" });
  });

  it("asks rather than guesses when a lone mark sits before three digits", () => {
    expect(readTypedAmount("1.200")).toEqual({
      kind: "ambiguous",
      grouped: "1200",
      decimal: "1.2",
    });
    expect(readTypedAmount("12,000")).toEqual({
      kind: "ambiguous",
      grouped: "12000",
      decimal: "12",
    });
  });

  it("says when a figure isn't one, and when nothing is typed", () => {
    expect(readTypedAmount("")).toEqual({ kind: "empty" });
    expect(readTypedAmount("   ")).toEqual({ kind: "empty" });
    expect(readTypedAmount("about a thousand")).toEqual({ kind: "unreadable" });
    expect(readTypedAmount("1,23,4")).toEqual({ kind: "unreadable" });
  });

  it("offers the two readings in the person's own writing", () => {
    const r = readTypedAmount("1.200");
    if (r.kind !== "ambiguous") throw new Error("expected ambiguous");
    const show = (d: string) => num(Number(d), decimalsOf(d), "de-DE");
    expect([show(r.grouped), show(r.decimal)]).toEqual(["1.200", "1,2"]);
    const fr = (d: string) => num(Number(d), decimalsOf(d), "fr-FR");
    expect(fr(r.grouped)).toBe("1 200");
  });
});

describe("a figure typed in words (TASKS-TEDI 44)", () => {
  it("is 0 for free, none and their like, in every language", () => {
    for (const said of [
      "free",
      "None yet",
      "még nincs",
      "kostenlos",
      "aucun",
      "бесплатно",
      "免费",
    ]) {
      expect(readTypedAmount(said), said).toEqual({ kind: "value", decimal: "0" });
      expect(readBoxFigure(said, "EUR", "en"), said).toEqual({ kind: "value", decimal: "0" });
      expect(readBoxFigure(said, null, "hu-HU"), said).toEqual({ kind: "value", decimal: "0" });
    }
  });

  it("is never 0 for not sure or n/a, and never a figure without its letters", () => {
    for (const said of ["not sure", "n/a", "nem tudom", "450k", "2 mio", "about 500", "1e5"]) {
      expect(readTypedAmount(said), said).toEqual({ kind: "unreadable" });
      expect(readBoxFigure(said, "EUR", "en"), said).toEqual({ kind: "unreadable" });
    }
  });
});

describe("a box's figure", () => {
  it("takes its own currency's marks, and a percent sign on a plain number", () => {
    expect(readBoxFigure("€500", "EUR", "en")).toEqual({ kind: "value", decimal: "500" });
    expect(readBoxFigure("4 090 Ft", "HUF", "hu-HU")).toEqual({ kind: "value", decimal: "4090" });
    expect(readBoxFigure("4090 HUF", "HUF", "en")).toEqual({ kind: "value", decimal: "4090" });
    expect(readBoxFigure("2,9 %", null, "de-DE")).toEqual({ kind: "value", decimal: "2.9" });
  });

  it("never takes another currency's amount as its own", () => {
    expect(readBoxFigure("$500", "HUF", "hu-HU")).toEqual({ kind: "unreadable" });
    expect(readBoxFigure("500 EUR", "HUF", "en")).toEqual({ kind: "unreadable" });
  });

  it("settles a lone mark the English way on the English form only", () => {
    expect(readFormFigure("12,000", "EUR", "en")).toEqual({ kind: "value", decimal: "12000" });
    expect(readFormFigure("1.200", null, "en")).toEqual({ kind: "value", decimal: "1.2" });
    expect(readFormFigure("1.200", "EUR", "de-DE").kind).toBe("ambiguous");
  });

  it("reads its own writing back as the same figure, in every language", () => {
    for (const locale of LOCALES) {
      for (const d of ["0", "2500", "1234.5", "1.234", "0.125", "-3"]) {
        const read = readFormFigure(typedDecimal(d, locale), "EUR", locale);
        expect(read.kind === "value" && Number(read.decimal), `${locale} ${d}`).toBe(Number(d));
      }
    }
  });
});
