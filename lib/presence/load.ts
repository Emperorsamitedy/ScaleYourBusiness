// Presence: reading what detection and the site draft are made of.
//
// Facts come from the fact sheet as it stands, each with its status, so a
// "don't know" stays a question and is never read as "none" (rule 5). What is
// connected is what the publishing connections already hold. Reads only: no
// request goes to a platform from here, and no model is called.

import { and, eq, isNull } from "drizzle-orm";
import { db } from "../../db";
import { channels, offers, presenceSites } from "../../db/schema";
import { loadFactWords } from "../bank/words";
import { metaAssets, postingServiceAssets, tiktokAssets } from "../content/publish";
import { enumCode, ownWordsIn } from "../core/enum-value";
import type { Money } from "../core/money";
import type { AppLocale } from "../i18n/locales";
import { platformsNotSaid } from "../own-pages/store";
import { readCurrentField } from "../profile/field-store";
import type { FactRead, PresenceFacts, PresenceState } from "./detect";
import { PRESENCE_FIELDS, detectPresence } from "./detect";
import type { SiteDraft, SiteFacts } from "./site";
import { SITE_FIELDS, draftSite } from "./site";

async function fact(profileId: string, key: string): Promise<FactRead> {
  const field = await readCurrentField<unknown>(profileId, key);
  if (!field) return { status: "unasked", value: null };
  return { status: field.status, value: field.value ?? null };
}

const held = (f: FactRead): unknown =>
  f.status === "answered" || f.status === "inferred" ? f.value : null;

const text = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v : null);

const isMoney = (v: unknown): v is Money =>
  v !== null &&
  typeof v === "object" &&
  Number.isInteger((v as { amount_minor?: unknown }).amount_minor) &&
  typeof (v as { currency?: unknown }).currency === "string";

/** Detection's facts for one business. */
export async function loadPresenceFacts(
  accountId: string,
  profileId: string,
): Promise<PresenceFacts> {
  const [type, website, platforms, social, spine, meta, tiktok, service] = await Promise.all([
    fact(profileId, PRESENCE_FIELDS.type.field),
    fact(profileId, PRESENCE_FIELDS.website.field),
    fact(profileId, PRESENCE_FIELDS.platforms.field),
    fact(profileId, PRESENCE_FIELDS.social.field),
    db.select({ id: channels.id }).from(channels).where(eq(channels.profile_id, profileId)),
    // A connection that cannot be read is "not connected" here; Connections says what is wrong with it.
    metaAssets(accountId).catch(() => null),
    tiktokAssets(accountId).catch(() => null),
    postingServiceAssets(accountId).catch(() => null),
  ]);
  const [hosted] = await db
    .select({ id: presenceSites.id })
    .from(presenceSites)
    .where(and(eq(presenceSites.profile_id, profileId), isNull(presenceSites.taken_down_at)));
  const channelList = await Promise.all(
    spine.map(async (c) => {
      const [t, p] = await Promise.all([
        readCurrentField<unknown>(profileId, `channels.${c.id}.type`),
        readCurrentField<unknown>(profileId, `channels.${c.id}.platform`),
      ]);
      return { type: enumCode(t?.value), platform: enumCode(p?.value) };
    }),
  );
  return {
    type,
    website,
    platforms,
    social,
    channels: channelList,
    connected: {
      facebook: meta !== null || (service?.facebook ?? null) !== null,
      instagram:
        (meta !== null && meta.ig_user_id !== null) || (service?.instagram ?? null) !== null,
      tiktok: tiktok !== null || (service?.tiktok ?? null) !== null,
    },
    hosted: hosted !== undefined,
    not_said: await platformsNotSaid(profileId),
  };
}

/** The site draft's facts for one business, the business type worded in `locale`. */
export async function loadSiteFacts(profileId: string, locale: AppLocale): Promise<SiteFacts> {
  const [name, description, type, hours, address, spine, schedule, timezone, social] =
    await Promise.all([
      fact(profileId, SITE_FIELDS.name.field),
      fact(profileId, SITE_FIELDS.description.field),
      fact(profileId, SITE_FIELDS.business_type.field),
      fact(profileId, SITE_FIELDS.opening_hours.field),
      fact(profileId, SITE_FIELDS.address.field),
      db
        .select({ id: offers.id })
        .from(offers)
        .where(eq(offers.profile_id, profileId))
        .orderBy(offers.created_at),
      fact(profileId, "presence.opening_schedule"),
      fact(profileId, "presence.timezone"),
      fact(profileId, PRESENCE_FIELDS.social.field),
    ]);
  const code = enumCode(held(type));
  let typeWords: string | null = null;
  if (code !== null) {
    const [words, english] = await Promise.all([loadFactWords(locale), loadFactWords("en")]);
    typeWords =
      ownWordsIn(held(type)) ??
      words.value(SITE_FIELDS.business_type.field, code) ??
      english.value(SITE_FIELDS.business_type.field, code) ??
      code.replace(/_/g, " ");
  }
  const offerList = await Promise.all(
    spine.map(async (o) => {
      const [n, d, p] = await Promise.all([
        fact(profileId, `offers.${o.id}.name`),
        fact(profileId, `offers.${o.id}.description`),
        fact(profileId, `offers.${o.id}.price`),
      ]);
      const price = held(p);
      return {
        id: o.id,
        name: text(held(n)),
        description: text(held(d)),
        price: isMoney(price) ? price : null,
      };
    }),
  );
  return {
    name: text(held(name)),
    description: text(held(description)),
    business_type: typeWords,
    business_type_code: code,
    opening_hours: text(held(hours)),
    schedule: (held(schedule) as SiteFacts["schedule"]) ?? null,
    timezone: text(held(timezone)),
    address: text(held(address)),
    social_accounts: text(held(social)),
    offers: offerList,
  };
}

export interface PresenceView {
  states: PresenceState[];
  site: SiteDraft;
}

/** Detection and the site draft for one business. */
export async function loadPresence(
  accountId: string,
  profileId: string,
  locale: AppLocale,
): Promise<PresenceView> {
  const [facts, siteFacts] = await Promise.all([
    loadPresenceFacts(accountId, profileId),
    loadSiteFacts(profileId, locale),
  ]);
  return { states: detectPresence(facts), site: draftSite(siteFacts) };
}
