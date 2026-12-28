// Reading one owner sentence into the exact inputs an action needs —
// TASKS-LEX LX-6..8 (the owner, 2026-12-01: "make it do all those").
//
// Pure and deterministic (cost discipline: no model for what code can read).
// Each reader returns what it found or null; the action asks back for what
// is missing, never guesses. Nothing here touches the database.

import type { Money } from "../core/money";
import { parseMoneyMinor } from "../core/money";
import { checkIban, maskIban, normalizeIban } from "../payments/iban";

const QUOTE_OPEN = `["“„'‘«]`;
const QUOTE_CLOSE = `["”“'’»]`;

/** Every quoted stretch, in order: "…", “…”, „…“, '…', ‘…’, «…». */
export function quoted(text: string): string[] {
  const re = new RegExp(`${QUOTE_OPEN}([^"“”„'‘’«»]+)${QUOTE_CLOSE}`, "g");
  return [...text.matchAll(re)].map((m) => (m[1] ?? "").trim()).filter((s) => s !== "");
}

/** change "X" to "Y" → { find: X, replace: Y }; both must be quoted. */
export function quotedChange(text: string): { find: string; replace: string } | null {
  const re = new RegExp(
    `${QUOTE_OPEN}([^"“”„'‘’«»]+)${QUOTE_CLOSE}\\s*(?:to|with|into|for|->|→|=>)\\s*${QUOTE_OPEN}([^"“”„'‘’«»]*)${QUOTE_CLOSE}`,
    "i",
  );
  const m = re.exec(text);
  if (!m || m[1] === undefined || m[2] === undefined) return null;
  return { find: m[1], replace: m[2] };
}

/** A web address in the sentence: https://…, or a bare domain like fernhill.hu. */
export function urlIn(text: string): string | null {
  const full = /\bhttps?:\/\/[^\s"”'’<>]+/i.exec(text);
  if (full) return full[0].replace(/[.,;:!?)]+$/, "");
  const bare = /\b((?:[a-z0-9-]+\.)+(?:[a-z]{2,24}))(\/[^\s"”'’<>]*)?/i.exec(text);
  if (!bare || /@/.test(text.slice(Math.max(0, bare.index - 1), bare.index))) return null;
  return `https://${bare[0].replace(/[.,;:!?)]+$/, "")}`;
}

/** "2-star", "2 stars", "two-star", "1★" → 1..5. */
export function starsIn(text: string): number | null {
  const words: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5 };
  const m = /\b(\d|one|two|three|four|five)\s*(?:-\s*)?(?:stars?|★)/i.exec(text);
  if (!m || m[1] === undefined) return null;
  const n = /^\d$/.test(m[1]) ? Number(m[1]) : (words[m[1].toLowerCase()] ?? NaN);
  return n >= 1 && n <= 5 ? n : null;
}

/**
 * The words the owner wants said: the quoted text if there is one, else
 * what follows "saying", "with the words", or a colon. Null when the owner
 * named none: the action uses its drafted words instead.
 */
export function wordsToSay(text: string): string | null {
  const q = quoted(text);
  if (q.length > 0) return q.join(" ");
  const m =
    /\b(?:saying|that says|with the words|with|tell them|and say)\s*:?\s+(.{3,})$/i.exec(text) ??
    /:\s*(.{3,})$/.exec(text);
  const said = m?.[1]?.trim() ?? "";
  return said === "" ? null : said;
}

/** subject "X" / subject: X → X (one line, at most 200 characters, as the senders require). */
export function subjectIn(text: string): string | null {
  const q = new RegExp(
    `\\bsubject\\s*:?\\s*${QUOTE_OPEN}([^"“”„'‘’«»]{1,200})${QUOTE_CLOSE}`,
    "i",
  ).exec(text);
  if (q?.[1]) return q[1].trim();
  const plain = /\bsubject\s*:\s*([^\n.;]{1,200})/i.exec(text);
  return plain?.[1]?.trim() || null;
}

/** A subject from a body when the owner gave none: its first sentence, at most 80 characters. */
export function subjectFromBody(body: string): string {
  const first =
    body
      .replace(/\s+/g, " ")
      .trim()
      .split(/(?<=[.!?])\s/)[0] ?? "";
  const line = first.replace(/[.!?]+$/, "");
  return line.length > 80 ? `${line.slice(0, 79).trimEnd()}…` : line || "Following up";
}

/* ── money and payments ── */

const CURRENCY_WORDS: readonly [RegExp, string][] = [
  [/€|\beur(?:o|os)?\b/i, "EUR"],
  [/\bhuf\b|\bft\b|\bforints?\b/i, "HUF"],
  [/\$|\busd\b|\bdollars?\b/i, "USD"],
  [/£|\bgbp\b|\bpounds?\b/i, "GBP"],
  [/\bchf\b|\bfrancs?\b/i, "CHF"],
  [/\bpln\b|\bzł|\bzloty\b/i, "PLN"],
  [/\bczk\b|\bkč\b/i, "CZK"],
  [/\bron\b|\blei\b/i, "RON"],
];

/** "450 EUR", "€450.50", "1 200 000 Ft" → Money; null without a currency or a readable amount. */
export function moneyIn(text: string, fallbackCurrency: string | null = null): Money | null {
  // The IBAN's digits are not an amount: take it out first.
  const t = text.replace(/\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]){10,30}\b/g, " ");
  const currency = CURRENCY_WORDS.find(([re]) => re.test(t))?.[1] ?? fallbackCurrency;
  if (!currency) return null;
  const m =
    /(?:[€$£]\s?)?(\d[\d\s.,]*\d|\d)(?:\s?(?:[€$£]|eur|euros?|huf|ft|forints?|usd|dollars?|gbp|pounds?|chf|pln|czk|ron))?/i.exec(
      t,
    );
  if (!m || m[1] === undefined) return null;
  const minor = parseMoneyMinor(m[1].replace(/\s/g, ""), currency);
  return minor === null || minor <= 0 ? null : { amount_minor: minor, currency };
}

