// Four businesses that answered the interview's core questions, had their
// first diagnosis, and have connected nothing: a hair salon, a gym, an online
// shop and a cleaning company, and one that answered almost nothing. Made up,
// and complete enough that everything Home says about them is worked out by the
// real code. No database, so a picture can be drawn from them in the browser.

import type { Money } from "../core/money";
import { money } from "../core/money";
import type { Field } from "../core/field";
import type { SourceRef } from "../core/source-ref";
import type { AppLocale } from "../i18n/locales";
import type { ChannelInput, Known, OfferInput, PlanInputs } from "../marketing/plan";
import type { SnapshotEntity } from "../profile/snapshot";
import type { FirstDay, FirstDayInputs, FirstDayReport } from "./first-day";
import { firstDay } from "./first-day";

export const FIRST_DAY_BUSINESSES = ["salon", "gym", "shop", "cleaning"] as const;
export type FirstDayBusiness = (typeof FIRST_DAY_BUSINESSES)[number];

const TODAY = "2026-12-28";
const AT = `${TODAY}T09:00:00.000Z`;
const OWNER: SourceRef = { kind: "owner_input" };

/** An id in a real row's shape, so a link to one of its fields is built as the app builds it. */
export const rowId = (n: number): string =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** A fact as the interview records it: said by the owner. */
export function said(key: string, value: unknown, status = "answered"): Field<unknown> {
  return {
    id: key,
    value,
    status,
    confidence: 0.75,
    source: OWNER,
    observed_at: AT,
    recorded_at: AT,
    superseded_by: null,
    note: null,
  } as unknown as Field<unknown>;
}

export interface OfferSaid {
  name: string;
  kind: string;
  price: Money | null;
  /** Null when they did not know it. */
  cost: Money | null;
  volume: number | null;
}
interface CostSaid {
  bucket: "fixed" | "variable";
  amount?: Money;
  cadence?: string;
  share?: number;
}
export interface BusinessSaid {
  currency: string;
  facts: Readonly<Record<string, unknown>>;
  offers: readonly OfferSaid[];
  best?: number;
  costs: readonly CostSaid[];
  channels: readonly { type: string; platform: string | null; name: string }[];
  discovery?: string;
  goal?: string;
}

const known = <T>(value: T | null, key: string): Known<T> | null =>
  value === null ? null : { value, key, measured: false };

/** The builder's inputs for a business that said this, before any report. */
export function inputsFrom(b: BusinessSaid, extra: Partial<FirstDayInputs> = {}): FirstDayInputs {
  const facts = new Map<string, Field<unknown>>();
  const entities: SnapshotEntity[] = [];
  const say = (key: string, value: unknown) => facts.set(key, said(key, value));
  for (const [key, value] of Object.entries(b.facts)) say(key, value);

  const offers = b.offers.map((o, n): OfferInput => {
    const id = rowId(n + 1);
    const of = `offers.${id}`;
    entities.push({ spine: "offers", id, kind: o.kind });
    say(`${of}.name`, o.name);
    if (o.price) say(`${of}.price`, o.price);
    if (o.cost) say(`${of}.cost_to_deliver`, o.cost);
    else facts.set(`${of}.cost_to_deliver`, said(`${of}.cost_to_deliver`, null, "unknown"));
    if (o.volume !== null) say(`${of}.volume_period`, o.volume);
    return {
      id,
      name: o.name,
      kind: o.kind,
      lifecycle: null,
      price: known(o.price, `${of}.price`),
      cost: known(o.cost, `${of}.cost_to_deliver`),
      margin_stated: null,
      sale_costs_minor: 0,
      volume: known(o.volume, `${of}.volume_period`),
      main_customer: null,
    };
  });
  if (offers.length > 0) say("offers", { entity_ids: offers.map((o) => o.id) });
  const best = b.best === undefined ? null : rowId(b.best + 1);
  if (best) say("offers.best_seller_id", { code: best });
  if (b.discovery) say("customers.discovery_path", b.discovery);
  if (b.channels.length > 0) say("channels.primary_id", { code: rowId(300) });

  b.costs.forEach((c, n) => {
    const id = rowId(100 + n);
    entities.push({ spine: "cost_items", id, kind: c.bucket });
    if (c.amount) say(`costs.${id}.amount`, c.amount);
    if (c.cadence) say(`costs.${id}.cadence`, { code: c.cadence });
    if (c.share !== undefined) say(`costs.${id}.share_of_sale`, c.share);
  });
  for (const [bucket, key] of [
    ["fixed", "costs.fixed_monthly"],
    ["variable", "costs.variable"],
  ] as const) {
    const ids = b.costs.flatMap((c, n) => (c.bucket === bucket ? [rowId(100 + n)] : []));
    if (ids.length > 0) say(key, { entity_ids: ids });
  }

  const plan: PlanInputs = {
    today: TODAY,
    goals: b.goal ? [{ id: rowId(200), statement: b.goal, area: "increase_revenue" }] : [],
    segments: [],
    sells_to: (b.facts["customers.type"] as { code?: string } | undefined)?.code ?? null,
    typical_customer: null,
    customers_visit: false,
    offers,
    best_seller_id: best,
    refund_policy: null,
    channels: b.channels.map((c, n): ChannelInput => ({
      channel_id: rowId(300 + n),
      type: c.type,
      platform: c.platform,
      name: c.name,
      monthly_sales: null,
      posts_did_well: false,
    })),
    discovery: b.discovery ?? null,
    best_post: null,
    primary_id: b.channels.length > 0 ? rowId(300) : null,
    underperforming_id: null,
    hours_per_week: null,
    posts_now: null,
    business_margin: null,
    ceiling: null,
    advertising: "no",
    do_not_repeat: null,
    orders_monthly: null,
    last: null,
    has_sales: true,
  };
  return {
    locale: "en",
    currency: b.currency,
    view: { facts, entities },
    plan,
    plan_status: null,
    report: null,
    decision: null,
    named: [],
    measuring: false,
    costs_nothing: new Set(),
    ...extra,
  };
}

