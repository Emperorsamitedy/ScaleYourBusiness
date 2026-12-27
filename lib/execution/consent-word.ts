// The one word a person types to give write access (TASKS-TEDI 96: "just
// change it to allow"). Safe in the browser: the form and the server read
// the same table, so the word shown is always a word accepted.
//
// The word says "yes, on purpose"; it names no platform. What was allowed is
// held by the consent record itself: the platform, its scopes and the
// registry's consent lines (rule 13). The record always keeps the English
// word, whichever language it was typed in.

import type { AppLocale } from "../i18n/locales";

export const CONSENT_WORD = "allow";

const WORDS: Readonly<Record<AppLocale, string>> = {
  en: CONSENT_WORD,
  "es-ES": "permitir",
  "de-DE": "erlauben",
  "fr-FR": "autoriser",
  "hu-HU": "engedélyezem",
  "ru-RU": "разрешаю",
  "zh-Hans": "允许",
};

const ACCEPTED: ReadonlySet<string> = new Set(Object.values(WORDS));

/** The word to show, in the reader's language. */
export function consentWord(locale: AppLocale): string {
  return WORDS[locale];
}

/** Any language's word, whatever its case or outer spaces. "allow" works everywhere. */
export function consentWordMatches(typed: string): boolean {
  return ACCEPTED.has(typed.normalize("NFC").trim().toLowerCase());
}
