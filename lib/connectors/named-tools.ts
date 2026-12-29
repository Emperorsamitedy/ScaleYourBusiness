// The socials and tools a business said it uses and has not connected
// (TASKS-TEDI item 26): what the bell and the fact sheet remind about.
//
// What they said is read from the answers that name a platform: coded
// answers through ANSWER_CODES, which is data keyed by the bank's own codes
// (named-tools.test.ts holds every code to the bank), and the two written
// answers by the platform's own name, where the answer says it is used and
// not that it isn't (in-use.ts). A platform is reminded about only when
// a connection for it exists and is set up here (`offered`), none is held,
// and the reminder was not put away. No model is asked.

import { and, eq, inArray, isNull, like, or, sql } from "drizzle-orm";
import { db } from "../../db";
import { accountModules, channels, connections, fieldRecords } from "../../db/schema";
import { enumCode } from "../core/enum-value";
import {
  googleAdsEnv,
  instagramLoginEnv,
  postingServiceEnv,
  tiktokAdsEnv,
  tiktokPostingEnv,
} from "../env";
import type { ExecutionProviderId } from "../execution/scopes";
import { PRESENCE_FIELDS, namesPlatform } from "../presence/detect";
import { saidInUse } from "./in-use";
import { oneButtonOffer } from "./oauth/config";
import type { ProviderId } from "./scopes";
import { stillUsed } from "./wanted-names";
import { notNeeded } from "./wanted-read";

export const NAMED_PLATFORMS = [
  "shopify",
  "woocommerce",
  "stripe",
  "square",
  "ga4",
  "search_console",
  "instagram",
  "facebook",
  "tiktok",
  "meta_ads",
  "google_ads",
  "tiktok_ads",
] as const;
export type NamedPlatform = (typeof NAMED_PLATFORMS)[number];

export function isNamedPlatform(v: unknown): v is NamedPlatform {
  return typeof v === "string" && (NAMED_PLATFORMS as readonly string[]).includes(v);
}

interface PlatformRow {
  /** Its own name, the same in every language. */
  name: string;
  /** The connections that read or act on it: any one of them held is "connected". */
  providers: readonly (ProviderId | ExecutionProviderId)[];
  /** Whether it can be connected on this server at all. */
  offered: () => boolean;
  /** Its own card on Connections. */
  href: () => string;
}

const read = (id: ProviderId) => () => `/connections?tab=read&focus=cn-src-${id}`;
const write = (id: string) => () => `/connections?tab=write&focus=${id}`;
const always = () => true;

export const PLATFORMS: Readonly<Record<NamedPlatform, PlatformRow>> = {
  shopify: {
    name: "Shopify",
    providers: ["shopify", "shopify_write"],
    offered: always,
    href: read("shopify"),
  },
  woocommerce: {
    name: "WooCommerce",
    providers: ["woocommerce"],
    offered: always,
    href: read("woocommerce"),
  },
  stripe: { name: "Stripe", providers: ["stripe"], offered: always, href: read("stripe") },
  // Only by its own sign-in, where this server has it (wanted-read.ts openPlatforms).
  square: {
    name: "Square",
    providers: ["square"],
    offered: () => oneButtonOffer("square") !== null,
    href: read("square"),
  },
  ga4: { name: "Google Analytics", providers: ["ga4"], offered: always, href: read("ga4") },
  search_console: {
    name: "Google Search Console",
    providers: ["search_console"],
    offered: always,
    href: read("search_console"),
  },
  // Both by the posting service where this server has it. Without it, Instagram by its own
  // sign-in where this server has the app, else by Meta's. The page itself goes to the card
  // that stands in the row, when the business has a sign-in of its own (rows.ts standingCard).
  instagram: {
    name: "Instagram",
    providers: ["instagram_publish", "meta_publish", "instagram_service"],
    offered: always,
    href: () =>
      write(
        postingServiceEnv()
          ? "cn-posting-instagram-title"
          : instagramLoginEnv()
            ? "cn-instagram-title"
            : "cn-write-title-social",
      )(),
  },
  facebook: {
    name: "Facebook",
    providers: ["meta_publish", "facebook_service"],
    offered: always,
    href: () =>
      write(postingServiceEnv() ? "cn-posting-facebook-title" : "cn-write-title-social")(),
  },
  tiktok: {
    name: "TikTok",
    providers: ["tiktok_publish"],
    offered: () => tiktokPostingEnv() !== null,
    href: write("cn-tiktok-title"),
  },
  meta_ads: { name: "Meta Ads", providers: ["meta_ads"], offered: always, href: read("meta_ads") },
  google_ads: {
    name: "Google Ads",
    providers: ["google_ads"],
    offered: () => googleAdsEnv() !== null,
    href: write("cn-gads-title"),
  },
  tiktok_ads: {
    name: "TikTok Ads",
    providers: ["tiktok_ads"],
    offered: () => tiktokAdsEnv() !== null,
    href: write("cn-ttads-title"),
  },
};

