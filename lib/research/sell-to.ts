// The countries a person named, read in any of the app's languages (item 51
// of TASKS-TEDI). Pure.
//
// lib/core/country.ts knows each country in English and at home, which is
// enough for a clock. A list of laws needs more: a Hungarian owner writes
// "Magyarország, Ausztria és Németország", and a country that is dropped in
// silence reads as one without rules. A name is looked up in the languages'
// own lists (Intl), whatever its accents; what still can't be read is
// returned as it was written, never left out.

import { countryCode } from "../core/country";
import { ALL_LOCALES } from "../i18n/locales";

/** The European Union, when it is named as one market. */
export const WHOLE_EU = "EU";

/** Everyday names the languages' own lists don't carry. */
const EVERYDAY: Readonly<Record<string, readonly string[]>> = {
  GB: [
    "Anglia",
    "Nagy-Britannia",
    "England",
    "Großbritannien",
    "Grande-Bretagne",
    "Angleterre",
    "Gran Bretaña",
    "Inglaterra",
    "Англия",
    "Соединённое Королевство",
  ],
  US: ["Amerika", "EEUU", "EE. UU.", "EE.UU.", "Amérique", "América", "США", "Америка"],
  NL: ["Holland", "Hollande", "Holanda", "Голландия"],
  CZ: ["Tschechische Republik", "République tchèque", "República Checa"],
  [WHOLE_EU]: ["EU", "UE", "ЕС", "Евросоюз", "欧洲联盟"],
};

const plain = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}]+/gu, " ")
    .replace(/ and /g, " ")
    .trim();

/** Codes Intl names that are no country: made up for tests, or a group of others. */
const NO_COUNTRY = new Set(["ZZ", "XA", "XB", "QO", "UN", "EZ"]);

let names: ReadonlyMap<string, string> | null = null;
function nameList(): ReadonlyMap<string, string> {
  if (names) return names;
  const out = new Map<string, string>();
  for (const [code, list] of Object.entries(EVERYDAY))
    for (const n of list) out.set(plain(n), code);
  const letters = Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i));
  const codes = letters
    .flatMap((a) => letters.map((b) => a + b))
    .filter(
      // A code since replaced (DD, SU) stands for the country it became.
      (c) => !NO_COUNTRY.has(c) && new Intl.Locale(`und-${c}`).region === c,
    );
  for (const locale of ALL_LOCALES) {
    const of = new Intl.DisplayNames([locale], { type: "region", fallback: "none" });
    for (const code of codes) {
      const name = of.of(code);
      if (name && !out.has(plain(name))) out.set(plain(name), code);
    }
  }
  return (names = out);
}

const ARTICLE = /^(?:(?:the|az?|die|der|das|la|le|les|el|los)\s+|l['’])/iu;

/** Pure: the country (ISO alpha-2, or "EU") a name stands for, or null. */
export function countryNamed(raw: string): string | null {
  const t = raw.trim().replace(/\.$/, "");
  const known = countryCode(t) ?? nameList().get(plain(t));
  if (known) return known;
  const bare = t.replace(ARTICLE, "");
  return bare === t ? null : countryNamed(bare);
}

const AND = /\s+(?:and|és|es|meg|valamint|und|y|e|et|и)\s+|\s*[&+]\s*|[和与]/iu;

/** Pure: the countries in an answer in the order given, and each part that isn't one. */
export function countriesNamed(raw: string): { codes: string[]; unread: string[] } {
  const codes: string[] = [];
  const unread: string[] = [];
  const read = (part: string): boolean => {
    const code = countryNamed(part);
    if (code && !codes.includes(code)) codes.push(code);
    return code !== null;
  };
  for (const part of raw.split(/[,;/\n、，；]/u)) {
    const t = part.trim();
    // Whole first: "Bosnia and Herzegovina" is one country.
    if (t === "" || read(t)) continue;
    for (const piece of t.split(AND)) {
      const left = piece.trim();
      if (left !== "" && !read(left) && !unread.includes(left)) unread.push(left);
    }
  }
  return { codes, unread };
}