/** The first valid IBAN in the sentence, normalised; null when none passes its check digits. */
export function ibanIn(text: string): string | null {
  for (const m of text.matchAll(/\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]){10,30}\b/g)) {
    // The match can run on into a following capitalised word ("… 0000 INV"):
    // the longest prefix that passes its check digits is the IBAN.
    const run = normalizeIban(m[0]);
    for (let n = run.length; n >= 15; n -= 1) {
      if (checkIban(run.slice(0, n)).ok) return run.slice(0, n);
    }
  }
  return null;
}

/** Every IBAN in a stored message masked (rule 26 amended: payments are the owner's alone to see). */
export function maskIbansIn(text: string): string {
  return text.replace(/\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]){10,30}\b/g, (raw) => {
    const iban = ibanIn(raw);
    return iban === null ? raw : maskIban(iban);
  });
}

/** "to Kovács Kft" → "Kovács Kft" (up to a comma, the IBAN, "for", "ref" or the end). */
export function payeeIn(text: string): string | null {
  const m =
    /\bto\s+(?!my\b|our\b|the bank\b)([^,;\n]+?)(?=\s*(?:,|;|\biban\b|\bfor\b|\bref(?:erence)?\b|\bon\b\s+\d|[A-Z]{2}\d{2}|$))/i.exec(
      text,
    );
  const name = m?.[1]?.trim() ?? "";
  return name === "" || /^\d/.test(name) ? null : name.slice(0, 140);
}

/** "for invoice 1234" / "reference INV-7" / "ref: X" → the reference the bank carries. */
export function referenceIn(text: string): string | null {
  const m =
    /\bref(?:erence)?\s*:?\s*([^,;\n]{1,140})/i.exec(text) ??
    /\bfor\s+((?:invoice|bill|order|po|inv)\b[^,;\n]{0,120})/i.exec(text);
  const ref = m?.[1]?.trim().replace(/[.]+$/, "") ?? "";
  return ref === "" ? null : ref;
}

/* ── picking one of several ── */

const STOP = new Set([
  "the",
  "a",
  "an",
  "my",
  "our",
  "to",
  "of",
  "on",
  "for",
  "from",
  "and",
  "with",
  "please",
  "can",
  "you",
  "it",
  "that",
  "this",
  "post",
  "review",
  "order",
  "reply",
  "publish",
]);

