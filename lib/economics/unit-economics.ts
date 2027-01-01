// Unit economics — P1-07..13 / build-sequence steps 40-41.
//
// Arithmetic, never inference. CLAUDE.md's cost rule and the report's
// auditability requirement point the same way: a margin the owner can't
// trace to its inputs is worth less than no margin at all.
//
// Three rules run through everything here:
//
//   1. Every computed figure carries `derived_from` (the field keys it
//      used) and the formula, per data-model rule 6. Confidence is
//      min(inputs) × 0.9 (§8.1) — a derivation is never more certain
//      than its weakest input.
//   2. Missing inputs produce a REFUSAL, not a guess. "I don't know"
//      is a finding; a plausible invented number is a lie.
//   3. Money never blends across currencies. A HUF profile with EUR ad
//      spend refuses to total rather than quietly producing nonsense.
//
// Everything reads a snapshot, so a report's numbers stay reproducible
// long after the profile has moved on.

import { UNNAMED_PRODUCT } from "../intake/unnamed-row";
import { isMeasuredSource } from "../connectors/measured";
import type { StatedVsMeasured } from "../connectors/measured";
import type { Money } from "../core/money";
import {
  minorUnitExponent,
  money,
  multiply,
  perUnit,
  ratioBp,
  scaleMinor,
  scaleMinorBy,
  subtract,
  sumScaled,
} from "../core/money";
import type { Grade } from "../core/grade";
import { lowestGrade, provenanceGrade, sourceGrade } from "../core/grade";
import { isOwnersAnswer } from "../core/source-ref";
import { saidNone } from "../profile/named-rows";
import type { SnapshotEntity, SnapshotView } from "../profile/snapshot";
import type { HowOften, Unread } from "./how-often";
import { aMonth, costNameOf, howOften, monthlyMinor, monthlySum } from "./how-often";

/** A number nobody has to take on faith. */
export interface Computed<T> {
  value: T;
  /** The field keys this rests on. */
  derived_from: string[];
  /** Human-readable arithmetic, shown on the report. */
  formula: string;
  /** min(input confidences) × 0.9, per §8.1. */
  confidence: number;
  /** Hard rule 3 (architecture-v2 D4): the lowest grade among the inputs, read from the inputs. */
  grade: Grade;
}

/** Something deliberately not computed, and exactly what is missing. */
export interface Refusal {
  what: string;
  missing: string[];
  why: string;
}

export interface OfferEconomics {
  offer_id: string;
  name: string;
  kind: string | null;
  price: Money;
  cost_to_deliver: Money | null;
  /** Percentage points. Null when the cost side is unknown. */
  margin_pct: Computed<number> | null;
  /** Price − cost: what one sale actually contributes. */
  contribution: Computed<Money> | null;
  /** Units per month, when the owner gave one. */
  volume: number | null;
}

export interface BreakEven {
  units_per_month: number;
  revenue_per_month: Money;
  fixed_costs_per_month: Money;
  contribution_per_unit: Money;
}

/** What one sale costs beyond its cost to deliver, before it is priced per offer. */
export interface PerSaleCosts {
  /** Σ per-item (per_unit) costs. */
  per_item: Money;
  /** Σ per-order (per_job) costs, spread over the items in an order. */
  per_order: Money;
  /** Items per order the per-order costs are spread over (1 when no figures say otherwise). */
  items_per_order: number;
  /** Σ shares of each sale's price, in percent (2.6 = 2.6 %). */
  share_of_sale_pct: number;
}

/** A cost the figures could not count, and the real reason. */
export interface UncountedCost {
  /** The fact that would settle it: "costs.<id>.cadence", or "costs.<id>" for a row with no amount. */
  key: string;
  /** What the owner calls it: its name, else their own words for its kind; null when it has neither. */
  name: string | null;
  why: "amount" | "often" | "words" | "currency";
  /** What they wrote for how often, when that is what couldn't be read. */
  words?: string;
}

export interface StatedVsComputed {
  stated_pct: number;
  computed_pct: number;
  delta_pts: number;
  /** §8.3 — the computed value drives analysis; both are shown. */
  used_for_analysis: "computed";
}

export interface EconomicsResult {
  currency: string;
  offers: OfferEconomics[];
  blended_margin_pct: Computed<number> | null;
  break_even: Computed<BreakEven> | null;
  average_order_value: Computed<Money> | null;
  cost_per_acquisition: Computed<Money> | null;
  /** P2-21. Absent on reports generated before Phase 2 Session D. */
  return_on_ad_spend?: Computed<number> | null;
  fixed_costs_monthly: Computed<Money> | null;
  /**
   * 5.2's costs that come with each sale (audit S5): per item, per order,
   * and a share of the price (card fees). Break-even nets them out of
   * each sale's contribution. Null when none are recorded; absent on
   * reports generated before 2026-12-21.
   */
  costs_per_sale?: Computed<PerSaleCosts> | null;
  /**
   * The costs that come with each sale and could not be counted. While there
   * is one, costs_per_sale is a floor: what a sale leaves is less than it
   * reads, and a reader says so or gives no verdict. Absent on reports
   * generated before 2027-01-01, and when there is none.
   */
  costs_per_sale_uncounted?: UncountedCost[];
  stated_vs_computed_margin: StatedVsComputed | null;
  refusals: Refusal[];
  /**
   * Rule 11 (P2-11): measured facts that superseded something the owner
   * said, both sides shown. Added by the report service, because finding
   * the owner's figure needs history a snapshot view doesn't carry.
   * Absent on reports generated before Phase 2.
   */
  stated_vs_measured?: StatedVsMeasured[];
}

