// One thing put on, or taken off, an answer that holds several ("we also sell
// gift boxes, add that", TASKS-TEDI 183). The rest of the answer stays as it
// is: a list is never written anew from one sentence.
//
//   · Which list is meant is read from the bank's own names for the questions
//     with several answers (rule 4), never from a list kept here. Words that fit
//     none, or only roughly, are for the model to place.
//   · A thing is an option by its name, else the owner's own words. Each thing
//     said stays an item of its own, so it can be taken off by itself.
//   · What own words are nearest to belongs to all of them together: what was
//     near stays near, and what the new words are near to comes beside it.
//
// Pure, but for the bank it carries: nothing is read or written here.

import bank from "../../specs/question-bank-v1.json";
import fieldNames from "../../specs/field-names-en.json";
import type { EnumValue } from "../core/enum-value";
import { OTHER_CODE, enumCode, ownWordsIn, tidyWords } from "../core/enum-value";
import { NOTHING_CODES, OWN_UNKNOWN_CODES } from "../intake/basis";
import { ownAnswer } from "../intake/own-answer";
import { plainWords } from "../intake/said-words";
import { MAX_NEAREST } from "../parser/read-option";
import type { NearestRead } from "../parser/read-typed";

export type ListOp = "add" | "remove";

/** A question with several answers, and the words it can be called by. */
export interface ListCalled {
  key: string;
  /** What it is called to the owner: "how customers pay". */
  name: string;
  prompt: string;
}

const NAMES = (fieldNames as { names: Record<string, string> }).names;

/** Pure: a question with several answers, as it is called to the owner. */
export const listCalled = (key: string, prompt: string): ListCalled => ({
  key,
  name: NAMES[key] ?? key.split(".").pop()!.replace(/_/g, " "),
  prompt,
});

const LISTS: readonly ListCalled[] = (
  bank.questions as readonly {
    writes_to: string;
    input: { type: string; vocabulary_id?: string };
    prompt: { en: string };
  }[]
)
  .filter((q) => q.input.type === "multi_select")
  .map((q) => listCalled(q.writes_to, q.prompt.en));

/** Words that name no list by themselves, a customer among them: they are in most questions. */
const SAY_NOTHING = new Set(
  (
    "a an the my our your we i us it its is are do does you they them this that these those of on in to for " +
    "with by at and or list lists thing things what which how when where who have has business company use used " +
    "using want customer kept get"
  ).split(" "),
);
/** "Paying", "payments" and "pay" are one word here. */
const stem = (w: string): string =>
  w
    .replace(/(?:ments?|ings?|ers?)$/, "")
    .replace(/s$/, "")
    .replace(/(.)\1$/, "$1");
const wordsOf = (text: string): Set<string> =>
  new Set(
    (text.toLowerCase().match(/\p{L}+/gu) ?? [])
      .map((w) => (SAY_NOTHING.has(w) ? w : w.replace(/s$/, "")))
      .filter((w) => !SAY_NOTHING.has(w))
      .map(stem)
      .filter((w) => w.length > 1),
  );

/** The least of a list's own name that has to be said before it is meant at all. */
const ENOUGH = 0.25;

/**
 * Pure: the lists these words can mean, the best alone when one is. `sure`: they
 * say its whole name, or two words of it, so no model has to place them.
 */
export function listsMeant<L extends ListCalled = ListCalled>(
  subject: string,
  lists: readonly L[] = LISTS as readonly L[],
): { lists: L[]; sure: boolean } {
  const said = wordsOf(subject);
  if (said.size === 0) return { lists: [], sure: false };
  const scored = lists
    .map((list) => {
      const last = list.key.split(".").slice(-2).join(" ").replace(/_/g, " ");
      const named = wordsOf(list.name);
      const all = new Set([...named, ...wordsOf(last), ...wordsOf(list.prompt)]);
      const hits = [...said].filter((w) => named.has(w) || wordsOf(last).has(w)).length;
      const whole = [...said].every((w) => all.has(w));
      const more = new Set([...said, ...named]).size;
      return { list, hits, of: whole && hits > 0 ? hits / more : 0 };
    })
    .filter((s) => s.of >= ENOUGH)
    .sort((a, b) => b.of - a.of);
  const top = scored.filter((s) => s.of === scored[0]!.of);
  const best = [...new Map(top.map((s) => [s.list.key, s])).values()];
  return {
    lists: best.map((s) => s.list),
    sure: best.length === 1 && (best[0]!.of === 1 || best[0]!.hits > 1),
  };
}

