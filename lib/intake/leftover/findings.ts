// The last few questions a person skipped or answered "not sure", read
// against what they already said (TASKS-TEDI 42). Pure: which questions are
// looked at and when, what plain code can already say about one, and the
// checks every finding passes before anybody sees it.
//
// A finding is one of three:
//   settled   an earlier answer makes the question pointless
//   answered  an earlier answer already says what the answer is
//   matters   it is still worth answering, with one short reason
//
// The first two are claims about the person's own answers, so each names
// the facts it rests on, and code holds it to them: the facts are the
// person's own, current, and say what they said; a value is one this
// question can take, and it stands in those facts instead of being worked
// out or guessed. Anything that fails is dropped, and the question is shown
// as it was. A finding never records anything: that takes the person's yes.

import { createHash } from "node:crypto";
import type { EnumValue } from "../../core/enum-value";
import type { FieldStatus } from "../../core/field-status";
import { toDecimalString } from "../../core/money";
import type { InputSpec } from "../../interviewer/harness/answers";
import { isIsoCurrency } from "../../core/currencies";
import { QUESTIONS_LEFT } from "../../journey/stage";
import { coerceParsedValue } from "../../parser/coerce";
import {
  bandForTeamSize,
  SIZE_BAND_KEY,
  SIZE_BAND_METHOD,
  TEAM_SIZE_KEY,
} from "../../profile/size-band";
import { PRIORITY_WEIGHTS } from "../../scorer/completeness";
import { naturalIdCompare } from "../areas";
import { OWN_UNKNOWN_CODES } from "../basis";
import type { RestsOn } from "./left-out";
import { factHash } from "./left-out";
import { FROM_EARLIER_METHOD } from "./types";

/**
 * The check runs once fewer questions than this are open: the number at
 * which the interview counts as done and Getting started moves on
 * (lib/journey/stage). Of "5 or 10" it is the one the person already sees,
 * so the list turns short and gets looked at in the same moment, and ten
 * questions still go to the model in one small call.
 */
export const SHORT_LIST = QUESTIONS_LEFT;

/**
 * At most this many questions go to the model. The open ones are always fewer
 * than SHORT_LIST; what can be long is the "not sure" answers, which close a
 * question. Skipped ones come first, then the most useful. The rest are
 * listed all the same, and the panel says they were not compared.
 */
export const MAX_CHECKED = 20;

export type LeftoverFinding =
  | { question_id: string; kind: "settled"; rests_on: RestsOn[] }
  | {
      question_id: string;
      kind: "answered";
      rests_on: RestsOn[];
      /** The value as an answer on the wire (lib/parser/coerce reads it). */
      wire: unknown;
      /** How it follows from the facts (rule 6). */
      method: string;
    }
  | { question_id: string; kind: "matters"; reason: string };

/** What the check needs of a question. */
export interface LeftoverQuestion {
  id: string;
  writes_to: string;
  priority: keyof typeof PRIORITY_WEIGHTS;
  input: unknown;
}

/** One of the person's own current answers. */
export interface ToldFact {
  key: string;
  value: unknown;
}

/**
 * Pure: every skipped and "not sure" question, in the order they are shown,
 * once few are open. `begun`: the list has been shown before, so it stays: an
 * answer given on it can open more questions than SHORT_LIST again, and what
 * it still offers would vanish with them.
 */
export function leftoverQuestions<Q extends LeftoverQuestion>(
  applicable: readonly Q[],
  statusOf: (key: string) => FieldStatus | undefined,
  open: number,
  begun = false,
): Q[] {
  if (open >= SHORT_LIST && !begun) return [];
  const rank = (q: Q) => (statusOf(q.writes_to) === "skipped" ? 0 : 1);
  return applicable
    .filter((q) => ["skipped", "unknown"].includes(statusOf(q.writes_to) ?? ""))
    .sort(
      (a, b) =>
        rank(a) - rank(b) ||
        PRIORITY_WEIGHTS[b.priority] - PRIORITY_WEIGHTS[a.priority] ||
        naturalIdCompare(a.id, b.id),
    );
}

/* ── what plain code can already say ── */

/** The margin ScaleX works out itself (lib/intake/live-reading), when it rests on complete figures. */
export interface WorkedOutMargin {
  value_pct: number;
  formula: string;
  keys: readonly string[];
  /** How many products it is worked out over: all of them. */
  products: number;
}

export const GROSS_MARGIN_KEY = "costs.gross_margin";

/**
 * Pure: the answers existing arithmetic already gives, so no model is asked
 * about them: the size from the headcount (lib/profile/size-band) and the
 * margin from each product's price, cost and sales. Offered, never recorded.
 */
