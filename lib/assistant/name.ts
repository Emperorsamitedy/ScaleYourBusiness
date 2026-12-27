// The owner's own name for Lex (TASKS-TEDI 97). One name for the whole
// business, null when it is still Lex.
//
// The catalogues write "Lex" out as a name, in seven languages. A business
// with its own name gets the same catalogue with that word replaced, and
// the few places where a name changes the word beside it put right:
// French "de" and "que" before a vowel, Spanish "y" and "o", Hungarian "a"
// and "az". No catalogue bends the name itself or says "he" of it: no
// Hungarian ending, no Russian case or past tense, no German genitive
// (name.test.ts holds them to that), so any name fits.
//
// Only what ScaleX says to the business's own people changes: the public
// pages speak of Lex, and nothing the business's customers read names it.
//
// Pure and safe in the browser.

import { ASSISTANT } from "../core/assistant";
import type { AppLocale } from "../i18n/locales";

export const NAME_MAX = 20;

/** The public pages: about ScaleX's own assistant, whoever is reading. */
const PUBLIC = new Set(["landing", "landingV2", "pricing", "auth", "legal", "entry", "ideas"]);

/**
 * Letters in any script, with single spaces or hyphens between them. Nothing
 * else: the name is written into sentences, emails and the assistant's own
 * instructions, so it can hold no figure, mark-up or punctuation.
 */
const NAME_RE = /^\p{L}[\p{L}\p{M}]*(?:[ -]\p{L}[\p{L}\p{M}]*){0,2}$/u;

/** Names that would pass the assistant off as the product, and Lex with more beside it. */
const RESERVED = /(?<!\p{L})(?:scale[ -]?x|syb|lex)(?!\p{L})/iu;

/** Letters that draw nothing: a name of them would be an empty space. */
const BLANK = /[\u034f\u115f\u1160\u3164\uffa0]/u;

export type ParsedName =
  { ok: true; name: string | null } | { ok: false; why: "long" | "letters" | "reserved" };

/** Pure: what was typed, as it is stored. Empty, or "Lex", is back to Lex. */
export function parseAssistantName(raw: unknown): ParsedName {
  if (typeof raw !== "string") return { ok: false, why: "letters" };
  const name = raw.normalize("NFC").trim().replace(/\s+/gu, " ");
  if (name === "" || name.toLowerCase() === ASSISTANT.toLowerCase())
    return { ok: true, name: null };
  if ([...name].length > NAME_MAX) return { ok: false, why: "long" };
  if (!NAME_RE.test(name) || BLANK.test(name)) return { ok: false, why: "letters" };
  if (RESERVED.test(name.normalize("NFKC"))) return { ok: false, why: "reserved" };
  return { ok: true, name };
}

const bare = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const VOWEL = /^[aeiou]/u;
const HAN = /^\p{Script=Han}+$/u;
const START = "(?<![\\p{L}\\p{N}])";
const WHOLE = `${ASSISTANT}(?![\\p{L}\\p{N}])`;
const LEX = new RegExp(`${START}${WHOLE}`, "gu");

/** Pure: one of ScaleX's own sentences with the business's own name in Lex's place. */
export function named(text: string, name: string, locale: AppLocale): string {
  if (name === ASSISTANT || !text.includes(ASSISTANT)) return text;
  const start = bare(name);
  let out = text;
  // The word before the name, and the opening quote mark that may stand between them.
  const swap = (before: string, after: (word: string) => string) => {
    const re = new RegExp(`${START}(${before}) (?=[„“«"]?${WHOLE})`, "gu");
    out = out.replace(re, (_, word: string) => after(word));
  };
  if (locale === "fr-FR" && VOWEL.test(start)) {
    swap("[Dd]e|[Qq]ue|[Jj]usque|[Ll]orsque|[Pp]uisque", (w) => `${w.slice(0, -1)}’`);
  } else if (locale === "es-ES") {
    if (/^h?i(?![aeou])/u.test(start)) swap("y", () => "e ");
    if (/^h?o/u.test(start)) swap("o", () => "u ");
  } else if (locale === "hu-HU" && VOWEL.test(start)) {
    swap("[Aa]", (w) => `${w}z `);
  } else if (locale === "zh-Hans" && HAN.test(name)) {
    // Chinese sets a space around a Latin name, and none around its own.
    const spaced = `(?:(?<=\\p{Script=Han}) )?${START}${WHOLE}(?: (?=\\p{Script=Han}))?`;
    return out.replace(new RegExp(spaced, "gu"), () => name);
  }
  return out.replace(LEX, () => name);
}

/**
 * Pure: an answer Lex wrote, with the screens named after Lex shown under
 * the business's own name. Only those screen names change: a customer who
 * is called Lex keeps their name.
 */
export function namedScreens(
  text: string,
  screens: readonly string[],
  name: string,
  locale: AppLocale,
): string {
  if (name === ASSISTANT) return text;
  return screens.reduce(
    (out, screen) =>
      screen === "" ? out : out.replaceAll(screen, () => named(screen, name, locale)),
    text,
  );
}

type Tree = { [key: string]: string | Tree };

function rename(tree: Tree, name: string, locale: AppLocale, skip?: ReadonlySet<string>): Tree {
  let copy: Tree | null = null;
  for (const [k, v] of Object.entries(tree)) {
    if (skip?.has(k)) continue;
    const next = typeof v === "string" ? named(v, name, locale) : rename(v, name, locale);
    if (next !== v) (copy ??= { ...tree })[k] = next;
  }
  return copy ?? tree;
}

const made = new Map<string, unknown>();
const KEEP = 40;

/**
 * A whole catalogue with the business's own name in it. The branches that
 * never name Lex are the catalogue's own, so a copy is small, and the latest
 * few are kept. With no name of its own it is the catalogue itself.
 */
export function namedCatalogue<T>(catalogue: T, name: string, locale: AppLocale): T {
  if (name === ASSISTANT) return catalogue;
  const id = `${locale}|${name}`;
  const hit = made.get(id);
  if (hit) return hit as T;
  const out = rename(catalogue as unknown as Tree, name, locale, PUBLIC);
  if (made.size >= KEEP) made.delete(made.keys().next().value as string);
  made.set(id, out);
  return out as unknown as T;
}
