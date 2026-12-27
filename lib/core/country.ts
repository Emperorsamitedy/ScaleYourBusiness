// Countries as owners type them (legal.country is free text) — pure, no
// imports, so any tier may read it: the phone line's import fence
// (lib/support/structure.test.ts) forbids lib/profile, which the timezone
// module that first held these maps needs. lib/hours/timezone re-exports
// countryCode, so its callers are unchanged.

/**
 * Countries with one timezone: ISO alpha-2 → IANA zone, plus the names
 * owners actually type. Coverage follows the bank's market scope first
 * (Europe), then common single-zone markets. Extend freely; every entry
 * is checked against Intl by a test.
 */
export const SINGLE_ZONE: Record<string, { zone: string; names: string[] }> = {
  HU: { zone: "Europe/Budapest", names: ["hungary", "magyarország", "magyarorszag"] },
  AT: { zone: "Europe/Vienna", names: ["austria", "österreich", "osterreich"] },
  DE: { zone: "Europe/Berlin", names: ["germany", "deutschland"] },
  CH: { zone: "Europe/Zurich", names: ["switzerland", "schweiz", "suisse", "svizzera"] },
  FR: { zone: "Europe/Paris", names: ["france"] },
  IT: { zone: "Europe/Rome", names: ["italy", "italia"] },
  NL: {
    zone: "Europe/Amsterdam",
    names: ["netherlands", "the netherlands", "holland", "nederland"],
  },
  BE: { zone: "Europe/Brussels", names: ["belgium", "belgië", "belgie", "belgique"] },
  LU: { zone: "Europe/Luxembourg", names: ["luxembourg"] },
  IE: { zone: "Europe/Dublin", names: ["ireland", "éire", "eire"] },
  GB: {
    zone: "Europe/London",
    names: [
      "united kingdom",
      "uk",
      "great britain",
      "britain",
      "england",
      "scotland",
      "wales",
      "northern ireland",
    ],
  },
  PL: { zone: "Europe/Warsaw", names: ["poland", "polska"] },
  CZ: { zone: "Europe/Prague", names: ["czechia", "czech republic", "česko", "cesko"] },
  SK: { zone: "Europe/Bratislava", names: ["slovakia", "slovensko"] },
  SI: { zone: "Europe/Ljubljana", names: ["slovenia", "slovenija"] },
  HR: { zone: "Europe/Zagreb", names: ["croatia", "hrvatska"] },
  RS: { zone: "Europe/Belgrade", names: ["serbia", "srbija"] },
  RO: { zone: "Europe/Bucharest", names: ["romania", "românia"] },
  BG: { zone: "Europe/Sofia", names: ["bulgaria", "българия"] },
  GR: { zone: "Europe/Athens", names: ["greece", "ελλάδα", "hellas"] },
  SE: { zone: "Europe/Stockholm", names: ["sweden", "sverige"] },
  NO: { zone: "Europe/Oslo", names: ["norway", "norge"] },
  DK: { zone: "Europe/Copenhagen", names: ["denmark", "danmark"] },
  FI: { zone: "Europe/Helsinki", names: ["finland", "suomi"] },
  EE: { zone: "Europe/Tallinn", names: ["estonia", "eesti"] },
  LV: { zone: "Europe/Riga", names: ["latvia", "latvija"] },
  LT: { zone: "Europe/Vilnius", names: ["lithuania", "lietuva"] },
  MT: { zone: "Europe/Malta", names: ["malta"] },
  CY: { zone: "Asia/Nicosia", names: ["cyprus"] },
  UA: { zone: "Europe/Kyiv", names: ["ukraine", "україна"] },
  IS: { zone: "Atlantic/Reykjavik", names: ["iceland", "ísland"] },
  IL: { zone: "Asia/Jerusalem", names: ["israel"] },
  AE: { zone: "Asia/Dubai", names: ["united arab emirates", "uae"] },
  IN: { zone: "Asia/Kolkata", names: ["india"] },
  SG: { zone: "Asia/Singapore", names: ["singapore"] },
  JP: { zone: "Asia/Tokyo", names: ["japan"] },
  KR: { zone: "Asia/Seoul", names: ["south korea", "korea"] },
  NZ: { zone: "Pacific/Auckland", names: ["new zealand"] },
  ZA: { zone: "Africa/Johannesburg", names: ["south africa"] },
  NG: { zone: "Africa/Lagos", names: ["nigeria"] },
  KE: { zone: "Africa/Nairobi", names: ["kenya"] },
  ET: { zone: "Africa/Addis_Ababa", names: ["ethiopia"] },
  EG: { zone: "Africa/Cairo", names: ["egypt"] },
};

/** Countries with several zones — named so the answer can say why it is unknown. */
export const MULTI_ZONE: Record<string, string[]> = {
  US: ["united states", "united states of america", "usa", "us", "america"],
  CA: ["canada"],
  AU: ["australia"],
  BR: ["brazil", "brasil"],
  MX: ["mexico", "méxico"],
  RU: ["russia", "россия"],
  ID: ["indonesia"],
  KZ: ["kazakhstan"],
  ES: ["spain", "españa", "espana"], // Canary Islands
  PT: ["portugal"], // Azores
  AR: ["argentina"],
  CL: ["chile"],
  CN: ["china"],
};

/**
 * Where most people in a several-zone country live: the zone a business
 * selling there plans its posts in until the owner picks another (the store
 * team's note of 2026-12-13, A2). Never written as the business's own zone,
 * which stays "unknown" for these countries (lib/hours/timezone).
 */
