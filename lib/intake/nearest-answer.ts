// What the owner says about "Closest on the list" under their own words
// (data-model §3.4): that it is right, that it is another option, or that none
// of them is close. What they say is their own statement from then on. The
// answer itself, their words, is never touched here.

import { enumCode } from "../core/enum-value";
import { nearestKey, readNearestNote, wordsFor } from "../core/own-words";
import type { AppLocale } from "../i18n/locales";
import { openAnswer } from "./change";
import { takesNearest } from "./closed-lists";
import type { Offered } from "./own-answer";
import { canBeNear, sayNearest } from "./nearest";
import { IntakeError, toIntakeQuestion } from "./service";

/** "yes": the option shown is right. "none": not one of these. Or the options they choose. */
export type NearestSay = "yes" | "none" | { codes: readonly string[] };

export interface NearestCard {
  /** The owner's own words. */
  words: string;
  /** The options chosen now; none when nothing is near. */
  codes: string[];
  /** What can be chosen, in the reader's words. */
  options: Offered[];
  /** Whether more than one can be. */
  several: boolean;
}

const codesIn = (value: unknown): string[] =>
  (Array.isArray(value) ? (value as unknown[]) : [value]).flatMap((v) => enumCode(v) ?? []);

async function openNearest(profileId: string, key: string, locale: AppLocale) {
  const o = await openAnswer(profileId, key, locale);
  const field = o.row && o.list?.fields.find((f) => f.key === o.row!.field);
  const spec = field ? field.input : o.spec;
  const words = wordsFor(key, o.view.byKey);
  if (words === null || !takesNearest(spec)) {
    throw new IntakeError(`${key} has no words of their own to place`, 409, "changed_since");
  }
  const held = o.view.rows.find((r) => r.field_key === nearestKey(key));
  const ticked = codesIn(o.view.byKey.get(key)?.value);
  const options = field
    ? field.options
    : (await toIntakeQuestion(profileId, o.question, o.currency, undefined, o.words)).options;
  return {
    spec,
    words,
    /** What is on record for these very words. */
    codes: readNearestNote(held?.note)?.words === words ? codesIn(held?.value) : [],
    // One ticked beside the words is an answer already.
    options: options.filter((x) => canBeNear(x.code) && !ticked.includes(x.code)),
  };
}

/** The list to choose from, for "Change". */
export async function nearestCard(
  profileId: string,
  key: string,
  locale: AppLocale,
): Promise<NearestCard> {
  const { spec, words, codes, options } = await openNearest(profileId, key, locale);
  return {
    words,
    codes,
    options: options.map(({ code, label }) => ({ code, label })),
    several: spec.type === "multi_select",
  };
}

/** Record what the owner says it is. */
export async function answerNearest(
  profileId: string,
  key: string,
  say: NearestSay,
  /** The words the line stood under: said about others since, it is refused. */
  about: string,
  locale: AppLocale = "en",
): Promise<void> {
  const { spec, words, codes, options } = await openNearest(profileId, key, locale);
  if (about !== words || (say === "yes" && codes.length === 0)) {
    throw new IntakeError(`${key} was changed since it was shown`, 409, "changed_since");
  }
  const chosen = say === "none" ? [] : say === "yes" ? codes : [...new Set(say.codes)];
  if (say !== "none" && say !== "yes") {
    const listed = chosen.length > 0 && chosen.every((c) => options.some((x) => x.code === c));
    if (!listed || (spec.type === "single_select" && chosen.length > 1)) {
      throw new IntakeError("choose from the list", 422, "unknown_option");
    }
  }
  await sayNearest(profileId, key, spec, words, chosen);
}
