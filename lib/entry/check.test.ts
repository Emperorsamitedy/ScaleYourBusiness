// The free check's two results from typed figures (TASKS-TEDI 7): sales per
// person beside Eurostat's, and one sum of the visitor's own trade.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import { LOCALES } from "../i18n/locales";
import type { CheckError } from "./check";
import {
  BUSINESS_TYPES,
  checkAnswers,
  currencyOfCountry,
  groupOf,
  typedAmount,
  workOut,
} from "./check";
import { benchWords } from "./options";

const base = { country: "HU", employees: "3", takings: "3 000 000", site: "none" };
const cafe = { ...base, sector: "cafe", ops: { food_bought: "1 050 000" } };
const salon = { ...base, sector: "salon_beauty", ops: { missed: "3", price: "9 000" } };
const shop = {
  ...base,
  sector: "ecommerce_store",
  ops: { stock: "2 400 000", goods_bought: "1 200 000" },
};
const advice = { ...base, sector: "consulting", ops: { unpaid: "1 500 000" } };
const work = (a: unknown) => workOut(checkAnswers(a));
const sum = (a: unknown) => work(a).sum;
const faults = (a: unknown): Record<string, string> => {
  try {
    checkAnswers(a);
    return {};
  } catch (e) {
    return (e as CheckError).fields;
  }
};

describe("the answers, as typed", () => {
  it("reads amounts the way each country writes them", () => {
    expect(typedAmount("9 000", "HUF")).toBe(900_000);
    expect(typedAmount("9.000", "HUF")).toBe(900_000);
    expect(typedAmount("1.250,50", "EUR")).toBe(125_050);
    expect(typedAmount("1,250.50", "EUR")).toBe(125_050);
    expect(typedAmount("0", "EUR")).toBe(0);
    expect(typedAmount("9 000 Ft", "HUF")).toBe(900_000);
  });

  it("refuses what is no amount, another money, and an amount past the limit", () => {
    for (const bad of ["lots", "-5", "10-20", "$40", "99 999 999 999 999"]) {
      expect(typedAmount(bad, "HUF"), bad).toBeNull();
    }
  });

  it("keeps blank, I don't know and zero apart (rule 5)", () => {
    expect(faults({ ...cafe, takings: "" })).toEqual({ takings: "blank" });
    expect(checkAnswers({ ...cafe, takings: null }).takings_minor).toBeNull();
    expect(checkAnswers({ ...cafe, takings: "0" }).takings_minor).toBe(0);
  });

  it("names every field at fault at once, and refuses anything off the lists", () => {
    expect(faults({})).toMatchObject({ sector: "blank", country: "blank", employees: "blank" });
    expect(
      faults({ ...salon, sector: "spaceship", country: "Hungary", employees: "2.5" }),
    ).toMatchObject({ sector: "unreadable", country: "unreadable", employees: "unreadable" });
    expect(faults({ ...salon, employees: "0" })).toEqual({ employees: "unreadable" });
    expect(faults({ ...salon, ops: { missed: "many", price: "" } })).toEqual({
      missed: "unreadable",
      price: "blank",
    });
  });

  it("asks each trade its own figures", () => {
    const asked = (t: string) => groupOf(t).questions.map((q) => q.id);
    expect(asked("cafe")).toEqual(["food_bought"]);
    expect(asked("barber")).toEqual(["missed", "price"]);
    expect(asked("ecommerce_store")).toEqual(["stock", "goods_bought"]);
    expect(asked("other")).toEqual(["unpaid"]);
  });
});

