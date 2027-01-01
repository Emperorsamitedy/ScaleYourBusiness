// Home on a business's first day: what the owner's own answers and the first
// diagnosis already say, before anything is connected. Pure: arithmetic and
// choice over facts read elsewhere (first-day-load.ts), no model call, no
// typical figure. An item whose answer is missing asks the one question that
// would bring it, so the page is full without a made-up word in it.

import { askHref } from "../../components/marketing-plan/view";
import { forecastRange } from "../../components/report/figures";
import type { ForecastCase } from "../../components/report/figures";
import type { ConditionContext, ConditionExpr } from "../conditions/evaluate";
import { evaluate } from "../conditions/evaluate";
import { nearestKey } from "../core/own-words";
import { isMeasuredSource } from "../connectors/measured";
import { countryCode } from "../core/country";
import { enumCode, tidyWords } from "../core/enum-value";
import type { Money } from "../core/money";
import { add, money, scaleMinor, scaleMinorBy, subtract } from "../core/money";
import { isOwnersAnswer } from "../core/source-ref";
import type { EconomicsResult, OfferEconomics } from "../economics/unit-economics";
import { computeEconomics, perCount, perSaleMinor } from "../economics/unit-economics";
import type { AppLocale } from "../i18n/locales";
import type { PlanInputs } from "../marketing/plan";
import { choosePlan } from "../marketing/plan";
import { addressIn } from "../presence/detect";
import type { SnapshotView } from "../profile/snapshot";

/* ── the types the screen builds on ── */

/** In order of worth to an owner; FirstDay.items is always in this order. */
export const FIRST_DAY_KEYS = ["you", "money", "sale", "ready", "connect"] as const;
export type FirstDayKey = (typeof FIRST_DAY_KEYS)[number];

/**
 * A value inside a sentence. Printed for the reader by `sayFirstDay`
 * (first-day-say.ts), never by hand: an amount in the reader's format, a
 * country in the reader's language, a word from the same catalogue.
 */
export type FirstDayValue =
  | string
  | number
  /** Money; `about` prints a worked-out amount no finer than it is known. */
  | { money: Money; about?: true }
  /** A share in whole percent, printed with the reader's own percent sign. */
  | { percent: number }
  /** The owner's own names for things, printed as a list ("cuts, colour and beards"). */
  | { list: readonly string[] }
  /** An ISO country code, printed as its name. */
  | { country: string }
  /** Another key under `home.firstDay`, printed as a word in the sentence. */
  | { word: string };

/** Catalogue key under `home.firstDay`, with its values. Never a finished sentence. */
export interface FirstDayText {
  key: string;
  values?: Readonly<Record<string, FirstDayValue>>;
}

/** What an item rests on: `text` is the few words shown ("From your answers"). */
export interface FirstDayBasis {
  /** answers: said by the owner. worked_out: arithmetic on what they said. diagnosis: the first report. */
  kind: "answers" | "worked_out" | "diagnosis";
  text: FirstDayText;
  /** The fact keys it rests on. */
  keys: readonly string[];
}

/** One next step; `href` opens a real screen. */
export interface FirstDayStep {
  label: FirstDayText;
  href: string;
}

/** An estimate, always a range; the same currency on both ends. */
export interface FirstDayRange {
  low: Money;
  high: Money;
  per: "month";
}

/** One thing Lex can do now without a connection. */
export interface FirstDayReady {
  key: string;
  title: FirstDayText;
  line: FirstDayText;
  step: FirstDayStep;
}

/** The figures behind item "sale", for a small drawing. */
export interface FirstDaySale {
  /** Across the offers as they sell now, or of the only one. */
  price: Money;
  /** What goes out with each sale. price = costs + leaves. */
  costs: Money;
  leaves: Money;
  /** Null when the bills were not said, or no number of sales covers them. */
  bills_monthly: Money | null;
  sales_to_cover: number | null;
  /** Sales a month the owner said; null when they did not. */
  sales_now: number | null;
}

export interface FirstDayItem {
  key: FirstDayKey;
  /** known: it says something true about this business. ask: `next` opens the question that would bring it. */
  status: "known" | "ask";
  /** Under 60 characters in English. */
  title: FirstDayText;
  /** One line under it. */
  line: FirstDayText;
  /** Null on an item that asks. */
  basis: FirstDayBasis | null;
  next: FirstDayStep;
  /** Item "money" only, when the finding has a range. */
  range: FirstDayRange | null;
  /** Item "sale" only. */
  sale: FirstDaySale | null;
  /** Item "ready" only: at most three. Empty elsewhere. */
  ready: readonly FirstDayReady[];
}

