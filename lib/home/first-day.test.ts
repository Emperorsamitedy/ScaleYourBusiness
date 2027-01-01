// Home's first day (lib/home/first-day.ts): full after the core questions,
// useful after almost none, and never a figure nobody said.

import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import { money } from "../core/money";
import type { Field } from "../core/field";
import { computeEconomics } from "../economics/unit-economics";
import { LOCALES } from "../i18n/locales";
import { trFor } from "../i18n/server-tr";
import type { SnapshotView } from "../profile/snapshot";
import type {
  FirstDay,
  FirstDayInputs,
  FirstDayKey,
  FirstDayReport,
  FirstDayText,
} from "./first-day";
import {
  averageSale,
  clip,
  CONNECT_FIRST,
  FIRST_DAY_KEYS,
  fewerAt,
  firstDay,
  PRICE_STEP,
  sharedKind,
} from "./first-day";
import type { BusinessSaid, FirstDayBusiness } from "./first-day.fixtures";
import {
  barelyAnswered,
  FIRST_DAY_BUSINESSES,
  firstDayFixtures,
  firstDayInputs,
  inputsFrom,
  REPORTS,
  rowId,
  said,
  SAID,
} from "./first-day.fixtures";
import { FIRST_DAY_WORDS, sayFirstDay } from "./first-day-say";

const EN = { tr: trFor("en", FIRST_DAY_WORDS), locale: "en" as const };
const eur = (major: number) => money(major * 100, "EUR");

/** Every sentence any test here built, for the checks over the catalogue at the end. */
const built: FirstDayText[] = [];
function textsOf(day: FirstDay): FirstDayText[] {
  return day.items.flatMap((i) => [
    i.title,
    i.line,
    i.next.label,
    ...(i.basis ? [i.basis.text] : []),
    ...i.ready.flatMap((r) => [r.title, r.line, r.step.label]),
  ]);
}
function run(i: FirstDayInputs): FirstDay {
  const day = firstDay(i);
  built.push(...textsOf(day));
  return day;
}
const of = (day: FirstDay, key: FirstDayKey) => day.items.find((x) => x.key === key)!;
const saying = (t: FirstDayText) => sayFirstDay(t, EN);

/** The salon with something else said. */
const salon = (change: Partial<BusinessSaid> = {}, extra: Partial<FirstDayInputs> = {}) =>
  inputsFrom({ ...SAID.salon, ...change }, extra);
const salonFacts = (facts: Record<string, unknown>, drop: string[] = []) =>
  salon({
    facts: Object.fromEntries(
      Object.entries({ ...SAID.salon.facts, ...facts }).filter(([k]) => !drop.includes(k)),
    ),
  });
/** A business that said only this. */
const only = (facts: Record<string, unknown>, extra: Partial<BusinessSaid> = {}) =>
  inputsFrom({ currency: "EUR", facts, offers: [], costs: [], channels: [], ...extra });
const cut = { name: "Haircut", kind: "service", price: eur(45), cost: eur(6), volume: 100 };
const rent = { bucket: "fixed" as const, amount: eur(1_950), cadence: "monthly" };

