// A cost, an offer and a payment provider in the owner's own words, in the
// cash forecast (TASKS-TEDI 185). What was left out in silence counts now, and
// says so; what can't be counted says its real reason.

import { describe, expect, it } from "vitest";
import { nearestNote } from "../core/own-words";
import type { Facts } from "./inputs";
import { costLines, offerLines } from "./inputs";
import { providersNamed } from "../connectors/wanted-names";
import { baseInputs, cost, offer } from "./fixtures";
import { forecastCash } from "./model";
import type { CashInputs, CashReady } from "./model";
import { PAYOUT_DAYS, payoutFor } from "./payout";
import { defaultChoice } from "./scenarios";

const own = (label_raw: string) => ({ code: "other", label_raw });
const eur = (major: number) => ({ amount_minor: major * 100, currency: "EUR" });
const fact = (value: unknown, source: unknown = { kind: "owner_input" }, note?: string) => ({
  value,
  status: "answered",
  confidence: 0.75,
  source,
  note: note ?? null,
  observed_at: "2026-10-01T00:00:00.000Z",
  recorded_at: "2026-10-01T00:00:00.000Z",
});
const facts = (o: Record<string, unknown>) => new Map(Object.entries(o)) as unknown as Facts;
/** What own words are nearest to: read by ScaleX, or said yes to by the owner. */
const near = (code: string, words: string, confirmed = false) =>
  fact(
    { code },
    confirmed ? { kind: "owner_input" } : { kind: "inferred", derived_from: [], method: "m" },
    nearestNote("same_kind", words),
  );

const line = (o: Record<string, unknown>, bucket: "fixed" | "variable" = "fixed") =>
  costLines(facts(Object.fromEntries(Object.entries(o).map(([k, v]) => [`costs.c1.${k}`, v]))), [
    { id: "c1", bucket },
  ])[0]!;
const run = (over: Partial<CashInputs>): CashReady => {
  const r = forecastCash(baseInputs(over));
  if (r.status !== "ready") throw new Error(r.status);
  return r;
};

describe("a cost line in own words", () => {
  it("is called by its own words for the kind, and never as one with no name", () => {
    const l = line({ category: fact(own("kiln upkeep")), amount: fact(eur(60)) });
    expect(l).toMatchObject({
      label: "kiln upkeep",
      category: "other",
      category_words: "kiln upkeep",
    });
    expect(l.unnamed).toBeUndefined();
    expect(line({ amount: fact(eur(60)) }).unnamed).toBe(true);
  });

  it("takes a category the owner placed, and only carries one ScaleX found", () => {
    const words = "paying back my brother";
    const category = fact(own(words));
    expect(line({ category, category_nearest: near("loan_payments", words, true) })).toMatchObject({
      category: "loan_payments",
      category_words: words,
    });
    const found = line({ category, category_nearest: near("loan_payments", words) });
    expect(found).toMatchObject({ category: "other", category_near: "loan_payments" });
  });

  it("is the option its words mean exactly, and keeps any other reading", () => {
    expect(line({ cadence: fact(own("once a year")) }).cadence).toBe("annual");
    const l = line({ cadence: fact(own("every 2 weeks")) });
    expect(l.cadence).toBeNull();
    expect(l.often).toMatchObject({ is: "dated", words: "every 2 weeks" });
  });
});

