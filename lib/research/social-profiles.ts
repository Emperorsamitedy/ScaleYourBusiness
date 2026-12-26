// A business's own social profiles, seen from outside: the plain rules
// (task 69 of TASKS-TEDI, specs/social-profiles-v1.md). Pure: no request, no
// database, no model.
//
// Two halves. First, which profiles the business has: the addresses it gave
// and the ones its own website links to, never one ScaleX went looking for.
// Second, what is worth fixing, from what was actually seen: the links on the
// site, the names used, the bio, the link in the bio, the pictures and the
// day of the last post. A thing that was not seen gives no finding, only the
// reason it was not seen. Each finding carries what was seen, where and when.

export const SOCIAL_PLATFORMS = [
  "instagram",
  "facebook",
  "tiktok",
  "youtube",
  "linkedin",
  "x",
  "pinterest",
] as const;
export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number];

/** The platforms' own names: the same in every language. */
export const PLATFORM_NAME: Readonly<Record<SocialPlatform, string>> = {
  instagram: "Instagram",
  facebook: "Facebook",
  tiktok: "TikTok",
  youtube: "YouTube",
  linkedin: "LinkedIn",
  x: "X",
  pinterest: "Pinterest",
};

/** Platforms ScaleX has a connection for, so connecting lets it look. */
export const CONNECTABLE: ReadonlySet<SocialPlatform> = new Set([
  "instagram",
  "facebook",
  "tiktok",
]);

const HOSTS: Readonly<Record<SocialPlatform, RegExp>> = {
  instagram: /(^|\.)(instagram\.com|instagr\.am)$/i,
  facebook: /(^|\.)(facebook\.com|fb\.com)$/i,
  tiktok: /(^|\.)tiktok\.com$/i,
  youtube: /(^|\.)youtube\.com$/i,
  linkedin: /(^|\.)linkedin\.com$/i,
  x: /^((www|mobile)\.)?(x|twitter)\.com$/i,
  pinterest: /(^|\.)pinterest\.(com|[a-z]{2}|co\.uk|com\.[a-z]{2})$/i,
};

