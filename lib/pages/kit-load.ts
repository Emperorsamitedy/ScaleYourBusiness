// Guided page set-up: reading what the kit is made of (./kit says what it is).
//
// The four facts come from the fact sheet as it stands: a fact counts only
// when it is answered or worked out, so "I don't know" and a skipped
// question are gaps here, not values (rule 5). The business type is a code
// on file; it is worded in the reader's language from the bank's own option
// labels, English when the language has none.
//
// What is already connected is read from the publishing connection the owner
// granted on Connections: its Page id, and its Instagram account id or none.
// Reads only. No request goes to a platform from here, and no model is called.

import { loadFactWords } from "../bank/words";
import { listChannels } from "../content/plan";
import { metaAssets, postingServiceAssets } from "../content/publish";
import { contentWatchUntil } from "../content/watch";
import type { Facts } from "../core/own-words";
import { kindFor, wordsFor } from "../core/own-words";
import type { AppLocale } from "../i18n/locales";
import { readChoices } from "../profile/choices";
import { readCurrentField } from "../profile/field-store";
import type { KitFacts, PageKit } from "./kit";
import { KIT_FIELDS, pageKit } from "./kit";
import type { GoogleKit, PlaceFacts, SocialKit } from "./places";
import { PLACE_FIELDS, googleKit, tiktokKit, xKit } from "./places";

/** A fact's value when the fact sheet holds one; null for unknown, skipped and unasked. */
async function held(profileId: string, key: string): Promise<unknown> {
  const field = await readCurrentField<unknown>(profileId, key);
  if (!field || (field.status !== "answered" && field.status !== "inferred")) return null;
  return field.value ?? null;
}

const text = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v : null);

/**
 * The kind of business in words, for a page customers read: what the owner
 * wrote, or the option they picked by its name. "Other" with nothing written
 * says nothing, so it is a gap. What their words are nearest to is never said:
 * it isn't what they wrote.
 */
export async function businessTypeWords(
  facts: Facts,
  field: string,
  locale: AppLocale,
): Promise<string | null> {
  const own = wordsFor(field, facts);
  if (own !== null) return own;
  const kind = kindFor(field, facts);
  if (kind === null) return null;
  const [words, english] = await Promise.all([loadFactWords(locale), loadFactWords("en")]);
  return (
    words.value(field, kind.code) ?? english.value(field, kind.code) ?? kind.code.replace(/_/g, " ")
  );
}

export async function loadKitFacts(profileId: string, locale: AppLocale): Promise<KitFacts> {
  const [name, description, type, website] = await Promise.all([
    held(profileId, KIT_FIELDS.name.field),
    held(profileId, KIT_FIELDS.description.field),
    readChoices(profileId, [KIT_FIELDS.business_type.field]),
    held(profileId, KIT_FIELDS.website.field),
  ]);
  return {
    name: text(name),
    description: text(description),
    business_type: await businessTypeWords(type, KIT_FIELDS.business_type.field, locale),
    website: text(website),
  };
}

/** The Page kit's facts plus what a Business Profile needs. */
export async function loadPlaceFacts(profileId: string, locale: AppLocale): Promise<PlaceFacts> {
  const [base, address, hours, visit] = await Promise.all([
    loadKitFacts(profileId, locale),
    held(profileId, PLACE_FIELDS.postal_address.field),
    held(profileId, PLACE_FIELDS.opening_hours.field),
    held(profileId, PLACE_FIELDS.customers_visit.field),
  ]);
  return {
    ...base,
    postal_address: text(address),
    opening_hours: text(hours),
    customers_visit: typeof visit === "boolean" ? visit : null,
  };
}

export interface PageSetupView {
  kit: PageKit;
  /** G-5: the other places customers look, each made by the owner on the platform's own site. */
  google: GoogleKit;
  x: SocialKit;
  tiktok: SocialKit;
  /** What the publishing connection holds today. */
  connected: {
    /** A Facebook Page is connected for publishing. */
    page: boolean;
    /** That Page's Instagram business account is connected too. */
    instagram: boolean;
  };
  /**
   * G-5: the first three posts. They are planned onto the fact sheet's Facebook
   * or Instagram channels, so the count says whether there is one to plan onto.
   */
  first_posts: {
    channels: number;
    /** While the watch holds proposing back (rule 15), the day it ends; null when it doesn't. */
    watching_until: string | null;
  };
}

/** The guide's data for one business. */
export async function loadPageSetup(
  accountId: string,
  profileId: string,
  locale: AppLocale,
): Promise<PageSetupView> {
  const [facts, assets, service, channelList, watchingUntil] = await Promise.all([
    loadPlaceFacts(profileId, locale),
    // A connection that cannot be read (a credential from another key) is "not connected" here:
    // the guide still shows, and Connections says what is wrong with the connection itself.
    metaAssets(accountId).catch(() => null),
    postingServiceAssets(accountId).catch(() => null),
    listChannels(profileId),
    contentWatchUntil(profileId),
  ]);
  return {
    kit: pageKit(facts),
    google: googleKit(facts),
    x: xKit(facts),
    tiktok: tiktokKit(facts),
    connected: {
      page: assets !== null || (service?.facebook ?? null) !== null,
      instagram:
        (assets !== null && assets.ig_user_id !== null) || (service?.instagram ?? null) !== null,
    },
    first_posts: {
      channels: channelList.filter((c) => c.platform === "facebook" || c.platform === "instagram")
        .length,
      watching_until: watchingUntil,
    },
  };
}