const TAIL = "(?:[,;.]|\\s+(?:so|and|please))*\\s*(?:please\\s+)?(?:can you\\s+|could you\\s+)?";
const ADD_THAT = new RegExp(
  `^(?:we|i)\\s+(?:now\\s+|also\\s+|now also\\s+)sell\\s+(.+?)${TAIL}(?:add|put)\\s+(?:that|it|them|those|this)(?:\\s+(?:too|as well|please|in|on|to (.+)))?$`,
  "i",
);
const TAKE_THAT = new RegExp(
  `^(?:we|i)\\s+(?:no longer sell|don['’]?t sell|do not sell|stopped selling)\\s+(.+?)(?:\\s+any\\s?more)?${TAIL}(?:remove|take|delete|drop)\\s+(?:that|it|them|those|this)(?:\\s+(?:off|out|please|from (.+)))*$`,
  "i",
);
const ADD_TO = /^add\s+(.+?)\s+(?:to|on|onto)\s+(?:my|our|the)?\s*(.+)$/i;
const ADD_WHAT = /^add\s+(.+?)\s+(?:to|on)\s+(what\s+.+|how\s+.+)$/i;
const TAKE_FROM =
  /^(?:remove|delete|drop|take)\s+(.+?)\s+(?:from|off|out of|off of)\s+(?:my|our|the)?\s*(.+)$/i;

/** VAT, a discount, "10%": put on a price, or taken off it, and never a thing on any list. */
const A_CHARGE =
  /[%€$£]|^\d+(?:[.,]\d+)?$|\b(?:vat|tax(?:es)?|discounts?|surcharges?|fees?|charges?|mark-?ups?|margins?|percent|prices?|costs?|postage|shipping)$/i;
/** Money words no place to market or be reached at is called by. */
const ON_A_PRICE =
  /\b(?:vat|tax(?:es)?|discounts?|surcharges?|fees?|charges?|mark-?ups?|margins?|percent|sales?|prices?|costs?|postage|delivery|shipping|tips?|euros?|dollars?|pounds?|forints?)\b/i;
/** The lists of channels and platforms. What is sold, and how customers pay, can be photos or cash on delivery. */
const PLACES = new Set([
  "presence.platforms",
  "marketing.ad_platforms",
  "marketing.platforms",
  "operations.support_channels",
]);

/**
 * A post, a story or an offer "added to our marketing platforms" is something
 * to make, not a place to put on the list: for the actions or the model. Only
 * where it is what the words end on: "photo prints" are a thing that is sold.
 */
const TO_MAKE =
  /^(?:.*\s)?(?:posts?|stor(?:y|ies)|photos?|pictures?|videos?|reels?|clips?|captions?|offers?|promotions?|campaigns?|repl(?:y|ies))(?:\s+(?:about|for|of|on|with|from|showing|saying|to|that)\s.*)?$/i;

const SELLS = "identity.sells";
/** Whether words name the list of what is sold, and no newsletter or website. */
const isWhatWeSell = (words: string): boolean => {
  const { lists, sure } = listsMeant(words);
  return sure && lists[0]?.key === SELLS;
};

/**
 * Pure: "add gift boxes to what we sell", read without a model; null when it
 * isn't plainly that about one list.
 */
export function parseListPhrase(
  text: string,
): { list: ListOp; subject: string; value: string } | null {
  const t = text
    .trim()
    .replace(/[.!]+$/, "")
    .replace(/\s+(?:please|too|as well)$/i, "");
  const sells = (list: ListOp, m: RegExpExecArray | null) =>
    m?.[1] && (m[2] === undefined || isWhatWeSell(m[2]))
      ? { list, subject: "what we sell", value: m[1].trim() }
      : null;
  const said = sells("add", ADD_THAT.exec(t)) ?? sells("remove", TAKE_THAT.exec(t));
  if (said) return said;
  for (const [list, re] of [
    ["add", ADD_WHAT],
    ["add", ADD_TO],
    ["remove", TAKE_FROM],
  ] as const) {
    const m = re.exec(t);
    const meant = m?.[1] && m[2] ? listsMeant(m[2]) : null;
    if (m && meant?.sure) {
      const value = m[1]!.trim();
      const place = PLACES.has(meant.lists[0]!.key);
      if (A_CHARGE.test(value) || (place && (ON_A_PRICE.test(value) || TO_MAKE.test(value))))
        return null;
      return { list, subject: m[2]!.trim(), value };
    }
  }
  return null;
}

