// What the Competitors screen shows — feature 35. Read-only assembly of
// the stored facts: the list with when each was last read (or honestly
// not), their prices beside the owner's, and the recent changes.
//
// L-4b: what SYB words here (a read's problem, a change's sentence, a
// price gap, a row's note) is in the reader's language through `w`
// ("competitorsWords", English by default). Competitor and offer names
// are content, as given (rules 4 and 24); what is stored stays English.

import type { Money } from "../core/money";
import { nameHref, numbered } from "../intake/unnamed-row";
import type { ChangeFacts, ChangeFlag, CompetitorWords, ObservedRating } from "./changes";
import { changeIn, englishCompetitorWords } from "./changes";
import type { MatchBasis, OwnOffer, PriceGap } from "./compare";
import { matchOffer, priceGap } from "./compare";
import type { ExtractMethod } from "./extract";
import type { CompetitorRecord } from "./service";
import { loadCompetitors, loadOwnOffers, pagesOf, recentChanges } from "./service";

export type ReadState = "unread" | "read" | "partial" | "failed";

export interface CompetitorCard {
  id: string;
  name: string;
  /** Where one with no name yet gets it; absent once it has one (`name` then says what it is). */
  name_href?: string;
  url: string | null;
  listing_url: string | null;
  price_pages: string[];
  pages: number;
  read: { state: ReadState; at: string | null; problems: { url: string; reason: string }[] };
  offers_seen: number;
  rating: Pick<ObservedRating, "rating" | "best" | "count" | "url"> | null;
}

export interface PriceRow {
  competitor_id: string;
  competitor: string;
  key: string;
  their_name: string;
  their_price: Money;
  from: boolean;
  method: ExtractMethod;
  url: string;
  yours: OwnOffer | null;
  basis: MatchBasis | null;
  gap: PriceGap | null;
  /** Why there is no gap, when there is a match. */
  note: string | null;
}

export interface ChangeRow {
  at: string;
  flag: ChangeFlag;
  sentence: string;
  competitor_id: string | null;
}

export interface CompetitorsView {
  competitors: CompetitorCard[];
  rows: PriceRow[];
  own_offers: OwnOffer[];
  changes: ChangeRow[];
  summary: { matched: number; below: number; above: number };
}

/**
 * What the last Ad Library read found for each listed competitor (the route
 * adds it from lib/research/niche): the screen's context before any price
 * is read. `searched` names the competitors that read looked for.
 */
export interface CompetitorAds {
  read_at: string | null;
  searched: string[];
  groups: {
    competitor_id: string;
    running_days: number;
    versions: number;
    active: boolean;
    started: string;
    platforms: string[];
    hook: string | null;
    offer: string | null;
  }[];
}

/** The reasons lib/competitors/read and lib/site/fetch store word for word: catalogue keys. */
const FIXED_REASONS = [
  "notAddress",
  "login",
  "deadline",
  "robotsUnread",
  "robotsNo",
  "redirectRobots",
  "redirectSite",
  "notPage",
  "unreachable",
  "couldntRead",
  "onlyHttp",
  "credentials",
  "private",
  "notWebAddress",
  "redirects",
] as const;

