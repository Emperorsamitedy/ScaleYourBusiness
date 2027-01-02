// "What's moving now", the rules (TASKS-TEDI 160, specs/market-read-v1.md).
// Pure: what a web search came back with, held against what the model wrote.
//
// The model only points at things. Whether an item is kept, which sources
// stand behind it, how wide it reaches and whether it is rising or fading is
// decided here, from the text the search returned and quoted. An item that
// doesn't stand on that text is left out, and an empty list is an answer.

import { borrowedIndex, findBorrowings, overlapWords } from "../content/overlap";
import { HANDLE, LINK, TREND_RULES } from "../content/trend-rules";
import { ALL_LOCALES } from "../i18n/locales";
import { AISLES, aisleOf } from "./market-aisles";

export const MARKET_KINDS = ["format", "topic", "hook", "moment"] as const;
export type MarketKind = (typeof MARKET_KINDS)[number];
export const MARKET_PLATFORMS = ["tiktok", "instagram", "youtube", "facebook", "any"] as const;
export type MarketPlatform = (typeof MARKET_PLATFORMS)[number];
export const MARKET_SCOPES = ["trade", "country", "general"] as const;
export type MarketScope = (typeof MARKET_SCOPES)[number];
export const MARKET_DIRECTIONS = ["rising", "fading", "seen"] as const;
export type MarketDirection = (typeof MARKET_DIRECTIONS)[number];

export const MARKET_RULES = {
  max_items: 8,
  /** Independent sites that must say an item is rising. */
  rising_sites: 2,
  /** A page counts for "rising" only when it is dated this close to the read. */
  rising_days: 7,
  /** First seen longer ago than this is fading: the trend rule's own age. */
  max_age_days: TREND_RULES.max_age_days,
  /** Older than this, a page says nothing about what goes on now. */
  old_page_days: 90,
  max_how_chars: 220,
  /** This many words in a row are the page's own wording; five are how anyone says "a room going from bare to". */
  borrowed_words: 7,
  max_sources: 4,
} as const;

/**
 * Sites never searched: their terms forbid reading them by machine, or
 * storing or passing on what they show. The search is told, and a result from
 * one is dropped here all the same.
 */
export const BLOCKED_SITES = [
  "tiktok.com",
  "instagram.com",
  "facebook.com",
  "threads.com",
  "threads.net",
  "youtube.com",
  "x.com",
  "twitter.com",
  "pinterest.com",
  "reddit.com",
  "virlo.ai",
] as const;