/* ── reading a snapshot ── */

interface FactLike {
  value: unknown;
  status: string;
  confidence: number;
  /** The fact's SourceRef — its §6.1 grade comes from here. */
  source: unknown;
}

/**
 * Owner answers (a worked-out value they said yes to is one), plus connector
 * measurements (P2-10). Other inferred values stay out: this engine won't
 * build arithmetic on its own derivations, but a sum of Stripe payments is
 * an input, not a guess.
 */
const usable = (f: { status: string; source: unknown }): boolean =>
  isOwnersAnswer(f) || (f.status === "inferred" && isMeasuredSource(f.source));

function fact(view: SnapshotView, key: string): FactLike | null {
  const f = view.facts.get(key);
  if (!f || f.value === null || !usable(f)) return null;
  return { value: f.value, status: f.status, confidence: Number(f.confidence), source: f.source };
}

function asMoney(v: unknown): Money | null {
  if (v === null || typeof v !== "object") return null;
  const m = v as { amount_minor?: unknown; currency?: unknown };
  return typeof m.amount_minor === "number" && typeof m.currency === "string"
    ? { amount_minor: m.amount_minor, currency: m.currency }
    : null;
}

function asNumber(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/** §8.1: an inference is never more certain than its weakest input. */
function derivedConfidence(inputs: readonly (FactLike | null)[]): number {
  const known = inputs.filter((i): i is FactLike => i !== null);
  if (known.length === 0) return 0;
  return Math.round(Math.min(...known.map((i) => i.confidence)) * 0.9 * 1000) / 1000;
}

/**
 * Hard rule 3 over §6.1: the inputs' lowest provenance grade. Arithmetic
 * on measured inputs keeps their grade; one owner-stated input makes the
 * figure D. No known input is the floor grade, never a guess.
 */
function inputsGrade(inputs: readonly (FactLike | null)[]): Grade {
  const known = inputs.filter((i): i is FactLike => i !== null);
  if (known.length === 0) return "D";
  return provenanceGrade({ source: "derived", inputs: known.map((i) => sourceGrade(i.source)) });
}

/** Sub-facts of one entity: "offers.<id>.price" → { price: … }. */
function entityFacts(view: SnapshotView, spine: string, id: string): Map<string, FactLike> {
  const out = new Map<string, FactLike>();
  const prefix = `${spine}.${id}.`;
  for (const [key, f] of view.facts) {
    if (!key.startsWith(prefix)) continue;
    // Owner answers, plus connector measurements such as a store's units
    // sold per matched product (P2-16), for the same reason as fact().
    if (!usable(f) || f.value === null) continue;
    out.set(key.slice(prefix.length), {
      value: f.value,
      status: f.status,
      confidence: Number(f.confidence),
      source: f.source,
    });
  }
  return out;
}

/**
 * Minor units ÷ a count that may carry decimals (units sold, orders, new
 * customers): a whole count divides exactly; a fractional one is taken to
 * thousandths, so the division is still one exact integer division (hard rule 1).
 */
export function perCount(amountMinor: number, count: number): number {
  if (Number.isInteger(count)) return perUnit(amountMinor, count);
  return scaleMinorBy(amountMinor, 1000, Math.max(1, Math.round(count * 1000)));
}

/** An amount as these sentences print it ("1,234.50 EUR"), said again in the reader's language by econText. */
function amountText(m: Money): string {
  const places = minorUnitExponent(m.currency);
  const digits = String(Math.abs(m.amount_minor)).padStart(places + 1, "0");
  const whole = digits.slice(0, digits.length - places).replace(/\B(?=(\d{3})+$)/g, ",");
  const part = digits.slice(digits.length - places);
  const shown = places === 0 || /^0*$/.test(part) ? whole : `${whole}.${part}`;
  return `${m.amount_minor < 0 ? "-" : ""}${shown} ${m.currency}`;
}

/** What a cost is called in a sentence, with what they wrote for how often. */
const saidCost = (c: Pick<UncountedCost, "name" | "words">): string => {
  const words = c.words === undefined ? null : `“${c.words}”`;
  return c.name === null ? (words ?? "a cost") : words === null ? c.name : `${c.name} (${words})`;
};

const UNREAD_WHY: Readonly<Record<Unread, (cost: string) => string>> = {
  range: (cost) =>
    `you wrote more than one number of times for ${cost}, so I can't make it a month`,
  condition: (cost) =>
    `how often you pay ${cost} depends on something else, so I can't make it a month`,
  unreadable: (cost) => `I can't tell how often you pay ${cost}, so I can't make it a month`,
};

/** Why break-even waits for these costs: their own words where that is the whole reason. */
function breakEvenWhy(uncounted: readonly UncountedCost[], otherwise: string): string {
  return uncounted.every((c) => c.why === "words")
    ? `I can't tell how often you pay ${uncounted.map(saidCost).join(", ")}, so break-even would come out too low`
    : otherwise;
}

/* ── the computations ── */

/** P1-07: margin and contribution per offer, currency-safe. */
function offerEconomics(view: SnapshotView, entities: SnapshotEntity[]): OfferEconomics[] {
  const out: OfferEconomics[] = [];
  for (const e of entities.filter((x) => x.spine === "offers")) {
    const f = entityFacts(view, "offers", e.id);
    const priceFact = f.get("price") ?? null;
    const price = asMoney(priceFact?.value);
    if (!price) continue; // an offer without a price is not economics, it's a gap

    const costFact = f.get("cost_to_deliver") ?? null;
    const cost = asMoney(costFact?.value);
    const nameFact = f.get("name");
    const name = typeof nameFact?.value === "string" ? nameFact.value : UNNAMED_PRODUCT;
    const volume = asNumber(f.get("volume_period")?.value ?? null);

    let marginPct: Computed<number> | null = null;
    let contribution: Computed<Money> | null = null;

    if (cost && price.amount_minor > 0) {
      // subtract() throws on a currency mismatch — that refusal is the point.
      if (cost.currency !== price.currency) {
        out.push({
          offer_id: e.id,
          name,
          kind: e.kind,
          price,
          cost_to_deliver: cost,
          margin_pct: null,
          contribution: null,
          volume,
        });
        continue;
      }
      const contrib = subtract(price, cost);
      // Per mille of the price, exact; the margin keeps one decimal of a percent.
      const perMille = perUnit(contrib.amount_minor * 1000, price.amount_minor);
      const conf = derivedConfidence([priceFact, costFact]);
      const grade = inputsGrade([priceFact, costFact]);
      const from = [`offers.${e.id}.price`, `offers.${e.id}.cost_to_deliver`];
      marginPct = {
        value: perMille / 10,
        derived_from: from,
        formula: "(price − cost_to_deliver) ÷ price × 100",
        confidence: conf,
        grade,
      };
      contribution = {
        value: contrib,
        derived_from: from,
        formula: "price − cost_to_deliver",
        confidence: conf,
        grade,
      };
    }

    out.push({
      offer_id: e.id,
      name,
      kind: e.kind,
      price,
      cost_to_deliver: cost,
      margin_pct: marginPct,
      contribution,
      volume,
    });
  }
  return out.sort((a, b) => (b.margin_pct?.value ?? -1) - (a.margin_pct?.value ?? -1));
}

/** Offers that sell, with what each one takes, in the currency most of them are priced in. */
function takings(offers: OfferEconomics[]): { offer: OfferEconomics; taken: number }[] {
  const selling = offers.filter((o) => o.volume !== null && o.volume > 0);
  const count = new Map<string, number>();
  for (const o of selling) count.set(o.price.currency, (count.get(o.price.currency) ?? 0) + 1);
  const currency = [...count].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0];
  return selling
    .filter((o) => o.price.currency === currency)
    .map((o) => ({ offer: o, taken: scaleMinor(o.price.amount_minor, o.volume!) }));
}

