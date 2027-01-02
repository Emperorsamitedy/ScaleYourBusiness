// When the next summary goes, as Settings says it (TASKS-TEDI 30, 31): held to
// the schedule itself, counted on the business's own calendar, and said with
// the right plural in every language. Pure: no database.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { WARNING_LINES } from "../../components/watch/WatchScreen";
import type { AppLocale } from "../i18n/locales";
import { LOCALES } from "../i18n/locales";
import { trFor } from "../i18n/server-tr";
import { WARNING_KINDS } from "../push/plan";
import { SUMMARY_RUN, nextSummary } from "./next";

const at = (iso: string) => new Date(iso);

describe("nextSummary", () => {
  it("is the schedule vercel.json runs the weekly beat on", () => {
    const { crons } = JSON.parse(readFileSync("vercel.json", "utf8")) as {
      crons: { path: string; schedule: string }[];
    };
    expect(crons.find((c) => c.path === "/api/cron/weekly-watch")?.schedule).toBe(
      `0 ${SUMMARY_RUN.hour} * * ${SUMMARY_RUN.weekday}`,
    );
  });

  it("counts whole days to the next Monday, today and tomorrow included", () => {
    // 2026-12-25 is a Friday, 2026-12-28 the Monday after it.
    expect(nextSummary(at("2026-12-25T12:00:00Z"), "Europe/Budapest")).toEqual({
      weekday: "monday",
      in_days: 3,
    });
    expect(nextSummary(at("2026-12-27T12:00:00Z"), "Europe/Budapest").in_days).toBe(1);
    expect(nextSummary(at("2026-12-28T05:59:00Z"), "Europe/Budapest").in_days).toBe(0);
    // Once it has run, the next one is a week away, not today again.
    expect(nextSummary(at("2026-12-28T06:00:00Z"), "Europe/Budapest").in_days).toBe(7);
  });

  it("uses the business's own day, not the server's", () => {
    // 23:30 UTC on Sunday is already Monday in Budapest, and still Sunday in London.
    expect(nextSummary(at("2026-12-27T23:30:00Z"), "Europe/Budapest").in_days).toBe(0);
    expect(nextSummary(at("2026-12-27T23:30:00Z"), "Europe/London").in_days).toBe(1);
    // In Los Angeles the run falls on Sunday evening.
    expect(nextSummary(at("2026-12-25T20:00:00Z"), "America/Los_Angeles")).toEqual({
      weekday: "sunday",
      in_days: 2,
    });
  });
});

describe("the line on Settings", () => {
  const say = (locale: AppLocale, days: number, day = "monday") =>
    trFor(locale, "watch.summary")("next", { day, days });

  it("reads naturally for today, tomorrow and later", () => {
    expect(say("en", 0)).toBe("Every Monday, next one today.");
    expect(say("en", 1)).toBe("Every Monday, next one tomorrow.");
    expect(say("en", 3)).toBe("Every Monday, next in 3 days.");
    expect(say("en", 2, "sunday")).toBe("Every Sunday, next in 2 days.");
    expect(say("hu-HU", 3)).toBe("Minden hétfőn, legközelebb 3 nap múlva.");
    expect(say("hu-HU", 1)).toBe("Minden hétfőn, legközelebb holnap.");
    expect(say("ru-RU", 2)).toContain("2 дня");
    expect(say("ru-RU", 5)).toContain("5 дней");
  });

  it("says the number in every language, and never for today", () => {
    for (const l of LOCALES) {
      for (const n of [2, 3, 4, 5, 6, 7]) expect(say(l, n), `${l} ${n}`).toContain(String(n));
      expect(say(l, 0), l).not.toMatch(/\d/);
      expect(say(l, 1), l).not.toMatch(/\d/);
    }
  });

  it("lists exactly the warnings the code emails about, in every language", () => {
    expect([...WARNING_LINES].sort()).toEqual([...WARNING_KINDS].sort());
    for (const l of LOCALES) {
      const tr = trFor(l, "watch.summary");
      for (const k of WARNING_KINDS) expect(tr(`warning.${k}`), `${l} ${k}`).not.toContain(".");
    }
  });
});
