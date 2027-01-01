// A recorded fact's label and coded value in a person's language — L-3a of
// TASKS-LANGUAGES.md.
//
// English screens name a fact by its own field name ("monthly revenue",
// components/report/figures keyWords), so an English label here is null;
// a vocabulary code reads as the option the owner chose ("Operating").
// In another language the words come from the bank's overlay (./words):
// the label is the prompt of the question that writes the key, or for an
// entity's field ("offers.<id>.price") the entity's name and the field's
// own prompt; a coded value is the option's label. Nothing is stored or
// changed (rule 4 of the plan): this only names what is already on file.
//
// The structure (which question writes which key, which vocabulary a
// field uses) is the bank bundled with the build, as lib/ops does; the
// words are the overlay of the current bank version. One field no question
// writes, the margin as the owner gave it in money (data-model §5.3), has
// its name in messages/ (factsheet.plain.marginAmount), as the margin does.

import bank from "../../specs/question-bank-v1.json";
import { trFor } from "../i18n/server-tr";
import { MARGIN_AMOUNT_FIELD, MARGIN_FIELD } from "../profile/margin";
import { englishLabel, englishLabels } from "./english-labels";
import { ALL_CODE, ownWordsIn } from "../core/enum-value";
import { partialDate } from "../i18n/format";
import type { AppLocale } from "../i18n/locales";
import { ofOwnThings } from "../intake/closed-lists";
import { readTypedDate } from "../intake/typed-date";
import { noteKindOf } from "../notes/keys";
import type { BankWords } from "./words";

interface RawInput {
  type: string;
  vocabulary_id?: string;
  entity_schema?: string;
  max?: number;
  option_labels?: Record<string, { en?: string }>;
}
interface RawQuestion {
  id: string;
  writes_to: string;
  prompt: { en?: string };
  input: RawInput;
}
interface RawSchema {
  label: { en?: string };
  fields: { key: string; prompt: { en?: string }; input: RawInput }[];
}

const QUESTIONS = (bank as unknown as { questions: RawQuestion[] }).questions;
const SCHEMAS = (bank as unknown as { entity_schemas: Record<string, RawSchema> }).entity_schemas;

const VOCABULARIES = (bank as unknown as { vocabularies: Record<string, string[]> }).vocabularies;

const byKey = new Map(QUESTIONS.map((q) => [q.writes_to, q]));
/** An entity collection ("offers", "costs") → its schema, from the entity_list questions. */
const schemaOfCollection = new Map<string, string>();
for (const q of QUESTIONS) {
  if (q.input.type !== "entity_list" || !q.input.entity_schema) continue;
  const collection = q.writes_to.split(".")[0] ?? q.writes_to;
  if (!schemaOfCollection.has(collection))
    schemaOfCollection.set(collection, q.input.entity_schema);
}

