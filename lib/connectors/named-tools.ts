// The socials and tools a business said it uses and has not connected
// (TASKS-TEDI item 26): what the bell and the fact sheet remind about, and
// where on /connections each platform is connected.
//
// What they named and where it stands is the one list Getting started and
// /connections show (wanted-read.ts): one is reminded about while that list
// says it is left to connect, and the reminder was not put away. One that
// needs fixing has its own line in the bell. No model is asked.

import { and, eq, like } from "drizzle-orm";
import { db } from "../../db";
import { accountModules } from "../../db/schema";
import { instagramLoginEnv, postingServiceEnv } from "../env";
import type { PlatformStanding } from "./standing";
import type { WantedPlatform } from "./wanted";
import { WANTED_NAMES } from "./wanted";
import { readWanted } from "./wanted-read";

export const NAMED_PLATFORMS = [
  "shopify",
  "woocommerce",
  "stripe",
  "square",
  "ga4",
  "search_console",
  "google_business_reviews",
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

const row = (id: NamedPlatform) => () => `/connections?tab=read&focus=cn-src-${id}`;
const card = (id: string) => () => `/connections?tab=write&focus=${id}`;

/** Where each is connected on Connections; a card's own place opens its sign-in with it. */
export const PLATFORMS: Readonly<Record<NamedPlatform, { name: string; href: () => string }>> = {
  shopify: { name: WANTED_NAMES.shopify, href: row("shopify") },
  woocommerce: { name: WANTED_NAMES.woocommerce, href: row("woocommerce") },
  stripe: { name: WANTED_NAMES.stripe, href: row("stripe") },
  square: { name: WANTED_NAMES.square, href: row("square") },
  ga4: { name: WANTED_NAMES.ga4, href: row("ga4") },
  search_console: { name: WANTED_NAMES.search_console, href: row("search_console") },
  google_business_reviews: {
    name: WANTED_NAMES.google_business_reviews,
    href: card("cn-google-title"),
  },
  // Both by the posting service where this server has it. Without it, Instagram by its own
  // sign-in where this server has the app, else by Meta's. The page itself goes to the card
  // that stands in the row, when the business has a sign-in of its own (rows.ts standingCard).
  instagram: {
    name: WANTED_NAMES.instagram,
    href: () =>
      card(
        postingServiceEnv()
          ? "cn-posting-instagram-title"
          : instagramLoginEnv()
            ? "cn-instagram-title"
            : "cn-write-title-social",
      )(),
  },
  facebook: {
    name: WANTED_NAMES.facebook,
    href: () => card(postingServiceEnv() ? "cn-posting-facebook-title" : "cn-write-title-social")(),
  },
  tiktok: { name: WANTED_NAMES.tiktok, href: card("cn-tiktok-title") },
  meta_ads: { name: WANTED_NAMES.meta_ads, href: row("meta_ads") },
  google_ads: { name: WANTED_NAMES.google_ads, href: card("cn-gads-title") },
  tiktok_ads: { name: WANTED_NAMES.tiktok_ads, href: card("cn-ttads-title") },
};

/** Where one of the owner's own platforms is connected or put right; null while there is nothing to press. */
export function placeOf(p: Pick<WantedPlatform, "id" | "state">): string | null {
  if (!isNamedPlatform(p.id)) return null;
  // Its row opens with what went wrong and how it is put right.
  if (p.state === "needs_fixing") return row(p.id)();
  return p.state === "to_connect" ? PLATFORMS[p.id].href() : null;
}

export interface ConnectReminder {
  platform: NamedPlatform;
  name: string;
  href: string;
}

/** Pure: what to remind about: what is left to connect, less what was put away. */
export function remindersFor(
  wanted: readonly Pick<WantedPlatform, "id" | "state">[],
  putAway: ReadonlySet<string>,
): ConnectReminder[] {
  return wanted.flatMap(({ id, state }) =>
    state === "to_connect" && isNamedPlatform(id) && !putAway.has(id)
      ? [{ platform: id, name: PLATFORMS[id].name, href: PLATFORMS[id].href() }]
      : [],
  );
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
  /** Where every platform stands, when the caller has read it already. */
  standing?: PlatformStanding[] | Promise<PlatformStanding[]>,
): Promise<ConnectReminder[]> {
  const [wanted, switches] = await Promise.all([
    readWanted(accountId, profileId, standing),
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
  ]);
  return remindersFor(wanted, new Set(switches.map((s) => s.module.slice(SWITCH.length))));
}