export interface FirstDay {
  /** Always the five, in FIRST_DAY_KEYS' order; never empty. */
  items: readonly FirstDayItem[];
  /** How many of the five are known. */
  known: number;
  /** The business's own name, when said. */
  name: string | null;
}

/* ── what it is worked out from ── */

/** The first diagnosis, as much of it as Home says. */
export interface FirstDayReport {
  /** The language its words were written in. */
  language: AppLocale;
  /** The severest first, as the report keeps them. */
  findings: readonly { area: string; title: string; evidence: readonly string[] }[];
  recommendations: readonly {
    title: string;
    addresses: readonly number[];
    status?: string;
    scenario: {
      base_case: ForecastCase;
      downside_case: ForecastCase;
      upside_case: ForecastCase;
      assumptions: readonly { source_field: string | null }[];
    };
  }[];
}

export interface FirstDayInputs {
  /** The reader's language. */
  locale: AppLocale;
  /** The business's reporting currency. */
  currency: string;
  /** Its current facts and lists. */
  view: Pick<SnapshotView, "facts" | "entities">;
  /** What the marketing plan is chosen from (lib/marketing/plan-inputs). */
  plan: PlanInputs;
  /** The plan already drawn up, waiting for a yes or running; null when none is. */
  plan_status: "draft" | "approved" | null;
  report: FirstDayReport | null;
  /** The first decision waiting for the owner. */
  decision: { summary: string } | null;
  /** What they said they use and have not connected, with its own card (lib/connectors/named-tools). */
  named: readonly { platform: string; name: string; href: string }[];
  /** A connection or a file already brings in sales or bookings. */
  measuring: boolean;
  /** The costs of 0 they were asked about and said are right, by their keys (lib/validation). */
  costs_nothing: ReadonlySet<string>;
}

/* ── small helpers ── */

const text = (key: string, values?: FirstDayText["values"]): FirstDayText =>
  values ? { key, values } : { key };

/** Pure: at most `max` characters, cut between words, with an ellipsis. */
export function clip(said: string, max: number): string {
  const tidy = tidyWords(said);
  if ([...tidy].length <= max) return tidy;
  const cut = [...tidy].slice(0, max - 1).join("");
  const at = cut.lastIndexOf(" ");
  return `${(at > max / 2 ? cut.slice(0, at) : cut).replace(/[\s,;:.–-]+$/u, "")}…`;
}

type View = FirstDayInputs["view"];

/** The owner's answer, or a measurement; never a guess of ours. Null when there is none. */
function valueOf(view: View, key: string): unknown {
  const f = view.facts.get(key);
  if (!f || f.value === null) return null;
  return isOwnersAnswer(f) || (f.status === "inferred" && isMeasuredSource(f.source))
    ? f.value
    : null;
}

const wordsOf = (view: View, key: string): string | null => {
  const v = valueOf(view, key);
  const said = typeof v === "string" ? tidyWords(v) : "";
  return said === "" ? null : said;
};
const codeOf = (view: View, key: string): string | null => enumCode(valueOf(view, key));

/** Where one question is answered: asked, or opened to be changed once it has an answer. */
function ask(view: View, question_id: string, field_key: string): string {
  const status = view.facts.get(field_key)?.status;
  const answered = status !== undefined && status !== "unknown" && status !== "unasked";
  return askHref({ question_id, field_key, ...(answered ? { answered: true as const } : {}) });
}

const item = (
  i: Pick<FirstDayItem, "key" | "title" | "line" | "next"> & Partial<FirstDayItem>,
): FirstDayItem => ({ status: "known", basis: null, range: null, sale: null, ready: [], ...i });

/** An item whose answer is missing: what one question would bring, and where it is asked. */
const asking = (key: FirstDayKey, which: string, href: string, values?: FirstDayText["values"]) =>
  item({
    key,
    status: "ask",
    title: text(`${key}.ask.${which}.title`, values),
    line: text(`${key}.ask.${which}.line`, values),
    next: { label: text("step.answer"), href },
  });

const basis = (kind: FirstDayBasis["kind"], keys: readonly string[]): FirstDayBasis => ({
  kind,
  text: text(`basis.${kind}`),
  keys: [...new Set(keys)],
});

/* ── 1. this business ── */

const NAME_MAX = 40;
const OFFER_MAX = 32;
const OFFERS_SAID = 3;
const OFFERS_ROOM = 64;
const SAID_MAX = 100;

