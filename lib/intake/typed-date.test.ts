// TASKS-TEDI 43: dates as people write them. Every example a tester typed
// and was refused, the ways each language writes a date, and what is never
// guessed.

import { describe, expect, it } from "vitest";
import { earliestDay } from "../core/iso";
import { partialDate } from "../i18n/format";
import type { AppLocale } from "../i18n/locales";
import { LOCALES } from "../i18n/locales";
import { localToday, readTypedDate, todayInZone } from "./typed-date";

const TODAY = "2026-12-25";
const read = (raw: string, locale: AppLocale = "en", today = TODAY) =>
  readTypedDate(raw, { today, locale });
const dateOf = (raw: string, locale: AppLocale = "en", today = TODAY): string | null => {
  const r = read(raw, locale, today);
  return r.kind === "value" ? r.date : null;
};

describe("the dates the testers typed", () => {
  it("are all read, each as precisely as it was said", () => {
    expect(dateOf("today")).toBe("2026-12-25");
    expect(dateOf("dec 23")).toBe("2026-12-23");
    expect(dateOf("december 23")).toBe("2026-12-23");
    expect(dateOf("2026.12.23")).toBe("2026-12-23");
    expect(dateOf("2026 december")).toBe("2026-12");
  });
});

describe("a date said by its distance", () => {
  it("counts from the person's own day, in every language", () => {
    const same: Record<string, string[]> = {
      "2026-12-25": ["today", "heute", "hoy", "aujourd’hui", "ma", "сегодня", "今天"],
      "2026-12-24": ["Yesterday", "gestern", "ayer", "hier", "tegnap", "вчера", "昨天"],
      "2026-12-22": ["3 days ago", "vor drei Tagen", "hace 3 días", "il y a 3 jours"],
      "2026-12-11": ["two weeks ago", "vor 2 Wochen", "két hete", "2 недели назад", "两周前"],
      "2026-11": ["last month", "letzten Monat", "el mes pasado", "le mois dernier"],
      "2026-10": [
        "2 months ago",
        "két hónapja",
        "2 hónappal ezelőtt",
        "2 месяца назад",
        "两个月前",
      ],
      "2025": ["last year", "letztes Jahr", "año pasado", "l'année dernière", "tavaly", "去年"],
      "2023": ["3 years ago", "vor 3 Jahren", "hace tres años", "il y a 3 ans", "3 éve", "3年前"],
    };
    for (const [date, ways] of Object.entries(same)) {
      for (const said of ways) expect(dateOf(said), said).toBe(date);
    }
    expect(dateOf("múlt hónapban", "hu-HU")).toBe("2026-11");
    expect(dateOf("год назад", "ru-RU")).toBe("2025");
  });

  it("crosses a month and a year where the calendar does", () => {
    expect(dateOf("yesterday", "en", "2027-01-01")).toBe("2026-12-31");
    expect(dateOf("last month", "en", "2027-01-31")).toBe("2026-12");
  });
});

describe("orders, separators and month names", () => {
  it("reads one date however it is written", () => {
    for (const said of [
      ...["2026-12-23", "2026/12/23", "2026. 12. 23.", "2026 12 23", "20261223", "23.12.2026"],
      ...[
        "23/12/2026",
        "12/23/2026",
        "23-12-2026",
        "23 dec 2026",
        "Dec 23, 2026",
        "23rd of December 2026",
      ],
      ...[
        "december 23rd 2026",
        "23dec2026",
        "2026 dec 23",
        "23. Dezember 2026",
        "23 de diciembre de 2026",
      ],
      ...["23 décembre 2026", "2026. december 23.", "2026. december 23-án", "23 декабря 2026 г."],
      ...["2026年12月23日", "2026年十二月23日"],
    ]) {
      expect(dateOf(said), said).toBe("2026-12-23");
    }
    expect(dateOf("le 1er mars 2024", "fr-FR")).toBe("2024-03-01");
  });

  it("keeps a month a month and a year a year: no day is made up", () => {
    for (const said of [
      ...["2021-03", "03/2021", "2021.3", "march 2021", "Mar 2021", "März 2021", "marzo de 2021"],
      ...[
        "mars 2021",
        "2021 március",
        "2021 márciusában",
        "2021. márciusban",
        "март 2021",
        "в марте 2021 года",
      ],
      ...["2021年3月", "since march 2021"],
    ]) {
      expect(dateOf(said), said).toBe("2021-03");
    }
    for (const said of ["2019", "in 2019", "2019-ben", "2019 óta", "2019年", "в 2019 году"]) {
      expect(dateOf(said), said).toBe("2019");
    }
  });

  it("takes the latest one that has happened when no year is given", () => {
    expect(dateOf("dec 28")).toBe("2025-12-28");
    expect(dateOf("december")).toBe("2026-12");
    expect(dateOf("march", "en", "2026-02-10")).toBe("2025-03");
    expect(dateOf("feb 29")).toBe("2024-02-29");
    expect(dateOf("12月23日", "zh-Hans")).toBe("2026-12-23");
  });
});