const ENTITY_KEY =
  /^([a-z_]+)\.([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.(.+)$/;

export interface FactWords {
  /**
   * The fact's label in the language — null in English, or for a key no
   * bank question or entity field writes (the screen's own words then).
   * `entityName` is the entity's own name, when known ("Mug").
   */
  label(key: string, entityName?: string | null): string | null;
  /** A coded value's words (an option label, or several joined) — null when it isn't a code. */
  value(key: string, value: unknown): string | null;
  /**
   * The same for a value the server already humanised (lib/profile/factsheet
   * repr: "social organic", "a, b"): read back to its codes, and worded only
   * when the overlay knows every one of them — owner text never matches.
   * A date question's answer reads as a date, as precisely as it was given
   * ("2019", "Mar 2019"), never as a figure.
   */
  textValue(key: string, text: string | null): string | null;
  /** An entity field's own words, by the entity's spine ("offers") or collection, and field key. */
  field(spine: string, field: string): string | null;
  /** Whether the fact is a share of a hundred: a figure the bank bounds at 100. */
  percent(key: string): boolean;
  /** An entity's kind in the language ("Product or service"), by spine or collection. */
  entity(spine: string): string | null;
}

const NONE: FactWords = {
  label: () => null,
  value: () => null,
  textValue: () => null,
  field: () => null,
  percent: (key) => isPercent(byKey.get(key)?.input ?? entityInputOf(key)),
  entity: () => null,
};

/** Every figure the bank bounds at 100 is a percentage ("Of every 100 you take in…"). */
const isPercent = (input: RawInput | null): boolean =>
  input?.type === "number" && input.max === 100;

/** The fact sheet's entity spines (lib/profile/factsheet) → their schema. */
const SPINE_SCHEMA: Readonly<Record<string, string>> = {
  offers: "offer",
  suppliers: "supplier",
  competitors: "competitor",
  channels: "channel",
  staff_roles: "staff_role",
  cost_items: "cost_item",
  customer_segments: "customer_segment",
  goals: "goal",
};

const schemaOf = (spine: string): string | undefined =>
  SPINE_SCHEMA[spine] ?? schemaOfCollection.get(spine);

/** A humanised code back to its code: "social organic" → "social_organic". */
const CODE_TEXT = /^[a-z0-9]+( [a-z0-9]+)*$/;

/** A stored choice's codes: "b2c", ["a", "b"], { code } or [{ code }, …] (a multi-select). */
function codesOf(value: unknown): string[] | null {
  const one = (v: unknown): string | null => {
    if (typeof v === "string") return v;
    if (typeof v === "object" && v !== null) {
      const code = (v as { code?: unknown }).code;
      if (typeof code === "string") return code;
    }
    return null;
  };
  const list = Array.isArray(value) ? value.map(one) : [one(value)];
  return list.length > 0 && list.every((c): c is string => c !== null) ? list : null;
}

/** One pick of a stored choice: an option's code, or the person's own words (TASKS-TEDI 100). */
type Pick = { code: string } | { own: string };

/** A stored choice's picks in order; null for a value that is no choice. */
function picksOf(value: unknown): Pick[] | null {
  const codes = codesOf(value);
  if (!codes) return null;
  const list: unknown[] = Array.isArray(value) ? value : [value];
  return codes.map((code, i) => {
    const own = ownWordsIn(list[i]);
    return own === null ? { code } : { own };
  });
}

/**
 * What is behind a value the fact sheet already put in English: its options'
 * own words ("A small team", lib/profile/factsheet labelledValue) or a
 * humanised code. An option's words may hold a comma, so the longest match
 * goes first. A part that is neither is what the person typed, and stays so;
 * null when every part is, since there is nothing to word.
 */
function picksOfText(inputs: readonly RawInput[], text: string): Pick[] | null {
  const byWords = new Map<string, string>();
  const known = new Set<string>();
  for (const input of inputs) {
    for (const code of VOCABULARIES[input.vocabulary_id ?? ""] ?? []) known.add(code);
    if (ofOwnThings(input)) known.add(ALL_CODE);
    const listed = input.vocabulary_id ? englishLabels()[input.vocabulary_id] : undefined;
    for (const [code, words] of Object.entries(listed ?? {})) byWords.set(words, code);
    for (const [code, words] of Object.entries(input.option_labels ?? {})) {
      if (words.en) byWords.set(words.en.trim(), code);
    }
  }
  const parts = text.split(", ");
  const picks: Pick[] = [];
  for (let i = 0; i < parts.length;) {
    let end = parts.length;
    while (end > i && !byWords.has(parts.slice(i, end).join(", "))) end -= 1;
    const humanised = parts[i]!.replace(/ /g, "_");
    const code =
      byWords.get(parts.slice(i, end).join(", ")) ??
      (CODE_TEXT.test(parts[i]!) && known.has(humanised) ? humanised : null);
    picks.push(code === null ? { own: parts[i]! } : { code });
    i = Math.max(end, i + 1);
  }
  return picks.some((p) => "code" in p) ? picks : null;
}

/** A fact as a screen is given it: its text, and the choice it came from where that holds own words. */
export interface WordedFact {
  value: string | null;
  /**
   * The stored answer, where it holds the person's own words. Read back from
   * the text, words like "hard" would be taken for the option of that name.
   */
  choice?: unknown;
}

/** Pure: a fact's value in words: from the stored choice where there is one, else from its text. */
export const valueWordsOf = (fw: FactWords, key: string, f: WordedFact): string | null =>
  f.choice === undefined ? fw.textValue(key, f.value) : fw.value(key, f.choice);

/** An entity field's input, by its full key ("offers.<id>.price_model"). */
function entityInputOf(key: string): RawInput | null {
  const m = ENTITY_KEY.exec(key);
  if (!m) return null;
  const schemaId = schemaOfCollection.get(m[1] ?? "");
  const field = schemaId ? SCHEMAS[schemaId]?.fields.find((f) => f.key === m[3]) : undefined;
  return field?.input ?? null;
}

/** A date question's recorded answer in words, "2019-03" or already "14 Mar 2019"; null for any other. */
function dateWords(key: string, text: string, locale: AppLocale): string | null {
  if (byKey.get(key)?.input.type !== "date") return null;
  // Every stored date carries its year, so which day it is today changes nothing.
  const read = readTypedDate(text, { today: "2000-01-01", locale: "en" });
  return read.kind === "value" ? partialDate(read.date, locale, true) : null;
}

/** A code read as a phrase, capitalised as the interview's options are: "social_organic" → "Social organic". */
const phraseOf = (code: string): string => {
  const words = code.replace(/_/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** "All of them", as its tile says it (lib/intake/service optionsFor). */
const allWords = (locale: AppLocale): string => trFor(locale, "intake.question")("allAlike");

/**
 * The picks as the interview showed them: the question's label, then the label
 * spec's, then the code read as a phrase. Own words stay as they were typed.
 */
function englishWords(input: RawInput, picks: readonly Pick[]): string | null {
  const vocabulary = input.vocabulary_id;
  if (!vocabulary) return null;
  return picks
    .map((p) =>
      "own" in p
        ? p.own
        : p.code === ALL_CODE
          ? allWords("en")
          : (input.option_labels?.[p.code]?.en ??
            englishLabel(vocabulary, p.code) ??
            phraseOf(p.code)),
    )
    .join(", ");
}

/**
 * English: the screens keep their own labels, and a coded value reads as
 * the option the owner chose: the question's own label, the words of
 * specs/vocabulary-labels-en.json ("ecommerce_store" → "Online shop"), or
 * the code as a capitalised phrase ("operating" → "Operating").
 */
const ENGLISH: FactWords = {
  ...NONE,
  value(key, value) {
    const picks = picksOf(value);
    const input = byKey.get(key)?.input ?? entityInputOf(key);
    return picks && input ? englishWords(input, picks) : null;
  },
  textValue(key, text) {
    if (text === null) return null;
    const date = dateWords(key, text, "en");
    if (date !== null) return date;
    const input = byKey.get(key)?.input ?? entityInputOf(key);
    // Words already an option's own need none: only a code left as one does.
    if (!input || !text.split(", ").some((p) => CODE_TEXT.test(p))) return null;
    const picks = picksOfText([input], text);
    return picks && englishWords(input, picks);
  },
};

/** Pure: the fact words of one language's bank words; English names only codes that read badly. */
export function factWords(words: BankWords): FactWords {
  if (words.locale === "en") return ENGLISH;

  const fieldOf = (key: string) => {
    const m = ENTITY_KEY.exec(key);
    if (!m) return null;
    const schemaId = schemaOfCollection.get(m[1] ?? "");
    const schema = schemaId ? SCHEMAS[schemaId] : undefined;
    const field = schema?.fields.find((f) => f.key === m[3]);
    return schemaId && schema && field ? { schemaId, schema, field } : null;
  };

  /** An entity field's own words: the bank's, or this one's from messages/. */
  const fieldWords = (schemaId: string | undefined, key: string): string | null => {
    if (schemaId === "offer" && key === MARGIN_AMOUNT_FIELD)
      return trFor(words.locale, "factsheet.plain")("marginAmount");
    // Its question says "if you know it", which is no name for an answer.
    if (schemaId === "offer" && key === MARGIN_FIELD)
      return trFor(words.locale, "factsheet.plain")("margin");
    const f = schemaId ? SCHEMAS[schemaId]?.fields.find((x) => x.key === key) : undefined;
    return schemaId && f ? words.entityField(schemaId, key, f.prompt.en ?? "") || null : null;
  };

  const optionWords = (
    input: RawInput,
    picks: readonly Pick[],
    questionId: string | undefined,
  ): string | null => {
    const vocabulary = input.vocabulary_id;
    if (!vocabulary) return null;
    const out: string[] = [];
    for (const p of picks) {
      const w =
        "own" in p
          ? p.own
          : p.code === ALL_CODE
            ? allWords(words.locale)
            : words.option(vocabulary, p.code, "", questionId);
      if (w === "") return null;
      out.push(w);
    }
    return out.length > 0 ? out.join(", ") : null;
  };

  const wordsOf = (key: string, picks: readonly Pick[]): string | null => {
    const q = byKey.get(key);
    if (q) return optionWords(q.input, picks, q.id);
    const f = fieldOf(key);
    return f ? optionWords(f.field.input, picks, undefined) : null;
  };

  return {
    label(key, entityName) {
      const note = noteKindOf(key);
      if (note !== null) return trFor(words.locale, "notes.label")(note);
      const q = byKey.get(key);
      if (q) return words.prompt(q.id, q.prompt.en ?? "") || null;
      const m = ENTITY_KEY.exec(key);
      if (!m) return null;
      const field = fieldWords(schemaOfCollection.get(m[1] ?? ""), m[3] ?? "");
      const name = entityName && entityName.trim() !== "" ? entityName : this.entity(m[1] ?? "");
      return name && field ? `${name} · ${field}` : null;
    },
    value(key, value) {
      const picks = picksOf(value);
      return picks && wordsOf(key, picks);
    },
    textValue(key, text) {
      if (text === null) return null;
      const date = dateWords(key, text, words.locale);
      if (date !== null) return date;
      if (text === "none" && byKey.get(key)?.input.type === "entity_list")
        return trFor(words.locale, "intake.fact")("none");
      // One field can be asked in several ways ("It is open", "Operating"): each one's words count.
      const asked = QUESTIONS.filter((q) => q.writes_to === key).map((q) => q.input);
      const inEntity = entityInputOf(key);
      const picks = picksOfText(inEntity ? [...asked, inEntity] : asked, text);
      return picks && wordsOf(key, picks);
    },
    percent: NONE.percent,
    field(spine, field) {
      return fieldWords(schemaOf(spine), field);
    },
    entity(spine) {
      const schemaId = schemaOf(spine);
      const s = schemaId ? SCHEMAS[schemaId] : undefined;
      return schemaId && s ? words.entityLabel(schemaId, s.label.en ?? "") || null : null;
    },
  };
}

/**
 * Pure: a fact map (the report's, lib/report/service) with each fact's
 * `label` and `value_words` in the language. English adds only the
 * words of a listed code (specs/vocabulary-labels-en.json); a map with
 * none is returned as it was, byte for byte.
 */
export function labelFactMap<T extends WordedFact>(
  map: Record<string, T>,
  fw: FactWords,
): Record<string, T & { label?: string | null; value_words?: string | null }> {
  if (fw === NONE) return map;
  const out: Record<string, T & { label?: string | null; value_words?: string | null }> = {};
  if (fw === ENGLISH) {
    // English keeps its own labels; a coded value gains the option's words,
    // and a map with none to name is returned exactly as it came.
    let named = false;
    for (const [key, f] of Object.entries(map)) {
      const words = valueWordsOf(fw, key, f);
      out[key] = words === null ? f : { ...f, value_words: words };
      named ||= words !== null;
    }
    return named ? out : map;
  }
  for (const [key, f] of Object.entries(map)) {
    const entity = ENTITY_KEY.exec(key);
    const name = entity ? map[`${entity[1]}.${entity[2]}.name`]?.value : null;
    out[key] = {
      ...f,
      label: fw.label(key, name ?? null),
      value_words: valueWordsOf(fw, key, f),
    };
  }
  return out;
}

/** Pure: the earlier values of a fact sheet (`history`) worded as its current ones are. */
export function labelHistory<T extends WordedFact & { key: string }>(
  history: Record<string, T[]>,
  fw: FactWords,
): Record<string, (T & { value_words: string | null })[]> {
  return Object.fromEntries(
    Object.entries(history).map(([key, list]) => [
      key,
      list.map((f) => ({ ...f, value_words: valueWordsOf(fw, f.key, f) })),
    ]),
  );
}

/** Pure: an entity field's coded value, by spine and field key, for the fact sheet's entity rows. */
export function entityTextValue(
  fw: FactWords,
  spine: string,
  field: string,
  fact: WordedFact,
): string | null {
  // A made-up entity key in the collection's shape reaches the same field lookup.
  const collection =
    [...schemaOfCollection.entries()].find(([, s]) => s === schemaOf(spine))?.[0] ?? spine;
  return valueWordsOf(fw, `${collection}.00000000-0000-0000-0000-000000000000.${field}`, fact);
}