const WHO = ["b2c", "b2b", "both"];
const WHERE = ["local", "national", "international", "mixed"];

/** A shop's title for one product ("Pair: Motion Sensor Cabinet Lights"), not what a person calls it. */
const isTitle = (name: string): boolean =>
  [...tidyWords(name)].length > OFFER_MAX || /[:|]|\s[-–—]\s/.test(name);

/** The words of a name, as compared: "Lights" and "light" are one. */
const wordsIn = (name: string): string[] =>
  tidyWords(name)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
const stem = (word: string): string => word.toLowerCase().replace(/(?<=\p{L}{3})(?<!s)s$/u, "");

/**
 * Pure: what most of these names call the thing sold, in the plural one of
 * them uses: "motion sensor lights" of "Cube: Motion Sensor Wall Light" and
 * "Pair: Motion Sensor Cabinet Lights". Null when they share less than two
 * words, or none says it in the plural.
 */
export function sharedKind(names: readonly string[]): string | null {
  if (names.length < 2) return null;
  const lists = names.map(wordsIn);
  const holds = (list: readonly string[], s: string) => list.some((w) => stem(w) === s);
  const most = (s: string) => lists.filter((l) => holds(l, s)).length > names.length / 2;
  // In the order of the first name that has them all.
  const shared = [...new Set(lists.flat().map(stem))].filter((s) => most(s) && !/^\d+$/.test(s));
  const whole = lists.find((l) => shared.every((s) => holds(l, s)));
  if (shared.length < 2 || whole === undefined) return null;
  const kept = whole.filter((w) => shared.includes(stem(w)));
  const last = kept.at(-1)!;
  const plural = lists.flat().find((w) => stem(w) === stem(last) && w.toLowerCase() !== stem(last));
  if (plural === undefined) return null;
  // "LED" stays as it is; a title's capitals go.
  const plain = (w: string) => (w === w.toUpperCase() && w.length > 1 ? w : w.toLowerCase());
  return clip([...kept.slice(0, -1), plural].map(plain).join(" "), OFFER_MAX * 2);
}

/**
 * What is sold, as one line can say it: the offers as the owner named them,
 * what sells most first. A shop's product titles are never pasted together:
 * then what they share is said, or nothing (`names` empty: the owner's own
 * description stands instead).
 */
function offersSaid(p: PlanInputs, described: boolean): { names: string[]; keys: string[] } {
  const sold = p.offers
    .filter((o) => o.lifecycle !== "discontinued")
    .map((o, i) => ({ o, i }))
    .sort(
      (a, b) =>
        Number(b.o.id === p.best_seller_id) - Number(a.o.id === p.best_seller_id) ||
        (b.o.volume?.value ?? 0) - (a.o.volume?.value ?? 0) ||
        a.i - b.i,
    )
    .map(({ o }) => o);
  if (sold.slice(0, OFFERS_SAID).some((o) => isTitle(o.name))) {
    const kind = sharedKind(sold.map((o) => o.name));
    if (kind !== null) return { names: [kind], keys: sold.map((o) => `offers.${o.id}.name`) };
    if (described) return { names: [], keys: [] };
  }
  const names: string[] = [];
  const keys: string[] = [];
  for (const o of sold.slice(0, OFFERS_SAID)) {
    const name = clip(o.name, OFFER_MAX);
    if (names.length > 0 && names.join(", ").length + name.length > OFFERS_ROOM) break;
    names.push(name);
    keys.push(`offers.${o.id}.name`);
  }
  return { names, keys };
}

function you(i: FirstDayInputs): FirstDayItem {
  const { view } = i;
  const name = wordsOf(view, "identity.legal_name");
  const described = wordsOf(view, "identity.description");
  const offers = offersSaid(i.plan, described !== null);
  if (name === null) return asking("you", "name", ask(view, "1.1", "identity.legal_name"));
  if (offers.names.length === 0 && described === null)
    return asking("you", "does", ask(view, "1.3", "identity.description"), {
      name: clip(name, NAME_MAX),
    });

  const country = wordsOf(view, "legal.country");
  const code = country === null ? null : countryCode(country);
  const place: FirstDayValue | null =
    code !== null ? { country: code } : country === null ? null : clip(country, 24);
  const who = codeOf(view, "customers.type");
  const where = codeOf(view, "presence.market_scope");
  const whoSaid = who !== null && WHO.includes(who);
  const whereSaid = where !== null && WHERE.includes(where);
  const line =
    offers.names.length === 0
      ? text("you.line.said", { said: clip(described!, SAID_MAX) })
      : text(
          `you.line.${whoSaid ? (whereSaid ? "full" : "who") : whereSaid ? "where" : "offers"}`,
          {
            offers: { list: offers.names },
            ...(whoSaid ? { who: { word: `who.${who}` } } : {}),
            ...(whereSaid ? { where: { word: `where.${where}` } } : {}),
          },
        );
  return item({
    key: "you",
    title: text(place === null ? "you.title.name" : "you.title.place", {
      name: clip(name, NAME_MAX),
      ...(place === null ? {} : { place }),
    }),
    line,
    basis: basis("answers", [
      "identity.legal_name",
      ...(place === null ? [] : ["legal.country"]),
      ...(offers.names.length === 0 ? ["identity.description"] : offers.keys),
      ...(offers.names.length > 0 && whoSaid ? ["customers.type"] : []),
      ...(offers.names.length > 0 && whereSaid ? ["presence.market_scope"] : []),
    ]),
    next: { label: text("you.next"), href: "/profile" },
  });
}