describe("the four businesses after the core questions", () => {
  const days = firstDayFixtures();

  it.each(FIRST_DAY_BUSINESSES)("%s has at least four of the five", (which) => {
    const day = days[which];
    built.push(...textsOf(day));
    expect(day.items.map((i) => i.key)).toEqual(FIRST_DAY_KEYS);
    expect(day.known).toBeGreaterThanOrEqual(4);
    expect(day.known).toBe(day.items.filter((i) => i.status === "known").length);
  });

  it.each(FIRST_DAY_BUSINESSES)("%s: before its diagnosis, four still", (which) => {
    const day = run({ ...firstDayInputs(which), report: null });
    expect(day.known).toBe(4);
    expect(of(day, "money").next.href).toBe("/report");
  });

  it.each(FIRST_DAY_BUSINESSES)("%s: every known item says what it rests on", (which) => {
    const { view } = firstDayInputs(which);
    for (const i of days[which].items) {
      expect(i.basis, i.key).not.toBeNull();
      expect(i.basis!.keys.length, i.key).toBeGreaterThan(0);
      for (const key of i.basis!.keys) expect(view.facts.has(key), key).toBe(true);
    }
  });

  it.each(FIRST_DAY_BUSINESSES)("%s: titles under 60 characters, lines of one line", (which) => {
    for (const i of days[which].items) {
      for (const t of [i.title, ...i.ready.map((r) => r.title)])
        expect(saying(t).length, saying(t)).toBeLessThan(60);
      for (const l of [i.line, ...i.ready.map((r) => r.line)])
        expect(saying(l).length, saying(l)).toBeLessThanOrEqual(120);
    }
  });

  it("the same facts give the same page", () => {
    expect(firstDayFixtures()).toEqual(days);
  });

  it("says the figures worked by hand", () => {
    // Salon: (39×180 + 92×60 + 27×90) ÷ 330 = 45.36; 9,790 ÷ 45.36 = 215.8.
    expect(of(days.salon, "sale").sale).toMatchObject({
      leaves: money(4536, "EUR"),
      bills_monthly: eur(9_790),
      sales_to_cover: 216,
      sales_now: 330,
    });
    // Gym: (40×260 + 20×60) ÷ 320 = 36.25; 12,400 ÷ 36.25 = 342.1.
    expect(of(days.gym, "sale").sale).toMatchObject({
      leaves: money(3625, "GBP"),
      sales_to_cover: 343,
      sales_now: 320,
    });
    expect(of(days.gym, "sale").line.key).toBe("sale.line.under");
    // Cleaning: 3,100 ÷ 45% = 6,888.89 a month.
    expect(of(days.cleaning, "sale").line).toMatchObject({
      key: "sale.line.takeOver",
      values: { needed: { money: money(688_889, "EUR"), about: true } },
    });
  });

  it("a sale's price is what goes out plus what stays", () => {
    for (const which of ["salon", "gym", "shop"] as const) {
      const s = of(days[which], "sale").sale!;
      expect(s.costs.amount_minor + s.leaves.amount_minor).toBe(s.price.amount_minor);
    }
  });

  it("each is told to connect what helps it most", () => {
    const href = (w: FirstDayBusiness) => of(days[w], "connect").next.href;
    expect(href("salon")).toContain("bk-title");
    expect(href("gym")).toContain("bk-title");
    expect(saying(of(days.shop, "connect").title)).toBe("Connect Shopify");
    expect(href("cleaning")).toContain("bs-title");
  });
});

describe("a business that answered almost nothing", () => {
  const day = barelyAnswered();
  built.push(...textsOf(day));

  it("still has five items, each with one real step", () => {
    expect(day.items.map((i) => i.key)).toEqual(FIRST_DAY_KEYS);
    expect(day.known).toBe(0);
    for (const i of day.items) {
      expect(i.status).toBe("ask");
      expect(i.basis).toBeNull();
      expect(i.next.href).toMatch(/^\/(intake\?ask=|report$)/);
    }
  });

  it("says no figure at all", () => {
    for (const i of day.items) {
      expect(i.range).toBeNull();
      expect(i.sale).toBeNull();
      expect(`${saying(i.title)} ${saying(i.line)}`).not.toMatch(/\d/);
    }
  });

  it("asks for the name when even that is missing", () => {
    const none = run(only({}));
    expect(none.name).toBeNull();
    expect(of(none, "you").next.href).toBe("/intake?ask=1.1");
  });
});

