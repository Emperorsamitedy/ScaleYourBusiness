// The eleven validation rules — data-model-v1.md §7, P0-79 (steps 32-33).
//
// Declarative and versioned (P0-78): each rule names its kind, severity,
// and the field-key prefixes that trigger re-evaluation. Everything here
// is arithmetic over the current profile — never an LLM call (CLAUDE.md
// cost discipline: condition evaluation is deterministic code).
//
// A rule that cannot see all of its inputs does not fire. Missing data
// is the completeness scorer's finding, not a contradiction — except for
// the four "gap" rules, whose whole point is a dangerous absence next to
// a recorded presence.

import { ownWordsIn, saidAll } from "../core/enum-value";
import { ratioBp, scaleMinor } from "../core/money";
import type { Kind } from "../core/own-words";
import { nearestKey } from "../core/own-words";
import { howOften, monthlyMinor } from "../economics/how-often";
import { presentAmount } from "../i18n/format";
import { plainWords } from "../intake/said-words";
import { inWordsOf } from "../profile/named-rows";

export const RULES_VERSION = "1.4.0";

export type FindingKind = "gap" | "contradiction" | "implausible" | "stale";
export type FindingSeverity = "blocking" | "high" | "medium" | "low";

export interface RuleFiring {
  /** Stable identities of the fields involved (record ids churn). */
  field_keys: string[];
  /** message.en — both statements, factual; the panel adds the tone. */
  message: string;
  /**
   * L-4a: the figures in the message, unformatted (money as integer minor
   * units with its currency), stored beside the English as message.args so
   * the reader's language can say it again (lib/validation/words).
   */
  args?: Record<string, number | string | MoneyValue>;
}

export interface RuleContext {
  /** Value of the current record for a key, only when it is the owner's answer (isOwnersAnswer). */
  scalar(key: string): Promise<unknown>;
  /**
   * A choice as a rule may read it: the option the owner picked or confirmed,
   * else what ScaleX finds their own words nearest to. Null when neither.
   */
  kind(key: string): Promise<Kind | null>;
  /** observed_at of the owner's current answer for a key, if any. */
  observedAt(key: string): Promise<string | null>;
  /** Per-entity sub-values: entityId → subKey → value ("offers", "costs", …). */
  entities(spine: string): Promise<Map<string, Record<string, unknown>>>;
  /** Spine-table row count for an entity type. */
  entityCount(spine: "offers" | "suppliers"): Promise<number>;
  /** The live offers that are things (offers.kind "physical"), in the order they were added. */
  products(): Promise<string[]>;
  /** The answers this rule asked about before and the owner said are right, by their keys. */
  saidRight(ruleId: string): Promise<ReadonlySet<string>>;
  now(): Date;
}

export interface ValidationRule {
  id: string;
  kind: FindingKind;
  severity: FindingSeverity;
  /** Re-evaluate when a written field_key starts with any of these. */
  triggers: string[];
  evaluate(ctx: RuleContext): Promise<RuleFiring | null>;
}

/* ---------- value coercions (wire shapes per lib/core) ---------- */

interface MoneyValue {
  amount_minor: number;
  currency: string;
}

function asMoney(v: unknown): MoneyValue | null {
  if (v === null || typeof v !== "object") return null;
  const m = v as { amount_minor?: unknown; currency?: unknown };
  return typeof m.amount_minor === "number" && typeof m.currency === "string"
    ? { amount_minor: m.amount_minor, currency: m.currency }
    : null;
}