/* ── 2. the money finding ── */

const TITLE_MAX = 58;
const FIRST_MAX = 62;
const AREAS = ["marketing", "sales", "finance", "operations", "product", "customers"];

/**
 * The biggest gain the diagnosis worked out: the largest base case among those
 * that cannot lose, else among those that can. One the owner turned down, one
 * with nothing to gain, and one in another currency are left out.
 */
function biggest(r: FirstDayReport, currency: string) {
  const worked = r.recommendations.flatMap((rec) => {
    if (rec.status === "rejected") return [];
    const s = rec.scenario;
    const range = forecastRange(s.downside_case, s.upside_case, s.base_case);
    if (!range || range.currency !== currency || range.high.amount_minor <= 0) return [];
    const base = s.base_case.profit_delta_monthly?.amount_minor ?? range.low.amount_minor;
    return [{ rec, low: range.low, high: range.high, base }];
  });
  const safe = worked.filter((w) => w.low.amount_minor >= 0);
  return (
    (safe.length > 0 ? safe : worked.filter((w) => w.base > 0)).sort(
      (a, b) => b.base - a.base,
    )[0] ?? null
  );
}

function moneyFinding(i: FirstDayInputs): FirstDayItem {
  const { report, view } = i;
  if (report === null)
    return {
      ...asking("money", "report", "/report"),
      next: { label: text("money.ask.report.next"), href: "/report" },
    };
  const gain = biggest(report, i.currency);
  const rec =
    gain?.rec ??
    report.recommendations.find((r) => r.status !== "rejected" && r.addresses.includes(0)) ??
    null;
  const finding = report.findings[rec?.addresses[0] ?? 0] ?? report.findings[0] ?? null;
  if (finding === null && gain === null) {
    // Nothing found: the first of the answers a finding rests on that is missing.
    const missing = (
      [
        ["3.1", "offers"],
        ["5.1", "costs.fixed_monthly"],
      ] as const
    ).find(([, key]) => valueOf(view, key) === null);
    return asking(
      "money",
      "more",
      missing ? ask(view, missing[0], missing[1]) : "/intake?again=start",
    );
  }

  // The report's own words are shown only to a reader of the language they were written in.
  const readable = report.language === i.locale;
  const said = finding ? tidyWords(finding.title).replace(/\.$/u, "") : "";
  const area = finding && AREAS.includes(finding.area) ? finding.area : "finance";
  const title =
    readable && said !== "" && [...said].length <= TITLE_MAX
      ? text("money.title.found", { finding: said })
      : text(`money.title.${area}`);
  const first = readable && rec ? clip(rec.title, FIRST_MAX) : null;

  let line: FirstDayText;
  if (gain) {
    // An estimate from their own figures is no finer than three of its digits.
    const lose = gain.low.amount_minor < 0;
    const kind = lose ? "swing" : gain.low.amount_minor === 0 ? "upTo" : "gain";
    line = text(`money.line.${kind}${first === null ? "Only" : ""}`, {
      ...(first === null ? {} : { first }),
      high: { money: gain.high, about: true },
      ...(kind === "upTo"
        ? {}
        : {
            low: {
              money: lose ? money(-gain.low.amount_minor, gain.low.currency) : gain.low,
              about: true,
            },
          }),
    });
  } else line = first === null ? text("money.line.open") : text("money.line.first", { first });

  return item({
    key: "money",
    title,
    line,
    basis: basis("diagnosis", [
      ...(finding?.evidence ?? []),
      ...(gain?.rec.scenario.assumptions ?? []).flatMap((a) =>
        a.source_field ? [a.source_field] : [],
      ),
    ]),
    next: { label: text("money.next"), href: "/report" },
    range: gain ? { low: gain.low, high: gain.high, per: "month" } : null,
  });
}

