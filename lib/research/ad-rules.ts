// The advertising rules a business should check: the plain half (item 51 of
// TASKS-TEDI, specs/ad-restrictions-v1.md). Pure: no request, no database,
// no model.
//
// The rules are data, read by a person's hand from each law's or platform's
// own page (specs/ad-restrictions-v1.json): an address, the day it was read
// and words that stand on it. Nothing here writes a rule. A topic ("alcohol",
// "food") comes from the kind of business, or from the business's own words
// when a model points at them (./ad-rules-check); the rules follow from the
// topics and the countries sold to by lookup.

import spec from "../../specs/ad-restrictions-v1.json";
import { EU_COUNTRIES } from "./ad-library";
import { WHOLE_EU } from "./sell-to";

export const AD_RULES_VERSION = spec.version;

export type AdTopic = keyof typeof spec.topics;
export const AD_TOPICS = Object.keys(spec.topics) as AdTopic[];
/** What each topic covers, in English, for the model and the search. */
export const TOPIC_MEANS: Readonly<Record<AdTopic, string>> = spec.topics;
export type RuleTopic = AdTopic | "everyone" | "products";

export const AD_PLATFORMS = ["google", "tiktok"] as const;
export type AdPlatform = (typeof AD_PLATFORMS)[number];

export interface AdRule {
  id: string;
  topic: RuleTopic;
  /** A country (ISO alpha-2), "EU", or an advertising platform. */
  where: string;
  /** Countries whose own law, also in the table, says the same. */
  not_in?: string[];
  law: string;
  article: string;
  url?: string;
  /** An EU act's number: its page exists in every EU language. */
  celex?: string;
  quote: string;
  read_on: string;
  /** The day the rule starts to apply, when that is recent. */
  applies_from?: string;
}

export const AD_RULES: readonly AdRule[] = spec.rules as AdRule[];
/** Platforms whose rules could not be read, with the page to open. */
export const UNREAD_PLATFORMS: readonly { where: string; url: string }[] = spec.unread;

/** Countries the table has their own law for. */
export const OWN_LAW: ReadonlySet<string> = new Set(
  AD_RULES.map((r) => r.where).filter((w) => /^[A-Z]{2}$/.test(w) && w !== "EU"),
);

const BY_TYPE: Readonly<Record<string, readonly string[]>> = spec.by_business_type;

/** Pure: the topics a kind of business brings with it. */
export function topicsOfType(businessType: string | null): AdTopic[] {
  return businessType === null ? [] : ([...(BY_TYPE[businessType] ?? [])] as AdTopic[]);
}

/** Pure: whether the business sells goods, so the rules on sale prices fit. */
export function sellsProducts(businessType: string | null, sells: readonly string[]): boolean {
  return (
    sells.some((s) => spec.products_when_sells.includes(s)) ||
    (businessType !== null && spec.products_business_types.includes(businessType))
  );
}

/** Pure: the table's rules for these topics where the business sells, laws before platforms. */
export function rulesFor(args: {
  topics: readonly AdTopic[];
  products: boolean;
  countries: readonly string[];
}): AdRule[] {
  const topics = new Set<string>([
    "everyone",
    ...(args.products ? ["products"] : []),
    ...args.topics,
  ]);
  const reaches = (rule: AdRule): boolean => {
    if ((AD_PLATFORMS as readonly string[]).includes(rule.where)) return true;
    if (rule.where !== "EU") return args.countries.includes(rule.where);
    return args.countries.some(
      (c) => c === WHOLE_EU || (EU_COUNTRIES.has(c) && !rule.not_in?.includes(c)),
    );
  };
  const isPlatform = (r: AdRule) => (AD_PLATFORMS as readonly string[]).includes(r.where);
  const fits = AD_RULES.filter((r) => topics.has(r.topic) && reaches(r));
  return [...fits.filter((r) => !isPlatform(r)), ...fits.filter(isPlatform)];
}

/** EUR-Lex's own language codes, for the reader's language; English where the EU has none. */
const EU_LANGUAGE: Readonly<Record<string, string>> = {
  "hu-HU": "HU",
  "de-DE": "DE",
  "fr-FR": "FR",
  "es-ES": "ES",
};

/** Pure: the page a rule is read on, an EU act in the reader's language when the EU has it. */
export function ruleUrl(rule: Pick<AdRule, "url" | "celex">, locale = "en"): string {
  return rule.celex
    ? `https://eur-lex.europa.eu/legal-content/${EU_LANGUAGE[locale] ?? "EN"}/TXT/?uri=CELEX:${rule.celex}`
    : rule.url!;
}

const plain = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

/** Pure: whether the quoted words stand in the text, whatever the case and spacing. */
export function quoteStands(quote: string, text: string): boolean {
  return plain(quote) !== "" && plain(text).includes(plain(quote));
}

/** Government domains as countries name them: gov.uk, gob.es, gouv.fr, govt.nz, go.jp, gv.at. */
const GOVERNMENT =
  /(?:^|\.)(?:gov|gob|gouv)\.([a-z]{2})$|(?:^|\.)(?:gub\.(uy)|govt\.(nz)|gv\.(at)|go\.(jp|kr|id|th|ke|tz|ug|cr))$/i;

/** Pure: the country whose government or listed regulator a host belongs to, "EU" for the Union's. */
function officialOf(host: string): string | null {
  const listed = Object.entries(spec.official_hosts).find(
    ([h]) => host === h || host.endsWith(`.${h}`),
  );
  if (listed) return listed[1];
  // .gov alone is the United States'.
  if (/(^|\.)gov$/i.test(host)) return "US";
  const ending = GOVERNMENT.exec(host)?.slice(1).find(Boolean)?.toUpperCase() ?? null;
  return ending === "UK" ? "GB" : ending;
}

/**
 * Pure: whether a page is this country's own official one, or the EU's for a
 * member state. Another government's page says nothing about its law.
 */
export function officialPage(url: string, country: string): boolean {
  try {
    const of = officialOf(new URL(url).hostname.toLowerCase());
    return of === country || (of === "EU" && EU_COUNTRIES.has(country));
  } catch {
    return false;
  }
}