export function wordsOf(text: string): string[] {
  return (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter(
    (w) => w.length > 1 && !STOP.has(w),
  );
}

/**
 * The one candidate whose words the sentence shares most; null when none
 * shares any, "tie" when two share the most. A sentence picks, never Lex.
 */
export function pickByWords<T>(
  text: string,
  candidates: readonly T[],
  wordsFor: (c: T) => string,
): T | "tie" | null {
  const asked = new Set(wordsOf(text));
  const scored = candidates.map((c) => ({
    c,
    score: wordsOf(wordsFor(c)).filter((w) => asked.has(w)).length,
  }));
  const best = Math.max(0, ...scored.map((s) => s.score));
  if (best === 0) return null;
  const top = scored.filter((s) => s.score === best);
  return top.length === 1 ? top[0]!.c : "tie";
}

/* ── how many of what ("order 40 more mugs") ── */

/** What follows a number and isn't a thing to order: a time, a day, a price. */
const NOT_ITEMS =
  /^(?:days?|weeks?|months?|years?|hours?|minutes?|am|pm|o'?clock|euros?|dollars?|pounds?|forints?|huf|eur|usd|gbp|per\s?cent|times?|jan\w*|feb\w*|march|april|may|june|july|aug\w*|sep\w*|oct\w*|nov\w*|dec\w*)\b/i;
const AMOUNT = String.raw`(\d{1,3}(?:[ .,]\d{3})+|\d{1,6})(?![\d.,]*\d)`;
const AMOUNTS = new RegExp(
  String.raw`(?:\b(?:order|buy|reorder|re-order|restock|get|and)|,)\s+(?:me\s+|us\s+|another\s+)?${AMOUNT}\s*` +
    String.raw`((?:(?:x|more|extra|units?|pieces?|of|the)\b\s*)*)((?!(?:from|for|by|before|to|and|at|please)\b)[\p{L}][\p{L}\p{N}\s'’-]*?)?` +
    String.raw`(?=\s*(?:\b(?:from|for|by|before|to|and|at|please)\b|[.,;!?]|$))`,
  "giu",
);

/**
 * Pure: each amount the sentence orders, with the words that name the item.
 * "" when it names none ("40 more"); a bare number is an order's own number
 * ("send order 12"), never an amount.
 */
export function amountsIn(text: string): { quantity: number; item: string }[] {
  return [...text.matchAll(AMOUNTS)].flatMap((m) => {
    const item = (m[3] ?? "").trim();
    if (NOT_ITEMS.test(item) || (item === "" && (m[2] ?? "").trim() === "")) return [];
    return [{ quantity: Number((m[1] ?? "").replace(/[ .,]/g, "")), item }];
  });
}

/** Pure: the words of a text with a plural's s taken off, so "mugs" finds "Coffee mug". */
export const itemWords = (text: string): string =>
  wordsOf(text)
    .map((w) => w.replace(/(?<=\p{L}{3})s$/u, ""))
    .join(" ");

/**
 * Pure: the order lines the sentence gives an amount for. null when it gives
 * none, so the suggested amounts stand; "unknown" when an amount belongs to
 * no one line, so the action asks back and never orders something else.
 */
export function amountsFor(
  text: string,
  lines: readonly { key: string; name: string }[],
): Record<string, number> | "unknown" | null {
  const asked = amountsIn(text);
  if (asked.length === 0) return null;
  const out: Record<string, number> = {};
  for (const { quantity, item } of asked) {
    const words = itemWords(item);
    const line =
      words === "" && lines.length === 1
        ? lines[0]!
        : pickByWords(words, lines, (l) => itemWords(l.name));
    if (line === null || line === "tie" || quantity < 1) return "unknown";
    out[line.key] = quantity;
  }
  return out;
}

/* ── which ads to pause or cut ("pause the losing ad") ── */

const LESS_ADS =
  /\b(?:pause|turn off|switch off|stop|cut|lower|reduce)\b[^.?!]{0,40}\b(?:ads?|adverts?|ad campaigns?|ad spend|ad budgets?)\b/i;
/** "The losing ad", one of them: with several, it is asked which. */
const ONE_AD = /\b(?:ad|advert|campaign)\b(?!\s+(?:spend|budgets?|campaigns)\b)/i;

export const wantsLessAds = (text: string): boolean => LESS_ADS.test(text);

/** The words of the wish itself: what is left may be a campaign's name. */
const LESS_WORDS =
  /\b(?:pause|turn|switch|off|stop|cut|lower|reduce|ads?|adverts?|campaigns?|spend|budgets?|losing|bad|worst|weak|failing|money|all|now)\b/gi;

/**
 * Pure: when the owner asks for less advertising, only the drafted cuts and
 * pauses that wish covers: the campaign it names, else all of them when it
 * names none. "which": it means one and that one can't be told, so it is
 * asked. null: the sentence is no such wish, and every change stands.
 */
export function lessAds<T>(
  text: string,
  cuts: readonly T[],
  nameOf: (c: T) => string,
): readonly T[] | "which" | null {
  if (!wantsLessAds(text)) return null;
  const rest = text.replace(LESS_WORDS, " ");
  if (wordsOf(rest).length === 0) return cuts.length > 1 && ONE_AD.test(text) ? "which" : cuts;
  const named = pickByWords(rest, cuts, nameOf);
  return named === null || named === "tie" ? (cuts.length === 0 ? cuts : "which") : [named];
}

/** "order 12", "PO-0012", "#12" → "12" (the order's number as written, digits only). */
export function orderNumberIn(text: string): string | null {
  const m =
    /\b(?:po|order|purchase order)\s*(?:no\.?|number|#)?\s*-?\s*#?(\d{1,8})\b|#(\d{1,8})\b/i.exec(
      text,
    );
  return m?.[1] ?? m?.[2] ?? null;
}