/** How people write the platforms' names in an answer, in the app's seven languages. */
const NAMES: Readonly<Record<SocialPlatform, RegExp>> = {
  instagram: /instagram|\binsta\b|\big\b|инстаграм|照片墙/iu,
  facebook: /facebook|\bfb\b|фейсбук|脸书|臉書/iu,
  tiktok: /tik\s?-?tok|тик\s?-?ток/iu,
  youtube: /youtube|\byt\b|ютуб|油管/iu,
  linkedin: /linked\s?-?in|линкедин|领英/iu,
  x: /twitter|твиттер|推特|(?:^|[\s,;(])x(?=\s*[:(@-])/iu,
  pinterest: /pinterest|пинтерест/iu,
};

/** First path parts that are a page of the platform's own, never a profile. */
const NOT_A_PROFILE: ReadonlySet<string> = new Set(
  (
    "p reel reels explore stories accounts share sharer sharer.php share.php dialog plugins tr " +
    "groups events watch hashtag intent home i search login signup about legal policies help pin " +
    "embed results playlist shorts feed marketplace gaming business privacy settings oembed tag " +
    "music discover foryou ads live messages policy policies.php story.php photo.php permalink.php"
  ).split(" "),
);

/** A shop theme ships with links to these: a link still there was never changed. */
const THEME_ACCOUNTS: ReadonlySet<string> = new Set([
  "shopify",
  "wix",
  "squarespace",
  "wordpress",
  "wordpressdotcom",
  "elementor",
  "yourprofile",
  "username",
  "yourusername",
]);

export type SocialLink =
  | { kind: "profile"; platform: SocialPlatform; handle: string; url: string }
  /** The platform's front page: the link names nobody. */
  | { kind: "front_page"; platform: SocialPlatform; url: string }
  /** The shop theme's own account, left in place. */
  | { kind: "theme"; platform: SocialPlatform; handle: string; url: string };

/** Pure: which platform a host belongs to, or null. */
export function platformOf(host: string): SocialPlatform | null {
  for (const p of SOCIAL_PLATFORMS) if (HOSTS[p].test(host)) return p;
  return null;
}

/** Pure: the address a profile is opened at. */
export function profileUrl(platform: SocialPlatform, handle: string): string {
  const h = encodeURIComponent(handle);
  switch (platform) {
    case "instagram":
      return `https://www.instagram.com/${h}/`;
    case "facebook":
      return /^\d+$/.test(handle)
        ? `https://www.facebook.com/profile.php?id=${h}`
        : `https://www.facebook.com/${h}`;
    case "tiktok":
      return `https://www.tiktok.com/@${h}`;
    case "youtube":
      return `https://www.youtube.com/@${h}`;
    case "linkedin":
      return `https://www.linkedin.com/company/${h}`;
    case "x":
      return `https://x.com/${h}`;
    case "pinterest":
      return `https://www.pinterest.com/${h}/`;
  }
}

const decode = (s: string): string => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

/** Pure: an address on one of the platforms as a link to a profile, or null. */
export function socialLink(raw: string): SocialLink | null {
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
  const platform = platformOf(url.hostname);
  if (platform === null) return null;
  const parts = url.pathname.split("/").filter(Boolean).map(decode);
  const clean = `https://${url.hostname.toLowerCase()}${url.pathname}`;
  if (parts.length === 0) return { kind: "front_page", platform, url: clean };
  let first = parts[0]!;
  let page = clean;
  if (platform === "facebook") {
    if (first === "profile.php") {
      const id = url.searchParams.get("id");
      if (!id || !/^\d+$/.test(id)) return null;
      first = id;
      page = profileUrl("facebook", id);
    } else if (first === "people" || first === "pages" || first === "pg") {
      const named = first === "pg" ? parts[1] : (parts[2] ?? parts[1]);
      if (!named) return null;
      first = named;
    }
  } else if (platform === "youtube") {
    if (first === "channel" || first === "c" || first === "user") {
      if (!parts[1]) return null;
      first = parts[1];
    } else if (!first.startsWith("@")) return null;
  } else if (platform === "linkedin") {
    if (!["company", "in", "school", "showcase"].includes(first) || !parts[1]) return null;
    first = parts[1];
  } else if (platform === "tiktok") {
    // A video's address carries its account: tiktok.com/@name/video/1.
    if (!first.startsWith("@")) return null;
  }
  const handle = first.replace(/^@/, "");
  if (handle === "" || NOT_A_PROFILE.has(handle.toLowerCase())) return null;
  if (THEME_ACCOUNTS.has(handle.toLowerCase())) {
    return { kind: "theme", platform, handle, url: page };
  }
  return { kind: "profile", platform, handle, url: page };
}

export interface GivenProfile {
  platform: SocialPlatform;
  handle: string;
  url: string;
}

const ADDRESS = /(?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s,;)"'<>]*)?/giu;
const HANDLE = /@([\p{L}\p{N}_.-]{2,60})/u;

/**
 * Pure: the profiles an answer names. An address on a platform counts, and
 * so does a platform's name with an @handle in the same part of the answer
 * ("Instagram: @bodza.hu, TikTok @bodza"). A platform named without a handle
 * gives nothing: ScaleX does not guess an address.
 */
export function profilesInAnswer(text: string): GivenProfile[] {
  const out: GivenProfile[] = [];
  const add = (p: GivenProfile) => {
    if (!out.some((o) => sameHandle(o, p))) out.push(p);
  };
  for (const part of text.split(/[\n,;|]+|\s\/\s|\s(?:and|és|und|y|et|и)\s/iu)) {
    let addressed = false;
    for (const m of part.matchAll(ADDRESS)) {
      const link = socialLink(m[0].replace(/[.)]+$/, ""));
      if (link?.kind === "profile") {
        addressed = true;
        add({ platform: link.platform, handle: link.handle, url: link.url });
      }
    }
    if (addressed) continue;
    const handle = HANDLE.exec(part)?.[1]?.replace(/[.-]+$/, "");
    if (!handle) continue;
    const named = SOCIAL_PLATFORMS.filter((p) => NAMES[p].test(part));
    for (const platform of named) add({ platform, handle, url: profileUrl(platform, handle) });
  }
  return out;
}

const sameHandle = (
  a: { platform: SocialPlatform; handle: string },
  b: { platform: SocialPlatform; handle: string },
) => a.platform === b.platform && a.handle.toLowerCase() === b.handle.toLowerCase();

const HREF = /<a\b[^>]*?\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;

/** Pure: the links to the platforms on a page of the business's own site, each once. */
export function socialLinksOnPage(html: string): SocialLink[] {
  const out: SocialLink[] = [];
  for (const m of html.matchAll(HREF)) {
    const href = (m[1] ?? m[2] ?? "").replace(/&amp;/g, "&").trim();
    if (!/^(https?:)?\/\//i.test(href)) continue;
    const link = socialLink(href);
    if (link === null) continue;
    const same = (o: SocialLink) =>
      o.kind === link.kind &&
      o.platform === link.platform &&
      ("handle" in o ? o.handle.toLowerCase() : "") ===
        ("handle" in link ? link.handle.toLowerCase() : "");
    if (!out.some(same)) out.push(link);
  }
  return out;
}

/* ── what was seen ── */

/** Where a profile's address came from. */
export type ProfileFrom = "answer" | "website" | "connection";

/**
 * How a profile was looked at. "connection": read through the account the
 * business connected. "public": the platform's own public lookup (TikTok's
 * oEmbed), which gives the name and nothing else. "closed": the platform does
 * not let ScaleX read a profile from outside. "failed": it did not answer.
 */
export type SeenHow = "connection" | "public" | "closed" | "failed";

/** A profile as it was seen. A field that was not seen is undefined; null means seen and empty. */
export interface ProfileSeen {
  name?: string | null;
  bio?: string | null;
  link?: string | null;
  has_picture?: boolean;
  has_cover?: boolean;
  /** The picture reduced to 64 bits (./social-picture), to compare two platforms'. */
  picture?: string | null;
  /** ISO instant of the newest post; null when nothing has been posted. */
  last_post_at?: string | null;
  /** The platform's public lookup knows no such profile. */
  not_found?: boolean;
}

export interface SocialProfile {
  platform: SocialPlatform;
  handle: string;
  url: string;
  from: ProfileFrom[];
  how: SeenHow;
  at: string;
  seen: ProfileSeen;
}

/** The business's own website, as far as the check read it. */
export interface SiteSeen {
  url: string;
  outcome: "read" | "refused" | "failed";
  at: string;
  links: SocialLink[];
}

/** What a model may say of one bio (./social-bios), after its quotes were checked. */
export interface BioJudgement {
  platform: SocialPlatform;
  /** The bio it was made on: a changed bio is judged again. */
  bio: string;
  says_what: boolean;
  /** Words misspelt in the bio, as they stand there. */
  mistakes: string[];
}

export const FINDING_CODES = [
  "not_found",
  "site_front_page",
  "site_theme_link",
  "site_other_profile",
  "site_not_linked",
  "handles_differ",
  "names_differ",
  "name_not_business",
  "bio_empty",
  "bio_no_offer",
  "bio_mistake",
  "link_missing",
  "link_elsewhere",
  "link_broken",
  "no_picture",
  "no_cover",
  "pictures_differ",
  "never_posted",
  "quiet",
] as const;
export type FindingCode = (typeof FINDING_CODES)[number];

export interface SocialFinding {
  code: FindingCode;
  /** The platforms it is about, in the platforms' order. */
  platforms: SocialPlatform[];
  /** What was seen, as it stood: a link, a name, a bio. Null when the finding is an absence. */
  seen: string | null;
  /** The page or profile it was seen on. */
  where: string;
  seen_at: string;
}

/** A profile with no new post for longer than this looks left behind. */
export const QUIET_DAYS = 30;
/** Two pictures' 64-bit prints further apart than this are different pictures. */
export const PICTURE_DISTANCE = 16;

/** Pure: how many of 64 bits differ between two prints (16 hex digits). */
export function pictureDistance(a: string, b: string): number {
  let bits = 0;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    let x = parseInt(a[i] ?? "0", 16) ^ parseInt(b[i] ?? "0", 16);
    for (; x > 0; x >>= 1) bits += x & 1;
  }
  return bits;
}

/** "bodza.hu", "bodza_hu" and "BodzaHU" are one handle: only letters and digits count. */
const plainHandle = (h: string) => h.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
/** A page's number or a channel's id is nobody's chosen name. */
const chosen = (h: string) => !/^\d+$/.test(h) && !/^UC[\w-]{20,}$/.test(h);
const plainName = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, "");