describe("a date that reads two ways", () => {
  it("follows the person's language, and gives the other reading to correct it with", () => {
    for (const locale of ["en", "de-DE", "es-ES", "fr-FR", "ru-RU", "hu-HU"] as const) {
      expect(read("03/04/2026", locale)).toEqual({
        kind: "value",
        date: "2026-04-03",
        others: ["2026-03-04"],
      });
    }
    expect(read("03/04/2026", "zh-Hans")).toMatchObject({
      date: "2026-03-04",
      others: ["2026-04-03"],
    });
    // Without a year, Hungarian says the month first. March 2004 is offered too.
    expect(read("03.04", "hu-HU")).toMatchObject({
      date: "2026-03-04",
      others: ["2026-04-03", "2004-03"],
    });
    expect(read("03.04", "de-DE")).toMatchObject({
      date: "2026-04-03",
      others: ["2026-03-04", "2004-03"],
    });
    expect(read("23.12.10", "hu-HU")).toMatchObject({ date: "2023-12-10" });
    expect(read("23.12.10", "de-DE")).toMatchObject({ date: "2010-12-23", others: ["2023-12-10"] });
  });

  it("says when 'dec 23' could be December 2023, and an apostrophe settles it", () => {
    expect(read("dec 23")).toEqual({ kind: "value", date: "2026-12-23", others: ["2023-12"] });
    expect(read("Dec '23")).toEqual({ kind: "value", date: "2023-12", others: [] });
  });

  it("reads a month and a two-figure year as that month, and offers the day", () => {
    for (const locale of LOCALES) {
      for (const said of ["03/21", "03.21", "3-21"]) {
        expect(read(said, locale), `${locale} ${said}`).toEqual({
          kind: "value",
          date: "2021-03",
          others: ["2026-03-21"],
        });
      }
    }
    expect(read("12/24")).toEqual({ kind: "value", date: "2024-12", others: ["2026-12-24"] });
    expect(read("11/19")).toEqual({ kind: "value", date: "2019-11", others: ["2026-11-19"] });
    expect(read("06/98")).toEqual({ kind: "value", date: "1998-06", others: [] });
    expect(read("10/10")).toEqual({ kind: "value", date: "2026-10-10", others: ["2010-10"] });
  });

  it("offers no month that hasn't begun, and none where the first figure is no month", () => {
    expect(read("12/26", "en", "2026-11-01")).toEqual({
      kind: "value",
      date: "2025-12-26",
      others: [],
    });
    expect(read("21/03")).toEqual({ kind: "value", date: "2026-03-21", others: [] });
  });

  it("offers nothing else when only one reading is a real date", () => {
    expect(read("23/12/2026")).toMatchObject({ others: [] });
    expect(read("2026.03.04")).toMatchObject({ date: "2026-03-04", others: [] });
  });
});

describe("a question that asks for the day", () => {
  const day = (raw: string) => readTypedDate(raw, { today: TODAY, locale: "en", precision: "day" });
  it("takes a day, and asks which day when only the month was said", () => {
    expect(day("dec 23")).toEqual({ kind: "value", date: "2026-12-23", others: [] });
    expect(day("december 2026")).toEqual({ kind: "needs_day", date: "2026-12" });
    expect(day("2026")).toEqual({ kind: "needs_day", date: "2026" });
    expect(day("03/21")).toEqual({ kind: "value", date: "2026-03-21", others: [] });
    expect(day("06/98")).toEqual({ kind: "needs_day", date: "1998-06" });
  });
});

describe("what isn't a date", () => {
  it("is never guessed", () => {
    expect(read("  ")).toEqual({ kind: "empty" });
    for (const said of [
      ...["soon", "a while back", "30 february 2026", "2026-13-01", "32/12/2026", "23", "450"],
      ...["around march 2021", "march or april 2021", "1 2 3 4", "?", "last week", "12345"],
    ]) {
      expect(read(said), said).toEqual({ kind: "unreadable" });
    }
  });
});

describe("a date written back", () => {
  it("reads as the same date again, in every language", () => {
    for (const locale of LOCALES) {
      for (const date of ["2026-12-23", "2024-02-29", "2021-03", "2020-05", "2019"]) {
        const words = partialDate(date, locale);
        expect(read(words, locale), `${locale} ${words}`).toEqual({
          kind: "value",
          date,
          others: [],
        });
      }
      for (let m = 1; m <= 12; m++) {
        const date = `2025-${String(m).padStart(2, "0")}`;
        expect(dateOf(partialDate(date, locale), locale), `${locale} ${date}`).toBe(date);
        expect(dateOf(partialDate(date, locale, true), locale), `${locale} ${date}`).toBe(date);
      }
    }
  });

  it("prints a month without a day", () => {
    expect(partialDate("2026-12", "en")).toBe("December 2026");
    expect(partialDate("2026-12", "en", true)).toBe("Dec 2026");
    expect(partialDate("2026-12-23", "en")).toBe("23 December 2026");
    expect(partialDate("2026-12", "hu-HU")).toBe("2026. december");
    expect(partialDate("2026", "hu-HU")).toBe("2026");
  });

  it("counts from the first day it can mean, only for arithmetic", () => {
    expect(earliestDay("2026")).toBe("2026-01-01");
    expect(earliestDay("2026-12")).toBe("2026-12-01");
    expect(earliestDay("2026-12-23")).toBe("2026-12-23");
    expect(earliestDay("soon")).toBeNull();
    expect(earliestDay("2026-02-30")).toBeNull();
    expect(earliestDay(12)).toBeNull();
  });
});

describe("whose day it is", () => {
  it("is the device's own day, and a business's own zone's", () => {
    expect(localToday(new Date(2026, 11, 25, 0, 30))).toBe("2026-12-25");
    const lateUtc = new Date("2026-12-24T23:30:00Z");
    expect(todayInZone("Europe/Budapest", lateUtc)).toBe("2026-12-25");
    expect(todayInZone("America/New_York", lateUtc)).toBe("2026-12-24");
    expect(todayInZone(null, lateUtc)).toBe("2026-12-24");
    expect(todayInZone("Not/AZone", lateUtc)).toBe("2026-12-24");
  });
});
