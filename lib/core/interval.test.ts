import { describe, expect, it } from "vitest";
import type { IntervalUnit } from "./interval";
import { readInterval, timesPerYear } from "./interval";

const READ: readonly [string, number, number, IntervalUnit][] = [
  // English
  ["twice a year", 2, 1, "year"],
  ["every 6 weeks", 1, 6, "week"],
  ["Once every six weeks.", 1, 6, "week"],
  ["3 times a month", 3, 1, "month"],
  ["2x/week", 2, 1, "week"],
  ["every other month", 1, 2, "month"],
  ["weekly", 1, 1, "week"],
  ["twice weekly", 2, 1, "week"],
  ["every quarter", 1, 3, "month"],
  ["every half year", 1, 6, "month"],
  ["every Friday", 1, 1, "week"],
  ["on Mondays and Thursdays", 2, 1, "week"],
  ["every second Friday", 1, 2, "week"],
  ["per month", 1, 1, "month"],
  ["a month", 1, 1, "month"],
  ["/week", 1, 1, "week"],
  // German
  ["zweimal im Jahr", 2, 1, "year"],
  ["alle 6 Wochen", 1, 6, "week"],
  ["jeden Freitag", 1, 1, "week"],
  ["freitags", 1, 1, "week"],
  ["1x pro Monat", 1, 1, "month"],
  ["vierteljährlich", 1, 3, "month"],
  ["6-wöchentlich", 1, 6, "week"],
  ["jedes halbe Jahr", 1, 6, "month"],
  ["pro Monat", 1, 1, "month"],
  // Spanish
  ["dos veces al año", 2, 1, "year"],
  ["cada 6 semanas", 1, 6, "week"],
  ["todos los viernes", 1, 1, "week"],
  ["cada once meses", 1, 11, "month"],
  ["once veces al año", 11, 1, "year"],
  ["una vez por semana", 1, 1, "week"],
  ["al mes", 1, 1, "month"],
  ["por semana", 1, 1, "week"],
  // French
  ["deux fois par an", 2, 1, "year"],
  ["toutes les 6 semaines", 1, 6, "week"],
  ["tous les mois", 1, 1, "month"],
  ["un mois sur deux", 1, 2, "month"],
  ["chaque vendredi", 1, 1, "week"],
  ["par an", 1, 1, "year"],
  // Hungarian
  ["évente kétszer", 2, 1, "year"],
  ["hathetente", 1, 6, "week"],
  ["6 hetente", 1, 6, "week"],
  ["minden 6. héten", 1, 6, "week"],
  ["minden pénteken", 1, 1, "week"],
  ["minden második héten", 1, 2, "week"],
  ["minden hétfőn és csütörtökön", 2, 1, "week"],
  ["hét naponta", 1, 7, "day"],
  ["félévente", 1, 6, "month"],
  ["havi", 1, 1, "month"],
  ["heti", 1, 1, "week"],
  ["évi", 1, 1, "year"],
  ["napi", 1, 1, "day"],
  ["havi kétszer", 2, 1, "month"],
  ["heti 2 alkalommal", 2, 1, "week"],
  // Russian
  ["раз в 6 недель", 1, 6, "week"],
  ["два раза в год", 2, 1, "year"],
  ["каждую пятницу", 1, 1, "week"],
  ["по пятницам", 1, 1, "week"],
  ["раз в полгода", 1, 6, "month"],
  ["ежемесячно", 1, 1, "month"],
  ["в месяц", 1, 1, "month"],
  // Chinese
  ["一年两次", 2, 1, "year"],
  ["每六周一次", 1, 6, "week"],
  ["每周五", 1, 1, "week"],
  ["每周五次", 5, 1, "week"],
  ["每两个月", 1, 2, "month"],
  ["半年一次", 1, 6, "month"],
  ["每十二天", 1, 12, "day"],
];

describe("how often, in the person's own words (data-model §3.4)", () => {
  it.each(READ)("reads %s", (text, times, every, unit) => {
    expect(readInterval(text)).toEqual({
      ok: true,
      interval: { times, every, unit, approx: false },
    });
  });

  it("marks one said with 'about' as an estimate", () => {
    for (const text of ["about every 6 weeks", "etwa alle 6 Wochen", "大约每六周一次"]) {
      const interval = { times: 1, every: 6, unit: "week", approx: true };
      expect(readInterval(text), text).toEqual({ ok: true, interval });
    }
  });

  it.each([
    "two or three times a year",
    "2-3 times a month",
    "every 4 to 6 weeks",
    "at least once a week",
    "zwei bis drei Mal im Monat",
    "2 a 3 veces al mes",
    "deux ou trois fois par an",
    "havonta 2-3 alkalommal",
    "два или три раза в год",
    "一年两三次",
  ])("doesn't pick a figure out of a range: %s", (text) => {
    expect(readInterval(text)).toEqual({ ok: false, reason: "range" });
  });

  it.each([
    "when stock runs low",
    "every week, only in summer",
    "every day except Sunday",
    "nach Bedarf",
    "cuando se acaba",
    "selon les commandes",
    "ha elfogy",
    "по необходимости",
    "看情况",
  ])("says it hangs on something: %s", (text) => {
    expect(readInterval(text)).toEqual({ ok: false, reason: "condition" });
  });

  it.each([
    "",
    "often",
    "twice",
    "6 weeks",
    "per 6 weeks",
    "month",
    "the month",
    "about a month",
    "in a week",
    "6 heti",
    "kéthavi",
    "Friday",
    "biweekly",
    "1.5 times a week",
    "times a year",
    "0 times a year",
    "twice a week and monthly",
    "every Friday at the market",
    "每隔两周",
  ])("refuses what it can't be sure of: %s", (text) => {
    expect(readInterval(text)).toEqual({ ok: false, reason: "unreadable" });
  });

  it("counts a year of it", () => {
    expect(timesPerYear({ times: 2, every: 1, unit: "month" })).toBe(24);
    expect(timesPerYear({ times: 1, every: 6, unit: "week" })).toBeCloseTo(8.67, 2);
  });
});