describe("1. this business", () => {
  it("names what sells most first, for whom and where", () => {
    const you = of(run(salon()), "you");
    expect(saying(you.title)).toBe("Corner Chair, Ireland");
    expect(you.line).toMatchObject({
      key: "you.line.full",
      values: { offers: { list: ["Haircut", "Blow-dry", "Full colour"] } },
    });
  });

  it("says what a shop's product titles share, never the titles pasted together", () => {
    const lights = [
      "Cat-Eye: Motion Sensor Light Bar",
      "Ribbon: Motion Sensor Light Strip",
      "Cube: Motion Sensor Wall Light",
      "Mini: Motion Sensor Light",
      "Pair: Motion Sensor Cabinet Lights",
      "Gallery: Gold Picture Light",
    ];
    expect(sharedKind(lights)).toBe("motion sensor lights");
    expect(sharedKind(["LED Desk Lamps", "Tall LED Desk Lamp"])).toBe("LED desk lamps");
    const shop = (names: readonly string[], drop: string[] = []) => {
      const i = salonFacts({}, drop);
      const offers = names.map((name, n) => ({ ...i.plan.offers[0]!, id: `o${n}`, name }));
      return of(run({ ...i, plan: { ...i.plan, offers } }), "you").line;
    };
    expect(shop(lights)).toMatchObject({
      key: "you.line.full",
      values: { offers: { list: ["motion sensor lights"] } },
    });
    // Fails: titles with nothing in common are not pasted together either.
    const unlike = ["Aura: Desk Fan", "Nest: Rolling Storage Tray for Kitchens"];
    expect(sharedKind(unlike)).toBeNull();
    expect(shop(unlike).key).toBe("you.line.said");
    // With no description either, the names are all there is.
    expect(shop(unlike, ["identity.description"]).key).toBe("you.line.full");
    // Short names a person would say stay a list.
    expect(shop(["Haircut", "Beard trim"])).toMatchObject({
      values: { offers: { list: ["Haircut", "Beard trim"] } },
    });
  });

  it("leaves out whatever was not said", () => {
    const line = (drop: string[]) => of(run(salonFacts({}, drop)), "you").line.key;
    expect(line(["presence.market_scope"])).toBe("you.line.who");
    expect(line(["customers.type"])).toBe("you.line.where");
    expect(line(["customers.type", "presence.market_scope"])).toBe("you.line.offers");
    expect(of(run(salonFacts({}, ["legal.country"])), "you").title.key).toBe("you.title.name");
  });

  it("uses their own description when nothing is listed", () => {
    const day = run(
      only({ "identity.legal_name": "Marlow", "identity.description": "We mend boats." }),
    );
    expect(saying(of(day, "you").line)).toBe("“We mend boats.”");
  });

  it("a guess of ours is not their word", () => {
    const i = only({ "identity.legal_name": "Marlow" });
    (i.view.facts as Map<string, Field<unknown>>).set("identity.description", {
      ...said("identity.description", "A boatyard", "inferred"),
      source: { kind: "inference" },
    } as unknown as Field<unknown>);
    expect(of(run(i), "you").status).toBe("ask");
  });

  it("every word of who and where is in the catalogue", () => {
    for (const who of ["b2c", "b2b", "both"])
      for (const where of ["local", "national", "international", "mixed"]) {
        const day = run(
          salonFacts({ "customers.type": { code: who }, "presence.market_scope": { code: where } }),
        );
        expect(saying(of(day, "you").line)).not.toMatch(/who\.|where\./);
      }
  });

  it("clip cuts between words and keeps what fits", () => {
    expect(clip("Haircut", 10)).toBe("Haircut");
    expect(clip("Cut, colour and finish", 14)).toBe("Cut, colour…");
  });
});