/** Business type → what is searched for, and the words that show a page speaks of that trade. */
export const MARKET_TRADES: Readonly<Record<string, { search: string; words: RegExp }>> = {
  retail_shop: {
    search: "small shop",
    words:
      /\bretail|\bshops?\b|\bboutique|üzlet|\bboltok|kisbolt|einzelhandel|\btienda|магазин|店/iu,
  },
  ecommerce_store: {
    search: "online shop",
    words:
      /e-?commerce|online (?:shop|store|retail)|webshop|webáruház|onlineshop|tienda online|boutique en ligne|интернет-магазин|电商|网店/iu,
  },
  restaurant: {
    search: "restaurant",
    words: /restaurant|étterem|gasztro|gastro|restaurante|ресторан|餐厅|餐馆/iu,
  },
  cafe: { search: "cafe", words: /\bcaf[eé]|coffee|kávé|kaffee|cafeter|кофе|кафе|咖啡/iu },
  bar: { search: "bar", words: /\bbars?\b|\bpubs?\b|cocktail|koktél|kneipe|коктейл|酒吧/iu },
  food_production: {
    search: "food maker",
    words: /\bfood|élelmiszer|lebensmittel|alimenta|продукт|食品/iu,
  },
  salon_beauty: {
    search: "beauty salon",
    words: /beauty|salon|szépség|kozmetik|kosmetik|belleza|beauté|красот|美容|美发/iu,
  },
  barber: { search: "barber shop", words: /barber|borbély|barbier|barbería|барбер|理发/iu },
  gym_fitness: {
    search: "gym",
    words: /\bgyms?\b|fitness|workout|edzőter|edzés|gimnasio|salle de sport|фитнес|健身/iu,
  },
  wellness_spa: {
    search: "spa",
    words: /\bspas?\b|wellness|bien-être|bienestar|(?<!\p{L})спа(?!\p{L})|水疗/iu,
  },
  clinic_health: {
    search: "clinic",
    words: /clinic|dentist|klinik|rendelő|clínica|clinique|клиник|诊所/iu,
  },
  construction: {
    search: "builder",
    words: /builder|construction|építő|építés|handwerk|construcción|bâtiment|строител|建筑/iu,
  },
  trades_services: {
    search: "plumber electrician tradesperson",
    words:
      /tradesp|tradies?\b|plumb|electrician|szerelő|handwerk|fontaner|artisan|сантехник|维修/iu,
  },
  cleaning_services: {
    search: "cleaning company",
    words: /cleaning|takarít|reinigung|limpieza|nettoyage|уборк|клининг|清洁/iu,
  },
  automotive: {
    search: "car workshop",
    words:
      /\bcars?\b|\bauto(?:s|motive|mobile)?\b|garage|autószer|werkstatt|taller|автосервис|汽车/iu,
  },
  professional_services: {
    search: "accountant lawyer professional services",
    words:
      /accountant|lawyer|law firm|könyvel|ügyvéd|steuerberat|abogad|avocat|бухгалтер|юрист|律师/iu,
  },
  consulting: {
    search: "consultant",
    words: /consult|tanácsad|beratung|asesor|conseil|консалт|咨询/iu,
  },
  agency_marketing: {
    search: "marketing agency",
    words: /agency|agencies|ügynökség|agentur|agencia|agence|агентств|代理商/iu,
  },
  it_services: { search: "IT services", words: /\bIT (?:services?|support)|informatika|\bIT-/u },
  software_saas: {
    search: "software company",
    words: /software|saas|szoftver|logiciel|софт|软件/iu,
  },
  education_training: {
    search: "courses and training",
    words: /course|teacher|training|tutor|oktat|tanfolyam|kurs|curso|formation|обучен|课程|培训/iu,
  },
  childcare: {
    search: "nursery childcare",
    words: /childcare|nursery|daycare|óvoda|bölcsőde|kita\b|guardería|crèche|детск|幼儿园/iu,
  },
  real_estate: {
    search: "estate agent",
    words: /real estate|realtor|estate agent|ingatlan|immobili|inmobiliari|недвижим|риелтор|房产/iu,
  },
  logistics: { search: "delivery company", words: /logisti|courier|futár|kurier|доставк|物流/iu },
  manufacturing: {
    search: "small manufacturer factory",
    words: /manufactur|factory|gyárt|hersteller|fábrica|usine|производ|工厂/iu,
  },
  wholesale: {
    search: "wholesaler",
    words: /wholesale|nagyker|großhandel|mayorista|grossiste|оптов|批发/iu,
  },
  agriculture: { search: "farm", words: /\bfarm|gazdaság|bauernhof|granja|ferme|ферм|农场/iu },
  events: {
    search: "event organiser",
    words:
      /\bevents?\b|wedding|esküvő|rendezvény|hochzeit|boda|mariage|свадьб|мероприят|婚礼|活动/iu,
  },
  photography_creative: {
    search: "photographer",
    words: /photograph|fotós|fényképész|fotograf|fotógraf|фотограф|摄影/iu,
  },
  tourism_accommodation: {
    search: "hotel guesthouse",
    words:
      /hotel|guest ?house|airbnb|travel|szállás|pension|alojamiento|hébergement|отел|гостиниц|酒店|民宿/iu,
  },
  transport: { search: "taxi transport", words: /taxi|transport|fuvar|такси|перевоз|出租车/iu },
  nonprofit: {
    search: "charity",
    words:
      /charit|non-?profit|alapítvány|gemeinnützig|sin ánimo de lucro|associati|благотвор|公益/iu,
  },
  other: { search: "small business", words: /small business|kisvállalkoz|petite entreprise/iu },
};

/* ── what the search returned ── */

/** One result of a search: where it is, what it calls itself, when it was last updated. */
export interface MarketResult {
  url: string;
  title: string;
  /** YYYY-MM-DD, from the result's own page_age; null when it gives none. */
  dated: string | null;
}

export interface MarketCitation {
  url: string;
  text: string;
}

/** What the model wrote about one thing, before any of it is believed. */
export interface MarketClaim {
  kind: string;
  name: string;
  where: string;
  scope: string;
  first_seen: string;
  how: string;
  cited: MarketCitation[];
}