/**
 * P1-08: the margin across the offers, weighted by the money each one takes.
 * Weighted by units it was wrong: 100 coffees at 80% and 10 cakes at 30% that
 * bring as much money came out at 75.5%, where the business keeps 55%. An
 * offer with no sales on record, or in another currency, can't be weighed and
 * is left out; with no sales known at all each offer counts once.
 */
function blendedMargin(offers: OfferEconomics[]): Computed<number> | null {
  const priced = offers.filter((o) => o.margin_pct !== null);
  if (priced.length === 0) return null;

  const weighted = takings(priced);
  const total = weighted.reduce((n, w) => n + w.taken, 0);
  const use = total > 0 ? weighted.map((w) => w.offer) : priced;
  const points =
    total > 0
      ? weighted.reduce((n, w) => n + w.offer.margin_pct!.value * w.taken, 0) / total
      : priced.reduce((n, o) => n + o.margin_pct!.value, 0) / priced.length;

  return {
    value: Math.round(points * 10) / 10,
    derived_from: use.flatMap((o) => o.margin_pct!.derived_from),
    formula:
      total > 0
        ? "Σ(offer margin × price × units sold) ÷ Σ(price × units sold)"
        : "mean(offer margins): no volumes recorded, so each offer counts once",
    confidence: Math.min(...use.map((o) => o.margin_pct!.confidence)),
    grade: lowestGrade(use.map((o) => o.margin_pct!.grade)),
  };
}

/**
 * Pure: the costs of each sale that aren't counted, by the names the owner
 * gave them; "" when none has a name, null when every one is counted. While it
 * isn't null, what a sale leaves is less than the figures say.
 */