/** Pure: the single things in "gift boxes, cards and wrapping". */
const partsOf = (words: string): string[] =>
  words
    .split(/\s*(?:[,;，；、\n]|\band\b|&)\s*/i)
    .map((p) => tidyWords(p.replace(/^(?:a|an|the|some|also)\s+/i, "")))
    .filter((p) => p !== "");

const same = (a: string, b: string): boolean => {
  const one = (s: string) => plainWords(s).replace(/s$/, "");
  return one(a) === one(b);
};

/** What is said, as options by name and the words no option says. */
export function thingsSaid(
  value: string,
  named: (words: string) => string | null,
): { codes: string[]; words: string | null } {
  const whole = tidyWords(value);
  const parts = partsOf(whole).map((p) => ({ p, code: named(p) }));
  const codes = [...new Set(parts.flatMap((x) => x.code ?? []))];
  // "Bed and breakfast" is one thing: words are only parted around an option's name.
  if (codes.length === 0) {
    const one = named(whole);
    return one === null ? { codes, words: whole } : { codes: [one], words: null };
  }
  const rest = parts.filter((x) => x.code === null).map((x) => x.p);
  return { codes, words: rest.length > 0 ? rest.join(", ") : null };
}

const items = (value: unknown): EnumValue[] =>
  (Array.isArray(value) ? (value as EnumValue[]) : []).filter((v) => enumCode(v) !== null);

/** Pure: an answer with these things on it too; null when all of them are there already. */
export function withThings(
  value: unknown,
  codes: readonly string[],
  words: string | null,
): EnumValue[] | null {
  const now = items(value);
  const has = (code: string) => now.some((v) => ownWordsIn(v) === null && v.code === code);
  const fresh = codes.filter((c) => !has(c));
  const own =
    words !== null && !now.some((v) => same(ownWordsIn(v) ?? "", words)) ? ownAnswer(words) : null;
  if (fresh.length === 0 && own === null) return null;
  // "None" and "not sure" are no longer true once something is on it.
  const says = (c: string) => !NOTHING_CODES.has(c) && !OWN_UNKNOWN_CODES.has(c);
  if (fresh.some((c) => !says(c))) return fresh.filter((c) => !says(c)).map((code) => ({ code }));
  const kept = now.filter(
    (v) => ownWordsIn(v) !== null || (says(v.code) && !(v.code === OTHER_CODE && own !== null)),
  );
  return [...kept, ...fresh.map((code) => ({ code })), ...(own ? [own] : [])];
}

/** Pure: an answer without these things; null when one of them isn't on it. */
export function withoutThings(
  value: unknown,
  said: string,
  named: (words: string) => string | null,
): EnumValue[] | null {
  const parts = partsOf(tidyWords(said));
  if (parts.length > 1) {
    let left: EnumValue[] | null = items(value);
    for (const p of parts) left = left && withoutThing(left, p, named);
    if (left) return left;
    // An option's own name can hold an "and"; two options by name are never taken for one.
    if (parts.some((p) => named(p) !== null)) return null;
  }
  return withoutThing(value, said, named);
}

/** An option by its name, or words as they were typed. */
function withoutThing(
  value: unknown,
  said: string,
  named: (words: string) => string | null,
): EnumValue[] | null {
  const now = items(value);
  const words = tidyWords(said);
  const own = (v: EnumValue): EnumValue[] => {
    const held = ownWordsIn(v);
    if (held === null) return [v];
    if (same(held, words)) return [];
    // One of several things typed in one go: the others stay as they were written.
    const parts = held.split(/\s*[,;，；、\n]\s*/).filter((p) => p !== "");
    const left = parts.filter((p) => !same(p, words));
    return left.length === parts.length
      ? [v]
      : left.length === 0
        ? []
        : [ownAnswer(left.join(", "))];
  };
  const typed = now.flatMap(own);
  if (JSON.stringify(typed) !== JSON.stringify(now)) return typed;
  const code = named(words);
  const left = now.filter((v) => ownWordsIn(v) !== null || v.code !== code);
  return left.length < now.length ? left : null;
}

/** Pure: what was near and what the new words are near to, as one reading of all the words. */
export function nearestTogether(
  before: NearestRead | null,
  after: NearestRead | null,
): NearestRead | null {
  if (!before || !after) return after ?? before;
  return {
    codes: [...new Set([...before.codes, ...after.codes])].slice(0, MAX_NEAREST),
    near: before.near === after.near ? after.near : "loosely",
  };
}