export interface MarketSource {
  url: string;
  title: string;
  site: string;
  dated: string | null;
  says: "rising" | "fading" | null;
}

export interface MarketItem {
  kind: MarketKind;
  name: string;
  how: string;
  platform: MarketPlatform;
  scope: MarketScope;
  direction: MarketDirection;
  /** YYYY-MM-DD, only when a source's own text gives the day. */
  first_seen: string | null;
  sources: MarketSource[];
}

const DAY = 86_400_000;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const dayMs = (day: string) => Date.parse(`${day}T00:00:00Z`);
/** Whole days from one calendar day to another. */
export const daysBetween = (from: string, to: string): number =>
  Math.round((dayMs(to) - dayMs(from)) / DAY);

/** Pure: a result's page_age ("April 30, 2025", "3 days ago") as a day, or null. */
export function pageDay(raw: string | null | undefined, now: Date): string | null {
  const t = raw?.trim() ?? "";
  if (t === "") return null;
  const ago = /^(\d+|an?) (minute|hour|day|week|month)s? ago$/i.exec(t);
  let ms: number;
  if (/^(today|just now)$/i.test(t)) ms = now.getTime();
  else if (/^yesterday$/i.test(t)) ms = now.getTime() - DAY;
  else if (ago) {
    const n = /^\d+$/.test(ago[1]!) ? Number(ago[1]) : 1;
    const each = { minute: DAY / 1440, hour: DAY / 24, day: DAY, week: 7 * DAY, month: 30 * DAY };
    ms = now.getTime() - n * each[ago[2]!.toLowerCase() as keyof typeof each];
  } else {
    ms = Date.parse(
      /^\d{4}-\d{2}-\d{2}$/.test(t) ? `${t}T00:00:00Z` : /\d:\d/.test(t) ? t : `${t} UTC`,
    );
  }
  if (Number.isNaN(ms) || ms < Date.UTC(2000, 0, 1)) return null;
  const day = isoDay(ms);
  // A page dated after the day it was read says nothing about when it was written.
  return day > isoDay(now.getTime()) ? null : day;
}

const hostOf = (raw: string): string | null => {
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return u.hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
};

/** Pure: whose site an address is on ("blog.example.co.uk" → "example.co.uk"), or null. */
export function siteOf(raw: string): string | null {
  const host = hostOf(raw);
  if (host === null || !host.includes(".")) return null;
  const parts = host.split(".");
  const two = /^(?:co|com|org|net|gov|edu|ac)$/.test(parts.at(-2)!) && parts.at(-1)!.length === 2;
  return parts.slice(two ? -3 : -2).join(".");
}

/** Pure: whether an address is on a site ScaleX never reads by machine. */
export function isBlocked(raw: string): boolean {
  const host = hostOf(raw);
  return host === null || BLOCKED_SITES.some((s) => host === s || host.endsWith(`.${s}`));
}

/* ── what the model wrote ── */

const FIELD = /^[^\p{L}]*(KIND|NAME|WHERE|SCOPE|SEEN|HOW)\**[ \t]*:\**[ \t]*(.*)$/u;

/** An item starts at the word ITEM, or at its KIND line when that word is missing or written another way. */
const ITEM_START =
  /^[^\p{L}\n]*(?:ITEM\b[^\n]*(?:\s*\n[^\p{L}\n]*KIND[*_ \t]*:)?|KIND[*_ \t]*:)/gmu;
const itemStarts = (whole: string): number[] => [...whole.matchAll(ITEM_START)].map((m) => m.index);

