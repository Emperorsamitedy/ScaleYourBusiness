// A typed answer the box couldn't read, taken to the interview's own reader
// (POST /api/intake/understand, TASKS-TEDI 45), and put back into the box
// in plain figures for the person to check. Nothing here records anything:
// the reading is sent only when they press on.

import { currencyMark } from "./record";
import { num } from "../sheet/num";
import { decimalsOf, typedDecimal } from "@/lib/intake/amount-input";
import { saysNotApplicable, saysUnknown } from "@/lib/intake/said-words";
import { localToday } from "@/lib/intake/typed-date";
import type { AppLocale } from "@/lib/i18n/locales";
import { intlTag } from "@/lib/i18n/locales";
import { partialDate } from "@/lib/i18n/format";
import type { Offered } from "@/lib/intake/own-answer";
import { nearestIn } from "@/lib/intake/own-answer";
import { ownWordsIn } from "@/lib/core/enum-value";
import type { TypedReading } from "@/lib/parser/read-typed";

/** What goes back into the box, and the words that say what was read. */
export interface Filled {
  /** What the person typed. */
  said: string;
  /** The box's new text: the reading, as the box itself reads it back. */
  text: string;
  /** The reading in words: "€2,500", "March 2021". */
  value: string;
  /** The currency they named, when it was one. */
  currency: string | null;
  estimate: boolean;
}

/** Pure: a reading as the box's own text, or null when there is none to show. */
export function filledFrom(
  reading: TypedReading,
  said: string,
  /** The currency picked beside the box, for an amount that names none. */
  box: { currency: string; locale: AppLocale },
): Filled | null {
  const { locale } = box;
  if (reading.kind === "date") {
    const value = partialDate(reading.date, locale);
    return { said, text: value, value, currency: null, estimate: reading.estimate };
  }
  if (reading.kind !== "amount" && reading.kind !== "number") return null;
  const text = typedDecimal(reading.decimal, locale);
  const figure = num(Number(reading.decimal), decimalsOf(reading.decimal), locale);
  if (reading.kind === "number") {
    return { said, text, value: figure, currency: null, estimate: reading.estimate };
  }
  const { mark, before } = currencyMark(reading.currency ?? box.currency, locale);
  return {
    said,
    text,
    value: before ? `${mark}${figure}` : `${figure} ${mark}`,
    currency: reading.currency,
    estimate: reading.estimate,
  };
}

/** "Suggest one" (TASKS-TEDI 75): a sentence for the box, or null when there is none. */
export async function suggestAnswer(questionId: string): Promise<string | null> {
  try {
    const res = await fetch("/api/intake/suggest", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ question_id: questionId }),
    });
    const said = res.ok ? ((await res.json()) as { sentence?: unknown }).sentence : null;
    return typeof said === "string" && said !== "" ? said : null;
  } catch {
    return null;
  }
}

/** What was read from the words typed under a list of choices (TASKS-TEDI 100). */
export interface OwnRead {
  /** The words it was read from, as they were sent. */
  words: string;
  /** The options meant that aren't ticked yet: the offer. */
  codes: string[];
  /** Their labels, as a list. */
  value: string;
  /** False when the words say more than these options do. */
  whole: boolean;
  /** Where the answer has to be an option and none says it: the nearest, to pick one from. */
  closest?: readonly Offered[];
}

/** Pure: a reading as options that are on the list, or null when it names none. */
export function ownReadFrom(
  reading: TypedReading,
  words: string,
  options: readonly Offered[],
  ticked: readonly string[],
  locale: AppLocale,
  /** What to offer when they were read as "not sure" (lib/intake/own-answer unsureOffer). */
  unsure: Offered | null = null,
  /** The list takes its own options alone: what is only near is named too. */
  closed = false,
): OwnRead | null {
  if (reading.kind === "unknown" && unsure) {
    return { words, codes: [unsure.code], value: unsure.label, whole: true };
  }
  if (reading.kind === "not_clear" && closed) {
    const near = (reading.nearest?.codes ?? []).flatMap(
      (code) => options.find((o) => o.code === code) ?? [],
    );
    return near.length === 0 ? null : { words, codes: [], value: "", whole: false, closest: near };
  }
  if (reading.kind !== "options") return null;
  const read = options.filter((o) => reading.codes.includes(o.code));
  if (read.length === 0) return null;
  const open = read.filter((o) => !ticked.includes(o.code));
  return {
    words,
    codes: open.map((o) => o.code),
    value: new Intl.ListFormat(intlTag(locale), { type: "conjunction" }).format(
      open.map((o) => o.label),
    ),
    whole: reading.whole,
  };
}