const eur = (major: number) => money(major * 100, "EUR");
const gbp = (major: number) => money(major * 100, "GBP");
const huf = (major: number) => money(major * 100, "HUF");
const code = (c: string) => ({ code: c });

type Scenario = FirstDayReport["recommendations"][number]["scenario"];
const cases = (low: Money | null, base: Money | null, high: Money | null) => {
  const outcome = <C extends "base" | "downside" | "upside">(c: C, m: Money | null) => ({
    case: c,
    statement: "",
    profit_delta_monthly: m,
    formula: null,
  });
  return {
    downside_case: outcome("downside", low),
    base_case: outcome("base", base),
    upside_case: outcome("upside", high),
  };
};
const worked = (low: Money, base: Money, high: Money, fields: readonly string[]): Scenario => ({
  ...cases(low, base, high),
  assumptions: fields.map((source_field) => ({ source_field })),
});
const unpriced: Scenario = { ...cases(null, null, null), assumptions: [] };

const offerField = (n: number, field: string) => `offers.${rowId(n + 1)}.${field}`;

/** What each said in the core questions. */
export const SAID: Readonly<Record<FirstDayBusiness, BusinessSaid>> = {
  salon: {
    currency: "EUR",
    facts: {
      "identity.legal_name": "Corner Chair",
      "legal.country": "Ireland",
      "identity.business_type": code("salon_beauty"),
      "identity.description": "We cut and colour hair for people who live nearby.",
      "identity.sells": [code("services")],
      "presence.type": code("physical_only"),
      "presence.market_scope": code("local"),
      "customers.type": code("b2c"),
      "revenue.generates_revenue": code("yes"),
      "revenue.monthly_revenue": eur(18_000),
    },
    offers: [
      { name: "Haircut", kind: "service", price: eur(45), cost: eur(6), volume: 180 },
      { name: "Full colour", kind: "service", price: eur(120), cost: eur(28), volume: 60 },
      { name: "Blow-dry", kind: "service", price: eur(30), cost: eur(3), volume: 90 },
    ],
    best: 0,
    costs: [
      { bucket: "fixed", amount: eur(2_200), cadence: "monthly" },
      { bucket: "fixed", amount: eur(7_400), cadence: "monthly" },
      { bucket: "fixed", amount: eur(90), cadence: "monthly" },
      { bucket: "fixed", amount: eur(1_200), cadence: "annual" },
    ],
    channels: [{ type: "social_organic", platform: "instagram", name: "Instagram" }],
    discovery: "Friends tell them, or Instagram",
    goal: "Fill the quiet weekday mornings",
  },
  gym: {
    currency: "GBP",
    facts: {
      "identity.legal_name": "Northgate Gym",
      "legal.country": "United Kingdom",
      "identity.business_type": code("gym_fitness"),
      "identity.description": "A small gym with classes and personal training.",
      "identity.sells": [code("services"), code("subscriptions")],
      "presence.type": code("both"),
      "presence.website_url": "https://www.northgate-gym.example",
      "presence.market_scope": code("local"),
      "customers.type": code("b2c"),
      "revenue.generates_revenue": code("yes"),
      "revenue.monthly_revenue": gbp(13_600),
    },
    offers: [
      {
        name: "Monthly membership",
        kind: "subscription",
        price: gbp(42),
        cost: gbp(2),
        volume: 260,
      },
      { name: "Personal training", kind: "service", price: gbp(45), cost: gbp(25), volume: 60 },
    ],
    best: 0,
    costs: [
      { bucket: "fixed", amount: gbp(4_800), cadence: "monthly" },
      { bucket: "fixed", amount: gbp(6_900), cadence: "monthly" },
      { bucket: "fixed", amount: gbp(2_100), cadence: "quarterly" },
    ],
    channels: [{ type: "website", platform: null, name: "northgate-gym.example" }],
    goal: "Reach a full membership list by summer",
  },
  shop: {
    currency: "HUF",
    facts: {
      "identity.legal_name": "Pipacs Gyertya",
      "legal.country": "Magyarország",
      "identity.business_type": code("ecommerce_store"),
      "identity.description": "Hand-poured soy candles, sent by courier.",
      "identity.sells": [code("physical_products")],
      "presence.platforms": [code("shopify")],
      "presence.type": code("online_only"),
      "presence.website_url": "pipacsgyertya.example",
      "presence.market_scope": code("national"),
      "customers.type": code("b2c"),
      "revenue.generates_revenue": code("yes"),
      "revenue.monthly_revenue": huf(1_900_000),
    },
    offers: [
      { name: "Soy candle", kind: "physical", price: huf(6_990), cost: huf(2_450), volume: 160 },
      { name: "Gift box", kind: "physical", price: huf(14_900), cost: huf(6_800), volume: 45 },
    ],
    best: 0,
    costs: [
      { bucket: "fixed", amount: huf(420_000), cadence: "monthly" },
      { bucket: "fixed", amount: huf(28_000), cadence: "monthly" },
      { bucket: "variable", share: 2 },
      { bucket: "variable", amount: huf(250), cadence: "per_unit" },
    ],
    channels: [
      { type: "website", platform: null, name: "pipacsgyertya.example" },
      { type: "social_organic", platform: "tiktok", name: "TikTok" },
    ],
    discovery: "TikTok mostly",
    goal: "Sell more outside December",
  },
  cleaning: {
    currency: "EUR",
    facts: {
      "identity.legal_name": "Brightline Office Cleaning",
      "legal.country": "Germany",
      "identity.business_type": code("cleaning_services"),
      "identity.description": "We clean offices in the evening, on contract.",
      "identity.sells": [code("services")],
      "presence.type": code("both"),
      "presence.website_url": "https://brightline.example",
      "presence.market_scope": code("local"),
      "customers.type": code("b2b"),
      "revenue.generates_revenue": code("yes"),
      "revenue.monthly_revenue": eur(9_800),
      "costs.gross_margin": 45,
    },
    // What one contract costs them they did not know; the margin they did.
    offers: [
      { name: "Monthly office contract", kind: "service", price: eur(680), cost: null, volume: 12 },
      { name: "Deep clean", kind: "service", price: eur(410), cost: null, volume: 4 },
    ],
    best: 0,
    costs: [
      { bucket: "fixed", amount: eur(2_600), cadence: "monthly" },
      { bucket: "fixed", amount: eur(500), cadence: "monthly" },
    ],
    channels: [{ type: "referrals", platform: null, name: "Referrals" }],
    discovery: "Other companies recommend us",
    goal: "Five more contracts",
  },
};