export function uncountedSaleCosts(e: EconomicsResult): string | null {
  const list = e.costs_per_sale_uncounted ?? [];
  return list.length === 0 ? null : list.flatMap((c) => c.name ?? []).join(", ");
}

/**
 * What a sale costs besides the product (card fees, packing, delivery: 5.2),
 * in basis points of its price: for one offer, or across what the business
 * takes. 0 when none is on record.
 */
export function saleCostsBp(e: EconomicsResult, offerId: string | null = null): number {
  const costs = e.costs_per_sale?.value;
  if (!costs) return 0;
  const priced = e.offers.filter(
    (o) => o.price.amount_minor > 0 && o.price.currency === costs.per_item.currency,
  );
  const of = (o: OfferEconomics) => perSaleMinor(costs, o.price.amount_minor);
  if (offerId !== null) {
    const o = priced.find((x) => x.offer_id === offerId);
    if (o) return ratioBp(of(o), o.price.amount_minor);
  }
  const weighted = takings(priced);
  const taken = weighted.reduce((n, w) => n + w.taken, 0);
  if (taken > 0) {
    return ratioBp(
      Math.round(weighted.reduce((n, w) => n + of(w.offer) * w.offer.volume!, 0)),
      taken,
    );
  }
  const prices = priced.reduce((n, o) => n + o.price.amount_minor, 0);
  return prices > 0
    ? ratioBp(
        priced.reduce((n, o) => n + of(o), 0),
        prices,
      )
    : Math.round(costs.share_of_sale_pct * 100);
}

/**
 * The fixed monthly total, and the fixed cost rows it could not count: no
 * amount, no cadence, or an amount in another currency (audit S5). Those
 * rows make the total a floor, not the figure, and break-even on a floor
 * comes out too low — 1 unit a month once the plan was left out.
 */
interface FixedTotal {
  computed: Computed<Money> | null;
  uncounted: UncountedCost[];
}

/** The answer to a cost list when it is "None"; null while it has rows, or no answer. */
function noneSaid(view: SnapshotView, key: string): FactLike | null {
  const answer = fact(view, key);
  return answer && saidNone(answer) ? answer : null;
}

const isPerSale = (often: HowOften): boolean => often.is === "per_sale";

/** Fixed monthly costs, normalised from how often each is paid. */
function fixedMonthly(
  view: SnapshotView,
  entities: SnapshotEntity[],
  currency: string,
  refusals: Refusal[],
): FixedTotal {
  // How often it is paid decides where a cost counts, not the list it was
  // typed on: a monthly amount filed under 5.2 is a monthly cost, and a
  // per-item one filed under 5.1 comes with each sale (perSaleCosts).
  const fixed = entities.filter((e) => {
    if (e.spine !== "cost_items") return false;
    const f = entityFacts(view, "costs", e.id);
    const often = howOften(f.get("cadence")?.value);
    const amount = asMoney(f.get("amount")?.value);
    if (amount && isPerSale(often)) return false;
    if (e.kind === "fixed") return true;
    return amount !== null && often.is === "dated";
  });
  // Each amount at its own exact ratio; the one rounding happens at the end (hard rule 1).
  const parts: { amount_minor: number; num: number; den: number }[] = [];
  const from: string[] = [];
  const inputs: FactLike[] = [];
  const skipped: string[] = [];
  const uncounted: UncountedCost[] = [];
  // Rule 6: a figure read from the owner's own words shows the sum it was read as.
  const read: string[] = [];
  let anyFrom51 = false;

  for (const e of fixed) {
    const f = entityFacts(view, "costs", e.id);
    const amountFact = f.get("amount") ?? null;
    const amount = asMoney(amountFact?.value);
    const often = howOften(f.get("cadence")?.value);
    const name = costNameOf(f.get("label")?.value, f.get("category")?.value);
    // A row that is only a share of each sale is a per-sale cost (perSaleCosts).
    if (!amount && (asNumber(f.get("share_of_sale")?.value) ?? 0) > 0) continue;
    if (!amount || often.is === "none") {
      skipped.push(`costs.${e.id}`);
      uncounted.push({ key: `costs.${e.id}`, name, why: amount ? "often" : "amount" });
      continue;
    }
    if (amount.currency !== currency) {
      // Rule 1: never blended, never converted. The row is named, and the
      // rows in the reporting currency are still totalled (as a floor).
      refusals.push({
        what: "fixed costs per month",
        missing: [`costs.${e.id}.amount`],
        why: `recorded in ${amount.currency}, the profile reports in ${currency}: converting would need an FX rate nobody has given me`,
      });
      uncounted.push({ key: `costs.${e.id}.amount`, name, why: "currency" });
      continue;
    }
    if (often.is === "unread") {
      // An amount and a frequency were both given: say what stands in the way, never "no frequency".
      const cost = {
        key: `costs.${e.id}.cadence`,
        name,
        why: "words" as const,
        words: often.words,
      };
      refusals.push({
        what: "fixed costs per month (partial)",
        missing: [cost.key],
        why: UNREAD_WHY[often.reason](saidCost(cost)),
      });
      uncounted.push(cost);
      continue;
    }
    if (often.is !== "dated") continue; // per sale with an amount: filtered out above
    parts.push({ amount_minor: amount.amount_minor, ...aMonth(often.interval) });
    if (often.words !== null) {
      const month = money(monthlyMinor(amount.amount_minor, often.interval), currency);
      const sum = monthlySum(amountText(amount), often.interval, amountText(month));
      read.push(`${saidCost({ name, words: often.words })}: ${sum}`);
    }
    from.push(`costs.${e.id}.amount`, `costs.${e.id}.cadence`);
    if (amountFact) inputs.push(amountFact);
    if (e.kind === "fixed") anyFrom51 = true;
  }

  // "None" said to 5.1 is a figure: there is nothing to pay by the month (74).
  const none = noneSaid(view, "costs.fixed_monthly");
  if (none) {
    from.push("costs.fixed_monthly");
    inputs.push(none);
  }
  // With no amount from 5.1, rent and pay are unknown: a monthly 5.2 cost
  // alone is not the fixed total, and break-even on it would come out far
  // too low.
  if (!anyFrom51 && !none) return { computed: null, uncounted };
  if (skipped.length > 0) {
    refusals.push({
      what: "fixed costs per month (partial)",
      missing: skipped,
      why: "these cost items have no amount, no cadence, or a per-unit cadence that isn't a fixed monthly figure",
    });
  }

  return {
    computed: {
      value: money(sumScaled(parts), currency),
      derived_from: from,
      formula:
        read.length > 0
          ? `Σ(fixed cost ÷ cadence months), with how often read from your own words: ${read.join("; ")}`
          : "Σ(fixed cost ÷ cadence months)",
      confidence: derivedConfidence(inputs),
      grade: inputsGrade(inputs),
    },
    uncounted,
  };
}

