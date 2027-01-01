// Whether the words around a figure leave it as the owner's one answer. "40 to
// 60 euros" and "40 if it rains" each hold a figure, and neither is 40: those
// are asked back, for the reason the interview gives (messages/en.json,
// intake.amount). Currencies, hedges and the question's own words change
// nothing. Pure, and English like the rest of the change catalogue.

import { isIsoCurrency } from "../core/money";

export const RANGE = "That’s a range. Which one figure is closest?";
export const CONDITION = "That depends on something. What is it most of the time?";
export const OTHER_PERIOD = "That’s for another period. What is it for the one asked here?";
export const ONE_FIGURE = "I need that as one figure, written out in digits. What is it?";

const CONDITIONS =
  /\b(?:if|when|whenever|unless|until|depends|depending|sometimes|varies|except|otherwise)\b/;
const BOUNDS =
  /\b(?:between|from|to|or|at least|at most|up to|(?:more|less|fewer|no more|no less) than|over|under|above|below|max(?:imum)?|min(?:imum)?)\b|\+/;
/** "What's the most you'd want": a ceiling asked for is a ceiling given. The same for the least. */
const CEILING = /\b(?:at most|up to|no more than|max(?:imum)?)\b/g;
const FLOOR = /\b(?:at least|no less than|min(?:imum)?)\b/g;

const PERIOD =
  /(?:\b(?:per|an?|each|every)\s+|\/\s*)(hour|day|week|month|quarter|year)\b|\b(hour|dai|week|month|quarter|year)ly\b|\b(annual)(?:ly)?\b/g;

const HEDGE =
  /\b(?:about|around|roughly|approx(?:imately)?|circa|ca|nearly|almost|more or less|or so|or thereabouts|give or take)\b|~/g;
const MONEY = /[€$£]|\b(?:euros?|dollars?|pounds?|forints?|ft)\b/g;
/** Nothing here says another figure, another time or another thing. */
const HARMLESS = new Set(
  (
    "it is its it's are be make say we i me have has there a an the of in on for with my our us now currently just only exactly " +
    "please percent cent per incl inc including include excl ex excluding vat tax net gross total " +
    "people person staff employees employee workers worker members member"
  ).split(" "),
);

const stem = (w: string) => w.replace(/s$/, "");

/** Pure: what to ask back about these words; null when `token` is the one figure they give, or there is none. */
export function otherThanOne(text: string, token: string | null, question = ""): string | null {
  const plain = (s: string) => s.replace(/[’‘]/g, "'").toLowerCase();
  // Currency codes go before the case does: "VAT" is none.
  let rest = plain(text.replace(/\b[A-Z]{3}\b/g, (w) => (isIsoCurrency(w) ? " " : w)));
  const asks = plain(question);
  if (CONDITIONS.test(rest)) return CONDITION;
  if (token === null) return null;
  rest = rest.replace(token.toLowerCase(), " ").replace(HEDGE, " ").replace(MONEY, " ");
  if (/\bmost\b/.test(asks)) rest = rest.replace(CEILING, " ");
  if (/\bleast\b/.test(asks)) rest = rest.replace(FLOOR, " ");
  if (BOUNDS.test(rest) || /^\s*[-–—]\s*\d/.test(rest.trim())) return RANGE;
  if (/\d/.test(rest)) return ONE_FIGURE;

  const unit = (m: RegExpMatchArray) => (m[1] ?? m[2] ?? m[3] ?? "").replace("dai", "day");
  const periods = [...rest.matchAll(PERIOD)].map(unit).map((u) => (u === "annual" ? "year" : u));
  const wanted = ["hour", "day", "week", "month", "quarter", "year"].filter((u) =>
    new RegExp(`\\b${u}\\b`).test(asks),
  );
  if (wanted.length > 0 && periods.some((p) => !wanted.includes(p))) return OTHER_PERIOD;
  if (wanted.length > 0) rest = rest.replace(PERIOD, " ");

  const asked = new Set((asks.match(/[\p{L}']+/gu) ?? []).filter((w) => w !== "every").map(stem));
  const left = rest.match(/[\p{L}']+/gu) ?? [];
  return left.every((w) => HARMLESS.has(w) || asked.has(stem(w))) ? null : ONE_FIGURE;
}