const advice = (scenario: Scenario, title: string, addresses = 0) => ({
  title,
  addresses: [addresses],
  status: "proposed",
  scenario,
});

/** Each one's first diagnosis, its ranges worked out as lib/diagnosis/recommendations does. */
export const REPORTS: Readonly<Record<FirstDayBusiness, FirstDayReport>> = {
  salon: {
    language: "en",
    findings: [
      {
        area: "finance",
        title: "Full colour earns most and is priced low",
        evidence: [offerField(1, "price"), offerField(1, "cost_to_deliver")],
      },
      {
        area: "finance",
        title: "The haircut has room for a higher price",
        evidence: [offerField(0, "price"), offerField(0, "volume_period")],
      },
    ],
    recommendations: [
      // 129.60 − 28 = 101.60 a sale against 92.00 now, on 54, 58 and 60 of today's 60.
      advice(
        worked(
          money(-3_360, "EUR"),
          money(37_280, "EUR"),
          money(57_600, "EUR"),
          ["price", "cost_to_deliver", "volume_period"].map((f) => offerField(1, f)),
        ),
        "Raise the full colour price by 8%",
      ),
      // 47.25 − 6 = 41.25 a sale against 39.00 now, on 171, 176 and 180 of today's 180.
      advice(
        worked(
          money(3_375, "EUR"),
          money(24_000, "EUR"),
          money(40_500, "EUR"),
          ["price", "cost_to_deliver", "volume_period"].map((f) => offerField(0, f)),
        ),
        "Raise the haircut price by 5%",
        1,
      ),
    ],
  },
  gym: {
    language: "en",
    findings: [
      {
        area: "finance",
        title: "The membership does not cover the bills yet",
        evidence: [offerField(0, "price"), "costs.fixed_monthly"],
      },
    ],
    recommendations: [
      // 44.94 − 2 = 42.94 a member against 40.00 now, on 244, 252 and 260 of today's 260.
      advice(
        worked(
          money(7_736, "GBP"),
          money(42_088, "GBP"),
          money(76_440, "GBP"),
          ["price", "cost_to_deliver", "volume_period"].map((f) => offerField(0, f)),
        ),
        "Raise the membership price by 7%",
      ),
    ],
  },
  shop: {
    language: "en",
    findings: [
      {
        area: "product",
        title: "The gift box carries more than its share",
        evidence: [offerField(1, "price"), offerField(1, "volume_period")],
      },
    ],
    recommendations: [
      // 15,794 − 6,800 = 8,994 a box against 8,100 now, on 41, 43 and 45 of today's 45.
      advice(
        worked(
          huf(4_254),
          huf(22_242),
          huf(40_230),
          ["price", "cost_to_deliver", "volume_period"].map((f) => offerField(1, f)),
        ),
        "Raise the gift box price by 6%",
      ),
    ],
  },
  cleaning: {
    language: "en",
    findings: [
      {
        area: "finance",
        title: "What a contract costs you is not known",
        evidence: ["costs.gross_margin", offerField(0, "price")],
      },
    ],
    recommendations: [advice(unpriced, "Write down the hours one contract takes")],
  },
};