describe("2. the money finding", () => {
  const withReport = (
    change: (r: FirstDayReport) => FirstDayReport,
    locale: "en" | "de-DE" = "en",
  ) => of(run(salon({}, { report: change(REPORTS.salon), locale })), "money");
  const [colour, haircut] = REPORTS.salon.recommendations;
  const range = (
    low: number,
    base: number,
    high: number,
  ): FirstDayReport["recommendations"][number] => {
    const at = (c: "base" | "downside" | "upside", n: number) => ({
      ...colour!.scenario.base_case,
      case: c,
      profit_delta_monthly: money(n, "EUR"),
    });
    return {
      ...colour!,
      scenario: {
        ...colour!.scenario,
        downside_case: at("downside", low),
        base_case: at("base", base),
        upside_case: at("upside", high),
      },
    } as FirstDayReport["recommendations"][number];
  };

  it("takes the largest gain that cannot lose, over a larger one that can", () => {
    const m = withReport((r) => r);
    expect(saying(m.title)).toBe("The haircut has room for a higher price");
    expect(m.range).toEqual({ low: money(3_375, "EUR"), high: money(40_500, "EUR"), per: "month" });
    expect(saying(m.line)).toContain("an estimated €34 to €405 more a month");
  });

  it("an amount never stands in the title", () => {
    for (const which of FIRST_DAY_BUSINESSES)
      expect(saying(of(firstDayFixtures()[which], "money").title)).not.toMatch(/[€£]|HUF|EUR/);
  });

  it("one that can lose is said as such", () => {
    const m = withReport((r) => ({ ...r, recommendations: [colour!] }));
    expect(m.line.key).toBe("money.line.swing");
    expect(m.range!.low.amount_minor).toBe(-3_360);
    expect(saying(m.line)).not.toContain("-");
  });

  it("one that starts at nothing is said as up to", () => {
    const m = withReport((r) => ({ ...r, recommendations: [range(0, 5_000, 9_000)] }));
    expect(m.line.key).toBe("money.line.upTo");
  });

  it("one the owner turned down, or in another currency, is not offered", () => {
    const rejected = withReport((r) => ({
      ...r,
      recommendations: [colour!, { ...haircut!, status: "rejected" }],
    }));
    expect(rejected.line.key).toBe("money.line.swing");
    const other = of(run(salon({ currency: "USD" }, { report: REPORTS.salon })), "money");
    expect(other.range).toBeNull();
    expect(other.line.key).toBe("money.line.first");
  });

  it("a report in another language lends its figures, not its words", () => {
    const keys = (r: FirstDayReport) => withReport(() => r, "de-DE");
    const m = keys(REPORTS.salon);
    expect(m.title.key).toBe("money.title.finance");
    expect(m.line.key).toBe("money.line.gainOnly");
    expect(m.line.values).not.toHaveProperty("first");
    expect(keys({ ...REPORTS.salon, recommendations: [colour!] }).line.key).toBe(
      "money.line.swingOnly",
    );
    expect(keys({ ...REPORTS.salon, recommendations: [range(0, 1, 9_000)] }).line.key).toBe(
      "money.line.upToOnly",
    );
    expect(keys({ ...REPORTS.salon, recommendations: [] }).line.key).toBe("money.line.open");
  });

  it("a finding too long for a title is named by its area", () => {
    for (const area of ["marketing", "sales", "finance", "operations", "product", "customers"]) {
      const m = withReport((r) => ({
        ...r,
        findings: [{ area, title: "x".repeat(80), evidence: [] }],
        recommendations: [],
      }));
      expect(m.title.key).toBe(`money.title.${area}`);
    }
  });

  it("a report that found nothing asks for what is missing", () => {
    const empty = { language: "en" as const, findings: [], recommendations: [] };
    const bare = of(run({ ...only({ "identity.legal_name": "M" }), report: empty }), "money");
    expect(bare).toMatchObject({ status: "ask", title: { key: "money.ask.more.title" } });
    expect(bare.next.href).toBe("/intake?ask=3.1");
    expect(withReport(() => empty).next.href).toBe("/intake?again=start");
  });
});

