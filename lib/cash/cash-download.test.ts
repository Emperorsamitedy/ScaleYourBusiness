// TASKS-TEDI 129: the cash forecast as a document.

import { describe, expect, it } from "vitest";
import { weekRows } from "../../components/cash/cash-view";
import { howOften } from "../economics/how-often";
import { trFor } from "../i18n/server-tr";
import { cashDoc } from "./cash-download";
import { baseInputs, cost } from "./fixtures";
import { forecastCash } from "./model";

const ready = (costs = [cost("Rent", 800, "monthly")]) => {
  const f = forecastCash(baseInputs({ costs }));
  if (f.status !== "ready") throw new Error("the fixture forecasts");
  return f;
};
const doc = (f = ready()) =>
  cashDoc({
    f,
    business: "Fernhill",
    now: new Date("2026-10-27T10:00:00Z"),
    locale: "en",
    words: {
      cash: trFor("en", "cash", "Lex"),
      plain: trFor("en", "cash.plain", "Lex"),
      tr: trFor("en", "exports"),
    },
  });

describe("cashDoc", () => {
  it("has every week, each amount a range in whole units and one currency", () => {
    const f = ready();
    const weeks = doc(f).sections[0]!;
    expect(weeks.rows).toHaveLength(f.weeks.length);
    for (const row of weeks.rows) {
      for (const cell of row.slice(1)) {
        expect(cell).toMatchObject({ kind: "money", currency: "EUR" });
        const minor = (cell as { amount_minor: number }).amount_minor;
        expect(Number.isSafeInteger(minor)).toBe(true);
        expect(Math.abs(minor % 100)).toBe(0);
      }
    }
    const left = weeks.rows.at(-1)!.slice(5) as { amount_minor: number }[];
    expect(Math.abs(left[0]!.amount_minor - f.end.low)).toBeLessThanOrEqual(50);
    expect(Math.abs(left[1]!.amount_minor - f.end.high)).toBeLessThanOrEqual(50);
  });

  it("never shows costs nobody listed as a zero, and never hides a listed one", () => {
    const outs = (d: ReturnType<typeof doc>) => d.sections[0]!.rows.map((r) => r[3]!);
    expect(new Set(outs(doc(ready([]))).map((c) => JSON.stringify(c)))).toEqual(
      new Set([JSON.stringify({ kind: "gap", text: "None counted" })]),
    );
    expect(ready([]).sources.find((x) => x.key === "fixed")?.value).toBe("none counted");
    expect(ready([]).sources.find((x) => x.key === "variable")?.value).toBe("none counted");
    expect(outs(doc()).every((c) => c.kind === "money")).toBe(true);
    expect(ready().sources.find((x) => x.key === "fixed")?.value).toContain("800");
  });

  it("says the same figures as the week-by-week table on the page", () => {
    const f = ready([cost("Rent", 800, "monthly"), cost("Insurance", 620, "annual")]);
    const digits = (s: string) =>
      s.match(/-?[\d,]+/g)?.map((x) => Number(x.replace(/,/g, ""))) ?? [];
    const screen = weekRows(f);
    doc(f).sections[0]!.rows.forEach((row, i) => {
      const units = row.slice(1).map((c) => (c as { amount_minor: number }).amount_minor / 100);
      const said = [screen[i]!.money_in, screen[i]!.going_out, screen[i]!.balance];
      said.forEach((text, k) => {
        const pair = [...new Set(units.slice(k * 2, k * 2 + 2))].sort((a, b) => a - b);
        expect([...new Set(digits(text))], `${screen[i]!.week}: ${text}`).toEqual(pair);
      });
    });
    expect(weekRows(ready([]))[0]!.going_out).toBe("none counted");
  });

  it("states what it is built on, each assumption named, and that it is a planning aid", () => {
    const f = ready();
    const d = doc(f);
    const of = (title: string) => d.sections.find((x) => x.title === title);
    expect(of("What this is built on")?.rows).toHaveLength(f.sources.length);
    expect(f.assumptions.length).toBeGreaterThan(0);
    expect(of("What Lex assumes")?.rows.map((r) => (r[0] as { text: string }).text)).toEqual(
      f.assumptions,
    );
    expect(d.foot).toMatch(/planning aid/);
  });

  it("gives a cost counted week by week its week, and a dated one its day", () => {
    const often = howOften({ code: "other", label_raw: "every Friday" });
    const cleaner = { ...cost("Cleaner", 60, "monthly"), cadence: null, often };
    const d = doc(ready([cost("Rent", 800, "monthly"), cleaner]));
    const bills = d.sections.find((x) => x.columns.some((c) => c.key === "bill"))!.rows;
    const days = (name: string) =>
      bills.filter((r) => (r[1] as { text: string }).text === name).map((r) => r[0]!);
    expect(days("Cleaner")).toHaveLength(13);
    expect(days("Cleaner")[0]).toEqual({ kind: "text", text: "Week of 27 Oct" });
    expect(days("Cleaner").every((c) => c.kind === "text")).toBe(true);
    expect(days("Rent").every((c) => c.kind === "date")).toBe(true);
  });

  it("shows what the owner keeps only when they said so", () => {
    expect(doc().facts?.some((x) => x.label === "What you want to keep")).toBe(true);
    const f = forecastCash(baseInputs({ buffer: { status: "missing" } }));
    if (f.status !== "ready") throw new Error("still forecasts without a buffer");
    expect(doc(f).facts?.some((x) => x.label === "What you want to keep")).toBe(false);
  });
});
