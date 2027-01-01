// Presence: reading what detection and the site draft are made of.
//
// Facts come from the fact sheet as it stands, each with its status, so a
// "don't know" stays a question and is never read as "none" (rule 5). What is
// connected is what the publishing connections already hold. Reads only: no
// request goes to a platform from here, and no model is called.

import { and, eq, isNull } from "drizzle-orm";
import { db } from "../../db";
import { channels, offers, presenceSites } from "../../db/schema";
import { metaAssets, postingServiceAssets, tiktokAssets } from "../content/publish";
import { enumCode } from "../core/enum-value";
import type { Money } from "../core/money";
import { kindFor, wordsFor } from "../core/own-words";
import type { AppLocale } from "../i18n/locales";
import { platformsNotSaid } from "../own-pages/store";
import { businessTypeWords } from "../pages/kit-load";
import { readChoices } from "../profile/choices";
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
      const keys = [`channels.${c.id}.type`, `channels.${c.id}.platform`] as const;
      const row = await readChoices(profileId, keys);
      return {
        type: enumCode(row.get(keys[0])?.value),
        platform: enumCode(row.get(keys[1])?.value),
        words: keys.flatMap((k) => wordsFor(k, row) ?? []),
      };
    }),
  );
  const shops = wordsFor(
    PRESENCE_FIELDS.platforms.field,
    await readChoices(profileId, [PRESENCE_FIELDS.platforms.field]),
  );
  return {
    type,
    website,
    platforms,
    social,
    channels: channelList,
    own_words: [
      ...channelList.flatMap((c) =>
        c.words.map((text) => ({ field: PRESENCE_FIELDS.channels.field, text })),
      ),
      ...(shops === null ? [] : [{ field: PRESENCE_FIELDS.platforms.field, text: shops }]),
    ],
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
      readChoices(profileId, [SITE_FIELDS.business_type.field]),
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
  const kind = kindFor(SITE_FIELDS.business_type.field, type);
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
    business_type: await businessTypeWords(type, SITE_FIELDS.business_type.field, locale),
    // schema.org tells search engines what it IS, so only an option the owner picked. Own words that
    // are closest to one, even by the owner's yes, aren't it: they give the page its colour alone.
    business_type_code: kind?.basis === "stated" ? kind.code : null,
    accent_code: kind === null || kind.basis === "stated" ? null : kind.code,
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
