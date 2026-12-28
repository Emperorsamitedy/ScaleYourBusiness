// ScaleX looks for the business's own pages elsewhere (task 121 of
// TASKS-TEDI, specs/own-pages-v1.md): Instagram, Facebook, TikTok, YouTube,
// LinkedIn and its place on Google Maps.
//
// In this order, the surest first:
//   1. the links and the declared data on the business's own website: its
//      front page, and its contact page when the front page gave no town or no
//      page;
//   2. for the platforms the site doesn't link to, the web search ScaleX
//      already has (lib/research/live), with the name, the town and the
//      country: at most MAX_SEARCHES a look.
// The platforms' own pages are never opened (specs/social-profiles-v1.md): a
// search result is its address and its title. TikTok's public lookup gives a
// name, and says when there is no such account.
//
// No model reads any of it: the search's own call answers "done", and its
// results are read by code. What is kept waits for the person's yes (./store).
// Once by itself, then at most weekly, under the research allowance.

import { and, eq, notInArray, or } from "drizzle-orm";
import { db } from "../../db";
import { ownPageLooks, ownPages } from "../../db/schema";
import { logSafeError } from "../core/log-safe";
import { withinRateLimit } from "../core/rate-limit";
import { env } from "../env";
import type { ResearchUsage, SearchProvider } from "../research/competitor";
import { withResearchAllowance } from "../research/competitor";
import { liveSearchProvider } from "../research/live";
import { liveFetcher, looker, oembedName } from "../research/social-check";
import { hostOf, onPlatform } from "../research/social-profiles";
import type { PageFetcher } from "../site/fetch";
import type { Business, Match, OwnPlatform } from "./rules";
import { OWN_PLATFORMS, choose, fromSearch, fromSite, pageLink } from "./rules";
import type { LookRow } from "./store";
import { claimLook, readKnown, settledPlatforms } from "./store";
import type { Declared } from "./town";
import { declaredOn, townInAddress } from "./town";

export const MAX_SEARCHES = 3;
const HITS = 10;
/** Looks that may search in a day, for every business together: an interview can be begun by anyone. */
export const LOOKS_ALL_PER_DAY = 40;

export interface Seams {
  fetcher?: PageFetcher;
  search?: SearchProvider;
  usage?: ResearchUsage;
  now?: () => Date;
}

function hasKey(): boolean {
  try {
    return env.ANTHROPIC_API_KEY !== "";
  } catch {
    return false;
  }
}

/** Pure: what is searched for, by the platforms still without a page. */
export function queriesFor(
  business: Business & { country: string },
  open: ReadonlySet<OwnPlatform>,
): string[] {
  if (business.town === null) return [];
  const who = [business.name, business.town, business.country]
    .map((w) => w.replace(/\s+/g, " ").trim().slice(0, 80))
    .join(" ");
  const rest = [
    open.has("tiktok") ? "TikTok" : null,
    open.has("youtube") ? "YouTube" : null,
    open.has("linkedin") ? "LinkedIn" : null,
  ].filter((w) => w !== null);
  return [
    open.has("instagram") ? `${who} Instagram` : null,
    open.has("facebook") ? `${who} Facebook` : null,
    rest.length > 0 ? `${who} ${rest.join(" ")}` : null,
  ]
    .filter((q) => q !== null)
    .slice(0, MAX_SEARCHES);
}

