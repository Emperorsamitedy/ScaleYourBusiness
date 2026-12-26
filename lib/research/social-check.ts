// The social check: a business's own profiles, looked at from outside
// (task 69 of TASKS-TEDI, specs/social-profiles-v1.md).
//
// What it opens, and nothing else:
//   · the business's own website, once, for the links to its profiles;
//   · TikTok's public lookup of a profile address (oEmbed), which TikTok
//     offers for exactly this and which gives the name only;
//   · the business's own profile through a posting connection it already
//     made (./social-connected);
//   · the links in the bios, to see whether they open.
// No platform's profile page is ever opened: their robots.txt or their terms
// say no, and a no is respected. Every page goes through the competitor
// reader (robots.txt first, the hardened fetcher, an honest name).
//
// It runs when a person asks for it, never on a page view. The result is one
// fact, presence.social_check, superseded by the next run (rule 3). Nothing
// is written to any platform.

import { withAdvisoryLock } from "../../db/advisory-lock";
import { readListedPages } from "../competitors/read";
import type { RobotsRules } from "../competitors/robots";
import { createField } from "../core/field";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import { logSafeError } from "../core/log-safe";
import { PRESENCE_FIELDS } from "../presence/detect";
import { SITE_FIELDS } from "../presence/site";
import { readCurrentField, writeField } from "../profile/field-store";
import type { PageFetcher } from "../site/fetch";
import { createGuardedFetcher } from "../site/fetch";
import type { ResearchUsage } from "./competitor";
import { RESEARCH_CONFIDENCE, ResearchError, withResearchAllowance } from "./competitor";
import type { JsonLlm } from "./json-call";
import { liveJsonLlm } from "./json-call";
import { sameBusiness } from "./niche";
import type { Bio } from "./social-bios";
import { biosAsk, checkBios } from "./social-bios";
import type { ConnectedReader } from "./social-connected";
import { liveConnectedReader } from "./social-connected";
import type {
  BioJudgement,
  GivenProfile,
  SiteSeen,
  SocialFinding,
  SocialProfile,
} from "./social-profiles";
import {
  PLATFORM_NAME,
  SOCIAL_PLATFORMS,
  hostOf,
  profilesInAnswer,
  socialFindings,
  socialLinksOnPage,
} from "./social-profiles";

export const SOCIAL_CHECK_KEY = "presence.social_check";
/** Asked again within this, the last look is shown: nothing on a profile changes in a minute. */
export const LOOK_AGAIN_MS = 60_000;

export const SOCIAL_USER_AGENT =
  "SYB-ProfileCheck/1.0 (looks at a business's own site and links when it asks; honours robots.txt)";

export interface SocialCheck {
  /** What the fact sheet shows for the stored object, in English like every stored label. */
  label_raw: string;
  checked_at: string;
  site: SiteSeen | null;
  profiles: SocialProfile[];
  findings: SocialFinding[];
  judged: BioJudgement[];
  /** Whether every bio seen was judged; false when the day's research allowance was spent. */
  bios_judged: boolean;
}

const liveFetcher = createGuardedFetcher({
  userAgent: SOCIAL_USER_AGENT,
  timeoutMs: 8_000,
  maxBytes: 1_500_000,
});

interface Look {
  outcome: "read" | "refused" | "failed";
  /** The page's own answer, when it gave one. */
  status: number | null;
  html: string;
  /** Where the address led in the end. */
  url: string;
  at: string;
}

/** One address through the competitor reader, with the page's status and markup kept. */
function looker(fetcher: PageFetcher, now: () => Date) {
  const robotsCache = new Map<string, RobotsRules | { refused: string }>();
  return async (url: string): Promise<Look> => {
    let page: { url: string; status: number; html: string; type: string } | null = null;
    const [outcome] = await readListedPages({
      urls: [url],
      now,
      robotsCache,
      fetcher: async (u) => {
        const res = await fetcher(u);
        if (!new URL(u).pathname.endsWith("/robots.txt")) {
          page = { ...res, type: res.headers["content-type"] ?? "" };
        }
        return res;
      },
    });
    const got = page as { url: string; status: number; html: string; type: string } | null;
    // The reader is for web pages and turns a lookup's JSON away as its last
    // step, after robots.txt, the sign-in check and the status all agreed.
    const json =
      outcome?.outcome === "failed" && got?.status === 200 && /application\/json/i.test(got.type);
    const read = json || outcome?.outcome === "read";
    return {
      outcome: read ? "read" : (outcome?.outcome ?? "failed"),
      status: got?.status ?? null,
      html: read ? (got?.html ?? "") : "",
      url: got?.url ?? url,
      at: outcome?.fetched_at ?? now().toISOString(),
    };
  };
}