export function derivedFindings(
  questions: readonly LeftoverQuestion[],
  told: ReadonlyMap<string, ToldFact>,
  margin: WorkedOutMargin | null,
): LeftoverFinding[] {
  const rests = (keys: readonly string[]): RestsOn[] | null => {
    const out: RestsOn[] = [];
    for (const key of keys) {
      const fact = told.get(key);
      if (!fact) return null;
      out.push({ key, hash: factHash(fact.value) });
    }
    return out.length > 0 ? out : null;
  };
  return questions.flatMap((q): LeftoverFinding[] => {
    if (q.writes_to === SIZE_BAND_KEY) {
      const team = told.get(TEAM_SIZE_KEY)?.value;
      const band = typeof team === "number" ? bandForTeamSize(team) : null;
      const rests_on = rests([TEAM_SIZE_KEY]);
      if (band === null || rests_on === null) return [];
      return [
        { question_id: q.id, kind: "answered", rests_on, wire: band, method: SIZE_BAND_METHOD },
      ];
    }
    if (q.writes_to === GROSS_MARGIN_KEY && margin !== null) {
      const rests_on = rests(margin.keys);
      if (rests_on === null) return [];
      return [
        {
          question_id: q.id,
          kind: "answered",
          rests_on,
          wire: margin.value_pct,
          method: margin.formula,
        },
      ];
    }
    return [];
  });
}

/* ── the checks ── */

/** Every figure a value gives, as decimal strings: 1200 for "1,200", "1 200" and "1.200" alike. */
function figuresIn(value: unknown): Set<string> {
  const out = new Set<string>();
  const add = (decimal: string) => out.add(String(Number(decimal)));
  if (typeof value === "number") add(String(value));
  if (isMoney(value)) add(toDecimalString(value));
  if (typeof value === "string") {
    for (const [run] of value.matchAll(/\d+(?:[\s\u00a0\u202f.,]\d+)*/g)) {
      add(run.replace(/\D/g, ""));
      // The last mark read as a decimal one: "12.5", "1.200,50".
      const m = /^(.*)[.,](\d+)$/.exec(run);
      if (m) add(`${(m[1] ?? "").replace(/\D/g, "")}.${m[2]}`);
      // Figures only put side by side ("10 20") are each their own.
      for (const part of run.split(/[\s\u00a0\u202f]/)) if (/^\d+$/.test(part)) add(part);
    }
  }
  return out;
}

const isMoney = (v: unknown): v is { amount_minor: number; currency: string } =>
  typeof v === "object" &&
  v !== null &&
  typeof (v as { amount_minor?: unknown }).amount_minor === "number" &&
  typeof (v as { currency?: unknown }).currency === "string";

const plain = (s: string): string => s.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();

/**
 * What names a currency in a sentence, in the app's languages, and every
 * currency it can stand for: "$" is any dollar. A sign or a word with none
 * names one that is not read here, so no amount beside it can be offered. A
 * code is read by itself (currenciesIn).
 */
const CURRENCY_NAMES: readonly [RegExp, readonly string[]][] = [
  [/€|(?<!\p{L})eur(?!\p{L})|(?<!\p{L})eur[oó](?!p)|евро|欧元/iu, ["EUR"]],
  [
    /\$|(?<!\p{L})us(?:d|\$)(?!\p{L})|(?<!\p{L})d[oó]l+[aá]r|доллар|美元/iu,
    ["USD", "CAD", "AUD", "NZD", "SGD", "HKD", "MXN", "TWD"],
  ],
  [
    /£|(?<!\p{L})(?:gbp|pounds?|pfund|sterling|libras?)(?!\p{L})|(?<=\d\s?)livres?(?!\p{L})|фунт|英镑/iu,
    ["GBP"],
  ],
  [/(?<!\p{L})(?:ft|huf)(?!\p{L})|(?<!\p{L})forint|форинт|福林/iu, ["HUF"]],
  [/₽|(?<=\d\s?)rub(?!\p{L})|(?<!\p{L})(?:rubel|rublo|rouble)|(?<!\p{L})руб|卢布/iu, ["RUB"]],
  [/¥|￥/u, ["CNY", "JPY"]],
  [/(?<!\p{L})(?:[yj]en(?:es)?(?!\p{L})|[ий]ен)|日元|日圆/iu, ["JPY"]],
  [/(?<!\p{L})(?:cny|rmb|yuan)(?!\p{L})|юан|人民币|(?<![美欧日港])元/iu, ["CNY"]],
  [/(?<!\p{L})(?:chf|franken|francs?|francos)(?!\p{L})|(?<=\d\s?)frank|франк|法郎/iu, ["CHF"]],
  [/(?<!\p{L})(?:zł|pln)(?!\p{L})|(?<!\p{L})zlot|злот/iu, ["PLN"]],
  [/(?<!\p{L})(?:kč|czk)(?!\p{L})/iu, ["CZK"]],
  [/(?<=\d\s?)(?:lei|ron|лей|лея|леев)(?!\p{L})/iu, ["RON"]],
  [/(?<!\p{L})kr(?!\p{L})/iu, ["SEK", "NOK", "DKK", "ISK"]],
  [
    /(?<=\d\s?)(?:kron|korun|korona|corona|couronne|крон)|克朗/iu,
    ["SEK", "NOK", "DKK", "ISK", "CZK"],
  ],
  [/港[元币]/u, ["HKD"]],
  [/[^\P{Sc}€$£₽¥￥]/u, []],
  [
    /(?<=\d\s?)(?:l[ií]ra|лир|rupee|rupi|rúpi|roupie|рупи|dirham|дирхам|[hg]r[yi][vw]n|гривн|гривен)|里拉|卢比/iu,
    [],
  ],
];