/* ── 3. what a sale leaves, and how many cover the bills ── */

const SIMULATE = "/simulate?tab=pricing";

interface Average {
  price: Money;
  leaves: Money;
  /** The offers it is taken over. */
  over: OfferEconomics[];
}

/**
 * What a sale leaves across the offers whose cost is known, weighted by how
 * many of each sell: break-even's own arithmetic, so the two always agree.
 */
export function averageSale(e: EconomicsResult): Average | null {
  const costed = e.offers.filter((o) => o.contribution !== null);
  const selling = costed.filter((o) => (o.volume ?? 0) > 0);
  const over = selling.length > 0 ? selling : costed;
  if (over.length === 0 || over.some((o) => o.price.currency !== e.currency)) return null;
  const weight = (o: OfferEconomics) => (selling.length > 0 ? o.volume! : 1);
  const total = over.reduce((n, o) => n + weight(o), 0);
  const costs = e.costs_per_sale?.value ?? null;
  const net = (o: OfferEconomics) =>
    o.contribution!.value.amount_minor - (costs ? perSaleMinor(costs, o.price.amount_minor) : 0);
  const sum = (f: (o: OfferEconomics) => number) =>
    over.reduce((n, o) => n + scaleMinor(f(o), weight(o)), 0);
  return {
    price: money(
      perCount(
        sum((o) => o.price.amount_minor),
        total,
      ),
      e.currency,
    ),
    leaves: money(perCount(sum(net), total), e.currency),
    over,
  };
}

/** The one field that keeps something they sell out of the average; null when everything is in it. */
function leftOut(i: FirstDayInputs, e: EconomicsResult, average: Average): string | null {
  for (const o of i.plan.offers) {
    if (o.lifecycle === "discontinued" || average.over.some((x) => x.offer_id === o.id)) continue;
    const known = e.offers.find((x) => x.offer_id === o.id);
    if (!known) return `offers.${o.id}.price`;
    if (known.volume === 0) continue;
    return `offers.${o.id}.${known.contribution === null ? "cost_to_deliver" : "volume_period"}`;
  }
  return null;
}

function sale(i: FirstDayInputs, e: EconomicsResult): FirstDayItem {
  const { view } = i;
  const bills = e.fixed_costs_monthly;
  const refused = e.refusals.find((r) => r.what === "break-even")?.missing ?? [];
  const kindOf = (key: string) => view.entities.find((x) => x.id === key.split(".")[1])?.kind;
  // A cost of each sale without its amount: what a sale leaves would come out too high.
  const uncounted = refused.find((k) => k.startsWith("costs.") && kindOf(k) === "variable");
  if (uncounted !== undefined) return asking("sale", "perSale", ask(view, "5.2", "costs.variable"));

  const average = averageSale(e);
  if (average === null) {
    const foreign = e.offers.find((o) => o.contribution !== null);
    return foreign
      ? asking("sale", "currency", ask(view, "3.1", `offers.${foreign.offer_id}.price`))
      : (byMargin(i, e) ?? askForSale(i, e));
  }

  // A thing they sell put down as costing 0: a sale would read as pure profit.
  const costKey = (o: OfferEconomics) => `offers.${o.offer_id}.cost_to_deliver`;
  const zero = average.over.find(
    (o) =>
      o.kind === "physical" &&
      o.cost_to_deliver?.amount_minor === 0 &&
      o.price.amount_minor > 0 &&
      !i.costs_nothing.has(costKey(o)),
  );
  if (zero) {
    return asking("sale", "zeroCost", ask(view, "3.1", costKey(zero)), {
      offer: clip(zero.name, 26),
    });
  }

  const { price, leaves } = average;
  const one = average.over.length === 1 ? average.over[0]! : null;
  const derived = average.over.flatMap((o) => o.contribution!.derived_from);
  const known = {
    key: "sale" as const,
    basis: basis("worked_out", [...derived, ...(e.costs_per_sale?.derived_from ?? [])]),
    sale: {
      price,
      costs: subtract(price, leaves),
      leaves,
      bills_monthly: null,
      sales_to_cover: null,
      sales_now: null,
    } satisfies FirstDaySale,
  };
  if (leaves.amount_minor <= 0) {
    const loss = { loss: { money: money(-leaves.amount_minor, leaves.currency) } };
    return item({
      ...known,
      title: text(one ? "sale.title.oneLoss" : "sale.title.averageLoss", {
        ...(one ? { offer: clip(one.name, 26) } : {}),
        ...loss,
      }),
      line: text("sale.line.loss"),
      next: { label: text("sale.next.price"), href: SIMULATE },
    });
  }
  const title = one
    ? text("sale.title.one", { offer: clip(one.name, 26), leaves: { money: leaves } })
    : text("sale.title.average", { leaves: { money: leaves, about: true } });
  const missing = leftOut(i, e, average);
  if (missing !== null) {
    return item({
      ...known,
      title,
      line: text("sale.line.others"),
      next: { label: text("step.answer"), href: ask(view, "3.1", missing) },
    });
  }

  const cover = e.break_even?.value ?? null;
  if (bills === null || cover === null) {
    const row = refused.find((k) => k.startsWith("costs.") && kindOf(k) === "fixed");
    return item({
      ...known,
      title,
      line: text(row === undefined ? "sale.line.bills" : "sale.line.billWithout"),
      next: {
        label: text("step.answer"),
        href: ask(view, "5.1", "costs.fixed_monthly"),
      },
    });
  }
  // Nothing sold yet is no comparison to make: then only what it takes is said.
  const now = Math.floor(average.over.reduce((n, o) => n + (o.volume ?? 0), 0)) || null;
  const n = cover.units_per_month;
  const free = bills.value.amount_minor === 0;
  const which = free ? "noBills" : now === null ? "cover" : now >= n ? "over" : "under";
  return item({
    ...known,
    title,
    line: text(
      `sale.line.${which}`,
      free
        ? undefined
        : { cover: n, bills: { money: bills.value }, ...(now === null ? {} : { now }) },
    ),
    basis: basis("worked_out", e.break_even!.derived_from),
    sale: { ...known.sale, bills_monthly: bills.value, sales_to_cover: n, sales_now: now },
    next: { label: text("sale.next.price"), href: SIMULATE },
  });
}