interface PerSaleTotal {
  computed: Computed<PerSaleCosts> | null;
  uncounted: UncountedCost[];
}

/**
 * Audit S5: 5.2's rows. A row is a per-item amount, a per-order amount,
 * or a share of the sale (`share_of_sale`, bank 1.11.0), or both an
 * amount and a share. A row in another currency, with neither, or with an
 * amount and no frequency I can read, can't be counted, and break-even on
 * what is left would come out too low: whatever share it has beside. A share, or a per-sale
 * amount, given on a 5.1 row counts here too; an amount paid by the month,
 * quarter or year is fixedMonthly's, whichever list holds it.
 */
function perSaleCosts(
  view: SnapshotView,
  offers: OfferEconomics[],
  currency: string,
): PerSaleTotal {
  const rows = view.entities.filter(
    (e) => e.spine === "cost_items" && (e.kind === "variable" || e.kind === "fixed"),
  );
  // "None" said to 5.2: no cost comes with a sale, as a fact, not a gap (74).
  const none = noneSaid(view, "costs.variable");
  if (rows.length === 0 && !none) return { computed: null, uncounted: [] };

  let perItem = 0;
  let perOrder = 0;
  let shareBps = 0; // hundredths of a percent, so the sum stays whole
  const from: string[] = [];
  const inputs: FactLike[] = [];
  const uncounted: UncountedCost[] = [];

  for (const e of rows) {
    const f = entityFacts(view, "costs", e.id);
    const amountFact = f.get("amount") ?? null;
    const amount = asMoney(amountFact?.value);
    const often = howOften(f.get("cadence")?.value);
    const shareFact = f.get("share_of_sale") ?? null;
    const share = asNumber(shareFact?.value);
    const perSale = isPerSale(often);
    const name = costNameOf(f.get("label")?.value, f.get("category")?.value);
    // fixedMonthly counts or names a dated amount, and any other 5.1 row.
    const dated = amount !== null && often.is === "dated";
    let counted = !(amount && perSale) && (e.kind === "fixed" || dated);

    if (e.kind === "variable" && amount && (often.is === "none" || often.is === "unread")) {
      // Its share, when it has one, still counts below; the amount is named all the same.
      uncounted.push({
        key: `costs.${e.id}.cadence`,
        name,
        ...(often.is === "unread"
          ? { why: "words" as const, words: often.words }
          : { why: "often" as const }),
      });
      counted = true;
    }
    if (amount && perSale) {
      if (amount.currency !== currency) {
        uncounted.push({ key: `costs.${e.id}.amount`, name, why: "currency" });
        continue;
      }
      if (often.is === "per_sale" && often.per === "per_unit") perItem += amount.amount_minor;
      else perOrder += amount.amount_minor;
      from.push(`costs.${e.id}.amount`, `costs.${e.id}.cadence`);
      if (amountFact) inputs.push(amountFact);
      counted = true;
    }
    if (share !== null && share > 0) {
      shareBps += Math.round(share * 100);
      from.push(`costs.${e.id}.share_of_sale`);
      if (shareFact) inputs.push(shareFact);
      counted = true;
    }
    if (!counted) {
      uncounted.push({ key: `costs.${e.id}`, name, why: "amount" });
    }
  }
  if (none) {
    from.push("costs.variable");
    inputs.push(none);
  }
  if (inputs.length === 0) return { computed: null, uncounted };

  // Per-order costs are spread over the items in an order when the
  // profile says how many that is (units sold ÷ orders, both monthly);
  // otherwise one item per order, and the formula says so.
  let itemsPerOrder = 1;
  let spreadStated = false;
  if (perOrder > 0) {
    const orders = fact(view, "revenue.order_count_monthly");
    const orderCount = asNumber(orders?.value ?? null);
    const units = offers.reduce((n, o) => n + (o.volume ?? 0), 0);
    if (orders && orderCount !== null && orderCount > 0 && units > 0) {
      itemsPerOrder = Math.round((units / orderCount) * 100) / 100;
      spreadStated = true;
      from.push("revenue.order_count_monthly");
      inputs.push(orders);
    }
  }

  return {
    computed: {
      value: {
        per_item: money(perItem, currency),
        per_order: money(perOrder, currency),
        items_per_order: Math.max(1, itemsPerOrder),
        share_of_sale_pct: shareBps / 100,
      },
      derived_from: from,
      formula:
        perOrder > 0 && !spreadStated
          ? "per-item costs + per-order costs + price × share of each sale: assumes one item per order"
          : "per-item costs + per-order costs ÷ items per order + price × share of each sale",
      confidence: derivedConfidence(inputs),
      grade: inputsGrade(inputs),
    },
    uncounted,
  };
}