/** A channel's platform lives under its own id: `channels.<id>.platform`. */
export const CHANNEL_PLATFORM = "channels.*.platform";

/** Coded answer → what it names. A code that names nothing connectable is not here. */
export const ANSWER_CODES: Readonly<
  Record<string, { vocabulary: string; codes: Readonly<Record<string, NamedPlatform>> }>
> = {
  "presence.platforms": {
    vocabulary: "ecommerce_platform",
    codes: {
      shopify: "shopify",
      woocommerce: "woocommerce",
      tiktok_shop: "tiktok",
      instagram_shop: "instagram",
      facebook_shop: "facebook",
    },
  },
  "revenue.payment.provider": {
    vocabulary: "payment_provider",
    codes: { stripe: "stripe", square: "square", shopify_payments: "shopify" },
  },
  "marketing.ad_platforms": {
    vocabulary: "marketing_channel",
    codes: {
      facebook_ads: "meta_ads",
      instagram_ads: "meta_ads",
      google_ads: "google_ads",
      tiktok_ads: "tiktok_ads",
    },
  },
  [CHANNEL_PLATFORM]: {
    vocabulary: "channel_platform",
    codes: {
      instagram: "instagram",
      facebook: "facebook",
      tiktok: "tiktok",
      shopify_shop: "shopify",
      meta_ads: "meta_ads",
      google_ads: "google_ads",
      tiktok_ads: "tiktok_ads",
    },
  },
};

/** The two written answers. */
const SOCIAL_FIELD = PRESENCE_FIELDS.social.field;
export const TOOLS_FIELD = "tooling.tools";

/**
 * Names that can only mean the tool, for the written "which tools" answer.
 * "Square" is an ordinary word, so it counts only as a coded answer.
 */
const TOOL_NAMES: Partial<Record<NamedPlatform, RegExp>> = {
  shopify: /\bshopify\b/iu,
  woocommerce: /\bwoo ?commerce\b/iu,
  stripe: /\bstripe\b/iu,
  ga4: /\b(?:google analytics|ga4)\b/iu,
  search_console: /\bsearch console\b/iu,
  meta_ads: /\b(?:meta|facebook) ads\b/iu,
  google_ads: /\bgoogle ads\b/iu,
  tiktok_ads: /\btiktok ads\b/iu,
};

const words = (v: unknown): string =>
  Array.isArray(v) ? v.map(words).join("\n") : typeof v === "string" ? v : "";

/** Pure: the platforms one answer says are used. */
export function namedIn(fieldKey: string, value: unknown): NamedPlatform[] {
  if (fieldKey === SOCIAL_FIELD) {
    return saidInUse(words(value), ["instagram", "facebook", "tiktok"] as const, namesPlatform);
  }
  if (fieldKey === TOOLS_FIELD) {
    return saidInUse(
      words(value),
      NAMED_PLATFORMS,
      (said, p) => TOOL_NAMES[p]?.test(said) === true,
    );
  }
  const key = /^channels\.[^.]+\.platform$/.test(fieldKey) ? CHANNEL_PLATFORM : fieldKey;
  const codes = ANSWER_CODES[key]?.codes;
  if (!codes) return [];
  const out = new Set<NamedPlatform>();
  for (const v of Array.isArray(value) ? value : [value]) {
    const code = enumCode(v);
    const platform = code !== null && Object.hasOwn(codes, code) ? codes[code] : undefined;
    if (platform) out.add(platform);
  }
  return [...out];
}