/** No cost for any offer, but the owner said what is left of what they take. */
function byMargin(i: FirstDayInputs, e: EconomicsResult): FirstDayItem | null {
  const { view } = i;
  const said = valueOf(view, "costs.gross_margin");
  if (typeof said !== "number" || !Number.isFinite(said) || said <= 0 || said > 100) return null;
  const bp = Math.round(said * 100);
  const bills = e.fixed_costs_monthly;
  // A bill without its amount makes the total too low to divide.
  const part = (e.refusals.find((r) => r.what === "break-even")?.missing ?? []).some(
    (k) => view.entities.find((x) => x.id === k.split(".")[1])?.kind === "fixed",
  );
  const title = text("sale.title.margin", { percent: { percent: Math.round(said) } });
  if (bills === null || part || bills.value.amount_minor <= 0) {
    const none = bills !== null && !part;
    return item({
      key: "sale",
      title,
      line: text(none ? "sale.line.noBills" : part ? "sale.line.billWithout" : "sale.line.bills"),
      basis: basis("answers", ["costs.gross_margin"]),
      next: none
        ? { label: text("sale.next.report"), href: "/report" }
        : { label: text("step.answer"), href: ask(view, "5.1", "costs.fixed_monthly") },
    });
  }
  const needed = money(
    scaleMinorBy(bills.value.amount_minor, 10_000, Math.max(1, bp)),
    bills.value.currency,
  );
  const takes = valueOf(view, "revenue.monthly_revenue") as Partial<Money> | null;
  const now =
    takes && Number.isSafeInteger(takes.amount_minor) && takes.currency === needed.currency
      ? money(takes.amount_minor!, takes.currency)
      : null;
  const which =
    now === null ? "takeCover" : now.amount_minor >= needed.amount_minor ? "takeOver" : "takeUnder";
  return item({
    key: "sale",
    title,
    line: text(`sale.line.${which}`, {
      needed: { money: needed, about: true },
      bills: { money: bills.value },
      ...(now === null ? {} : { now: { money: now } }),
    }),
    basis: basis("worked_out", [
      "costs.gross_margin",
      ...bills.derived_from,
      ...(now === null ? [] : ["revenue.monthly_revenue"]),
    ]),
    next: { label: text("sale.next.report"), href: "/report" },
  });
}