/** What the builder is given for one of the four, its first diagnosis made and nothing connected. */
export function firstDayInputs(which: FirstDayBusiness, locale: AppLocale = "en"): FirstDayInputs {
  return inputsFrom(SAID[which], {
    locale,
    // Written in the reader's language, as each owner's own report is.
    report: { ...REPORTS[which], language: locale },
    decision: which === "gym" ? { summary: "Raise the membership price by 7%" } : null,
    named: which === "shop" ? [{ platform: "shopify", name: "Shopify", href: SHOPIFY }] : [],
  });
}
const SHOPIFY = "/connections?tab=read&focus=cn-src-shopify";

/** The FirstDay of each of the four, for tests and pictures. */
export function firstDayFixtures(
  locale: AppLocale = "en",
): Readonly<Record<FirstDayBusiness, FirstDay>> {
  return {
    salon: firstDay(firstDayInputs("salon", locale)),
    gym: firstDay(firstDayInputs("gym", locale)),
    shop: firstDay(firstDayInputs("shop", locale)),
    cleaning: firstDay(firstDayInputs("cleaning", locale)),
  };
}

/** A business that gave its name and answered nothing else. */
export function barelyAnswered(locale: AppLocale = "en"): FirstDay {
  return firstDay(
    inputsFrom(
      {
        currency: "EUR",
        facts: { "identity.legal_name": "Marlow & Co" },
        offers: [],
        costs: [],
        channels: [],
      },
      { locale },
    ),
  );
}