/** One sale's per-sale costs, for an offer at this price, in minor units. */
export function perSaleMinor(costs: PerSaleCosts, priceMinor: number): number {
  const perOrder =
    costs.items_per_order === 1
      ? costs.per_order.amount_minor
      : perCount(costs.per_order.amount_minor, costs.items_per_order);
  const share = scaleMinor(priceMinor, costs.share_of_sale_pct / 100);
  return costs.per_item.amount_minor + perOrder + share;
}

/** P1-09: break-even, with the volume assumption stated out loud. */
function breakEven(
  offers: OfferEconomics[],
  fixedTotal: FixedTotal,
  perSale: PerSaleTotal,
  currency: string,
  refusals: Refusal[],
): Computed<BreakEven> | null {
  const fixed = fixedTotal.computed;
  if (perSale.uncounted.length > 0) {
    refusals.push({
      what: "break-even",
      missing: perSale.uncounted.map((c) => c.key),
      why: breakEvenWhy(
        perSale.uncounted,
        "some per-sale costs have no amount, share or frequency, or are in another currency, so break-even would come out too low",
      ),
    });
    return null;
  }
  if (fixedTotal.uncounted.length > 0) {
    // S5: a total missing a row is a floor; break-even on it is too low.
    refusals.push({
      what: "break-even",
      missing: fixedTotal.uncounted.map((c) => c.key),
      why: breakEvenWhy(
        fixedTotal.uncounted,
        fixedTotal.uncounted.some((c) => c.why === "often" || c.why === "words")
          ? "some fixed costs have no amount, no frequency I can count, or are in another currency, so break-even would come out too low"
          : "some fixed costs have no amount or are in another currency, so break-even would come out too low",
      ),
    });
    return null;
  }
  if (!fixed) {
    refusals.push({
      what: "break-even",
      missing: ["costs.<fixed cost items>"],
      why: "no fixed monthly costs recorded, so there is nothing to cover",
    });
    return null;
  }
  const contributing = offers.filter((o) => o.contribution !== null);
  if (contributing.length === 0) {
    refusals.push({
      what: "break-even",
      missing: ["offers.<id>.cost_to_deliver"],
      why: "no offer has both a price and a cost, so a contribution per sale can't be computed",
    });
    return null;
  }

  const weighted = contributing.filter((o) => o.volume !== null && o.volume > 0);
  const use = weighted.length > 0 ? weighted : contributing;
  const weightOf = (o: OfferEconomics) => (weighted.length > 0 ? (o.volume ?? 0) : 1);
  const totalWeight = use.reduce((n, o) => n + weightOf(o), 0);
  // Rule 1: a sale in one currency can't be set against costs in another.
  const foreign = use.filter((o) => o.price.currency !== currency);
  if (foreign.length > 0) {
    refusals.push({
      what: "break-even",
      missing: foreign.map((o) => `offers.${o.offer_id}.price`),
      why: "some offers are priced in another currency than your costs, and I don't convert between currencies",
    });
    return null;
  }
  const costs = perSale.computed;
  // S5: what one sale leaves once its per-sale costs are paid.
  const netOf = (o: OfferEconomics): number =>
    o.contribution!.value.amount_minor -
    (costs ? perSaleMinor(costs.value, o.price.amount_minor) : 0);

  // Σ(contribution × weight) and Σ(price × weight), each line scaled exactly to minor units.
  const contribSum = use.reduce((n, o) => n + scaleMinor(netOf(o), weightOf(o)), 0);
  if (contribSum <= 0) {
    refusals.push({
      what: "break-even",
      missing: [],
      why: "every sale loses money at these prices: there is no volume that breaks even",
    });
    return null;
  }
  const priceSum = use.reduce((n, o) => n + scaleMinor(o.price.amount_minor, weightOf(o)), 0);

  // fixed ÷ (contribSum ÷ weight) units; their revenue is fixed × priceSum ÷ contribSum, exactly.
  const units = (fixed.value.amount_minor * totalWeight) / contribSum; // not money: a count of units, rounded up below
  return {
    value: {
      units_per_month: Math.ceil(units),
      revenue_per_month: money(
        scaleMinorBy(fixed.value.amount_minor, priceSum, contribSum),
        currency,
      ),
      fixed_costs_per_month: fixed.value,
      contribution_per_unit: money(perCount(contribSum, totalWeight), currency),
    },
    derived_from: [
      ...fixed.derived_from,
      ...use.flatMap((o) => o.contribution!.derived_from),
      ...(costs ? costs.derived_from : []),
    ],
    formula: costs
      ? weighted.length > 0
        ? "fixed costs ÷ weighted contribution per unit less per-sale costs: assumes the current offer mix holds"
        : "fixed costs ÷ mean contribution per unit less per-sale costs: no volumes recorded, so the mix is assumed even"
      : weighted.length > 0
        ? "fixed costs ÷ weighted contribution per unit: assumes the current offer mix holds"
        : "fixed costs ÷ mean contribution per unit: no volumes recorded, so the mix is assumed even",
    confidence: Math.min(
      fixed.confidence,
      ...use.map((o) => o.contribution!.confidence),
      ...(costs ? [costs.confidence] : []),
    ),
    grade: lowestGrade([
      fixed.grade,
      ...use.map((o) => o.contribution!.grade),
      ...(costs ? [costs.grade] : []),
    ]),
  };
}

