// Which pages elsewhere are a business's own: the plain rules (task 121 of
// TASKS-TEDI, specs/own-pages-v1.md). Pure: no request, no database, no model.
//
// A candidate is an address and, from a web search, the result's title. The
// page itself is not opened (specs/social-profiles-v1.md: the platforms say
// no), so what is known of it is where its address stood, the name and the
// place in the title, and the @name. All of it is text to compare, never
// something to act on.

import type { SocialPlatform } from "../research/social-profiles";
import { PLATFORM_NAME, socialLink } from "../research/social-profiles";
import { anotherTown, anotherTownIn, fold, holdsTown, tight, townNames } from "./town";

export const OWN_PLATFORMS = [
  "instagram",
  "facebook",
  "tiktok",
  "youtube",
  "linkedin",
  "google",
] as const;
export type OwnPlatform = (typeof OWN_PLATFORMS)[number];

/** The platforms' own names: the same in every language. */
export const OWN_PLATFORM_NAME: Readonly<Record<OwnPlatform, string>> = {
  instagram: PLATFORM_NAME.instagram,
  facebook: PLATFORM_NAME.facebook,
  tiktok: PLATFORM_NAME.tiktok,
  youtube: PLATFORM_NAME.youtube,
  linkedin: PLATFORM_NAME.linkedin,
  google: "Google Business Profile",
};

export const isOwnPlatform = (v: unknown): v is OwnPlatform =>
  (OWN_PLATFORMS as readonly unknown[]).includes(v);

/**
 * What a match rests on: the business's own site links to it, the person gave
 * its address as their website, the same name in the same town, a name that
 * holds theirs (or the other way round) in the same town, or the name alone.
 * "said" is a page the person typed in themselves.
 */
export const WHYS = ["site", "given", "name_town", "part_town", "name", "said"] as const;
export type Why = (typeof WHYS)[number];

export interface PageLink {
  platform: OwnPlatform;
  /** One per page on a platform, whatever way its address is written. */
  key: string;
  handle: string | null;
  url: string;
  /** Read off the address itself: a Google Maps place carries its name. */
  name: string | null;
}

export interface Business {
  name: string;
  town: string | null;
}

export interface Match extends PageLink {
  town: string | null;
  why: Why;
  score: number;
}

const SCORE = { site: 100, same: 50, partly: 25, town: 30, handle: 10 } as const;
/** Less than the same name, or part of it with the town, is not shown. */
export const LEAST = 50;
/** Two matches this near each other are both shown: the person tells them apart. */
export const CLOSE = 15;
export const MOST_PER_PLATFORM = 2;

const decoded = (s: string): string => {
  try {
    return decodeURIComponent(s.replace(/\+/g, " "));
  } catch {
    return s;
  }
};