/** Pure: each currency a sentence names, as every one it could be. */
function currenciesIn(text: string): (readonly string[])[] {
  const codes = [...text.matchAll(/\b[A-Z]{3}\b/g)].map(([code]) => code).filter(isIsoCurrency);
  return [
    ...CURRENCY_NAMES.flatMap(([re, means]) => (re.test(text) ? [means] : [])),
    ...codes.map((code) => [code]),
  ];
}

/** Pure: a sentence naming no currency means the business's own; one that does means only what it names. */
function inCurrency(text: unknown, currency: string, own: string): boolean {
  const named = typeof text === "string" ? currenciesIn(text) : [];
  return named.length === 0 ? currency === own : named.every((means) => means.includes(currency));
}

/**
 * Pure: whether the facts themselves say this value. A figure, an amount, a
 * date or a text has to stand in one of them; arithmetic is plain code's
 * (derivedFindings), never a model's. A choice or a yes/no is one of the
 * question's own answers and is what the person is asked to confirm; the
 * choice that says "I don't know" is no answer (rule 5).
 */
export function saidIn(
  spec: InputSpec,
  value: unknown,
  facts: readonly unknown[],
  currency: string,
): boolean {
  switch (spec.type) {
    case "boolean":
      return true;
    case "single_select":
    case "multi_select": {
      const codes = (Array.isArray(value) ? value : [value]) as EnumValue[];
      return codes.length > 0 && codes.every((c) => !OWN_UNKNOWN_CODES.has(c.code));
    }
    case "number":
      return value === 0 || facts.some((f) => figuresIn(f).has(String(value)));
    case "money": {
      if (!isMoney(value)) return false;
      if (value.amount_minor === 0) return true;
      const figure = String(Number(toDecimalString(value)));
      return facts.some((f) =>
        isMoney(f)
          ? f.amount_minor === value.amount_minor && f.currency === value.currency
          : figuresIn(f).has(figure) && inCurrency(f, value.currency, currency),
      );
    }
    case "date":
      return facts.some(
        (f) =>
          // A year alone comes back from the database as a number.
          (typeof f === "number" && String(f) === value) ||
          (typeof f === "string" &&
            typeof value === "string" &&
            (f.startsWith(value) || (/^\d{4}$/.test(value) && figuresIn(f).has(value)))),
      );
    case "text":
    case "long_text":
      return (
        typeof value === "string" &&
        plain(value).length > 1 &&
        facts.some((f) => typeof f === "string" && plain(f).includes(plain(value)))
      );
    // A list of records or a file is never one value to say yes to.
    case "entity_list":
    case "file":
      return false;
  }
}

/** What a finding is checked against: the question, the person's own answers, and its options. */
export interface CheckContext {
  question: LeftoverQuestion;
  told: ReadonlyMap<string, ToldFact>;
  codes: readonly string[];
  currency: string;
}

/**
 * Pure: whether a finding may be shown now. It is asked again on every read
 * and before every write, so a fact that changed, was taken back or belongs
 * to a product no longer listed takes its findings with it.
 */
export function stands(f: LeftoverFinding, ctx: CheckContext): boolean {
  if (f.kind === "matters") return f.reason !== "";
  if (f.rests_on.length === 0) return false;
  const facts: unknown[] = [];
  for (const { key, hash } of f.rests_on) {
    const fact = ctx.told.get(key);
    if (!fact || factHash(fact.value) !== hash) return false;
    facts.push(fact.value);
  }
  // The diagnosis does not run without a core question, so none is left out.
  if (f.kind === "settled") return ctx.question.priority !== "core";
  const spec = ctx.question.input as InputSpec;
  const coerced = coerceParsedValue(spec, f.wire, ctx.codes, ctx.currency);
  if (!coerced.ok) return false;
  // Plain code's own arithmetic (derivedFindings) carries its formula instead.
  return f.method !== FROM_EARLIER_METHOD || saidIn(spec, coerced.value, facts, ctx.currency);
}

/** Pure: what the person was shown, so their press answers that and nothing newer. */
export function findingToken(f: LeftoverFinding): string {
  return createHash("sha256").update(JSON.stringify(f)).digest("hex").slice(0, 24);
}

/** Pure: the answers a check was made from; the same answers never pay for a second one. */
export function answersHash(told: ReadonlyMap<string, ToldFact>): string {
  const lines = [...told.values()].map((f) => `${f.key} ${factHash(f.value)}`).sort();
  return createHash("sha256")
    .update(["v1", ...lines].join("\n"))
    .digest("hex");
}
