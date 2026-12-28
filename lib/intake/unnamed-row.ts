// A row of a list with no name yet (TASKS-TEDI 127): what kind of thing it
// is, what tells it from the others, and the field that names it. Pure, and
// read by the browser too: no database, and the words come from the caller's
// catalogue ("factsheet.noName").

import type { Money } from "../core/money";
import { presentMoney, intlNumber } from "../i18n/format";
import type { AppLocale } from "../i18n/locales";
import type { Tr } from "../i18n/tr";

/** A list's key prefix ("offers.<id>.price") → its entity schema in the bank. */
const SCHEMA_OF: Readonly<Record<string, string>> = {
  offers: "offer",
  suppliers: "supplier",
  competitors: "competitor",
  channels: "channel",
  costs: "cost_item",
  operations: "staff_role",
  staff_roles: "staff_role",
  customers: "customer_segment",
  goals: "goal",
};

/**
 * The fields that name a row, the first asked first. A channel has no name
 * of its own, so its type and platform say which one it is; a cost is named
 * by what it is for, or by the owner's own word for it.
 */
const NAMING_FIELDS: Readonly<Record<string, readonly string[]>> = {
  offer: ["name"],
  supplier: ["name"],
  competitor: ["name"],
  channel: ["type", "platform"],
  cost_item: ["category", "label"],
  staff_role: ["role_title"],
  customer_segment: ["name"],
  goal: ["statement"],
};

/** The recorded facts that tell an unnamed row from its neighbours, the best first. */
const TELLING_FIELDS: Readonly<Record<string, readonly string[]>> = {
  offer: ["price", "description", "cost_to_deliver"],
  supplier: ["country", "purchase_price", "payment_terms"],
  competitor: ["url", "listing_url", "price_points"],
  channel: ["revenue_monthly", "cost_monthly", "monthly_sales", "monthly_leads"],
  cost_item: ["amount"],
  staff_role: ["main_tasks", "hours_per_week", "cost_monthly"],
  customer_segment: ["who_they_are", "average_spend"],
  goal: ["target_value"],
};

const schemaOf = (prefix: string): string => SCHEMA_OF[prefix] ?? prefix;

/** The fields that name a row of this list, by its key prefix ("channels"), the first asked first. */
export const namingFieldsOf = (prefix: string): readonly string[] =>
  NAMING_FIELDS[schemaOf(prefix)] ?? [];

/** The two cost lists are told apart, so no two rows on the sheet read the same. */
const COST_KIND: Readonly<Record<string, string>> = {
  "costs.fixed_monthly": "cost_fixed",
  "costs.variable": "cost_variable",
};

/** "A sales channel you haven't named"; null for a list with no words of its own. */
export function unnamedKind(prefix: string, tr: Tr, writesTo: string = prefix): string | null {
  const schema = schemaOf(prefix);
  if (NAMING_FIELDS[schema] === undefined) return null;
  return tr(`kind.${COST_KIND[writesTo] ?? schema}`);
}

/**
 * English's own words for these two, for what is worked out before a reader's
 * language is known (lib/economics, lib/stock, lib/connectors/mapping).
 */
export const UNNAMED_PRODUCT = "A product you haven't named";
export const UNNAMED_CHANNEL = "A sales channel you haven't named";

/** Pure: names for a list where several rows have none: each says its number, so none reads twice. */
export function numbered(called: string, n: number, of: number): string {
  return of > 1 ? `${called} (${n})` : called;
}

/** On the fact sheet itself: the row's naming box, opened and ready ("channels.<id>"). */
export const nameHash = (entity: string): string => `#name-${entity}`;

/** Where a row gets its name, from any other screen. */
export const nameHref = (entity: string): string => `/profile${nameHash(entity)}`;

/** The row an address asks to name; null for any other address. */
export const rowInHash = (hash: string): string | null =>
  /^#name-([a-z_]+\.[0-9a-f-]{36})$/.exec(hash)?.[1] ?? null;

export interface UnnamedRow {
  /** "A sales channel you haven't named". */
  called: string;
  /** "Price: €45 · number 2 of 3 in your list"; null when it is the only row and says nothing more. */
  detail: string | null;
  /** Where a row with nothing on it is taken off the list; null when it can't be, or holds something. */
  remove: string | null;
}

const TEXT_MAX = 40;

function wordsOf(value: unknown, locale: AppLocale): string | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return intlNumber(value, Number.isInteger(value) ? 0 : 1, locale);
  }
  if (typeof value === "string") {
    const text = value
      .trim()
      .replace(/^https?:\/\/(www\.)?/i, "")
      .replace(/\s+/g, " ");
    if (text === "") return null;
    return text.length > TEXT_MAX ? `${text.slice(0, TEXT_MAX - 1).trimEnd()}…` : text;
  }
  const m = value as Partial<Money> | null;
  return m !== null &&
    typeof m === "object" &&
    Number.isSafeInteger(m.amount_minor) &&
    typeof m.currency === "string"
    ? presentMoney(m as Money, locale)
    : null;
}

/** Pure: what an unnamed row is called until it has a name. */
export function unnamedRow(args: {
  /** "channels": the row's key prefix. */
  prefix: string;
  /** The question its list answers, which tells the two cost lists apart. */
  writesTo: string;
  /** The row's fields, worded in the reader's language. */
  fields: readonly { key: string; prompt: string }[];
  valueOf: (key: string) => unknown;
  /** Its place in the list, from 1, and how many rows the list has. */
  n: number;
  of: number;
  /** Nothing was ever said about it, "not sure" included (rule 5). */
  blank: boolean;
  /** The list's rows can be taken off by the owner (lib/profile/named-rows rowsComeOff). */
  removable: boolean;
  /** The "factsheet.noName" catalogue. */
  tr: Tr;
  locale: AppLocale;
}): UnnamedRow {
  const { tr, locale } = args;
  let fact: string | null = null;
  for (const key of TELLING_FIELDS[schemaOf(args.prefix)] ?? []) {
    const label = args.fields.find((f) => f.key === key)?.prompt;
    const value = wordsOf(args.valueOf(key), locale);
    if (label === undefined || value === null) continue;
    // "What does this channel cost per month? €50": a question takes no colon.
    fact = /[?？]\s*$/.test(label) ? `${label} ${value}` : tr("fact", { label, value });
    break;
  }
  const detail = [
    args.blank ? tr("blank") : fact,
    args.of > 1 ? tr("place", { n: args.n, of: args.of }) : null,
  ].filter((p): p is string => p !== null);
  return {
    called: unnamedKind(args.prefix, tr, args.writesTo) ?? "",
    detail: detail.length > 0 ? detail.join(" · ") : null,
    remove:
      args.blank && args.removable ? `/intake?change=${encodeURIComponent(args.writesTo)}` : null,
  };
}

/** One line for it, where there is room for no more: a question's own words, a heading. */
export const unnamedLine = (u: Pick<UnnamedRow, "called" | "detail">): string =>
  u.detail === null ? u.called : `${u.called} · ${u.detail}`;