function asNumber(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function asCode(v: unknown): string | null {
  if (typeof v === "string") return v;
  if (v !== null && typeof v === "object" && typeof (v as { code?: unknown }).code === "string") {
    return (v as { code: string }).code;
  }
  return null;
}

function asBool(v: unknown): boolean | null {
  return typeof v === "boolean" ? v : null;
}

function fmtMoney(m: MoneyValue): string {
  // Whole major units from the integer's digits, by the currency table (hard rule 1).
  return `${presentAmount(m, "en", { whole: true })} ${m.currency}`;
}

/** Offer margin in percentage points, when both sides are priceable. */
function offerMarginPct(row: Record<string, unknown>): number | null {
  const price = asMoney(row["price"]);
  const cost = asMoney(row["cost_to_deliver"]);
  if (!price || !cost) return null;
  if (price.currency !== cost.currency || price.amount_minor <= 0) return null;
  const marginBp = ratioBp(price.amount_minor - cost.amount_minor, price.amount_minor);
  return marginBp / 100; // percentage points, from exact basis points
}

/**
 * The margin the offers work out to, in percentage points: what is left of
 * the takings when the sales of every costed offer are known, in one currency
 * (the figure the interview shows and offers for 5.3a), else the plain average.
 */
function offersMarginPct(rows: Iterable<Record<string, unknown>>): number | null {
  const costed = [...rows].flatMap((row) => {
    const pct = offerMarginPct(row);
    const price = asMoney(row["price"]);
    return pct === null || !price ? [] : [{ pct, price, volume: asNumber(row["volume_period"]) }];
  });
  if (costed.length === 0) return null;
  const weighable = costed.every(
    (o) => o.volume !== null && o.price.currency === costed[0]!.price.currency,
  );
  const weights = costed.map((o) => (weighable ? o.price.amount_minor * o.volume! : 0));
  const taken = weights.reduce((a, b) => a + b, 0);
  return taken > 0
    ? costed.reduce((sum, o, i) => sum + o.pct * weights[i]!, 0) / taken
    : costed.reduce((sum, o) => sum + o.pct, 0) / costed.length;
}

/** The stages (1.5) that say the business has opened and is running. */
const LAUNCHED = new Set(["recently_launched", "operating", "growing", "stable", "declining"]);

/**
 * A cost row in monthly minor units: "unread" when it has an amount and words
 * for how often that can't be counted, null when it isn't by the month (per
 * piece and per order depend on volume).
 */
function monthlyCostMinor(row: Record<string, unknown>): number | "unread" | null {
  const amount = asMoney(row["amount"]);
  if (!amount) return null;
  const often = howOften(row["cadence"]);
  if (often.is === "unread") return "unread";
  return often.is === "dated" ? monthlyMinor(amount.amount_minor, often.interval) : null;
}

/**
 * The owner's words behind a choice read as what they are nearest to, or null
 * when it was picked. A rule only asks back, and it asks with their words.
 */
const wordsBehind = (kind: Kind): string | null => (kind.basis === "nearest" ? kind.words : null);
/** Near enough to ask about: picked, confirmed, or plainly the same thing in other words. */
const isClear = (kind: Kind): boolean => kind.basis !== "nearest" || kind.near === "same_kind";

/** The English of "product_costs_nothing"; "validationWords" holds the same words. */
function costsNothingSentence(which: "one" | "several" | "unnamed", product: string): string {
  const what = {
    one: `${product} costs`,
    several: `${product} and other products cost`,
    unnamed: "a product costs",
  }[which];
  return `You told me ${what} you nothing. Then every sale counts as pure profit. If you pay for each one, tell me how much.`;
}

/* ---------- the eleven rules ---------- */

export const RULES: readonly ValidationRule[] = [
  {
    id: "margin_mismatch",
    kind: "contradiction",
    severity: "high",
    triggers: ["costs.gross_margin", "offers."],
    async evaluate(ctx) {
      const stated = asNumber(await ctx.scalar("costs.gross_margin"));
      if (stated === null) return null;
      const computed = offersMarginPct((await ctx.entities("offers")).values());
      if (computed === null) return null;
      if (Math.abs(stated - computed) <= 10) return null;
      return {
        field_keys: ["costs.gross_margin", "offers"],
        message: `You told me your gross margin is about ${Math.round(stated)}%. Your offer prices and costs work out to about ${Math.round(computed)}%.`,
        args: { stated: Math.round(stated), computed: Math.round(computed) },
      };
    },
  },
  {
    // Levi's list of 30 December, point 6: a cost of 0 was taken as said, and
    // every sale then read as pure profit. A service can cost nothing to give;
    // a thing is bought or made, so a 0 is asked about once more.
    id: "product_costs_nothing",
    kind: "implausible",
    severity: "high",
    triggers: ["offers."],
    async evaluate(ctx) {
      const offers = await ctx.entities("offers");
      const right = await ctx.saidRight("product_costs_nothing");
      const key = (id: string) => `offers.${id}.cost_to_deliver`;
      const free = (await ctx.products()).filter((id) => {
        // "It really costs nothing" is an answer: never asked twice.
        if (right.has(key(id))) return false;
        const row = offers.get(id);
        const cost = asMoney(row?.["cost_to_deliver"]);
        const price = asMoney(row?.["price"]);
        // Given away for nothing, it makes no profit to misread.
        return cost?.amount_minor === 0 && (price === null || price.amount_minor > 0);
      });
      if (free.length === 0) return null;
      const said = offers.get(free[0]!)?.["name"];
      const product = typeof said === "string" && said.trim() !== "" ? said.trim() : null;
      const which = product === null ? "unnamed" : free.length > 1 ? "several" : "one";
      return {
        field_keys: free.map(key),
        message: costsNothingSentence(which, product ?? ""),
        args: { which, product: product ?? "" },
      };
    },
  },
  {
    id: "revenue_vs_offers",
    kind: "contradiction",
    severity: "high",
    triggers: ["revenue.monthly_revenue", "offers."],
    async evaluate(ctx) {
      const stated = asMoney(await ctx.scalar("revenue.monthly_revenue"));
      if (!stated || stated.amount_minor <= 0) return null;
      const offers = await ctx.entities("offers");
      let sum = 0;
      let counted = 0;
      for (const row of offers.values()) {
        const price = asMoney(row["price"]);
        const volume = asNumber(row["volume_period"]);
        if (!price || volume === null) continue;
        if (price.currency !== stated.currency) return null; // not comparable
        sum += scaleMinor(price.amount_minor, volume);
        counted += 1;
      }
      if (counted === 0) return null;
      // Within 20% of the statement, compared in integers (basis points).
      if (Math.abs(sum - stated.amount_minor) * 10_000 <= 2_000 * stated.amount_minor) return null;
      return {
        field_keys: ["revenue.monthly_revenue", "offers"],
        message: `You told me revenue is about ${fmtMoney(stated)} a month. Your offers' prices times volumes add up to about ${fmtMoney({ amount_minor: sum, currency: stated.currency })}.`,
        args: { stated, sum: { amount_minor: sum, currency: stated.currency } },
      };
    },
  },
  {
    id: "costs_exceed_revenue",
    kind: "implausible",
    severity: "high",
    triggers: ["costs.", "revenue.monthly_revenue", "revenue.trend"],
    async evaluate(ctx) {
      const revenue = asMoney(await ctx.scalar("revenue.monthly_revenue"));
      const trend = await ctx.kind("revenue.trend");
      if (!revenue || trend?.code !== "growing" || !isClear(trend)) return null;
      const costs = await ctx.entities("costs");
      let total = 0;
      let counted = 0;
      let unread = false;
      for (const row of costs.values()) {
        const monthly = monthlyCostMinor(row);
        if (monthly === "unread") {
          unread = true;
          continue;
        }
        const amount = asMoney(row["amount"]);
        if (monthly === null || !amount) continue;
        if (amount.currency !== revenue.currency) return null; // not comparable
        total += monthly;
        counted += 1;
      }
      if (counted === 0 || total <= revenue.amount_minor) return null;
      const words = wordsBehind(trend);
      const sum = { amount_minor: total, currency: revenue.currency };
      return {
        field_keys: ["costs", "revenue.monthly_revenue", "revenue.trend"],
        message: `Your monthly costs add up to ${unread ? "at least" : "about"} ${fmtMoney(sum)}, more than the ${fmtMoney(revenue)} coming in, while ${words === null ? "revenue is marked as growing" : `you say of your revenue: “${words}”`}.`,
        args: {
          total: sum,
          revenue,
          least: unread ? "yes" : "no",
          said: words === null ? "picked" : "words",
          words: words ?? "",
        },
      };
    },
  },
  {
    id: "inventory_without_supplier",
    kind: "gap",
    severity: "medium",
    triggers: ["offers.physical.holds_inventory", "suppliers"],
    async evaluate(ctx) {
      const holds = asCode(await ctx.scalar("offers.physical.holds_inventory"));
      if (holds !== "yes" && holds !== "partly") return null;
      if ((await ctx.entityCount("suppliers")) > 0) return null;
      // "None" was said: there is nobody to add, and nothing to ask about.
      if (((await ctx.scalar("suppliers")) ?? null) !== null) return null;
      return {
        field_keys: ["offers.physical.holds_inventory", "suppliers"],
        message: "Your products hold inventory, but I have no supplier recorded yet.",
      };
    },
  },
  {
    id: "channel_without_revenue",
    kind: "gap",
    severity: "medium",
    triggers: ["channels."],
    async evaluate(ctx) {
      const primary = await ctx.scalar("channels.primary_id");
      if (primary === null || primary === undefined) return null;
      // "All of them", or words that are no channel of theirs, marked none.
      if (saidAll(primary) || ownWordsIn(primary) !== null) return null;
      const channels = await ctx.entities("channels");
      for (const row of channels.values()) {
        if (asMoney(row["revenue_monthly"])) return null;
      }
      return {
        field_keys: ["channels.primary_id", "channels"],
        message: "You marked a primary sales channel, but it has no revenue figure yet.",
      };
    },
  },
  {
    id: "key_person_undocumented",
    kind: "gap",
    severity: "high",
    triggers: ["service.key_person_dependency", "operations.has_sops"],
    async evaluate(ctx) {
      const dependency = await ctx.kind("service.key_person_dependency");
      const sops = asBool(await ctx.scalar("operations.has_sops"));
      if (dependency === null || !isClear(dependency)) return null;
      if (dependency.code !== "hard" && dependency.code !== "single_point_of_failure") return null;
      if (sops !== false) return null;
      const words = wordsBehind(dependency);
      const key = "service.key_person_dependency";
      return {
        // What the words were read as is named too: it is what makes this fire.
        field_keys: [key, ...(words === null ? [] : [nearestKey(key)]), "operations.has_sops"],
        message:
          words === null
            ? "The service depends heavily on one person, and no written procedures exist yet."
            : `You said of who could take over the work: “${words}”. No written procedures exist yet.`,
        args: { said: words === null ? "picked" : "words", words: words ?? "" },
      };
    },
  },
  {
    id: "stage_vs_revenue",
    kind: "contradiction",
    severity: "medium",
    triggers: ["identity.stage", "revenue.generates_revenue", "revenue.monthly_revenue"],
    async evaluate(ctx) {
      const stage = asCode(await ctx.scalar("identity.stage"));
      if (stage !== "idea") return null;
      const generates = asCode(await ctx.scalar("revenue.generates_revenue"));
      const revenue = asMoney(await ctx.scalar("revenue.monthly_revenue"));
      const hasRevenue = generates === "yes" || (revenue !== null && revenue.amount_minor > 0);
      if (!hasRevenue) return null;
      return {
        field_keys: ["identity.stage", "revenue.generates_revenue"],
        message:
          "You described the business as an idea. You also told me revenue is already coming in.",
      };
    },
  },
  {
    // The money answer given before the launch outlives it, and hides every
    // question about sales. Only 4.1 is named, so correcting it asks 4.1.
    id: "launched_without_sales_answer",
    kind: "contradiction",
    severity: "medium",
    triggers: ["identity.stage", "revenue.generates_revenue"],
    async evaluate(ctx) {
      const stage = asCode(await ctx.scalar("identity.stage"));
      if (stage === null || !LAUNCHED.has(stage)) return null;
      if (asCode(await ctx.scalar("revenue.generates_revenue")) !== "not_launched") return null;
      return {
        field_keys: ["revenue.generates_revenue"],
        message:
          "You told me the business has launched. Your answer about money coming in still says it hasn't.",
      };
    },
  },
  {
    id: "stale_financials",
    kind: "stale",
    severity: "low",
    triggers: ["revenue.monthly_revenue"],
    async evaluate(ctx) {
      const observed = await ctx.observedAt("revenue.monthly_revenue");
      if (observed === null) return null;
      const ageDays = (ctx.now().getTime() - new Date(observed).getTime()) / 86_400_000;
      if (ageDays <= 90) return null;
      return {
        field_keys: ["revenue.monthly_revenue"],
        message: `The newest revenue figure I have was observed ${Math.round(ageDays)} days ago.`,
        args: { days: Math.round(ageDays) },
      };
    },
  },
  {
    id: "single_supplier_top_offer",
    kind: "gap",
    severity: "medium",
    triggers: ["suppliers"],
    async evaluate(ctx) {
      if ((await ctx.entityCount("suppliers")) !== 1) return null;
      const suppliers = await ctx.entities("suppliers");
      // Their own words can name more suppliers than the one put on the list.
      const words = inWordsOf(await ctx.scalar("suppliers"));
      for (const row of suppliers.values()) {
        if (words !== null && plainWords(words) !== plainWords(String(row["name"] ?? ""))) {
          return null;
        }
        if (asBool(row["has_alternative"]) === true) return null;
      }
      return {
        field_keys: ["suppliers"],
        message: "Everything rests on a single supplier, with no alternative recorded.",
      };
    },
  },
];
