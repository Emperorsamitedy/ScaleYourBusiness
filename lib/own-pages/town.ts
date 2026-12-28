// The town a business is in, as far as its own words or its own site say
// (task 121 of TASKS-TEDI, specs/own-pages-v1.md). Pure: no request, no
// database, no model. No interview question asks for it, so it is read from
// the address and the description the person gave, then from their website,
// and asked on the card when none of them says.

import counts from "../../specs/local-counts-v1.json";

interface City {
  country: string;
  names: Readonly<Record<string, string>>;
}
const CITIES = (counts as unknown as { cities: City[] }).cities;

/** One letter form for comparing: small, no accents, single spaces for the rest. */
export const fold = (s: string): string =>
  s
    .toLowerCase()
    .replace(/ß/g, "ss")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** The folded letters alone: "Bella Szalon" and "bella_szalon" are one. */
export const tight = (s: string): string => fold(s).replace(/ /g, "");

const cityNames = (c: City): string[] => [
  ...new Set(
    Object.values(c.names)
      .map(fold)
      .filter((n) => n !== ""),
  ),
];
const KNOWN = CITIES.map((c) => ({ country: c.country, names: cityNames(c), shown: c.names }));

/** Pure: a town's name in every spelling known of it ("Vienna", "Wien", "Bécs"), folded. */
export function townNames(town: string): string[] {
  const t = fold(town);
  if (t === "") return [];
  const known = KNOWN.find((c) => c.names.includes(t));
  return known ? known.names : [t];
}

/** Pure: whole words of `names` in a text; in Hungarian also with an ending ("Pécsett"). */
export function holdsTown(text: string, names: readonly string[]): boolean {
  const words = fold(text).split(" ");
  return names.some((n) => {
    const parts = n.split(" ");
    return words.some((_, i) =>
      parts.every((p, k) => {
        const w = words[i + k];
        if (w === undefined) return false;
        if (w === p) return true;
        return (
          k === parts.length - 1 &&
          p.length >= 4 &&
          w.startsWith(p) &&
          /^(?:on|en|ott|ett|ban|ben|i|rol|bol|ra|re|ba|be)$/.test(w.slice(p.length))
        );
      }),
    );
  });
}

/** Pure: a known town in a text that is not one of `own`, or null. */
export function anotherTown(text: string, own: readonly string[]): string | null {
  for (const c of KNOWN) {
    if (c.names.some((n) => own.includes(n))) continue;
    // Short names ("Cork", "Bath") are words too: only the whole word counts.
    const hit = c.names.find((n) => /^[\p{L}\p{N} ]{4,}$/u.test(n) && holdsTown(text, [n]));
    if (hit) return hit;
  }
  return null;
}

/** Pure: the same for a handle, which has no spaces: what is left of it once the name is taken out. */
export function anotherTownIn(rest: string, own: readonly string[]): boolean {
  if (rest.length < 4) return false;
  return KNOWN.some(
    (c) =>
      !c.names.some((n) => own.includes(n)) &&
      c.names.some((n) => {
        const t = n.replace(/ /g, "");
        return t.length >= 5 ? rest.includes(t) : rest === t;
      }),
  );
}

const PLACE = "(\\p{Lu}[\\p{L}'’.-]*(?:[ -]\\p{L}[\\p{L}'’.-]*){0,3})";
/** "7621 Pécs", "80331 München", "H-7621 Pécs", "110 00 Praha", "1012 AB Amsterdam", "00-001 Warszawa". */
const CODE_FIRST = new RegExp(
  `(?:^|[\\s,;(])(?:[A-Z]{1,2}-)?(?:\\d{4} ?[A-Z]{2}|\\d{2}-\\d{3}|\\d{3} \\d{2}|\\d{5}|\\d{4})\\s+${PLACE}`,
  "u",
);
/** "Leeds LS1 4AP". */
const CODE_LAST = new RegExp(`${PLACE},?\\s+[A-Z]{1,2}\\d[A-Z\\d]? ?\\d[A-Z]{2}\\b`, "u");
/** A street's own word: what comes with it is not the town's name. */
const STREET =
  /^(?:utca|u|ut|utja|ter|tere|korut|krt|koz|strasse|str|platz|weg|allee|rue|avenue|place|calle|plaza|via|piazza|ulica|ul|street|st|road|rd|square|lane)$/;

/** Pure: the town in a written address, or null. */
export function townInAddress(address: string): string | null {
  const line = address.replace(/\s+/g, " ").trim();
  const known = onlyKnown(line);
  if (known) return known;
  const got = (CODE_FIRST.exec(line) ?? CODE_LAST.exec(line))?.[1];
  if (!got) return null;
  const words = got.replace(/[.'’-]+$/, "").split(" ");
  // "7621 Pécs Király utca": the street starts right after the town.
  const street = words.findIndex((w) => STREET.test(fold(w)));
  const town = (street >= 0 ? words.slice(0, Math.max(1, street - 1)) : words).join(" ");
  return town.length >= 2 && town.length <= 60 ? town : null;
}

/** The one known town a text names, as it is called in its own country's language or English; null for none or two. */
function onlyKnown(text: string): string | null {
  const hits = KNOWN.filter((c) => holdsTown(text, c.names));
  if (hits.length !== 1) return null;
  const { shown } = hits[0]!;
  const words = fold(text).split(" ");
  // As the text writes it, when it does so whole.
  return (
    Object.values(shown).find((n) => words.includes(fold(n))) ??
    Object.values(shown).find((n) => holdsTown(text, [fold(n)])) ??
    null
  );
}

/** Pure: the one known town a description names ("a family bakery in Pécs"), or null. */
export const townInWords = (text: string): string | null => onlyKnown(text);

/** What a page of the business's own site declares about it. */
export interface Declared {
  town: string | null;
  /** Its own pages elsewhere (schema.org sameAs) and its place on a map (hasMap). */
  links: string[];
}

const LD = /<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi;

/** Pure: the business data a page declares (schema.org JSON-LD); empty when it has none or it doesn't parse. */
export function declaredOn(html: string): Declared {
  const out: Declared = { town: null, links: [] };
  const text = (v: unknown) => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);
  let left = 2_000;
  const walk = (v: unknown, depth: number): void => {
    if (depth > 8 || v === null || typeof v !== "object" || (left -= 1) < 0) return;
    if (Array.isArray(v)) return v.forEach((x) => walk(x, depth + 1));
    const o = v as Record<string, unknown>;
    const town = text(o.addressLocality);
    if (out.town === null && town !== null && town.length <= 60) out.town = town;
    for (const x of [o.sameAs, o.hasMap].flat()) {
      const link = text(x);
      if (link !== null && link.length <= 500 && out.links.length < 40) out.links.push(link);
    }
    // A review's author or a product's maker has pages of its own.
    for (const [key, x] of Object.entries(o)) {
      if (!/^(?:author|creator|review|reviews|brand|manufacturer|itemReviewed)$/.test(key)) {
        walk(x, depth + 1);
      }
    }
  };
  for (const m of html.matchAll(LD)) {
    try {
      walk(JSON.parse(m[1]!), 0);
    } catch {
      // Not JSON: nothing declared.
    }
  }
  return out;
}