export interface ConnectReminder {
  platform: NamedPlatform;
  name: string;
  href: string;
}

/** Pure: what to remind about, in the table's order. */
export function remindersFor(i: {
  named: ReadonlySet<NamedPlatform>;
  /** Providers held, reading or acting, paused ones too: those have their own line. */
  held: ReadonlySet<string>;
  putAway: ReadonlySet<NamedPlatform>;
  offered?: (p: NamedPlatform) => boolean;
}): ConnectReminder[] {
  const offered = i.offered ?? ((p: NamedPlatform) => PLATFORMS[p].offered());
  return NAMED_PLATFORMS.filter(
    (p) =>
      i.named.has(p) &&
      !i.putAway.has(p) &&
      offered(p) &&
      !PLATFORMS[p].providers.some((id) => i.held.has(id)),
  ).map((p) => ({ platform: p, name: PLATFORMS[p].name, href: PLATFORMS[p].href() }));
}

/**
 * A reminder put away is a switch turned off in account_modules, the same
 * table every other per-business switch lives in; a missing row is "remind".
 */
const SWITCH = "connect_reminder:";

/** Puts one platform's reminder away for good, for this business. */
export async function putReminderAway(accountId: string, platform: NamedPlatform): Promise<void> {
  await db
    .insert(accountModules)
    .values({ account_id: accountId, module: `${SWITCH}${platform}`, enabled: false })
    .onConflictDoUpdate({
      target: [accountModules.account_id, accountModules.module],
      set: { enabled: false, updated_at: new Date().toISOString() },
    });
}

/** What this business said it uses, can connect here, and has not. */
export async function connectReminders(
  accountId: string,
  profileId: string,
): Promise<ConnectReminder[]> {
  const fixed = [
    ...Object.keys(ANSWER_CODES).filter((k) => k !== CHANNEL_PLATFORM),
    "marketing.advertising_status",
    SOCIAL_FIELD,
    TOOLS_FIELD,
  ];
  const [answers, spine, rows, switches, unneeded] = await Promise.all([
    db
      .select({ field: fieldRecords.field_key, value: fieldRecords.value })
      .from(fieldRecords)
      .where(
        and(
          eq(fieldRecords.profile_id, profileId),
          isNull(fieldRecords.superseded_at),
          // What the person said or said yes to, never what was read on a page or worked out.
          or(
            and(
              eq(fieldRecords.status, "answered"),
              sql`${fieldRecords.source} ->> 'kind' in ('owner_input', 'conversation')`,
            ),
            sql`${fieldRecords.source} ->> 'confirmed' = 'true'`,
          ),
          or(
            inArray(fieldRecords.field_key, fixed),
            like(fieldRecords.field_key, "channels.%.platform"),
          ),
        ),
      ),
    db.select({ id: channels.id }).from(channels).where(eq(channels.profile_id, profileId)),
    db
      .select({ provider: connections.provider, status: connections.status })
      .from(connections)
      .where(eq(connections.account_id, accountId)),
    db
      .select({ module: accountModules.module })
      .from(accountModules)
      .where(
        and(
          eq(accountModules.account_id, accountId),
          eq(accountModules.enabled, false),
          like(accountModules.module, `${SWITCH}%`),
        ),
      ),
    notNeeded(accountId),
  ]);
  // A channel taken off the list keeps its history; it is no longer in use.
  const live = new Set(spine.map((c) => `channels.${c.id}.platform`));
  const named = new Set(
    // Ads that stopped are not in use either.
    stillUsed(answers)
      .filter((a) => !a.field.startsWith("channels.") || live.has(a.field))
      .flatMap((a) => namedIn(a.field, a.value)),
  );
  return remindersFor({
    named,
    held: new Set(rows.filter((r) => r.status !== "disconnected").map((r) => r.provider)),
    // "I don't need this one" (wanted-read.ts) is not reminded about either.
    putAway: new Set(
      [...switches.map((s) => s.module.slice(SWITCH.length)), ...unneeded].filter(isNamedPlatform),
    ),
  });
}