/** …and the ones that carry a figure or a host, with how to read it back out. */
const PATTERN_REASONS: readonly [
  string,
  RegExp,
  (m: RegExpMatchArray) => Record<string, string | number>,
][] = [
  ["cap", /^past the (\d+)-page limit per competitor$/, (m) => ({ pages: Number(m[1]) })],
  ["answered", /^the page answered (\d+)$/, (m) => ({ status: m[1]! })],
  ["timeout", /^no answer within (\d+) seconds$/, (m) => ({ seconds: Number(m[1]) })],
  ["resolve", /^"(.+)" doesn't resolve\. Is the address right\?$/, (m) => ({ host: m[1]! })],
  [
    "ports",
    /^only http\(s\) on the standard ports (\d+) and (\d+) can be read$/,
    (m) => ({ http: m[1]!, https: m[2]! }),
  ],
];

let fixedByText: Map<string, string> | null = null;

/**
 * A stored read problem in the reader's words (L-4b). A page's reason is
 * stored as the reader wrote it, in English (rule 4); one SYB knows is
 * said again from the catalogue — matched only when the catalogue's own
 * English gives back exactly the stored text — and anything else is shown
 * as stored.
 */
export function reasonIn(reason: string, w: CompetitorWords = englishCompetitorWords()): string {
  const en = englishCompetitorWords().tr;
  fixedByText ??= new Map(FIXED_REASONS.map((k) => [en(`reason.${k}`), k]));
  const fixed = fixedByText.get(reason);
  if (fixed) return w.tr(`reason.${fixed}`);
  for (const [key, re, values] of PATTERN_REASONS) {
    const m = reason.match(re);
    if (m && en(`reason.${key}`, values(m)) === reason) return w.tr(`reason.${key}`, values(m));
  }
  return reason;
}

/** Pure: how the last read went. */
export function readStateOf(
  c: CompetitorRecord,
  w: CompetitorWords = englishCompetitorWords(),
): CompetitorCard["read"] {
  if (!c.status) return { state: "unread", at: null, problems: [] };
  const problems = c.status.pages
    .filter((p) => p.outcome !== "read")
    .map((p) => ({
      url: p.url,
      reason: p.reason === null ? w.tr("reason.couldntRead") : reasonIn(p.reason, w),
    }));
  const read = c.status.pages.length - problems.length;
  const state: ReadState = read === 0 ? "failed" : problems.length > 0 ? "partial" : "read";
  return { state, at: c.status.read_at, problems };
}

/** Pure: what each competitor with no name is called, by id: numbered, so no two read the same. */
export function namelessOf(
  list: readonly Pick<CompetitorRecord, "id" | "name">[],
  w: CompetitorWords = englishCompetitorWords(),
): Map<string, string> {
  const none = list.filter((c) => !c.name);
  return new Map(none.map((c, i) => [c.id, numbered(w.tr("unnamed"), i + 1, none.length)]));
}

/** Pure: every observed offer beside the owner's matching one. */
export function priceRows(
  list: readonly CompetitorRecord[],
  own: readonly OwnOffer[],
  w: CompetitorWords = englishCompetitorWords(),
): PriceRow[] {
  const rows: PriceRow[] = [];
  const nameless = namelessOf(list, w);
  for (const c of list) {
    for (const o of c.offers?.offers ?? []) {
      const match = matchOffer(o, own, c.matches[o.key]);
      const yours = match?.offer ?? null;
      const gap = yours?.price ? priceGap(o.price, yours.price, w) : null;
      rows.push({
        competitor_id: c.id,
        competitor: nameless.get(c.id) ?? c.name ?? "",
        key: o.key,
        their_name: o.name,
        their_price: o.price,
        from: o.from,
        method: o.method,
        url: o.url,
        yours,
        basis: match?.basis ?? null,
        gap,
        note:
          yours === null
            ? null
            : yours.price === null
              ? w.tr("note.noPrice")
              : gap === null
                ? w.tr("note.currencies", {
                    theirs: o.price.currency,
                    yours: yours.price.currency,
                  })
                : null,
      });
    }
  }
  // Matched rows first, then by competitor and offer.
  return rows.sort(
    (a, b) =>
      Number(b.yours !== null) - Number(a.yours !== null) ||
      a.competitor.localeCompare(b.competitor) ||
      a.their_name.localeCompare(b.their_name),
  );
}

export { changeIn };

export async function buildCompetitorsView(
  profileId: string,
  w: CompetitorWords = englishCompetitorWords(),
): Promise<CompetitorsView> {
  const [all, own, changes] = await Promise.all([
    loadCompetitors(profileId),
    loadOwnOffers(profileId),
    recentChanges(profileId),
  ]);
  const list = all.filter((c) => c.tracked);
  const rows = priceRows(list, own, w);
  const gaps = rows.filter((r) => r.gap !== null);
  const nameless = namelessOf(list, w);
  return {
    competitors: list.map((c) => ({
      id: c.id,
      name: nameless.get(c.id) ?? c.name ?? "",
      ...(nameless.has(c.id) ? { name_href: nameHref(`competitors.${c.id}`) } : {}),
      url: c.url,
      listing_url: c.listing_url,
      price_pages: c.price_pages,
      pages: pagesOf(c).length,
      read: readStateOf(c, w),
      offers_seen: c.offers?.offers.length ?? 0,
      rating: c.rating
        ? { rating: c.rating.rating, best: c.rating.best, count: c.rating.count, url: c.rating.url }
        : null,
    })),
    rows,
    own_offers: own,
    changes: changes.map((ch) => {
      const meta = (ch.meta ?? {}) as {
        flag?: ChangeFlag;
        competitor_id?: string;
        facts?: ChangeFacts;
      };
      return {
        at: ch.at,
        flag: meta.flag ?? "CHANGED",
        sentence: changeIn(ch.detail, meta, w),
        competitor_id: meta.competitor_id ?? null,
      };
    }),
    summary: {
      matched: gaps.length,
      below: gaps.filter((r) => r.gap!.diff_minor < 0).length,
      above: gaps.filter((r) => r.gap!.diff_minor > 0).length,
    },
  };
}