describe("the forecast with intervals in own words", () => {
  const worded = (major: number, words: string, extra = {}) => ({
    ...cost("Cleaner", major, "monthly"),
    ...line({ label: fact("Cleaner"), amount: fact(eur(major)), cadence: fact(own(words)) }),
    ...extra,
  });

  it("puts a weekly cost in every week, in full, and says so", () => {
    const f = run({ costs: [worded(60, "every week")] });
    expect(f.weeks.every((w) => w.due.length === 1 && w.due[0]!.amount_minor === 6_000)).toBe(true);
    expect(f.weeks[0]!.due[0]!.set_aside).toBe(false);
    expect(f.assumptions.join(" ")).toContain("Cleaner (“every week”)");
  });

  it("sets a part aside each week for one paid every 2 weeks, and a month's part for a rarer one", () => {
    const two = run({ costs: [worded(60, "every 2 weeks")] });
    expect(two.weeks.every((w) => w.due[0]!.amount_minor === 3_000 && w.due[0]!.set_aside)).toBe(
      true,
    );
    const year = run({ costs: [worded(300, "twice a year")] });
    const due = year.weeks.flatMap((w) => w.due);
    expect(due).toHaveLength(3);
    expect(due.every((d) => d.amount_minor === 5_000 && d.cadence === "share")).toBe(true);
  });

  it("counts nothing it can't read, and says why by the words", () => {
    const f = run({ costs: [worded(60, "two or three times a month")] });
    expect(f.weeks.every((w) => w.due.length === 0)).toBe(true);
    expect(f.left_out.join(" ")).toContain("“two or three times a month”");
    expect(f.left_out.join(" ")).toContain("more than one number of times");
    expect(f.needs.map((n) => n.what)).toContain("how often you pay Cleaner");
  });

  it("never says no repayment is listed beside a cost that may be one", () => {
    const debt = {
      status: "known" as const,
      fact: { ...eur(4000), basis: "STATED" as const, source: "", on: null },
    };
    const maybe = worded(250, "every month", { category_near: "loan_payments" });
    const said = run({ debt, costs: [maybe] });
    expect(said.left_out.join(" ")).toContain("can't tell if this repays it: Cleaner");
    expect(said.left_out.join(" ")).not.toContain("no repayment is on your costs list");
    const none = run({ debt, costs: [worded(250, "every month")] });
    expect(none.left_out.join(" ")).toContain("no repayment is on your costs list");
  });

  it("offers pay in own words as the hire's first figure, made monthly", () => {
    const inputs = baseInputs({
      costs: [worded(500, "every week", { category: "other", category_near: "salaries" })],
    });
    const plain = forecastCash(inputs);
    if (plain.status !== "ready") throw new Error(plain.status);
    expect(defaultChoice(inputs, plain).hire_minor).toBe(216_667);
  });
});

describe("an offer's own words for whether it is sold now", () => {
  const lines = (o: Record<string, unknown>) => offerLines(facts(o), ["o1"]);
  const words = "stopped last year";
  it("is out only once the owner says it means discontinued", () => {
    const lifecycle = fact(own(words));
    const key = "offers.o1.lifecycle";
    expect(
      lines({ [key]: lifecycle, [`${key}_nearest`]: near("discontinued", words, true) }),
    ).toEqual([]);
    expect(
      lines({ [key]: lifecycle, [`${key}_nearest`]: near("discontinued", words) })[0],
    ).toMatchObject({ sold_words: words });
    expect(lines({ [key]: fact({ code: "active" }) })[0]!.sold_words).toBeUndefined();
  });

  it("says it was counted", () => {
    const f = run({ offers: [{ ...offer("Mug", 30, 10, 40), sold_words: words }] });
    expect(f.assumptions.join(" ")).toContain("Mug (“stopped last year”)");
  });
});

describe("who pays out, in own words", () => {
  const ask = (over: Partial<Parameters<typeof payoutFor>[0]>) =>
    payoutFor({ provider: "other", methods: ["online_payment"], series_provider: null, ...over });

  it("is called by its words, with a wide range", () => {
    const p = ask({ provider_words: "my bank's app" });
    expect(p.days).toMatchObject({ low: 1, high: 7 });
    expect(p.why).toContain("“my bank's app”");
  });

  it("is widened by a provider the words name, and never narrowed", () => {
    const value = own("Stripe and Klarna");
    expect(providersNamed(value)).toEqual(["stripe", "klarna"]);
    const p = ask({ provider_words: "Stripe and Klarna", provider_named: providersNamed(value) });
    expect(p.days).toMatchObject({ low: 1, high: PAYOUT_DAYS.klarna!.high });
  });

  it("gives way to a measured series, and takes a provider the owner placed", () => {
    expect(ask({ provider_words: "a local firm", series_provider: "stripe" }).code).toBe("stripe");
    const placed = ask({ provider_words: "a local firm", provider_placed: "local_provider" });
    expect(placed.days).toMatchObject({ high: PAYOUT_DAYS.local_provider!.high });
    expect(placed.why).toContain("a local firm");
  });

  it("never takes a way of paying it doesn't know for the same day", () => {
    const p = payoutFor({
      provider: null,
      methods: ["cash", "other"],
      series_provider: null,
      method_words: "meal vouchers",
    });
    expect(p.days.high).toBe(7);
    expect(p.why).toContain("“meal vouchers”");
    expect(payoutFor({ provider: null, methods: ["cash"], series_provider: null }).days.high).toBe(
      0,
    );
  });
});