export const MOST_PEOPLE_ZONE: Readonly<Record<string, string>> = {
  US: "America/New_York",
  CA: "America/Toronto",
  AU: "Australia/Sydney",
  BR: "America/Sao_Paulo",
  MX: "America/Mexico_City",
  RU: "Europe/Moscow",
  ID: "Asia/Jakarta",
  KZ: "Asia/Almaty",
  ES: "Europe/Madrid",
  PT: "Europe/Lisbon",
  AR: "America/Argentina/Buenos_Aires",
  CL: "America/Santiago",
  CN: "Asia/Shanghai",
};

export const normCountry = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

/** The app's languages, each with its own names for countries (lib/i18n/locales; no imports here). */
const NAME_LANGUAGES = ["en", "es-ES", "de-DE", "fr-FR", "hu-HU", "ru-RU", "zh-Hans"] as const;

/** Everyday names the languages' own lists don't carry. */
const EVERYDAY: Readonly<Record<string, readonly string[]>> = {
  GB: [
    "Nagy-Britannia",
    "Anglia",
    "Großbritannien",
    "Grande-Bretagne",
    "Angleterre",
    "Gran Bretaña",
    "Inglaterra",
    "Соединённое Королевство",
    "Англия",
    "U.K.",
    // Its parts, as the English list above holds them.
    "Skócia",
    "Schottland",
    "Escocia",
    "Écosse",
    "Шотландия",
    "Gales",
    "Pays de Galles",
    "Уэльс",
    "Észak-Írország",
    "Nordirland",
    "Irlanda del Norte",
    "Irlande du Nord",
    "Северная Ирландия",
  ],
  US: [
    "EEUU",
    "EE. UU.",
    "США",
    "U.S.",
    "U.S.A.",
    "Amerikai Egyesült Államok",
    "Vereinigte Staaten von Amerika",
    "Estados Unidos de América",
    "États-Unis d'Amérique",
    "Соединённые Штаты Америки",
  ],
  CZ: ["Tschechische Republik", "République tchèque", "República Checa"],
  NL: ["Holanda", "Hollande", "Голландия"],
  KR: ["Южная Корея"],
  RU: ["Российская Федерация"],
  ZA: ["Dél-Afrika"],
};

/** A name as it is compared: small letters, no accents ("Nemetorszag"), no punctuation. */
const plainName = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}]+/gu, " ")
    .trim();

let named: ReadonlyMap<string, string | null> | null = null;
/**
 * Every country's name in the app's seven languages, from Intl. A name two
 * countries share, in any of the languages, is held as null: it is not
 * guessed. Every region is read, so a clash with a country these maps don't
 * hold counts too.
 */
function namesHeld(): ReadonlyMap<string, string | null> {
  if (named) return named;
  const out = new Map<string, string | null>();
  const add = (name: string, code: string) => {
    const key = plainName(name);
    if (key === "") return;
    out.set(key, (out.get(key) ?? code) === code && out.get(key) !== null ? code : null);
  };
  const letters = Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i));
  // A code since replaced (DD, SU, UK) is the country it became, not a second one.
  const codes = letters
    .flatMap((a) => letters.map((b) => a + b))
    .filter((c) => new Intl.Locale(`und-${c}`).region === c);
  for (const language of NAME_LANGUAGES) {
    const names = new Intl.DisplayNames([language], { type: "region", fallback: "none" });
    for (const code of codes) {
      const name = names.of(code);
      if (name) add(name, code);
    }
  }
  for (const [code, list] of Object.entries(EVERYDAY)) for (const n of list) add(n, code);
  return (named = out);
}

const ARTICLE = /^(?:(?:the|az?|die|der|das|la|le|les|el|los)\s+|l['’])/iu;

/** A country these maps hold, by its name in one of the app's languages; null when unread or shared. */
function namedCode(text: string): string | null {
  const names = namesHeld();
  const code =
    names.get(plainName(text)) ?? names.get(plainName(text.replace(ARTICLE, ""))) ?? null;
  return code !== null && (code in SINGLE_ZONE || code in MULTI_ZONE) ? code : null;
}

/**
 * Between two countries in a list, in the app's languages: Spanish "y" is "e"
 * before an i ("Francia e Italia"), and "和" isn't the one in "共和国".
 */
const BETWEEN = /[,;/\n、，；与]|和(?!国)|\s+(?:and|és|es|meg|und|y|e|et|и)\s+|\s*&\s*/iu;

/**
 * Pure: the countries in an owner's list ("United States, Canada", "US and
 * UK", "Németország és Ausztria"), as ISO alpha-2 codes in the order given,
 * and the parts it can't read.
 */
export function countryList(raw: string): { codes: string[]; unread: string[] } {
  const codes: string[] = [];
  const unread: string[] = [];
  for (const part of raw.split(BETWEEN)) {
    const t = part.trim();
    if (t === "") continue;
    const code = countryCode(t);
    if (code === null) unread.push(t);
    else if (!codes.includes(code)) codes.push(code);
  }
  return { codes, unread };
}

/**
 * Pure: the ISO alpha-2 code for a country as the owner typed it, in English,
 * at home or in any of the app's languages, or null.
 */
export function countryCode(raw: string): string | null {
  const text = normCountry(raw);
  if (text === "") return null;
  // "No" is an answer in English and Spanish; Norway's code is written "NO".
  if (text === "no" && raw.trim() !== "NO") return null;
  for (const [code, entry] of Object.entries(SINGLE_ZONE)) {
    if (text === code.toLowerCase() || entry.names.includes(text)) return code;
  }
  for (const [code, names] of Object.entries(MULTI_ZONE)) {
    if (text === code.toLowerCase() || names.includes(text)) return code;
  }
  return namedCode(text);
}
