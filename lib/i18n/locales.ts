// The languages ScaleX speaks, and whether each is open yet — L-1 of
// TASKS-LANGUAGES.md. Pure data and arithmetic, safe in the browser.
//
// The language lives in a cookie and never in the URL, so every address
// stays as it is. A person's language is stored on their users row; the
// business's own language (what its customers will read) on its profile;
// its currency on the account (accounts.reporting_currency). They are
// three separate choices: a German-speaking owner may run a Hungarian
// business that prices in euros.
//
// The status gate (rule 6 of the plan) is the table below. Only a `live`
// language is offered to customers. A `review` language is offered only to
// the accounts or addresses named in LANGUAGE_REVIEW_ACCOUNTS — the owner
// and the native reviewer they chose — and `building` to nobody. English
// is the source every catalogue is checked against, so it is always live.
//
// Since 2027-01-02 ScaleX works in English and Hungarian only (the owner:
// "let's just focus on English and Hungarian"). The other five are PARKED:
// their words stay in the repository as they were, nobody can choose them,
// a choice stored before reads as English, and no new word is translated
// into them. To bring one back: translate what its catalogue, its bank
// overlay and the code's own word tables lack, move it from PARKED_LOCALES
// to LOCALES, and set it live below (TASKS-LANGUAGES.md, "Two languages").

/** The languages in use. Everything that offers, reads or checks a language goes by this list. */
export const LOCALES = ["en", "hu-HU"] as const;

/** Written once and kept, but closed to everyone until the owner brings them back. */
export const PARKED_LOCALES = ["es-ES", "de-DE", "fr-FR", "ru-RU", "zh-Hans"] as const;

/** Every language ScaleX has words in, for understanding what a person or a page wrote. */
export const ALL_LOCALES = [...LOCALES, ...PARKED_LOCALES] as const;

export type OpenLocale = (typeof LOCALES)[number];
/** The word tables written before the five were parked still hold all seven. New ones need only OpenLocale's. */
export type AppLocale = (typeof ALL_LOCALES)[number];

export const DEFAULT_LOCALE: OpenLocale = "en";

/** Whether a value is a language in use: a parked one is not, so a stored choice of it reads as English. */
export function isAppLocale(v: unknown): v is OpenLocale {
  return typeof v === "string" && (LOCALES as readonly string[]).includes(v);
}

/** The person's language. Not httpOnly-sensitive: it opens nothing, and the gate is re-checked on every read. */
export const LANGUAGE_COOKIE = "syb_lang";
/** A currency chosen before there is an account to hold it (the sign-up screen). */
export const CURRENCY_COOKIE = "syb_currency";

export type LanguageStatus = "parked" | "building" | "review" | "live";

/**
 * THE status table. A language moved to `live` after its native reviewer
 * read it (stage L-7) — until the owner's override of 2026-11-08 ("switch
 * all live now"): all six went live unreviewed; native review follows and
 * corrections land as found. `LANGUAGES_IN_REVIEW` sends one back without a code change.
 * Parked on 2027-01-02: all but English and Hungarian.
 */
export const LANGUAGE_STATUS: Readonly<Record<AppLocale, LanguageStatus>> = {
  en: "live",
  "es-ES": "parked",
  "de-DE": "parked",
  "fr-FR": "parked",
  "hu-HU": "live",
  "ru-RU": "parked",
  "zh-Hans": "parked",
};

/** Each language in its own words, as a picker shows it — the same in every catalogue. */
export const LANGUAGE_NAMES: Readonly<Record<AppLocale, string>> = {
  en: "English",
  "es-ES": "Español (España)",
  "de-DE": "Deutsch",
  "fr-FR": "Français",
  "hu-HU": "Magyar",
  "ru-RU": "Русский",
  "zh-Hans": "简体中文",
};

/**
 * A language's status now: the table, unless `LANGUAGES_IN_REVIEW` (a comma
 * list, e.g. "hu-HU") sends a live language back to review — the
 * owner's lever when a reviewer finds a language not ready, no code change.
 * English is never sent back: it is the source every catalogue is checked against.
 */
export function languageStatus(locale: AppLocale): LanguageStatus {
  return languagesInReview().includes(locale) ? "review" : LANGUAGE_STATUS[locale];
}

/**
 * Pure: the languages a LANGUAGES_IN_REVIEW value names. Typed by hand into
 * Vercel, so spaces, case and "_" for "-" are forgiven ("hu-hu", "HU_hu");
 * a code that isn't one of ours names nothing.
 */
export function sentBack(raw: string | undefined): ReadonlySet<AppLocale> {
  const out = new Set<AppLocale>();
  for (const part of (raw ?? "").split(",")) {
    const code = part.trim().replace(/_/g, "-").toLowerCase();
    const locale = LOCALES.find((l) => l.toLowerCase() === code);
    if (locale) out.add(locale);
  }
  return out;
}

/**
 * Pure: the languages `LANGUAGES_IN_REVIEW` sends back to review, in the
 * table's order — only languages in use (read forgivingly, see
 * sentBack), and never English. /ops reads the same list through this.
 */
export function languagesInReview(
  raw: string | undefined = process.env.LANGUAGES_IN_REVIEW,
): AppLocale[] {
  const back = sentBack(raw);
  return LOCALES.filter((l) => l !== DEFAULT_LOCALE && back.has(l));
}

/** Pure: whether a language may be used by someone who is (or isn't) a named reviewer. */
export function languageOpenTo(locale: AppLocale, reviewer: boolean): boolean {
  const status = languageStatus(locale);
  return status === "live" || (status === "review" && reviewer);
}

/** Pure: the languages a picker offers, in the table's order. */
export function offeredLanguages(reviewer: boolean): AppLocale[] {
  return LOCALES.filter((l) => languageOpenTo(l, reviewer));
}

/**
 * Pure: a requested language as the one actually used — unknown, or not
 * open to this person, falls back to English. Never throws.
 */
export function resolveLanguage(requested: unknown, reviewer: boolean): AppLocale {
  return isAppLocale(requested) && languageOpenTo(requested, reviewer) ? requested : DEFAULT_LOCALE;
}

/**
 * The tag Intl formats with. English keeps the hand-written formatters'
 * own output (components/sheet/num.ts), so it is only used where Intl is
 * asked; the others are their region's conventions as CLDR writes them.
 */
export function intlTag(locale: AppLocale): string {
  return locale === "en" ? "en-GB" : locale;
}