/** Pure: an address's host without www, or null. */
export function hostOf(raw: string): string | null {
  try {
    const t = raw.trim();
    return new URL(/^[a-z][a-z0-9+.-]*:/i.test(t) ? t : `https://${t}`).hostname
      .toLowerCase()
      .replace(/^www\./, "");
  } catch {
    return null;
  }
}

/** Link pages list the business's links: a bio link there is not a mistake. */
const LINK_PAGE =
  /(^|\.)(linktr\.ee|beacons\.ai|bio\.link|lnk\.bio|taplink\.cc|linkin\.bio|campsite\.bio|carrd\.co)$/i;

/**
 * Pure: what is worth fixing, from what was seen. Order: what sends a
 * visitor nowhere first, then what makes the business hard to recognise,
 * then what is empty or left behind.
 */
export function socialFindings(args: {
  profiles: readonly SocialProfile[];
  site: SiteSeen | null;
  /** The business's own website's host, or null. */
  siteHost: string | null;
  /** Whether a name reads as the business's own (1.1), or null when the business gave none. */
  nameFits: ((name: string) => boolean) | null;
  /** Links in a bio that were opened, and whether they opened. */
  opened: Readonly<Record<string, boolean>>;
  judged: readonly BioJudgement[];
  now: Date;
}): SocialFinding[] {
  const { profiles, site } = args;
  const out: SocialFinding[] = [];
  const add = (
    code: FindingCode,
    platforms: SocialPlatform[],
    seen: string | null,
    where: string,
    seen_at: string,
  ) => out.push({ code, platforms, seen, where, seen_at });

  for (const p of profiles) {
    if (p.seen.not_found) add("not_found", [p.platform], p.url, p.url, p.at);
  }

  if (site && site.outcome === "read") {
    for (const l of site.links) {
      if (l.kind === "front_page") add("site_front_page", [l.platform], l.url, site.url, site.at);
      if (l.kind === "theme") add("site_theme_link", [l.platform], l.url, site.url, site.at);
    }
    for (const p of profiles) {
      if (p.from.includes("website") || p.seen.not_found) continue;
      const other = site.links.find((l) => l.platform === p.platform);
      if (other === undefined) add("site_not_linked", [p.platform], null, site.url, site.at);
      else if (other.kind === "profile" && chosen(other.handle) && chosen(p.handle)) {
        add("site_other_profile", [p.platform], other.url, site.url, site.at);
      }
    }
  }

  // A site that links to another account is said once, above, not again as a second name.
  const mine = profiles.filter((p) => !p.seen.not_found && chosen(p.handle));
  const own = mine.filter(
    (p) =>
      p.from.some((f) => f !== "website") ||
      !mine.some((o) => o !== p && o.platform === p.platform),
  );
  if (new Set(own.map((p) => plainHandle(p.handle))).size > 1) {
    add(
      "handles_differ",
      own.map((p) => p.platform),
      own.map((p) => `${PLATFORM_NAME[p.platform]} @${p.handle}`).join(", "),
      own[0]!.url,
      own[0]!.at,
    );
  }
  const named = profiles.filter(
    (p) => typeof p.seen.name === "string" && p.seen.name.trim() !== "",
  );
  if (new Set(named.map((p) => plainName(p.seen.name!))).size > 1) {
    add(
      "names_differ",
      named.map((p) => p.platform),
      named.map((p) => `${PLATFORM_NAME[p.platform]}: ${p.seen.name!.trim()}`).join(", "),
      named[0]!.url,
      named[0]!.at,
    );
  }
  for (const p of named) {
    if (args.nameFits !== null && !args.nameFits(p.seen.name!)) {
      add("name_not_business", [p.platform], p.seen.name!.trim(), p.url, p.at);
    }
  }
  const pictured = profiles.filter((p) => typeof p.seen.picture === "string");
  const first = pictured[0];
  if (
    first &&
    pictured.some((p) => pictureDistance(first.seen.picture!, p.seen.picture!) > PICTURE_DISTANCE)
  ) {
    add(
      "pictures_differ",
      pictured.map((p) => p.platform),
      null,
      first.url,
      first.at,
    );
  }

  for (const p of profiles) {
    const s = p.seen;
    const one = [p.platform];
    if (s.link !== undefined) {
      const link = s.link?.trim() ?? "";
      if (link === "") add("link_missing", one, null, p.url, p.at);
      else if (args.opened[link] === false) add("link_broken", one, link, p.url, p.at);
      else if (args.siteHost !== null) {
        const host = hostOf(link);
        if (
          host !== null &&
          host !== args.siteHost &&
          !host.endsWith(`.${args.siteHost}`) &&
          !LINK_PAGE.test(host)
        ) {
          add("link_elsewhere", one, link, p.url, p.at);
        }
      }
    }
    if (s.bio !== undefined) {
      const bio = s.bio?.trim() ?? "";
      if (bio === "") add("bio_empty", one, null, p.url, p.at);
      else {
        const j = args.judged.find((x) => x.platform === p.platform && x.bio === bio);
        if (j && !j.says_what) add("bio_no_offer", one, bio, p.url, p.at);
        if (j && j.mistakes.length > 0) add("bio_mistake", one, j.mistakes.join(", "), p.url, p.at);
      }
    }
    if (s.has_picture === false) add("no_picture", one, null, p.url, p.at);
    if (s.has_cover === false) add("no_cover", one, null, p.url, p.at);
    if (s.last_post_at === null) add("never_posted", one, null, p.url, p.at);
    else if (s.last_post_at !== undefined) {
      const age = args.now.getTime() - Date.parse(s.last_post_at);
      if (age > QUIET_DAYS * 86_400_000) add("quiet", one, s.last_post_at, p.url, p.at);
    }
  }
  return out.sort((a, b) => FINDING_CODES.indexOf(a.code) - FINDING_CODES.indexOf(b.code));
}
