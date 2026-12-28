import { describe, expect, it } from "vitest";
import type { FirstDay, FirstDayItem, FirstDaySale } from "../../lib/home/first-day";
import { firstDayFixtures } from "../../lib/home/first-day.fixtures";
import type { Since } from "./first-day-model";
import { firstDayParts, moneyLead, openingOf, readyRows, saleView } from "./first-day-model";

const eur = (amount_minor: number) => ({ amount_minor, currency: "EUR" });
const START = { sales: false, visitors: false, waits: false };
const OUT: Since = { cash: null, sales: null, live: null, needs: null, work: null };
const item = (over: Partial<FirstDayItem>): FirstDayItem => ({
  key: "money",
  status: "known",
  title: { key: "t" },
  line: { key: "l" },
  basis: null,
  next: { label: { key: "n" }, href: "/report" },
  range: null,
  sale: null,
  ready: [],
  ...over,
});

describe("which parts stand on the first days", () => {
  it("is nothing at all for a business with its figures", () => {
    expect(firstDayParts(null, OUT)).toBeNull();
  });

  it("holds to what the server said while the page's own reads are out", () => {
    expect(firstDayParts(START, OUT)).toEqual({
      top: true,
      sales: false,
      visitors: false,
      needs: false,
      work: false,
    });
    expect(firstDayParts({ sales: true, visitors: true, waits: true }, OUT)).toMatchObject({
      sales: true,
      visitors: true,
      needs: true,
    });
  });

  it("draws the same page when the reads agree with the server", () => {
    const back: Since = { cash: false, sales: false, live: "not_connected", needs: 0, work: false };
    expect(firstDayParts(START, back)).toEqual(firstDayParts(START, OUT));
  });

  it("lets each part give way by itself", () => {
    expect(firstDayParts(START, { ...OUT, cash: true })).toMatchObject({
      top: false,
      sales: false,
    });
    expect(firstDayParts(START, { ...OUT, sales: true })).toMatchObject({ top: true, sales: true });
    expect(firstDayParts(START, { ...OUT, live: "live" })?.visitors).toBe(true);
    expect(firstDayParts(START, { ...OUT, needs: 2 })?.needs).toBe(true);
    expect(firstDayParts({ ...START, waits: true }, { ...OUT, needs: 0 })?.needs).toBe(false);
    expect(firstDayParts(START, { ...OUT, work: true })?.work).toBe(true);
  });
});

describe("what Lex has ready", () => {
  const row = (key: string) => ({
    key,
    title: { key },
    line: { key },
    step: { label: { key }, href: "/x" },
  });
  const ready = item({ key: "ready", ready: [row("decision"), row("plan"), row("site")] });
  const keys = (needs: boolean, plan: boolean) =>
    readyRows(ready, { needs, plan }).map((r) => r.key);

  it("never lists the decision that is answered under Needs you", () => {
    expect(keys(true, false)).toEqual(["plan", "site"]);
    expect(keys(false, false)).toEqual(["plan", "site"]);
  });
  it("lists the plan in one place only", () => {
    expect(keys(true, true)).toEqual(["site"]);
    expect(keys(false, true)).toEqual(["plan", "site"]);
  });
});

describe("the money finding", () => {
  const lead = (low: number, high: number, values?: Record<string, string>) =>
    moneyLead(
      item({
        range: { low: eur(low), high: eur(high), per: "month" },
        line: values ? { key: "money.line.gain", values } : { key: "money.line.gainOnly" },
      }),
    );
  it("reads a gain, a gain from nothing and one that can lose apart", () => {
    expect(lead(100, 900)?.kind).toBe("gain");
    expect(lead(0, 900)?.kind).toBe("upTo");
    expect(lead(-100, 900)?.kind).toBe("swing");
  });
  it("keeps the first thing to do and does not say the figures twice", () => {
    expect(lead(100, 900, { first: "Raise the price", low: "x" })?.line).toEqual({
      key: "money.line.first",
      values: { first: "Raise the price" },
    });
    expect(lead(100, 900)?.line).toBeNull();
  });
  it("has no large figure without a range", () => {
    expect(moneyLead(item({}))).toBeNull();
  });
});