/** The name in TikTok's public lookup, or null when it gave none. */
export function oembedName(body: string): string | null {
  try {
    const name = (JSON.parse(body) as { author_name?: unknown }).author_name;
    return typeof name === "string" && name.trim() !== "" ? name.trim() : null;
  } catch {
    return null;
  }
}

const same = (a: { platform: string; handle: string }, b: { platform: string; handle: string }) =>
  a.platform === b.platform && a.handle.toLowerCase() === b.handle.toLowerCase();

const answeredText = async (profileId: string, key: string): Promise<string | null> => {
  const f = await readCurrentField<unknown>(profileId, key);
  return f?.status === "answered" && typeof f.value === "string" && f.value.trim() !== ""
    ? f.value.trim()
    : null;
};

/** What the check starts from: only what the person gave. */
export async function socialInputs(
  profileId: string,
): Promise<{ given: GivenProfile[]; website: string | null; name: string | null }> {
  const [social, website, name] = await Promise.all([
    answeredText(profileId, PRESENCE_FIELDS.social.field),
    answeredText(profileId, PRESENCE_FIELDS.website.field),
    answeredText(profileId, SITE_FIELDS.name.field),
  ]);
  const given = profilesInAnswer([social, website].filter((t) => t !== null).join("\n"));
  // A business whose "website" is its Facebook page has no site to read.
  const host = website ? hostOf(website) : null;
  const isProfile = website !== null && profilesInAnswer(website).length > 0;
  return {
    given,
    website: host !== null && host.includes(".") && !isProfile ? website : null,
    name,
  };
}

/** The last look, or null. */
export async function latestSocialCheck(profileId: string): Promise<SocialCheck | null> {
  const f = await readCurrentField<SocialCheck>(profileId, SOCIAL_CHECK_KEY);
  return f?.status === "answered" ? f.value : null;
}

export interface SocialCheckArgs {
  accountId: string;
  profileId: string;
  fetcher?: PageFetcher;
  connected?: ConnectedReader;
  llm?: JsonLlm;
  usage?: ResearchUsage;
  now?: () => Date;
}

/** Nothing to look at: no address given, no site to find one on, nothing connected. */
export class NothingToLookAt extends Error {}

export async function runSocialCheck(args: SocialCheckArgs): Promise<SocialCheck> {
  const now = args.now ?? (() => new Date());
  return withAdvisoryLock(
    `social-check:${args.profileId}`,
    async () => {
      const last = await latestSocialCheck(args.profileId);
      if (last && now().getTime() - Date.parse(last.checked_at) < LOOK_AGAIN_MS) return last;
      return look(args, now, last);
    },
    () => {
      throw new ResearchError("a look at these profiles is already running: give it a moment");
    },
  );
}