/** P1-10: average order value. */
function averageOrderValue(
  view: SnapshotView,
  currency: string,
  refusals: Refusal[],
): Computed<Money> | null {
  const revFact = fact(view, "revenue.monthly_revenue");
  const ordersFact = fact(view, "revenue.order_count_monthly");
  const revenue = asMoney(revFact?.value);
  const orders = asNumber(ordersFact?.value);

  if (!revenue || orders === null || orders <= 0) {
    refusals.push({
      what: "average order value",
      missing: [
        ...(revenue ? [] : ["revenue.monthly_revenue"]),
        ...(orders && orders > 0 ? [] : ["revenue.order_count_monthly"]),
      ],
      why: "both monthly revenue and an order count are needed; I won't estimate either",
    });
    return null;
  }
  if (revenue.currency !== currency) return null;

  return {
    value: money(perCount(revenue.amount_minor, orders), currency),
    derived_from: ["revenue.monthly_revenue", "revenue.order_count_monthly"],
    formula: "monthly revenue ÷ monthly orders",
    confidence: derivedConfidence([revFact, ordersFact]),
    grade: inputsGrade([revFact, ordersFact]),
  };
}

/** P1-11: cost per acquisition — only when every input genuinely exists. */
function costPerAcquisition(
  view: SnapshotView,
  currency: string,
  refusals: Refusal[],
): Computed<Money> | null {
  const spendFact = fact(view, "marketing.monthly_ad_spend");
  const ordersFact = fact(view, "revenue.order_count_monthly");
  const repeatFact = fact(view, "revenue.repeat_customer_rate");

  const spend = asMoney(spendFact?.value);
  const orders = asNumber(ordersFact?.value);
  const repeat = asNumber(repeatFact?.value);

  const missing = [
    ...(spend ? [] : ["marketing.monthly_ad_spend"]),
    ...(orders !== null ? [] : ["revenue.order_count_monthly"]),
    ...(repeat !== null ? [] : ["revenue.repeat_customer_rate"]),
  ];
  if (missing.length > 0) {
    refusals.push({
      what: "cost per acquisition",
      missing,
      why: "without all three I can't separate new customers from returning ones, and a CPA that counts repeat buyers as acquisitions flatters the number",
    });
    return null;
  }
  if (spend!.currency !== currency) {
    refusals.push({
      what: "cost per acquisition",
      missing: ["marketing.monthly_ad_spend"],
      why: `ad spend is in ${spend!.currency} but the profile reports in ${currency}: that needs an FX rate`,
    });
    return null;
  }

  // The bank asks the repeat rate as a percentage, 0–100 (question 4.1d), and
  // every writer stores it so: an owner's answer and the bookings measure
  // alike. Guessing "fraction or percent" from the size read 1 % as 100 %.
  const repeatFraction = repeat! / 100;
  const newCustomers = orders! * (1 - repeatFraction);
  if (newCustomers <= 0) {
    refusals.push({
      what: "cost per acquisition",
      missing: [],
      why: "the repeat rate implies no new customers this month",
    });
    return null;
  }

  return {
    value: money(perCount(spend!.amount_minor, newCustomers), currency),
    derived_from: [
      "marketing.monthly_ad_spend",
      "revenue.order_count_monthly",
      "revenue.repeat_customer_rate",
    ],
    formula: "ad spend ÷ (orders × (1 − repeat rate))",
    confidence: derivedConfidence([spendFact, ordersFact, repeatFact]),
    grade: inputsGrade([spendFact, ordersFact, repeatFact]),
  };
}