/** Pure: the reading to offer: none once each of its options is ticked. */
export const offerOf = (read: OwnRead | null, ticked: readonly string[]): OwnRead | null =>
  read && (read.closest || read.codes.some((c) => !ticked.includes(c))) ? read : null;

/** Pure: how a reading of words under a choice came out, for lib/intake/own-answer afterReading. */
export const ownOutcome = (
  reading: TypedReading,
  found: OwnRead | null,
): "options" | "closest" | "ticked" | "nothing" | "unread" =>
  found?.closest
    ? "closest"
    : found
      ? found.codes.length > 0
        ? "options"
        : "ticked"
      : reading.kind === "unread"
        ? "unread"
        : "nothing";

/** Pure: words that couldn't be read, waiting for the press that keeps them. */
export const unreadWords = (words: string): OwnRead => ({
  ...{ words, codes: [], value: "", whole: false },
});

/** Pure: a figure or a date on file as its box's own text, to change it (TASKS-TEDI 73). */
export function filledNow(
  type: string,
  wire: unknown,
  estimate: boolean,
  box: { currency: string; locale: AppLocale },
): Filled | null {
  if (type === "date") return filledFrom({ kind: "date", date: String(wire), estimate }, "", box);
  if (type === "number") {
    return filledFrom({ kind: "number", decimal: String(wire), estimate }, "", box);
  }
  if (type !== "money") return null;
  const m = wire as { amount_major: string; currency: string };
  return filledFrom(
    { kind: "amount", decimal: m.amount_major, currency: m.currency, estimate },
    "",
    box,
  );
}

/** Pure: what to say of a figure that couldn't be read: what is wrong with it, or that nobody read it. */
export function unclearKey(
  reading: TypedReading,
): `amount.${"range" | "other_period" | "condition" | "unread" | "unreadable"}` {
  if (reading.kind === "unread") return "amount.unread";
  return `amount.${(reading.kind === "not_clear" && reading.why) || "unreadable"}`;
}

/**
 * Pure: what is said where the answer has to be one of the options, with the
 * reason that is true: what is asked next depends on it, or else, for what kind
 * of thing a row is, the figures do.
 */
export function listedKey(
  says: "closest" | "notListed",
  decidesNext: boolean,
): `own.${"closest" | "notListed" | "closestFigures" | "notListedFigures"}` {
  return decidesNext ? `own.${says}` : `own.${says}Figures`;
}

const KINDS: ReadonlySet<string> = new Set([
  ...["amount", "number", "date", "options", "names", "unknown", "not_clear", "unread"],
]);
/** Replies already read on this page: pressing Next twice asks once. */
const read = new Map<string, TypedReading>();
const readingKey = (questionId: string, field: string | null, text: string): string =>
  JSON.stringify([questionId, field, text]);

/**
 * An answer about to be sent, with what its own words were read as nearest to
 * beside them (data-model §3.4). Words nobody read here go as they are.
 */
export function withNearest(questionId: string, field: string | null, wire: unknown): unknown {
  if (Array.isArray(wire)) {
    return (wire as unknown[]).map((w) => withNearest(questionId, field, w));
  }
  const words = ownWordsIn(wire);
  const reading = words === null ? undefined : read.get(readingKey(questionId, field, words));
  const nearest = reading ? nearestIn(reading) : null;
  return nearest ? { ...(wire as object), nearest } : wire;
}

/** Read what was typed for a question, or for one field of its rows. A failure is "unread", and is asked again. */
export async function understand(
  questionId: string,
  field: string | null,
  text: string,
  /** Typed under a list of choices: "n/a" can be one of them there, and is no figure to guard against. */
  choice = false,
): Promise<TypedReading> {
  if (saysUnknown(text)) return { kind: "unknown" };
  if (!choice && saysNotApplicable(text)) return { kind: "not_clear" };
  const key = readingKey(questionId, field, text);
  const known = read.get(key);
  if (known) return known;
  try {
    const res = await fetch("/api/intake/understand", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        question_id: questionId,
        ...(field === null ? {} : { field }),
        text,
        today: localToday(),
      }),
    });
    if (!res.ok) return { kind: "unread" };
    const reading = (await res.json()) as TypedReading;
    if (!KINDS.has(reading.kind)) return { kind: "unread" };
    if (reading.kind !== "unread") read.set(key, reading);
    return reading;
  } catch {
    return { kind: "unread" };
  }
}