describe("one sum from their own figures", () => {
  it("missed appointments: 3 × 9 000 Ft is 27 000 Ft a week and 117 000 Ft a month", () => {
    expect(sum(salon)).toEqual({
      kind: "missed_value",
      status: "shown",
      missed: 3,
      price_minor: 900_000,
      week_minor: 2_700_000,
      month_minor: 11_700_000,
    });
    // The same in euro: 3 × 45 € = 135 €, × 52 ÷ 12 = 585 €.
    expect(
      sum({ ...salon, country: "DE", takings: "9000", ops: { missed: "3", price: "45" } }),
    ).toMatchObject({ week_minor: 13_500, month_minor: 58_500 });
  });

  it("two salons with different prices get different results", () => {
    expect(sum(salon)).not.toEqual(sum({ ...salon, ops: { missed: "3", price: "12 000" } }));
  });

  it("food and drink as a share of sales: 1 050 000 of 3 000 000 is 35 %", () => {
    expect(sum(cafe)).toMatchObject({ status: "shown", share_bp: 3_500, point_minor: 3_000_000 });
    expect(
      sum({ ...cafe, country: "DE", takings: "12000", ops: { food_bought: "4200" } }),
    ).toMatchObject({ share_bp: 3_500, point_minor: 12_000 });
  });

  it("stock in weeks: twice a month's buying is 8.7 weeks", () => {
    expect(sum(shop)).toMatchObject({ status: "shown", tenths: 87 });
    expect(
      sum({ ...shop, country: "DE", ops: { stock: "3000", goods_bought: "6000" } }),
    ).toMatchObject({ tenths: 22 });
  });

  it("unpaid invoices in days of sales: half a month's is 15 days", () => {
    expect(sum(advice)).toMatchObject({ status: "shown", tenths: 150 });
    expect(
      sum({ ...advice, country: "DE", takings: "10000", ops: { unpaid: "2500" } }),
    ).toMatchObject({ tenths: 75 });
  });

  it("zero of the thing itself is none, not a missing figure", () => {
    expect(sum({ ...salon, ops: { missed: "0", price: null } })).toMatchObject({
      status: "none",
      field: "missed",
    });
    expect(sum({ ...cafe, ops: { food_bought: "0" } })).toMatchObject({ status: "none" });
    expect(sum({ ...shop, ops: { stock: "0", goods_bought: "5" } })).toMatchObject({
      status: "none",
    });
    expect(sum({ ...advice, ops: { unpaid: "0" } })).toMatchObject({ status: "none" });
  });

  it("an unknown figure gives no sum and names what is missing", () => {
    expect(sum({ ...salon, ops: { missed: null, price: null } })).toMatchObject({
      status: "no_figure",
      unknown: ["missed", "price"],
    });
    expect(sum({ ...cafe, takings: null })).toMatchObject({
      status: "no_figure",
      unknown: ["takings"],
      zero: [],
    });
    expect(sum({ ...shop, ops: { stock: null, goods_bought: "5" } })).toMatchObject({
      unknown: ["stock"],
    });
    expect(sum({ ...advice, ops: { unpaid: null } })).toMatchObject({ unknown: ["unpaid"] });
  });

  it("never divides by zero", () => {
    expect(sum({ ...cafe, takings: "0" })).toMatchObject({
      status: "no_figure",
      zero: ["takings"],
    });
    expect(sum({ ...advice, takings: "0" })).toMatchObject({ zero: ["takings"] });
    expect(sum({ ...shop, ops: { stock: "10 000", goods_bought: "0" } })).toMatchObject({
      zero: ["goods_bought"],
    });
    // Free appointments are worth nothing: that is a sum, not a fault.
    expect(sum({ ...salon, ops: { missed: "3", price: "0" } })).toMatchObject({
      status: "shown",
      week_minor: 0,
    });
  });
});

describe("sales per person beside Eurostat's figure", () => {
  it("a café with 3 people and 3 000 000 Ft: 1 000 000 Ft against about 1 220 000 Ft, lower", () => {
    const p = work(cafe).per_person;
    if (p.status !== "compared") throw new Error(p.status);
    expect(p.own_minor).toBe(100_000_000);
    expect(p.bench.month_minor).toBeGreaterThan(121_500_000);
    expect(p.bench.month_minor).toBeLessThan(122_500_000);
    expect(p.reading).toBe("below");
    expect(p.bench).toMatchObject({ geo: "HU", nace: "I56", year: 2024 });
  });

  it("compares in euro where amounts are typed in euro, Bulgaria too", () => {
    expect(currencyOfCountry("BG")).toBe("EUR");
    const r = work({ ...cafe, country: "BG", takings: "9000", ops: { food_bought: "3000" } });
    expect(r.currency).toBe("EUR");
    expect(r.per_person).toMatchObject({ status: "compared", own_minor: 300_000 });
  });

  it("without last month's sales, Eurostat's figure stands alone", () => {
    expect(work({ ...cafe, takings: null }).per_person.status).toBe("bench_only");
  });

  it("says why there is no figure: outside the EU, or no honest group", () => {
    const gb = { ...cafe, country: "GB", takings: "9000", ops: { food_bought: "3000" } };
    expect(work(gb).per_person).toEqual({ status: "none", why: "outside_eu" });
    const events = { ...advice, sector: "events" };
    expect(work(events).per_person).toEqual({ status: "none", why: "no_group" });
    for (const l of LOCALES) {
      expect(benchWords("cafe", work(gb), l).why, l).toBeTruthy();
      expect(benchWords("events", work(events), l).why, l).toBeTruthy();
      expect(benchWords("cafe", work(cafe), l), l).toMatchObject({ why: null });
    }
  });

  it("every kind of business works out, in every country's own money", () => {
    for (const sector of BUSINESS_TYPES) {
      const ops = Object.fromEntries(groupOf(sector).questions.map((q) => [q.id, "5"]));
      expect(work({ ...base, sector, ops }).sum.status, sector).toBe("shown");
    }
  });
});

describe("the words and the bundle", () => {
  it("every sum, question and record has words in English", () => {
    const e = en.entry as unknown as Record<string, Record<string, Record<string, unknown>>>;
    for (const sector of BUSINESS_TYPES) {
      const g = groupOf(sector);
      expect(e.sum![g.result], g.result).toBeTruthy();
      expect(e.sum!.none![g.questions[0]!.id]).toBeTruthy();
      expect(e.measure![g.measure]).toBeTruthy();
      for (const q of g.questions) {
        expect(e.q![q.id], q.id).toBeTruthy();
        expect(e.sum!.record![q.id], q.id).toBeTruthy();
      }
    }
  });

  it("what the browser gets takes only types from the server's side", () => {
    // Eurostat's snapshot is a megabyte: one value import would send it to every phone.
    for (const f of ["EntryForm.tsx", "CheckResultView.tsx"]) {
      const s = readFileSync(join(__dirname, "../../components/entry", f), "utf8");
      const values = [...s.matchAll(/^import (?!type)[^;]*from "([^"]+)"/gm)].map((m) => m[1]!);
      expect(values.length).toBeGreaterThan(2);
      for (const v of values) expect(v, f).not.toMatch(/benchmarks|ideas\/|lib\/entry|specs\//);
    }
  });
});