/** Neither a cost nor a margin: the one field that would bring it, for what sells most. */
function askForSale(i: FirstDayInputs, e: EconomicsResult): FirstDayItem {
  const { view, plan } = i;
  const best =
    e.offers.find((o) => o.offer_id === plan.best_seller_id) ??
    [...e.offers].sort((a, b) => (b.volume ?? 0) - (a.volume ?? 0))[0];
  if (best)
    return asking("sale", "cost", ask(view, "3.1", `offers.${best.offer_id}.cost_to_deliver`), {
      offer: clip(best.name, 26),
    });
  const offer = plan.offers[0];
  return offer
    ? asking("sale", "price", ask(view, "3.1", `offers.${offer.id}.price`), {
        offer: clip(offer.name, 26),
      })
    : asking("sale", "offers", ask(view, "3.1", "offers"));
}

/* ── 4. what Lex has ready ── */

const READY_MOST = 3;
/** The price change the ready item works through, in percent. */
export const PRICE_STEP = 5;

/**
 * Pure: how many fewer could sell each month at a price this much higher
 * before the month earns less than now. Arithmetic on stated figures, not a
 * guess at what customers do. Null when it can't be worked out.
 */
export function fewerAt(o: OfferEconomics, e: EconomicsResult, percent: number): number | null {
  if (o.contribution === null || o.volume === null || o.volume <= 0) return null;
  const costs = e.costs_per_sale?.value ?? null;
  if (costs && costs.per_item.currency !== o.price.currency) return null;
  const extra = (price: number) => (costs ? perSaleMinor(costs, price) : 0);
  const now = o.contribution.value.amount_minor - extra(o.price.amount_minor);
  const raised = add(
    o.price,
    money(scaleMinor(o.price.amount_minor, percent / 100), o.price.currency),
  );
  const then = subtract(raised, o.cost_to_deliver!).amount_minor - extra(raised.amount_minor);
  if (now <= 0 || then <= now) return null;
  // The smallest count that still earns what the month earns now.
  const enough = Math.ceil((now * o.volume) / then);
  return Math.max(0, Math.floor(o.volume - enough));
}

function readyNow(i: FirstDayInputs, e: EconomicsResult): FirstDayItem {
  const { view, plan } = i;
  const found: { ready: FirstDayReady; keys: string[] }[] = [];
  const have = (key: string, line: FirstDayText, href: string, keys: string[], variant = "") =>
    found.push({
      ready: {
        key,
        title: text(`ready.${key}.title${variant}`),
        line,
        step: { label: text(`ready.${key}.step${variant}`), href },
      },
      keys,
    });

  if (i.decision !== null) {
    const summary = tidyWords(i.decision.summary);
    have(
      "decision",
      summary !== "" && [...summary].length <= 90
        ? text("ready.decision.line", { summary })
        : text("ready.decision.lineLong"),
      "/proposals",
      [],
    );
  }

  const body = choosePlan(plan);
  const offer = body.offer?.value ?? null;
  if (offer !== null) {
    const main = body.channels?.value.main ?? null;
    const name = clip(offer.name, OFFER_MAX);
    have(
      "plan",
      main === null
        ? text("ready.plan.lineOffer", { offer: name })
        : text("ready.plan.line", { offer: name, channel: clip(main.name, 28) }),
      "/plan",
      // The plan also cites a question left open; that is no answer to rest on.
      [...(body.offer?.because ?? []), ...(body.channels?.because ?? [])]
        .map((b) => b.key)
        .filter((k) => valueOf(view, k) !== null),
      i.plan_status === null ? "" : i.plan_status === "draft" ? "Draft" : "Running",
    );
  }

  const site = wordsOf(view, "presence.website_url");
  const host = site === null ? null : addressIn(site);
  if (host !== null)
    have("site", text("ready.site.line", { site: clip(host.replace(/^www\./, ""), 40) }), "/site", [
      "presence.website_url",
    ]);

  const priced = [...e.offers]
    .sort(
      (a, b) =>
        Number(b.offer_id === plan.best_seller_id) - Number(a.offer_id === plan.best_seller_id) ||
        (b.volume ?? 0) - (a.volume ?? 0),
    )
    .map((o) => ({ o, fewer: fewerAt(o, e, PRICE_STEP) }))
    .find((x) => x.fewer !== null && x.fewer > 0);
  if (priced)
    have(
      "price",
      text("ready.price.line", {
        offer: clip(priced.o.name, OFFER_MAX),
        percent: { percent: PRICE_STEP },
        fewer: priced.fewer!,
      }),
      SIMULATE,
      [...priced.o.contribution!.derived_from, `offers.${priced.o.offer_id}.volume_period`],
    );

  const shown = found.slice(0, READY_MOST);
  if (shown.length === 0) return asking("ready", "offers", ask(view, "3.1", "offers"));
  return item({
    key: "ready",
    title: text("ready.title", { count: shown.length }),
    line: text("ready.line"),
    basis: basis(
      "answers",
      shown.flatMap((s) => s.keys),
    ),
    next: shown[0]!.ready.step,
    ready: shown.map((s) => s.ready),
  });
}