/**
 * P2-21: return on ad spend, blended — all monthly revenue over all monthly
 * ad spend, not attributed to particular ads. Computed only when both
 * sides exist; a ratio with a guessed side is a guess.
 */
function returnOnAdSpend(
  view: SnapshotView,
  currency: string,
  refusals: Refusal[],
): Computed<number> | null {
  const revFact = fact(view, "revenue.monthly_revenue");
  const spendFact = fact(view, "marketing.monthly_ad_spend");
  const revenue = asMoney(revFact?.value);
  const spend = asMoney(spendFact?.value);
  const missing = [
    ...(revenue ? [] : ["revenue.monthly_revenue"]),
    ...(spend ? [] : ["marketing.monthly_ad_spend"]),
  ];
  if (missing.length > 0) {
    refusals.push({
      what: "return on ad spend",
      missing,
      why: "monthly revenue and monthly ad spend are both needed; a ratio with a guessed side is a guess",
    });
    return null;
  }
  if (spend!.amount_minor <= 0) {
    refusals.push({
      what: "return on ad spend",
      missing: [],
      why: "ad spend is zero, so there is nothing to return on",
    });
    return null;
  }
  if (revenue!.currency !== currency || spend!.currency !== currency) {
    refusals.push({
      what: "return on ad spend",
      missing: [],
      why: `revenue is in ${revenue!.currency} and ad spend in ${spend!.currency}; the profile reports in ${currency}, and converting needs an FX rate nobody has given me`,
    });
    return null;
  }
  // In hundredths, exact; ROAS is a ratio shown to two decimals.
  const roasHundredths = perUnit(revenue!.amount_minor * 100, spend!.amount_minor);
  return {
    value: roasHundredths / 100,
    derived_from: ["revenue.monthly_revenue", "marketing.monthly_ad_spend"],
    formula:
      "monthly revenue ÷ monthly ad spend (blended: all revenue over all ad spend, not attributed)",
    confidence: derivedConfidence([revFact, spendFact]),
    grade: inputsGrade([revFact, spendFact]),
  };
}

/**
 * P1-13 / §8.3: when the owner's stated margin disagrees with the
 * arithmetic, the computed value drives analysis and BOTH are shown.
 * Neither is overwritten — the contradiction itself is raised by the
 * Session Q validation engine on write, not invented here.
 */
function statedVsComputed(
  view: SnapshotView,
  computed: Computed<number> | null,
): StatedVsComputed | null {
  const statedFact = fact(view, "costs.gross_margin");
  const stated = asNumber(statedFact?.value);
  if (stated === null || !computed) return null;
  return {
    stated_pct: stated,
    computed_pct: computed.value,
    delta_pts: Math.round((computed.value - stated) * 10) / 10,
    used_for_analysis: "computed",
  };
}

/**
 * Everything the report's unit-economics block needs, computed from one
 * snapshot. Nothing here calls a model; nothing here guesses.
 */
export function computeEconomics(view: SnapshotView, currency: string): EconomicsResult {
  const refusals: Refusal[] = [];
  const offers = offerEconomics(view, view.entities);
  const blended = blendedMargin(offers);
  const fixedTotal = fixedMonthly(view, view.entities, currency, refusals);
  const fixed = fixedTotal.computed;
  const perSale = perSaleCosts(view, offers, currency);

  if (offers.length === 0) {
    refusals.push({
      what: "offer margins",
      missing: ["offers.<id>.price"],
      why: "no offer has a price recorded yet",
    });
  }
  for (const o of offers) {
    if (o.margin_pct === null) {
      refusals.push({
        what: `margin for ${o.name}`,
        missing: [`offers.${o.offer_id}.cost_to_deliver`],
        why: o.cost_to_deliver
          ? "price and cost are in different currencies"
          : "no cost to deliver recorded, so the margin is unknown rather than assumed",
      });
    }
  }

  return {
    currency,
    offers,
    blended_margin_pct: blended,
    break_even: breakEven(offers, fixedTotal, perSale, currency, refusals),
    average_order_value: averageOrderValue(view, currency, refusals),
    cost_per_acquisition: costPerAcquisition(view, currency, refusals),
    return_on_ad_spend: returnOnAdSpend(view, currency, refusals),
    fixed_costs_monthly: fixed,
    costs_per_sale: perSale.computed,
    ...(perSale.uncounted.length > 0 ? { costs_per_sale_uncounted: perSale.uncounted } : {}),
    stated_vs_computed_margin: statedVsComputed(view, blended),
    refusals,
  };
}

/** Monthly revenue implied by an offer's price × volume — used by the report. */
export function impliedRevenue(offer: OfferEconomics): Money | null {
  if (offer.volume === null) return null;
  return multiply(offer.price, offer.volume);
}