const LINKS = /<a\b[^>]*?[\s"'/]href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi;
const CONTACT = /contact|kontakt|kapcsolat|elerhetoseg|impressum|contacto|контакт|联系/i;

const hrefs = (html: string): string[] =>
  [...html.matchAll(LINKS)].map((m) => (m[1] ?? m[2] ?? m[3] ?? "").replace(/&amp;/g, "&").trim());

/** Pure: the site's own contact page among a page's links, or null. */
export function contactPage(html: string, at: string): string | null {
  for (const href of hrefs(html)) {
    let url: URL;
    try {
      url = new URL(href, at);
    } catch {
      continue;
    }
    if (hostOf(url.href) !== hostOf(at) || !/^https?:$/.test(url.protocol)) continue;
    url.hash = "";
    if (CONTACT.test(url.pathname) && url.href !== at) return url.href;
  }
  return null;
}

interface SiteRead {
  matches: Match[];
  town: string | null;
}

async function readSite(
  website: string,
  business: Business,
  open: ReturnType<typeof looker>,
): Promise<SiteRead> {
  const out: SiteRead = { matches: [], town: null };
  const take = (html: string) => {
    const said: Declared = declaredOn(html);
    out.town ??= said.town ?? null;
    for (const raw of [...hrefs(html), ...said.links]) {
      if (!/^(https?:)?\/\//i.test(raw)) continue;
      const link = pageLink(raw);
      if (link) out.matches.push(fromSite(link, business));
    }
    if (out.town === null) {
      const text = html
        .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " ")
        .replace(/<[^>]*>/g, "\n")
        .slice(0, 200_000);
      // Line by line: a post code with its town is an address wherever it stands.
      for (const line of text.split("\n")) {
        const t = line.trim();
        if (t.length < 6 || t.length > 160 || !/\d/.test(t)) continue;
        const town = townInAddress(t);
        if (town) {
          out.town = town;
          break;
        }
      }
    }
  };
  const front = await open(website);
  if (front.outcome !== "read") return out;
  take(front.html);
  if (out.matches.length === 0 || (out.town === null && business.town === null)) {
    const contact = contactPage(front.html, front.url);
    if (contact) {
      const page = await open(contact);
      if (page.outcome === "read") take(page.html);
    }
  }
  return out;
}

/** One look: read, search, weigh, and leave what was found waiting. Never throws. */
export async function runLook(
  args: { accountId: string; profileId: string; look: LookRow },
  seams: Seams = {},
): Promise<void> {
  const { accountId, profileId, look } = args;
  const now = seams.now ?? (() => new Date());
  let searches = 0;
  let town = look.town;
  const matches: Match[] = [];
  const failed = (event: string, error: unknown) =>
    console.warn(JSON.stringify({ event, account_id: accountId, ...logSafeError(error) }));
  try {
    const known = await readKnown(accountId, profileId);
    if (known.name === null || known.country === null || known.answer !== "open") return;
    const business: Business & { country: string } = {
      name: known.name,
      town: known.town,
      country: known.country,
    };
    const open = looker(seams.fetcher ?? liveFetcher, now);
    const settled = settledPlatforms(known);

    const host = known.website === null ? null : hostOf(known.website);
    if (known.website !== null && host !== null && host.includes(".")) {
      if (onPlatform(host)) {
        // Their "website" is a page on a platform: that page, and nothing is opened.
        const link = pageLink(known.website);
        if (link) matches.push(fromSite(link, business, "given"));
      } else {
        try {
          const site = await readSite(known.website, business, open);
          matches.push(...site.matches);
          business.town ??= site.town;
        } catch (error) {
          failed("own_pages_site_failed", error);
        }
      }
    }
    town = business.town;

    const unfound = new Set(
      OWN_PLATFORMS.filter((p) => !settled.has(p) && !matches.some((m) => m.platform === p)),
    );
    const queries = queriesFor(business, unfound);
    const search = seams.search ?? (hasKey() ? liveSearchProvider : null);
    if (queries.length > 0 && search !== null) {
      try {
        if (await withinRateLimit("own_pages:all", LOOKS_ALL_PER_DAY, 86_400_000)) {
          await withResearchAllowance(
            {
              accountId,
              callsNeeded: queries.length,
              now: now(),
              ...(seams.usage ? { usage: seams.usage } : {}),
            },
            async () => {
              for (const q of queries) {
                searches += 1;
                for (const hit of await search(q, HITS, accountId)) {
                  const link = pageLink(hit.url);
                  if (!link || !unfound.has(link.platform)) continue;
                  const match = fromSearch(link, hit.title, business);
                  if (match) matches.push(match);
                }
              }
            },
          );
        }
      } catch (error) {
        // What the site gave, and the searches that did answer, still stand.
        failed("own_pages_search_failed", error);
      }
    }

    const no = (p: OwnPlatform) =>
      new Set(
        known.pages
          .filter((r) => r.platform === p && (r.state === "declined" || r.state === "confirmed"))
          .map((r) => r.key),
      );
    const chosen: Match[] = [];
    for (const p of OWN_PLATFORMS) {
      if (settled.has(p)) continue;
      const own = matches.filter((m) => m.platform === p);
      const gone = no(p);
      if (p !== "tiktok") {
        chosen.push(...choose(own, gone));
        continue;
      }
      // TikTok says itself whether there is such an account, and its name.
      const seen: Match[] = [];
      for (const m of choose(own, gone)) {
        if (m.handle === null) {
          seen.push(m);
          continue;
        }
        const page = await open(`https://www.tiktok.com/oembed?url=${encodeURIComponent(m.url)}`);
        if (page.status === 400 || page.status === 404) continue;
        const name = page.outcome === "read" ? oembedName(page.html) : null;
        seen.push({ ...m, name: m.name ?? name?.slice(0, 80) ?? null });
      }
      chosen.push(...seen);
    }
    await keepWaiting(profileId, chosen);
  } catch (error) {
    failed("own_pages_failed", error);
  } finally {
    await db
      .update(ownPageLooks)
      .set({ finished_at: new Date().toISOString(), searches, town })
      .where(eq(ownPageLooks.id, look.id));
  }
}

/** What this look found takes the place of what an earlier one left waiting; a yes or a no stays. */
async function keepWaiting(profileId: string, chosen: readonly Match[]): Promise<void> {
  await db.transaction(async (tx) => {
    const waiting = and(eq(ownPages.profile_id, profileId), eq(ownPages.state, "waiting"));
    const keys = chosen.map((m) => m.key);
    await tx
      .delete(ownPages)
      .where(
        and(
          waiting,
          keys.length === 0
            ? undefined
            : or(
                notInArray(ownPages.key, keys),
                notInArray(ownPages.platform, [...new Set(chosen.map((m) => m.platform))]),
              ),
        ),
      );
    if (chosen.length === 0) return;
    await tx
      .insert(ownPages)
      .values(
        chosen.map((m) => ({
          profile_id: profileId,
          platform: m.platform,
          key: m.key,
          handle: m.handle,
          url: m.url,
          name: m.name,
          town: m.town,
          why: m.why,
          score: m.score,
        })),
      )
      .onConflictDoNothing();
  });
}

/** The look that starts by itself, once enough is known. Two reads when there is nothing to do. */
export async function lookByItself(
  accountId: string,
  profileId: string,
  seams: Seams = {},
): Promise<boolean> {
  const look = await claimLook(accountId, profileId, "itself", seams.now?.() ?? new Date());
  if (!look) return false;
  await runLook({ accountId, profileId, look }, seams);
  return true;
}