const QUOTE_MARKS = /["“”„«»]/g;

/** Pure: a name as a heading: no quote marks, also none left open, and a capital when it has none at all. */
function cleanName(raw: string): string {
  const name = raw.replace(QUOTE_MARKS, "").replace(/\s+/g, " ").trim();
  return name === name.toLowerCase() ? name.charAt(0).toUpperCase() + name.slice(1) : name;
}

/**
 * Pure: the answer's items, each with the quotes the search attached to its
 * own lines. The answer comes in pieces of text, a quoted piece carrying its
 * sources, so an item's quotes are those of the pieces that fall inside it.
 */
export function readClaims(
  pieces: readonly { text: string; cited: readonly MarketCitation[] }[],
): MarketClaim[] {
  const whole = pieces.map((p) => p.text).join("");
  const starts = itemStarts(whole);
  return starts.map((start, i) => {
    const end = starts[i + 1] ?? whole.length;
    const fields: Record<string, string> = {};
    for (const line of whole.slice(start, end).split("\n")) {
      const f = FIELD.exec(line);
      if (f && fields[f[1]!] === undefined) fields[f[1]!] = f[2]!.trim();
    }
    const cited: MarketCitation[] = [];
    let at = 0;
    for (const p of pieces) {
      const from = at;
      at += p.text.length;
      if (from < end && at > start) cited.push(...p.cited);
    }
    return {
      kind: (fields["KIND"] ?? "").toLowerCase(),
      name: cleanName(fields["NAME"] ?? ""),
      where: (fields["WHERE"] ?? "").toLowerCase(),
      scope: (fields["SCOPE"] ?? "").toLowerCase(),
      first_seen: fields["SEEN"] ?? "",
      how: fields["HOW"] ?? "",
      cited,
    };
  });
}

/* ── the checks ── */

/** Words a name may carry without them saying which thing it is. */
const COMMON = new Set(
  "the and for with your trend trends trending video videos reel reels tiktok instagram youtube short shorts format hook challenge style content edit".split(
    " ",
  ),
);

/** Pure: whether a thing's name is in a text: most of its telling words, whatever their endings. */
export function nameStands(name: string, text: string): boolean {
  const plain = overlapWords(text);
  const joined = plain.join("");
  const telling = overlapWords(name).filter((w) =>
    /\p{Script=Han}/u.test(w) ? w.length >= 2 : w.length >= 3 && !COMMON.has(w),
  );
  if (telling.length === 0) return false;
  const found = telling.filter((w) => {
    if (/\p{Script=Han}/u.test(w)) return joined.includes(w);
    const stem = w.length > 5 ? w.slice(0, -2) : w;
    return plain.some((p) => p.startsWith(stem));
  }).length;
  return found >= Math.ceil((telling.length * 2) / 3);
}

/** Kinds of business that say nothing a video could be about: what they sell does. */
const SELLS_ANYTHING: ReadonlySet<string> = new Set([
  "retail_shop",
  "ecommerce_store",
  "wholesale",
  "manufacturing",
]);

/** Pure: what is read for a business: its kind, and for a shop the aisle its products are in. */
export function marketTrade(code: string, sells: readonly string[]): string {
  // A kind of business the list doesn't hold is read as a small business.
  const kind = code in MARKET_TRADES ? code : "other";
  const aisle = SELLS_ANYTHING.has(kind) ? aisleOf(sells) : null;
  return aisle === null ? kind : `${kind}:${aisle}`;
}

/** Pure: what is searched for, and the words that show a page speaks of it. */
export function tradeOf(trade: string): { search: string; words: RegExp } {
  const [kind = "", aisle = ""] = trade.split(":");
  const base = MARKET_TRADES[kind] ?? MARKET_TRADES["other"]!;
  const sold = (AISLES as Readonly<Record<string, { search: string; words: RegExp }>>)[aisle];
  if (!sold) return base;
  return {
    search: `${base.search} that sells ${sold.search}`,
    words: new RegExp(`${base.words.source}|${sold.words.source}`, "iu"),
  };
}

/** Pure: an answer that stopped midway, less the item it stopped in; null when no item is whole. */
export function withoutLastItem<P extends { text: string }>(pieces: readonly P[]): P[] | null {
  const starts = itemStarts(pieces.map((p) => p.text).join(""));
  if (starts.length < 2) return null;
  let left = starts.at(-1)!;
  const kept: P[] = [];
  for (const p of pieces) {
    if (left <= 0) break;
    kept.push(p.text.length > left ? { ...p, text: p.text.slice(0, left) } : p);
    left -= p.text.length;
  }
  return kept;
}

/** What turns a direction round when it stands just before it ("isn't rising", "nem terjed"). */
const NOT = String.raw`(?:n['’]t|(?<!\p{L})(?:not|no longer|never|nem|nicht|kein|no|pas|не))\s+(?:[\p{L}'’]+\s+){0,2}`;
const RISE = [
  String.raw`\brising\b|\bon the rise\b|trending up|taking off|gaining (?:traction|momentum|ground|popularity)`,
  String.raw`surging|soaring|fast[- ]growing|growing (?:fast|quickly|in popularity)|more and more popular`,
  "emelked|terjed(?!el)|egyre népszerűbb|berobban",
  "im kommen|nimmt zu|immer beliebter|steigend|auf dem Vormarsch",
  "en auge|en alza|al alza|cada vez más popular",
  "en hausse|en plein essor|de plus en plus populaire",
  "набира(?:ет|ют)|растёт|растет|всё популярнее|все популярнее",
  "上升|走红|越来越火|升温",
].join("|");
const FADE = [
  // Not a barber's "skin fades", a "dead hang" or a hair "dying" tutorial.
  String.raw`\bfading\b|\bfades? (?:out|away|fast|quickly)|declin`,
  String.raw`\b(?:is|are|now|already|slowly|officially|basically) (?:dead|dying)\b|\bdying out\b`,
  String.raw`on (?:the|its) way out|past (?:its|their) peak`,
  "oversaturated|played out|outdated|losing (?:steam|momentum|popularity)",
  "kifull|lecseng|elavult|visszaes",
  "ebbt ab|lässt nach|veraltet",
  "en declive|pasad[oa]s? de moda",
  "en déclin|en perte de vitesse|dépassé",
  "угаса|теря(?:ет|ют) популярность|устарел",
  "过时|降温|退潮",
].join("|");
/** Said with a "not" of its own. */
const NO_LONGER = [
  "no longer (?:works?|trending|popular|rising)|már nem (?:népszerű|működik)|nicht mehr (?:beliebt|im Trend)",
  "ya no (?:funciona|es tendencia)|ne (?:marche|fonctionne) plus|больше не (?:работает|популяр)|不再流行",
].join("|");
const RISING = new RegExp(RISE, "iu");
const FADING = new RegExp(`${FADE}|${NO_LONGER}`, "iu");
const NOT_RISING = new RegExp(`${NOT}(?:${RISE})`, "giu");
const NOT_FADING = new RegExp(`${NOT}(?:${FADE})`, "giu");

/** Pure: what a text says about where a thing is going; null when it says neither, or both. */
export function directionIn(text: string): "rising" | "fading" | null {
  const up = RISING.test(text.replace(NOT_RISING, " "));
  const down = FADING.test(text.replace(NOT_FADING, " "));
  return up === down ? null : up ? "rising" : "fading";
}

/** Pure: a text without the thing's own name: "Rising dough" says nothing about where it goes. */
const besides = (name: string, text: string): string =>
  // The name has lost its quote marks, so the text does too: a "fading light" shot isn't fading.
  text
    .replace(QUOTE_MARKS, "")
    .replace(new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "giu"), " ");