/* ── 5. the one thing worth connecting ── */

/** The kind they picked, or what their own words come closest to: it only orders what is offered. */
const type = (...codes: string[]): ConditionExpr => ({
  op: "or",
  terms: ["identity.business_type", nearestKey("identity.business_type")].flatMap((field) =>
    codes.map((value) => ({ op: "eq" as const, field, value })),
  ),
});

/** The connections that count sales, by the platform the owner named; the first is worth most. */
const NAMED_SALES: Readonly<Record<string, string>> = {
  shopify: "shop",
  woocommerce: "shop",
  square: "till",
  stripe: "payments",
};

/**
 * What helps most, by what they answered (rule 4: conditions are data). The
 * first that holds is offered; each opens the card where it is done.
 */
export const CONNECT_FIRST: readonly {
  key: string;
  when: ConditionExpr;
  /** The answers the condition reads. */
  reads: readonly string[];
  href: string;
}[] = [
  {
    key: "calendar",
    when: {
      op: "or",
      terms: [
        { op: "eq", field: "service.uses_booking", value: true },
        {
          op: "and",
          terms: [
            type("salon_beauty", "barber", "gym_fitness", "wellness_spa", "clinic_health"),
            { op: "not", term: { op: "eq", field: "service.uses_booking", value: false } },
          ],
        },
      ],
    },
    reads: ["service.uses_booking", "identity.business_type"],
    href: "/connections?tab=files&focus=bk-title",
  },
  {
    key: "shop",
    when: {
      op: "or",
      terms: [
        type("ecommerce_store"),
        { op: "eq", field: "presence.sells_on_website", value: true },
      ],
    },
    reads: ["identity.business_type", "presence.sells_on_website"],
    href: "/connections?tab=read",
  },
  {
    key: "till",
    when: type("retail_shop", "restaurant", "cafe", "bar"),
    reads: ["identity.business_type"],
    href: "/connections",
  },
  {
    key: "bank",
    when: {
      op: "or",
      terms: [
        { op: "answered", field: "identity.business_type" },
        { op: "answered", field: "identity.sells" },
      ],
    },
    reads: ["identity.business_type", "identity.sells"],
    href: "/connections?tab=files&focus=bs-title",
  },
];

function connect(i: FirstDayInputs): FirstDayItem {
  const { view } = i;
  const offer = (key: string, href: string, keys: readonly string[], name?: string) =>
    item({
      key: "connect",
      title: name ? text("connect.named.title", { name }) : text(`connect.${key}.title`),
      line: text(`connect.${key}.line`),
      basis: basis("answers", keys),
      next: {
        label: text(`connect.step.${key === "calendar" || key === "bank" ? "file" : "connect"}`),
        href,
      },
    });
  if (i.measuring)
    return item({
      key: "connect",
      title: text("connect.done.title"),
      line: text("connect.done.line"),
      next: { label: text("connect.step.see"), href: "/connections" },
    });
  const named = Object.keys(NAMED_SALES)
    .map((p) => i.named.find((n) => n.platform === p))
    .find((n) => n !== undefined);
  if (named) {
    const said = ["presence.platforms", "revenue.payment.provider", "tooling.tools"];
    return offer(
      NAMED_SALES[named.platform]!,
      named.href,
      said.filter((k) => valueOf(view, k) !== null),
      named.name,
    );
  }

  const ctx: ConditionContext = {
    get: (key) => {
      const f = view.facts.get(key);
      return f && { status: f.status, value: f.value };
    },
  };
  const first = CONNECT_FIRST.find((c) => evaluate(c.when, ctx));
  if (!first) return asking("connect", "type", ask(view, "1.2", "identity.business_type"));
  return offer(
    first.key,
    first.href,
    first.reads.filter((k) => valueOf(view, k) !== null),
  );
}

/* ── all five ── */

/** Pure: a business's first day. The same facts always give the same five items. */
export function firstDay(i: FirstDayInputs): FirstDay {
  const e = computeEconomics(i.view as SnapshotView, i.currency);
  const items = [you(i), moneyFinding(i), sale(i, e), readyNow(i, e), connect(i)];
  return {
    items,
    known: items.filter((x) => x.status === "known").length,
    name: wordsOf(i.view, "identity.legal_name"),
  };
}