describe("3. what a sale leaves", () => {
  const saleOf = (b: Partial<BusinessSaid>) =>
    of(run(only({ "identity.legal_name": "M" }, b)), "sale");

  it("one offer is named, and its bills counted in sales", () => {
    const s = saleOf({ offers: [cut], costs: [rent] });
    expect(saying(s.title)).toBe("One Haircut leaves you €39");
    // 1,950 ÷ 39 = 50.
    expect(s.sale).toMatchObject({ sales_to_cover: 50, sales_now: 100 });
  });

  it("agrees with break-even", () => {
    for (const which of ["salon", "gym", "shop"] as const) {
      const i = firstDayInputs(which);
      const e = computeEconomics(i.view as SnapshotView, i.currency);
      const n = e.break_even!.value.units_per_month;
      const leaves = averageSale(e)!.leaves.amount_minor;
      const bills = e.fixed_costs_monthly!.value.amount_minor;
      expect(n * leaves).toBeGreaterThan(bills * 0.999);
      expect((n - 1) * leaves).toBeLessThan(bills * 1.001);
    }
  });

  it("bills not said are asked for; no bills is an answer (rule 5)", () => {
    const missing = saleOf({ offers: [cut] });
    expect(missing.line.key).toBe("sale.line.bills");
    expect(missing.sale!.bills_monthly).toBeNull();
    expect(missing.next.href).toBe("/intake?ask=5.1");
    const none = saleOf({
      offers: [cut],
      costs: [{ bucket: "fixed", amount: eur(0), cadence: "monthly" }],
    });
    expect(none.line.key).toBe("sale.line.noBills");
    expect(none.sale!.bills_monthly).toEqual(eur(0));
  });

  it("a bill without its amount is not counted as nothing", () => {
    const s = saleOf({ offers: [cut], costs: [rent, { bucket: "fixed", cadence: "monthly" }] });
    expect(s.line.key).toBe("sale.line.billWithout");
    expect(s.sale!.sales_to_cover).toBeNull();
  });

  it("a cost of each sale without its amount leaves no figure", () => {
    const s = saleOf({
      offers: [cut],
      costs: [rent, { bucket: "variable", cadence: "per_unit" }],
    });
    expect(s).toMatchObject({
      status: "ask",
      title: { key: "sale.ask.perSale.title" },
      sale: null,
    });
  });

  it("an unknown cost is asked for, never taken as free (rule 5)", () => {
    const s = saleOf({ offers: [{ ...cut, cost: null }], costs: [rent] });
    expect(s.status).toBe("ask");
    expect(s.sale).toBeNull();
    expect(s.next.href).toContain(`offers.${rowId(1)}.cost_to_deliver`);
    const free = saleOf({ offers: [{ ...cut, cost: eur(0) }], costs: [rent] });
    expect(free.sale!.leaves).toEqual(eur(45));
  });

  it("a thing that costs 0 is asked about, never shown as pure profit, until they say it is right", () => {
    const lamp = { ...cut, name: "Cube lamp", kind: "physical" as const, cost: eur(0) };
    const said = { offers: [lamp], costs: [rent] };
    const key = `offers.${rowId(1)}.cost_to_deliver`;
    const s = saleOf(said);
    expect(s).toMatchObject({
      status: "ask",
      title: { key: "sale.ask.zeroCost.title" },
      sale: null,
    });
    expect(s.next.href).toContain(key);
    const right = { ...only({ "identity.legal_name": "M" }, said), costs_nothing: new Set([key]) };
    expect(of(run(right), "sale").sale!.leaves).toEqual(eur(45));
  });

  it("a missing price is asked for", () => {
    const s = saleOf({ offers: [{ ...cut, price: null }] });
    expect(s.next.href).toContain(`offers.${rowId(1)}.price`);
  });

  it("one offer left out of the average stops the count of sales", () => {
    const s = saleOf({ offers: [cut, { ...cut, name: "Colour", cost: null }], costs: [rent] });
    expect(s.line.key).toBe("sale.line.others");
    expect(s.sale!.sales_to_cover).toBeNull();
    expect(s.next.href).toContain(`offers.${rowId(2)}.cost_to_deliver`);
  });

  it("no sales said is only what it takes", () => {
    const s = saleOf({ offers: [{ ...cut, volume: null }], costs: [rent] });
    expect(s.line.key).toBe("sale.line.cover");
    expect(s.sale!.sales_now).toBeNull();
  });

  it("a loss is said plainly", () => {
    const one = saleOf({ offers: [{ ...cut, cost: eur(50) }], costs: [rent] });
    expect(saying(one.title)).toBe("One Haircut loses you €5");
    const two = saleOf({
      offers: [
        { ...cut, cost: eur(50) },
        { ...cut, name: "Colour", cost: eur(60) },
      ],
      costs: [rent],
    });
    expect(two.title.key).toBe("sale.title.averageLoss");
  });

  it("prices in another currency are never added up (rule 1)", () => {
    const usd = (n: number) => money(n * 100, "USD");
    const s = saleOf({ offers: [{ ...cut, price: usd(45), cost: usd(6) }], costs: [rent] });
    expect(s).toMatchObject({ status: "ask", title: { key: "sale.ask.currency.title" } });
  });

  it("a stated margin stands in where no cost was given", () => {
    const margin = (facts: Record<string, unknown>, costs: BusinessSaid["costs"] = [rent]) =>
      of(
        run(
          only({ "costs.gross_margin": 50, ...facts }, { offers: [{ ...cut, cost: null }], costs }),
        ),
        "sale",
      );
    // 1,950 ÷ 50% = 3,900.
    expect(margin({}).line).toMatchObject({
      key: "sale.line.takeCover",
      values: { needed: { money: eur(3_900) } },
    });
    expect(margin({ "revenue.monthly_revenue": eur(3_900) }).line.key).toBe("sale.line.takeOver");
    expect(margin({ "revenue.monthly_revenue": eur(3_899) }).line.key).toBe("sale.line.takeUnder");
    expect(margin({}, []).line.key).toBe("sale.line.bills");
    expect(margin({ "costs.gross_margin": 0 }).status).toBe("ask");
  });
});