/** Pure: whether a day is written in a text, as a date or in words in any of the app's languages. */
export function dayStands(day: string, text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(dayMs(day))) return false;
  if (text.includes(day)) return true;
  // The same day of another year is another day.
  const years: string[] = text.match(/\b20\d{2}\b/g) ?? [];
  if (years.length > 0 && !years.includes(day.slice(0, 4))) return false;
  const date = new Date(dayMs(day));
  const d = date.getUTCDate();
  const low = text.toLowerCase();
  if (low.includes(`${date.getUTCMonth() + 1}月${d}日`)) return true;
  for (const locale of ALL_LOCALES) {
    for (const month of ["long", "short"] as const) {
      const parts = new Intl.DateTimeFormat(locale, { month, day: "numeric", timeZone: "UTC" });
      const word = parts
        .formatToParts(date)
        .find((p) => p.type === "month")
        ?.value.toLowerCase()
        .replace(/\.$/, "");
      if (!word || !/\p{L}{3}/u.test(word)) continue;
      const w = `${word}\\p{L}*\\.?`;
      const n = `${d}(?:st|nd|rd|th|\\.|-?[aáeé]n)?`;
      if (new RegExp(`(?<!\\p{L})${w} ${n}(?!\\d)|(?<!\\d)${n} (?:de |of )?${w}`, "iu").test(low)) {
        return true;
      }
    }
  }
  return false;
}

const FIGURE = /\d+(?:[.,]\d+)*/g;
/** Words the product never uses for what others report: a promise nobody can keep. */
const PROMISE = /\bviral|virál|vírus|вирус|\bproven\b|guarantee|garant|гарант|病毒式|爆款|保证/iu;

