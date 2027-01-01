// The cash forecast's inputs from the profile's current facts — P5-07.
// Pure: lib/cash/load.ts reads the rows, this turns them into CashInputs,
// each figure with its basis and source. No database, no clock.

import { idsNamed, rowsStillNamed } from "../profile/named-rows";
import { noteWords } from "../profile/note-words";
import type { Basis } from "../../components/report/basis";
import { basisOf } from "../../components/report/basis";
import { displaySourceKind } from "../connectors/measured";
import { enumCode, ownWordsIn } from "../core/enum-value";
import { isOwnersKind, kindFor, wordsFor } from "../core/own-words";
import { howOften, sameAsListed } from "../economics/how-often";
import type { Field } from "../core/field";
import type { Answer, CostLine, CountFact, MoneyFact, OfferLine } from "./model";
import { cashEnglish } from "./words";

const VALUE_BEARING = new Set(["answered", "inferred"]);

/** The current facts of a profile, by field key. */
export type Facts = ReadonlyMap<string, Field<unknown>>;

function basisOfField(f: Field<unknown>): Basis | null {
  return basisOf({
    status: f.status,
    source_kind: displaySourceKind(f.source),
    note: f.note,
    confidence: Number(f.confidence),
  });
}

function sourceWords(f: Field<unknown>, basis: Basis): string {
  // A connector's note, worded for the owner: its days written out and the
  // provider by its brand ("Measured by Shopify, 8 Oct 2026 to 6 Nov 2026.").
  const note = noteWords(f.note ?? null);
  if (basis === "OBSERVED") return note ?? "measured from your connected account";
  if (basis === "ESTIMATED") return "your estimate";
  if (basis === "DERIVED") return note ?? "worked out from your other figures";
  return "as you told me";
}

/** Pure: a Money fact with its provenance, or null when the field holds none. */
export function moneyFactOf(f: Field<unknown> | undefined): MoneyFact | null {
  if (!f || !VALUE_BEARING.has(f.status) || f.value === null) return null;
  const m = f.value as { amount_minor?: unknown; currency?: unknown };
  if (!Number.isSafeInteger(m.amount_minor) || typeof m.currency !== "string") return null;
  const basis = basisOfField(f);
  if (!basis) return null;
  return {
    amount_minor: m.amount_minor as number,
    currency: m.currency.toUpperCase(),
    basis,
    source: sourceWords(f, basis),
    on: f.observed_at.slice(0, 10),
  };
}

export function countFactOf(f: Field<unknown> | undefined): CountFact | null {
  if (!f || !VALUE_BEARING.has(f.status) || f.value === null) return null;
  const v = typeof f.value === "number" ? f.value : Number(f.value);
  if (!Number.isFinite(v) || v < 0) return null;
  const basis = basisOfField(f);
  if (!basis) return null;
  return { value: v, basis, source: sourceWords(f, basis) };
}

/** L-4b: which of sourceWords' own phrases a fact's source is, or null for a note. */
function sourceKeyOf(f: Field<unknown>, basis: Basis): MoneyFact["source_key"] | null {
  if (basis === "OBSERVED") return f.note ? null : "measured";
  if (basis === "ESTIMATED") return "estimate";
  if (basis === "DERIVED") return f.note ? null : "derived";
  return "told";
}

/**
 * Pure: a stated Money answer — a value, "I don't know" (rule 5), or
 * nothing yet. L-4b: the fact names its source's phrase by key, so the
 * screen words it in the reader's language (lib/cash/words factSource).
 */
export function moneyAnswer(f: Field<unknown> | undefined): Answer<MoneyFact> {
  if (f?.status === "unknown") return { status: "unknown" };
  const fact = moneyFactOf(f);
  if (!fact) return { status: "missing" };
  const key = sourceKeyOf(f!, fact.basis);
  return { status: "known", fact: key ? { ...fact, source_key: key } : fact };
}

/** Pure: the codes of a select or multi-select answer. */
export function codesOf(f: Field<unknown> | undefined): string[] | null {
  if (!f || !VALUE_BEARING.has(f.status) || f.value === null) return null;
  const list = Array.isArray(f.value) ? f.value : [f.value];
  return list.map((v) => enumCode(v)).filter((c): c is string => c !== null);
}