describe("4. what Lex has ready", () => {
  it("at most three, the waiting decision first, none needing a connection", () => {
    const i = firstDayInputs("shop");
    const ready = of(run({ ...i, decision: { summary: "Raise the candle price" } }), "ready");
    expect(ready.ready.map((r) => r.key)).toEqual(["decision", "plan", "site"]);
    expect(ready.next).toEqual(ready.ready[0]!.step);
    for (const r of ready.ready) expect(r.step.href).not.toContain("/connections");
  });

  it("the count in the title is the count shown", () => {
    const ready = of(run(salon()), "ready");
    expect(ready.title.values).toEqual({ count: ready.ready.length });
  });

  it("a decision too long for one line is opened, not cut", () => {
    const ready = of(run(salon({}, { decision: { summary: "x".repeat(200) } })), "ready");
    expect(ready.ready[0]!.line.key).toBe("ready.decision.lineLong");
  });

  it("a plan already drawn up or running says so", () => {
    const plan = (s: FirstDayInputs["plan_status"]) =>
      of(run(salon({}, { plan_status: s })), "ready").ready.find((r) => r.key === "plan")!;
    expect(plan(null).title.key).toBe("ready.plan.title");
    expect(plan("draft").title.key).toBe("ready.plan.titleDraft");
    expect(plan("approved").title.key).toBe("ready.plan.titleRunning");
  });

  it("no website said is no website to check", () => {
    const keys = (i: FirstDayInputs) => of(run(i), "ready").ready.map((r) => r.key);
    expect(keys(salon())).not.toContain("site");
    expect(keys(firstDayInputs("cleaning"))).toContain("site");
  });

  it("a higher price is worked by hand", () => {
    const i = only({}, { offers: [cut] });
    const e = computeEconomics(i.view as SnapshotView, "EUR");
    // 47.25 − 6 = 41.25; 39 × 100 ÷ 41.25 = 94.5, so 95 still earn it: 5 fewer.
    expect(fewerAt(e.offers[0]!, e, PRICE_STEP)).toBe(5);
    const unsold = only({}, { offers: [{ ...cut, volume: null }] });
    const u = computeEconomics(unsold.view as SnapshotView, "EUR");
    expect(fewerAt(u.offers[0]!, u, PRICE_STEP)).toBeNull();
  });
});