/** Everyday names of a country that a language's own list doesn't carry. */
const COUNTRY_WORDS: Readonly<Record<string, RegExp>> = {
  HU: /\bhungarian|\bmagyar|\bungarisch/iu,
  US: /\bU\.?S\.?A?\b|\bAmerican/u,
  GB: /\bUK\b|\bBritish|\bBritain/u,
  DE: /\bgerman\b|\bdeutsch/iu,
  AT: /\baustrian|österreich/iu,
  ES: /\bspanish|\bespañol/iu,
  FR: /\bfrench|\bfrançais/iu,
};

/** Pure: whether a page is about a country: it names it, or stands on its own addresses (.hu). */
export function aboutCountry(country: string, text: string, urls: readonly string[]): boolean {
  if (COUNTRY_WORDS[country]?.test(text)) return true;
  const own = `.${country === "GB" ? "uk" : country.toLowerCase()}`;
  if (urls.some((u) => hostOf(u)?.endsWith(own))) return true;
  const low = text.toLowerCase();
  return ALL_LOCALES.some((l) => {
    const name = new Intl.DisplayNames([l], { type: "region", fallback: "none" }).of(country);
    return name !== undefined && low.includes(name.toLowerCase());
  });
}

/** Pure: rising, fading, or seen with its direction not known. */
export function directionOf(
  sources: readonly (Pick<MarketSource, "site" | "dated" | "says"> & { text?: string })[],
  firstSeen: string | null,
  today: string,
): MarketDirection {
  if (firstSeen !== null && daysBetween(firstSeen, today) > MARKET_RULES.max_age_days) {
    return "fading";
  }
  const sites = new Set<string>();
  const texts = new Set<string>();
  for (const s of sources) {
    if (s.says !== "rising" || s.dated === null) continue;
    if (daysBetween(s.dated, today) > MARKET_RULES.rising_days) continue;
    // The same words on two sites are one report, printed twice.
    const words = overlapWords(s.text ?? s.site).join(" ");
    if (texts.has(words)) continue;
    texts.add(words);
    sites.add(s.site);
  }
  const rising = sites.size >= MARKET_RULES.rising_sites;
  const fading = sources.some((s) => s.says === "fading" && s.dated !== null);
  // Two reports against each other: nobody knows which way it goes.
  if (rising && fading) return "seen";
  return rising ? "rising" : fading ? "fading" : "seen";
}

/** Pure: an item as it stands on a later day: what was first seen over a week ago is fading by then. */
export const asOf = <T extends Pick<MarketItem, "direction" | "first_seen">>(
  item: T,
  today: string,
): T =>
  item.first_seen !== null && daysBetween(item.first_seen, today) > MARKET_RULES.max_age_days
    ? { ...item, direction: "fading" }
    : item;

export type CheckedClaim = { ok: true; item: MarketItem } | { ok: false; why: string };