/** Pure: a cost's share of each sale in percent, when one above zero is stated. */
function shareOf(f: Field<unknown> | undefined): number | null {
  if (!f || !VALUE_BEARING.has(f.status) || typeof f.value !== "number") return null;
  return f.value > 0 ? f.value : null;
}

/** Pure: the cost lines of 5.1 and 5.2, from the cost_items rows and their facts. */
export function costLines(
  facts: Facts,
  items: readonly { id: string; bucket: "fixed" | "variable" }[],
): CostLine[] {
  // Which list a row was entered on is the 5.2 answer's own entity ids. The
  // intake files 5.2's rows variable since 2026-10-28 (and 0065 refiled the
  // older ones), so the ids and the bucket agree; reading the ids keeps a row
  // the migration couldn't place honest. The forecast reads the cadence
  // either way; this is the label.
  const variableIds = new Set(idsNamed(facts.get("costs.variable")) ?? []);
  const kept = rowsStillNamed(
    "cost_items",
    items,
    (key) => facts.get(key),
    (item) => item.bucket,
  );
  return kept.map((item) => {
    const fact = (k: string) => facts.get(`costs.${item.id}.${k}`);
    const label = fact("label")?.value;
    const named = typeof label === "string" && label.trim() !== "";
    const ownCategory = ownWordsIn(fact("category")?.value);
    // Own words the owner has placed on the list count as that kind; what ScaleX
    // only finds nearest is carried beside it, to be asked about (data-model §3.4).
    const kind = ownCategory === null ? null : kindFor(`costs.${item.id}.category`, facts);
    const placed = isOwnersKind(kind) ? kind.code : null;
    const category = placed ?? codesOf(fact("category"))?.[0] ?? null;
    const cadence = fact("cadence");
    const answered = cadence && VALUE_BEARING.has(cadence.status) ? cadence.value : null;
    const often = howOften(answered);
    const own = ownWordsIn(answered) !== null;
    return {
      key: `costs.${item.id}`,
      label: named
        ? label.trim()
        : ownCategory !== null
          ? ownCategory
          : category
            ? category.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase())
            : cashEnglish().tr("tight.unnamedCost"),
      // Their own words for its kind are its name, in every language.
      ...(named || ownCategory !== null ? {} : { unnamed: true as const }),
      category,
      ...(ownCategory === null ? {} : { category_words: ownCategory }),
      ...(kind !== null && placed === null ? { category_near: kind.code } : {}),
      list: variableIds.has(item.id) ? "variable" : item.bucket,
      amount: moneyFactOf(fact("amount")),
      // Words that mean exactly an option of the list ("once a year") are that
      // option. Any other reading, or why there is none, goes with the cost.
      cadence: own
        ? often.is === "dated"
          ? sameAsListed(often.interval)
          : null
        : (codesOf(cadence)?.[0] ?? null),
      ...(own ? { often } : {}),
      share_pct: shareOf(fact("share_of_sale")),
    };
  });
}

/**
 * Pure: whether an offer is still sold, and the words that leave it open. Only
 * "discontinued", picked or where the owner placed their own words, takes it
 * out; words nobody placed keep it in, and the screens say so.
 */
export function stillSold(facts: Facts, id: string): { sold: boolean; words: string | null } {
  const key = `offers.${id}.lifecycle`;
  const words = wordsFor(key, facts);
  const kind = words === null ? null : kindFor(key, facts);
  const placed = isOwnersKind(kind) ? kind.code : null;
  const code = placed ?? codesOf(facts.get(key))?.[0] ?? null;
  return { sold: code !== "discontinued", words: placed === null ? words : null };
}

/** Pure: the offers that aren't discontinued, with price, cost to deliver and units a month. */
export function offerLines(facts: Facts, ids: readonly string[]): OfferLine[] {
  const out: OfferLine[] = [];
  for (const id of ids) {
    const fact = (k: string) => facts.get(`offers.${id}.${k}`);
    const { sold, words } = stillSold(facts, id);
    if (!sold) continue;
    const name = fact("name")?.value;
    out.push({
      key: `offers.${id}`,
      name: typeof name === "string" && name.trim() !== "" ? name.trim() : "An offer",
      price: moneyFactOf(fact("price")),
      cost: moneyFactOf(fact("cost_to_deliver")),
      volume_month: countFactOf(fact("volume_period")),
      ...(words === null ? {} : { sold_words: words }),
    });
  }
  return out;
}
