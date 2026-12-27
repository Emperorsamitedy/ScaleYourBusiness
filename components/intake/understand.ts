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
import { partialDate } from "@/lib/i18n/format";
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

const KINDS: ReadonlySet<string> = new Set(["amount", "number", "date", "unknown", "not_clear"]);
/** Replies already read on this page: pressing Next twice asks once. */
const read = new Map<string, TypedReading>();

/** Read what was typed for a question, or for one field of its rows. A failure is "not clear". */
export async function understand(
  questionId: string,
  field: string | null,
  text: string,
): Promise<TypedReading> {
  if (saysUnknown(text)) return { kind: "unknown" };
  if (saysNotApplicable(text)) return { kind: "not_clear" };
  const key = JSON.stringify([questionId, field, text]);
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
    if (!res.ok) return { kind: "not_clear" };
    const reading = (await res.json()) as TypedReading;
    if (!KINDS.has(reading.kind)) return { kind: "not_clear" };
    read.set(key, reading);
    return reading;
  } catch {
    return { kind: "not_clear" };
  }
}