/** Pure: one claim against what the search returned: the item it makes, or why it is left out. */
export function checkClaim(
  claim: MarketClaim,
  ctx: { results: readonly MarketResult[]; trade: string; country: string; today: string },
): CheckedClaim {
  const no = (why: string): CheckedClaim => ({ ok: false, why });
  const kind = MARKET_KINDS.find((k) => k === claim.kind);
  if (!kind) return no("kind");
  const name = claim.name.replace(/\s+/g, " ").trim();
  const how = claim.how.replace(/\s+/g, " ").trim();
  if (name.length < 3 || name.length > TREND_RULES.max_name_chars) return no("name");
  if (how.length < TREND_RULES.min_format_chars || how.length > MARKET_RULES.max_how_chars) {
    return no("how");
  }
  for (const t of [name, how]) {
    if (LINK.test(t)) return no("link");
    if (HANDLE.test(t)) return no("handle");
    if (PROMISE.test(t)) return no("promise");
  }

  // Only pages the search returned, and of those only the ones whose text names it.
  const byUrl = new Map(ctx.results.filter((r) => !isBlocked(r.url)).map((r) => [r.url, r]));
  const quoted = new Map<string, string[]>();
  for (const c of claim.cited) {
    if (byUrl.has(c.url)) quoted.set(c.url, [...(quoted.get(c.url) ?? []), c.text]);
  }
  const standing = [...quoted].flatMap(([url, texts]) => {
    const r = byUrl.get(url)!;
    const text = texts.join(" ");
    const site = siteOf(url);
    if (site === null || !nameStands(name, `${text} ${r.title}`)) return [];
    // Words speak for the thing only when they name it: "coffee prices soar" under a title
    // about something else says nothing about it, nor does a list's own title.
    const says =
      (nameStands(name, text) ? directionIn(besides(name, text)) : null) ??
      (nameStands(name, r.title) ? directionIn(besides(name, r.title)) : null);
    return [{ ...r, site, text, says }];
  });
  // The ones that say where it is going are the ones shown.
  standing.sort((a, b) => Number(a.says === null) - Number(b.says === null));
  if (standing.length === 0) return no("no_text");
  // Every page that names it is dated, and none of them lately. An undated one is shown as that.
  if (
    standing.every(
      (s) => s.dated !== null && daysBetween(s.dated, ctx.today) > MARKET_RULES.old_page_days,
    )
  ) {
    return no("old");
  }

  // The link rule knows a few endings only; these are the pages at hand (".hu").
  const words = `${name} ${how}`.toLowerCase();
  if (standing.some((s) => words.includes(s.site))) return no("link");

  const all = standing.map((s) => `${s.text} ${s.title}`).join(" ");
  const figures = new Set(all.match(FIGURE) ?? []);
  if ([...`${name} ${how}`.matchAll(FIGURE)].some((m) => !figures.has(m[0]))) return no("figure");
  const quotes = standing.map((s) => ({ ref: s.url, text: s.text }));
  // A sentence shorter than the run is the page's own when all of it is.
  const n = Math.min(MARKET_RULES.borrowed_words, overlapWords(how).length);
  if (findBorrowings(how, borrowedIndex(quotes, n), n).length > 0) return no("copied");

  const seen = claim.first_seen.slice(0, 10);
  const firstSeen =
    seen <= ctx.today && standing.some((s) => dayStands(seen, s.text)) ? seen : null;

  let scope = MARKET_SCOPES.find((s) => s === claim.scope) ?? "general";
  // How near it is, is read off the page as well: what doesn't name the trade is general.
  if (scope === "trade" && !tradeOf(ctx.trade).words.test(all)) scope = "general";
  const urls = standing.map((s) => s.url);
  if (scope === "country" && !aboutCountry(ctx.country, all, urls)) scope = "general";

  return {
    ok: true,
    item: {
      kind,
      name,
      how,
      platform: MARKET_PLATFORMS.find((p) => p === claim.where) ?? "any",
      scope,
      direction: directionOf(standing, firstSeen, ctx.today),
      first_seen: firstSeen,
      sources: standing.slice(0, MARKET_RULES.max_sources).map((s) => ({
        url: s.url,
        title: s.title.replace(/\s+/g, " ").trim().slice(0, 160),
        site: s.site,
        dated: s.dated,
        says: s.says,
      })),
    },
  };
}

/** Pure: every claim checked, each thing once; how many were left out, and why. */
export function checkClaims(
  claims: readonly MarketClaim[],
  ctx: Parameters<typeof checkClaim>[1],
): {
  items: MarketItem[];
  left_out: Record<string, number>;
  dropped: { name: string; why: string }[];
} {
  const items: MarketItem[] = [];
  const left_out: Record<string, number> = {};
  const dropped: { name: string; why: string }[] = [];
  for (const claim of claims) {
    const out = checkClaim(claim, ctx);
    const twice = out.ok && items.some((i) => sameThing(i.name, out.item.name));
    if (!out.ok || twice || items.length >= MARKET_RULES.max_items) {
      const why = out.ok ? (twice ? "twice" : "too_many") : out.why;
      left_out[why] = (left_out[why] ?? 0) + 1;
      // For the log: never a creator's handle or an address.
      const named = why !== "handle" && why !== "link";
      dropped.push({ name: named ? claim.name.slice(0, 80) : "", why });
    } else items.push(out.item);
  }
  return { items, left_out, dropped };
}

/** Pure: whether two names are the same thing. */
export const sameThing = (a: string, b: string): boolean =>
  overlapWords(a).join(" ") === overlapWords(b).join(" ");

const RANK = { rising: 0, seen: 1, fading: 2, trade: 0, country: 1, general: 2 } as const;
/** Pure: rising first, and the business's own trade before its country before everything else. */
export const nearestFirst = (
  a: Pick<MarketItem, "direction" | "scope">,
  b: Pick<MarketItem, "direction" | "scope">,
): number => RANK[a.direction] - RANK[b.direction] || RANK[a.scope] - RANK[b.scope];