/** Pure: a business's place on Google Maps, or null: a route, a search or a street view is none. */
function googleLink(url: URL): PageLink | null {
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  const parts = url.pathname.split("/").filter(Boolean);
  const link = (key: string, address: string, name: string | null = null): PageLink => ({
    platform: "google",
    key,
    handle: null,
    url: address,
    name,
  });
  const here = `https://${url.hostname.toLowerCase()}${url.pathname}`;
  if (host === "g.page" && parts[0]) return link(`g.page/${parts.join("/").toLowerCase()}`, here);
  if ((host === "maps.app.goo.gl" && parts[0]) || (host === "goo.gl" && parts[0] === "maps")) {
    // A short address: its letters' case counts.
    return parts.length > (host === "goo.gl" ? 1 : 0)
      ? link(`${host}/${parts.join("/")}`, here)
      : null;
  }
  if (!/^(maps\.)?google\.(com|[a-z]{2}|co\.[a-z]{2}|com\.[a-z]{2})$/.test(host)) return null;
  const cid = url.searchParams.get("cid");
  if (cid && /^\d{5,25}$/.test(cid)) {
    return link(`cid/${cid}`, `https://www.google.com/maps?cid=${cid}`);
  }
  const at = parts[0] === "maps" ? 1 : 0;
  if (parts[at] !== "place" || !parts[at + 1]) return null;
  const name = decoded(parts[at + 1]!).trim();
  // Coordinates or a plus code are a point, not a business.
  if (!/\p{L}{2}/u.test(name) || /^[\d.,°'" NSEW+-]+$/.test(name)) return null;
  return link(
    `place/${tight(name)}`,
    `https://www.google.com/maps/place/${encodeURIComponent(name).replace(/%20/g, "+")}`,
    name,
  );
}

/** Pure: an address as a page on one of the six platforms, or null. A person's own profile is not one. */
export function pageLink(raw: string): PageLink | null {
  let url: URL;
  try {
    const t = raw.trim();
    url = new URL(
      /^[a-z][a-z0-9+.-]*:/i.test(t) ? t : t.startsWith("//") ? `https:${t}` : `https://${t}`,
    );
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const google = googleLink(url);
  if (google) return google;
  const link = socialLink(url.href);
  if (link === null || link.kind === "front_page" || link.kind === "theme") return null;
  const platform = link.platform as SocialPlatform;
  if (!isOwnPlatform(platform)) return null;
  if (platform === "linkedin" && !/^\/(company|school|showcase)\//i.test(url.pathname)) return null;
  if (link.kind === "unnamed") {
    return { platform, key: `link:${link.url}`, handle: null, url: link.url, name: null };
  }
  return {
    platform,
    key: link.handle.toLowerCase(),
    handle: link.handle,
    url: tidy(platform, link.handle, link.url),
    name: null,
  };
}

/** The page's own address: a post's or a video's leads to the account behind it. */
function tidy(platform: SocialPlatform, handle: string, url: string): string {
  const h = encodeURIComponent(handle);
  if (platform === "instagram") return `https://www.instagram.com/${h}/`;
  if (platform === "tiktok") return `https://www.tiktok.com/@${h}`;
  if (platform === "facebook" && !/^\d+$/.test(handle)) {
    // facebook.com/<name>/posts/1 is the Page's; /pages/<name>/<id> and /people/ keep their form.
    const first = new URL(url).pathname.split("/").filter(Boolean)[0]?.toLowerCase();
    if (first === handle.toLowerCase()) return `https://www.facebook.com/${h}`;
  }
  if (platform === "youtube" && /\/@[^/]+/.test(url)) return `https://www.youtube.com/@${h}`;
  if (platform === "linkedin") {
    return url.replace(/^(https?:\/\/[^/]+\/(?:company|school|showcase)\/[^/?#]+).*$/i, "$1");
  }
  return url;
}

/** What a search result's title says of the page. */
export interface Titled {
  name: string | null;
  /** The rest of the title: a place, a trade, or nothing. */
  rest: string[];
}

const TAIL =
  /\s*(?:[•·|–—-]\s*)?(?:on\s+)?(?:instagram|facebook|tiktok|youtube|linkedin|google maps)\b.*$/iu;
/** Parts of a title that are the platform's page, not the business. */
const PAGE_WORD =
  /^(?:home|about|photos?|videos?|posts?|reviews?|events?|shop|menu|services|log ?in|sign ?up|kezdolap|nevjegy|fotok|fenykepek|bejegyzesek|velemenyek|startseite|info|fotos|beitrage|bewertungen|inicio|publicaciones|opiniones|accueil|avis|publications|главная|фото|отзывы|首页|make your day|watch|\d[\d.,km ]*(?:likes?|followers?|kedveles|koveto).*)$/iu;

/** Pure: a search result's title taken apart. Its words are only compared and shown. */
export function readTitle(title: string): Titled {
  const line = title.replace(/\s+/g, " ").trim().slice(0, 200);
  const parts = line
    .replace(TAIL, "")
    .replace(/\(\s*@[^)]*\)/g, " ")
    .split(/\s*[|•·]\s*|\s+[–—-]\s+/u)
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter((p) => p !== "" && !PAGE_WORD.test(fold(p)));
  return { name: parts[0]?.slice(0, 80) ?? null, rest: parts.slice(1) };
}

/** Words that come with a name and are not it. */
const NOT_THE_NAME =
  /^(?:kft|bt|zrt|nyrt|ev|gmbh|ug|kg|ohg|ek|mbh|sl|sa|slu|sarl|sas|sasu|eurl|srl|spa|ltd|limited|llc|inc|plc|co|company|bv|nv|sro|doo|ооо|ип|the|a|az|der|die|das|la|le|les|el|los|official|hivatalos|offiziell|oficial|officiel)$/;

const nameWords = (name: string, town: readonly string[]): string[] => {
  const all = fold(name).split(" ").filter(Boolean);
  const townWords = new Set(town.flatMap((t) => t.split(" ")));
  const kept = all.filter((w) => !NOT_THE_NAME.test(w) && !townWords.has(w));
  // "The Company", "Bath": a name made of nothing else is itself.
  return kept.length > 0 ? kept : all;
};

/** Pure: whether two names are one business's: the same, one inside the other, or neither. */
export function nameFit(shown: string, business: Business): "same" | "partly" | null {
  const town = business.town ? townNames(business.town) : [];
  const a = nameWords(shown, town);
  const b = nameWords(business.name, town);
  if (a.length === 0 || b.length === 0) return null;
  if (a.join("") === b.join("")) return "same";
  const [few, many] = a.length <= b.length ? [a, b] : [b, a];
  // "Bella" inside "Bella Vista Dental" is somebody else; "Bella Salon" inside "Bella Salon Pécs Hair" is not.
  const more = many.length - few.length;
  const inside = few.every((w) => many.includes(w)) && more <= (few.length === 1 ? 1 : 3);
  return inside && few.join("").length >= 5 ? "partly" : null;
}

/** Pure: whether an @name spells the business's name, with anything around it. */
export function handleFit(handle: string, business: Business): boolean {
  const h = tight(handle);
  const n = nameWords(business.name, business.town ? townNames(business.town) : []).join("");
  return n.length >= 4 && h.includes(n);
}

/** Pure: a page found by its address on the business's own site: the surest there is. */
export function fromSite(
  link: PageLink,
  business: Business,
  why: "site" | "given" = "site",
): Match {
  const fits =
    (link.handle !== null && handleFit(link.handle, business)) ||
    (link.name !== null && nameFit(link.name, business) !== null);
  return { ...link, town: null, why, score: SCORE.site + (fits ? SCORE.handle : 0) };
}

/**
 * Pure: a page a web search gave, weighed; null when it isn't shown. The same
 * name in another town is another business, however well the name fits.
 */
export function fromSearch(link: PageLink, title: string, business: Business): Match | null {
  const said = readTitle(title);
  const town = business.town ? townNames(business.town) : [];
  const name = link.name ?? said.name;
  const fit = name === null ? null : nameFit(name, business);
  const byHandle = link.handle !== null && handleFit(link.handle, business);
  // A title with no name in it ("Instagram") leaves only the @name to go by.
  const same = fit === "same" || (name === null && byHandle);
  if (!same && fit === null) return null;

  const handle = link.handle === null ? "" : tight(link.handle);
  const spelled = nameWords(business.name, town).join("");
  const rest = handle.includes(spelled) ? handle.replace(spelled, "") : "";
  const everything = [name ?? "", ...said.rest].join(" ");
  const here =
    town.length > 0 &&
    (holdsTown(everything, town) || town.some((t) => t.length >= 4 && rest.includes(tight(t))));
  if (!here) {
    if (anotherTown(everything, town) !== null || anotherTownIn(rest, town)) return null;
    // Facebook writes a Page's place after its name: one that isn't ours is somebody else's.
    if (link.platform === "facebook" && town.length > 0 && said.rest.length > 0) return null;
  }
  const score =
    (same ? SCORE.same : SCORE.partly) + (here ? SCORE.town : 0) + (byHandle ? SCORE.handle : 0);
  if (score < LEAST) return null;
  return {
    ...link,
    name,
    town: here ? business.town : null,
    why: !here ? "name" : same ? "name_town" : "part_town",
    score,
  };
}

/**
 * Pure: what to show for one platform. One, or two when they are close. What
 * the business's own site links to leaves the rest aside, and where one of its
 * links spells the name, one that doesn't (the site's builder) is left out.
 */
export function choose(matches: readonly Match[], declined: ReadonlySet<string>): Match[] {
  const once = new Map<string, Match>();
  for (const m of matches) {
    if (declined.has(m.key)) continue;
    const held = once.get(m.key);
    if (!held || m.score > held.score)
      once.set(m.key, { ...m, name: m.name ?? held?.name ?? null });
  }
  let left = [...once.values()].sort((a, b) => b.score - a.score);
  if (left.some((m) => m.score >= SCORE.site)) {
    left = left.filter((m) => m.score >= SCORE.site);
    const fitting = left.filter((m) => m.score > SCORE.site);
    if (fitting.length > 0) left = fitting;
  }
  const first = left[0];
  if (!first) return [];
  return left.filter((m) => first.score - m.score <= CLOSE).slice(0, MOST_PER_PLATFORM);
}

/** Pure: an address as it is read aloud and kept in the answer: no https, no www, no last slash. */
export function shortAddress(url: string): string {
  const bare = url
    .replace(/^https?:\/\//i, "")
    .replace(/^www\./i, "")
    .replace(/\/$/, "");
  try {
    const read = decodeURIComponent(bare);
    // An address with a space or a comma in it couldn't be found again in the answer.
    return /[\s,;)"'<>]/.test(read) ? bare : read;
  } catch {
    return bare;
  }
}