describe("what a sale leaves, drawn", () => {
  const sale = (over: Partial<FirstDaySale> = {}): FirstDayItem =>
    item({
      key: "sale",
      sale: {
        price: eur(4000),
        costs: eur(1000),
        leaves: eur(3000),
        bills_monthly: eur(90000),
        sales_to_cover: 30,
        sales_now: 60,
        ...over,
      },
    });
  it("splits the price and puts both counts on one scale", () => {
    // 10 of 40 goes out. 60 sales is the longer end, at 0.92; 30 stands at half of it.
    const v = saleView(sale())!;
    expect(v.kept).toBeCloseTo(0.75);
    expect(v.cover).toMatchObject({ in: "sales", now: 60, need: 30, enough: true });
    expect(v.cover?.nowAt).toBeCloseTo(0.92);
    expect(v.cover?.needAt).toBeCloseTo(0.46);
  });
  it("says when the sales fall short, and keeps none at the start", () => {
    expect(saleView(sale({ sales_now: 15 }))?.cover).toMatchObject({ enough: false });
    expect(saleView(sale({ sales_now: 0 }))?.cover?.nowAt).toBe(0);
  });
  it("draws a sale at a loss as all cost", () => {
    expect(saleView(sale({ costs: eur(4500), leaves: eur(-500) }))?.kept).toBe(0);
  });
  it("has no month to draw without both counts, or without bills", () => {
    expect(saleView(sale({ sales_now: null }))?.cover).toBeNull();
    expect(saleView(sale({ sales_to_cover: null }))?.cover).toBeNull();
    expect(saleView(sale({ sales_to_cover: 0 }))?.cover).toBeNull();
    expect(saleView(sale({ bills_monthly: null }))?.cover).toBeNull();
  });
  it("has nothing to draw while the item asks", () => {
    expect(saleView(item({ key: "sale", status: "ask" }))).toBeNull();
  });

  const day = (i: FirstDayItem, name: string | null = "Corner Chair"): FirstDay => ({
    items: [i],
    known: 1,
    name,
  });
  it("opens with what the month leaves after its bills", () => {
    // 60 sales leaving 30.00 are 1,800.00; less bills of 900.00 is 900.00.
    expect(openingOf(day(sale()))).toEqual({
      key: "keeps",
      name: "Corner Chair",
      share: 0.5,
    });
    // 20 sales leave 600.00 of the 900.00 the bills take.
    expect(openingOf(day(sale({ sales_now: 20 })))).toMatchObject({
      key: "short",
      share: 600 / 900,
    });
    expect(openingOf(day(sale({ sales_now: 30 })))?.key).toBe("even");
  });
  it("opens with the name when a figure for it is missing", () => {
    expect(openingOf(day(sale({ sales_now: null })))).toBeNull();
    expect(openingOf(day(sale(), null))).toBeNull();
  });

  it("draws the share they said where no cost is known, in every fixture's own figures", () => {
    // Said: 45% stays, bills of 3,100, sales of 9,800. 45% of 9,800 is 4,410: the bills take 3,100 of it.
    const cleaning = firstDayFixtures().cleaning;
    const v = saleView(cleaning.items.find((i) => i.key === "sale")!)!;
    expect(v).toMatchObject({ kept: 0.45, amounts: null });
    expect(v.cover).toMatchObject({ in: "money", now: 980000, enough: true });
    expect(openingOf(cleaning)).toMatchObject({ key: "keeps", share: 3100 / 4410 });
    for (const f of Object.values(firstDayFixtures())) expect(openingOf(f)).not.toBeNull();
  });
});
