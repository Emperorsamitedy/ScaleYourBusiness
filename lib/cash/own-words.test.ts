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
import { PAYOUT_DAYS, payoutEvery, payoutFor } from "./payout";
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

  it("says a repayment is listed when it is and can't be counted, and never that none is", () => {
    const debt = {
      status: "known" as const,
      fact: { ...eur(4000), basis: "STATED" as const, source: "", on: null },
    };
    const said = (o: Record<string, unknown>) => {
      const f = run({ debt, costs: [{ ...worded(250, "every month"), label: "Brother", ...o }] });
      return [...f.left_out, ...f.sources.map((s) => s.source)].join(" ");
    };
    const unread = line({ cadence: fact(own("when I can")), amount: fact(eur(250)) });
    const how = { cadence: null, often: unread.often };
    const listed = said({ ...how, category: "loan_payments" });
    expect(listed).toContain("A repayment is on your costs list, but I can't count it: Brother");
    expect(listed).toContain("a repayment is listed, but I can't count it: Brother");
    const noAmount = said({ amount: null, category: "loan_payments" });
    expect(noAmount).toContain("a repayment is listed, but I can't count it: Brother");
    const near = said({ ...how, category: "other", category_near: "loan_payments" });
    expect(near).toContain("What may be a repayment is on your costs list");
    for (const text of [listed, noAmount, near]) {
      expect(text).not.toMatch(/no repayment/);
    }
    expect(said({ ...how, category: "rent" })).toContain("no repayment is on your costs list");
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

  it("says a listed provider's days are the ones used, and never that they aren't known", () => {
    const words = "Stripe and PayPal, both";
    const named = ["stripe", "paypal"];
    const p = ask({ provider_words: words, provider_named: named });
    expect(p.why).toContain("the usual days of Stripe; PayPal, with room for any other");
    expect(p.why).toContain("not a measurement of your payouts");
    expect(p.why).not.toContain("I don't know");
    const placed = { provider_words: "Stripe through my site", provider_placed: "stripe" };
    const one = ask({ ...placed, provider_named: ["stripe"] });
    expect(one.days).toMatchObject({ low: 2, high: 7 });
    expect(one.why).toContain("the usual days of Stripe: 2 to 7 days");
    const fresh = ask({ ...placed, provider_named: ["stripe"], new_account: true });
    expect(fresh.days.high).toBe(PAYOUT_DAYS.stripe!.new_high);
    expect(fresh.why).toContain("first payouts being held");
    expect(ask({ provider_words: "my bank's app" }).why).toContain("I don't know its usual");
  });

  it("takes how often they say it pays as the slow end", () => {
    const p = ask({ provider_words: "a local firm, every two weeks" });
    expect(p.days).toMatchObject({ low: 1, high: 14 });
    expect(p.why).not.toContain("I don't know");
    const placed = { provider_words: "a local firm, every two weeks", provider_placed: "stripe" };
    expect(ask(placed)).toMatchObject({ code: "stripe", days: { low: 2, high: 14 } });
    expect(payoutEvery("Wolt pays me every two weeks")).toBe(14);
    expect(payoutEvery("meal vouchers, twice a month")).toBe(16);
    expect(payoutEvery("meal vouchers")).toBeNull();
    expect(payoutEvery("the council, every quarter")).toBeNull();
    expect(payoutEvery(null)).toBeNull();
  });

  it("is widened by a way of paying in own words, whoever pays out, and quotes it", () => {
    const method_words = "Wolt pays me every two weeks";
    const methods = ["online_payment", "other"];
    const stated = ask({ provider: "stripe", methods, method_words });
    expect(stated).toMatchObject({ code: "stripe", days: { low: 0, high: 14 } });
    const series = ask({ provider: null, methods, series_provider: "stripe", method_words });
    expect(series).toMatchObject({ code: "stripe", days: { low: 0, high: 14 } });
    const own = ask({ provider_words: "my bank's app", methods, method_words });
    for (const p of [stated, series, own]) {
      expect(p.why).toContain(`“${method_words}”`);
      expect(p.why).toContain("the same day to 14 days");
    }
    const unread = ask({ provider: "stripe", methods, method_words: "meal vouchers" });
    expect(unread.days).toMatchObject({ low: 0, high: 7 });
    expect(unread.why).toContain("I can't tell how long that takes");
    // Never narrowed, and untouched without such words.
    expect(ask({ provider: "klarna", methods, method_words: "vouchers" }).days.high).toBe(14);
    expect(ask({ provider: "stripe", methods }).days).toEqual(PAYOUT_DAYS.stripe);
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