async function look(
  args: SocialCheckArgs,
  now: () => Date,
  last: SocialCheck | null,
): Promise<SocialCheck> {
  const { given, website, name } = await socialInputs(args.profileId);
  const open = looker(args.fetcher ?? liveFetcher, now);

  let site: SiteSeen | null = null;
  if (website) {
    const page = await open(website);
    // A page that builds its links in the browser shows none here: not seen, not absent.
    const noLinks = page.outcome === "read" && !/<a\b[^>]*\bhref/i.test(page.html);
    site = {
      url: page.url,
      outcome: noLinks ? "failed" : page.outcome,
      at: page.at,
      links: page.outcome === "read" ? socialLinksOnPage(page.html) : [],
    };
  }

  const at = now().toISOString();
  const profiles: SocialProfile[] = [];
  const put = (p: GivenProfile, from: SocialProfile["from"][number]) => {
    const held = profiles.find((o) => same(o, p));
    if (held) {
      if (!held.from.includes(from)) held.from.push(from);
    } else profiles.push({ ...p, from: [from], how: "closed", at, seen: {} });
  };
  for (const p of given) put(p, "answer");
  for (const l of site?.links ?? []) if (l.kind === "profile") put(l, "website");

  const read = await (args.connected ?? liveConnectedReader)(args.accountId, now());
  for (const c of read.profiles) {
    put({ platform: c.platform, handle: c.handle, url: c.url }, "connection");
    const held = profiles.find((o) => same(o, c))!;
    held.how = "connection";
    held.seen = c.seen;
  }
  for (const platform of read.failed) {
    for (const p of profiles) if (p.platform === platform) p.how = "failed";
  }

  const tiktoks = profiles.filter((p) => p.platform === "tiktok" && p.how !== "connection");
  for (const p of tiktoks) {
    // The connected account gave no @name: it is this one when the business gave only one.
    if (read.tiktok && tiktoks.length === 1) {
      p.how = "connection";
      p.seen = read.tiktok;
      continue;
    }
    const page = await open(`https://www.tiktok.com/oembed?url=${encodeURIComponent(p.url)}`);
    p.at = page.at;
    if (page.outcome === "read") {
      const shown = oembedName(page.html);
      p.how = shown === null ? "failed" : "public";
      if (shown !== null) p.seen = { name: shown };
    } else if (page.status === 400 || page.status === 404) {
      p.how = "public";
      p.seen = { not_found: true };
    } else p.how = "failed";
  }

  if (profiles.length === 0 && site === null) {
    throw new NothingToLookAt("no profile address, no website and no connection");
  }

  const opened: Record<string, boolean> = {};
  for (const link of new Set(profiles.map((p) => p.seen.link).filter((l) => l != null))) {
    const page = await open(link);
    // Only the page's own "not here" counts; a slow or guarded page is not called broken.
    if (page.outcome === "read") opened[link] = true;
    else if (page.status === 404 || page.status === 410) opened[link] = false;
  }

  const order = (p: SocialProfile) => SOCIAL_PLATFORMS.indexOf(p.platform);
  profiles.sort((a, b) => order(a) - order(b));

  const bios: Bio[] = profiles.flatMap((p) =>
    p.seen.bio?.trim() ? [{ platform: p.platform, bio: p.seen.bio.trim() }] : [],
  );
  const { judged, all } = await judgeBios(args, bios, last, now);

  const check: SocialCheck = {
    label_raw: "",
    checked_at: now().toISOString(),
    site,
    profiles,
    findings: socialFindings({
      profiles,
      site,
      siteHost: website ? hostOf(website) : null,
      nameFits: name === null ? null : (n) => sameBusiness(n, name),
      opened,
      judged,
      now: now(),
    }),
    judged,
    bios_judged: all,
  };
  check.label_raw = labelOf(check);
  await store(args.profileId, check, website ?? profiles[0]!.url);
  return check;
}

/** Pure: the fact sheet's line. It names only what was looked at, so a closed platform never reads as fine. */
export function labelOf(check: Pick<SocialCheck, "findings" | "profiles" | "site">): string {
  const looked = [
    ...check.profiles
      .filter((p) => p.how === "connection" || p.how === "public")
      .map((p) => PLATFORM_NAME[p.platform]),
    ...(check.site?.outcome === "read" ? ["the website's profile links"] : []),
  ];
  const n = check.findings.length;
  if (looked.length === 0 && n === 0) return "none of the profiles could be looked at";
  const things = n === 0 ? "nothing to fix" : n === 1 ? "1 thing to fix" : `${n} things to fix`;
  return looked.length === 0 ? things : `${things}, from ${[...new Set(looked)].join(", ")}`;
}

/** Bios already judged keep their judgement; the rest go to the model together, if the allowance lets them. */
async function judgeBios(
  args: SocialCheckArgs,
  bios: readonly Bio[],
  last: SocialCheck | null,
  now: () => Date,
): Promise<{ judged: BioJudgement[]; all: boolean }> {
  const held = (last?.judged ?? []).filter((j) =>
    bios.some((b) => b.platform === j.platform && b.bio === j.bio),
  );
  const ask = bios.filter((b) => !held.some((j) => j.platform === b.platform));
  if (ask.length === 0) return { judged: held, all: true };
  try {
    const answer = await withResearchAllowance(
      {
        accountId: args.accountId,
        callsNeeded: 1,
        now: now(),
        ...(args.usage ? { usage: args.usage } : {}),
      },
      () => (args.llm ?? liveJsonLlm)(biosAsk(args.accountId, ask)),
    );
    const fresh = checkBios(answer, ask);
    return { judged: [...held, ...fresh], all: fresh.length === ask.length };
  } catch (error) {
    // The plain rules stand without it; the screen says the texts weren't read.
    console.warn(
      JSON.stringify({
        event: "social_bios_not_judged",
        account_id: args.accountId,
        ...logSafeError(error),
      }),
    );
    return { judged: held, all: false };
  }
}

async function store(profileId: string, check: SocialCheck, from: string): Promise<void> {
  const host = hostOf(from);
  await writeField(
    profileId,
    createField<SocialCheck>({
      id: fieldId(SOCIAL_CHECK_KEY),
      value: check,
      status: "answered",
      confidence: RESEARCH_CONFIDENCE,
      source: {
        kind: "web_research",
        researched_url: /^https?:/i.test(from) ? from : `https://${host}`,
      },
      observed_at: isoDateTime(check.checked_at),
      recorded_at: isoDateTime(check.checked_at),
      note: null,
    }),
  );
}