describe("5. the one thing to connect", () => {
  const to = (facts: Record<string, unknown>, extra: Partial<FirstDayInputs> = {}) =>
    of(run({ ...only(facts), ...extra }), "connect");
  const kind = (code: string) => ({ "identity.business_type": { code } });

  it("is chosen from their answers", () => {
    expect(to(kind("barber")).title.key).toBe("connect.calendar.title");
    // In their own words: what they come closest to sets the order, and only the answer is named.
    const wrote = (near?: string) => ({
      ...kind("other"),
      ...(near ? { "identity.business_type_nearest": { code: near } } : {}),
    });
    const groomer = to(wrote("salon_beauty"));
    expect(groomer.title.key).toBe("connect.calendar.title");
    expect(JSON.stringify(groomer.basis)).not.toContain("_nearest");
    expect(to(wrote()).title.key).toBe("connect.bank.title");
    expect(to({ ...kind("barber"), "service.uses_booking": false }).title.key).toBe(
      "connect.bank.title",
    );
    expect(to(kind("ecommerce_store")).title.key).toBe("connect.shop.title");
    expect(to(kind("cafe")).title.key).toBe("connect.till.title");
    expect(to({}).status).toBe("ask");
  });

  it("names the tool they said they use", () => {
    const named = (platform: string, name: string) =>
      to(kind("barber"), { named: [{ platform, name, href: "/connections?tab=read" }] });
    expect(saying(named("square", "Square").title)).toBe("Connect Square");
    expect(named("square", "Square").line.key).toBe("connect.till.line");
    expect(named("stripe", "Stripe").line.key).toBe("connect.payments.line");
    // One that brings no sales does not displace the calendar.
    expect(named("instagram", "Instagram").title.key).toBe("connect.calendar.title");
  });

  it("once sales come in, it asks for nothing more", () => {
    expect(to(kind("barber"), { measuring: true }).title.key).toBe("connect.done.title");
  });

  it("every choice opens the connections page", () => {
    for (const c of CONNECT_FIRST) expect(c.href).toMatch(/^\/connections/);
  });
});

describe("the words", () => {
  const leaves = (o: object, at = ""): string[] =>
    Object.entries(o).flatMap(([k, v]) =>
      typeof v === "string" ? [`${at}${k}`] : leaves(v as object, `${at}${k}.`),
    );
  const catalogue = leaves(en.home.firstDay);

  it("every key used is in the catalogue, and every key in it is used", () => {
    const used = new Set(built.flatMap((t) => [t.key, ...wordsIn(t)]));
    expect([...used].filter((k) => !catalogue.includes(k))).toEqual([]);
    expect(catalogue.filter((k) => !used.has(k))).toEqual([]);
  });

  it.each(LOCALES)("prints in %s with nothing left over", (locale) => {
    const w = { tr: trFor(locale, FIRST_DAY_WORDS), locale };
    for (const t of built) {
      const out = sayFirstDay(t, w);
      expect(out.trim(), t.key).not.toBe("");
      expect(out, t.key).not.toContain(t.key);
      expect(out, t.key).not.toMatch(/[{}]|undefined|NaN|\[object/);
    }
  });
});

const wordsIn = (t: FirstDayText): string[] =>
  Object.values(t.values ?? {}).flatMap((v) =>
    typeof v === "object" && "word" in v ? [v.word] : [],
  );
