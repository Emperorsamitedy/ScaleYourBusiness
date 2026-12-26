// Where a business's buyers are, and the clock its posts go out on — the
// store team's note of 2026-12-13 (A1, A2; D108).
//
// A business can operate in one country and sell to others: the test stores
// are registered in Hungary and sell only to the US. Question 1.1c
// (customers.countries) asks where the customers are. Ads are shown there
// and briefs written for there; with no answer, the country the business
// operates in (1.1b) stands in, and the screens say so.
//
// Posts go out at an hour in the buyers' time zone. A single-zone country
// gives its zone; a several-zone country gives the zone where most of its
// people live (MOST_PEOPLE_ZONE), named on the screen; the owner can set both
// the hour and the zone (presence.posting_hour, presence.posting_zone, owner
// facts). The business's own zone (presence.timezone) is not touched.

import { confidence } from "../core/confidence";
import { MOST_PEOPLE_ZONE, SINGLE_ZONE, countryCode, countryList } from "../core/country";
import { createField } from "../core/field";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import { isOwnersAnswer } from "../core/source-ref";
import { ensureTimezone, isValidZone } from "../hours/timezone";
import { readCurrentField, writeField } from "../profile/field-store";

export const SELL_TO_KEY = "customers.countries";
export const OPERATES_KEY = "legal.country";
export const POSTING_HOUR_KEY = "presence.posting_hour";
export const POSTING_ZONE_KEY = "presence.posting_zone";

/** The hour a post goes out at, in the posting zone, until the owner picks another. */
export const DEFAULT_POSTING_HOUR = 10;

export interface SellTo {
  /** ISO alpha-2, in the owner's order. */
  codes: string[];
  /** stated: 1.1c; operates: 1.1b stands in; unknown: neither reads as a country. */
  basis: "stated" | "operates" | "unknown";
  /** Parts of the owner's 1.1c answer that aren't a country this map knows. */
  unread: string[];
}

const answeredText = async (profileId: string, key: string): Promise<string | null> => {
  const f = await readCurrentField<unknown>(profileId, key);
  return isOwnersAnswer(f) && typeof f.value === "string" && f.value.trim() !== "" ? f.value : null;
};

/** The countries a business sells to: 1.1c, else the country it operates in. */
export async function sellToCountries(profileId: string): Promise<SellTo> {
  const stated = await answeredText(profileId, SELL_TO_KEY);
  if (stated !== null) {
    const { codes, unread } = countryList(stated);
    if (codes.length > 0) return { codes, basis: "stated", unread };
    const operates = await answeredText(profileId, OPERATES_KEY);
    const code = operates ? countryCode(operates) : null;
    return code
      ? { codes: [code], basis: "operates", unread }
      : { codes: [], basis: "unknown", unread };
  }
  const operates = await answeredText(profileId, OPERATES_KEY);
  const code = operates ? countryCode(operates) : null;
  return code
    ? { codes: [code], basis: "operates", unread: [] }
    : { codes: [], basis: "unknown", unread: [] };
}

/** Pure: the zone to plan posts in for buyers in a country, and how it was chosen. */
export function buyerZone(code: string): { zone: string; how: "only" | "most_people" } | null {
  const single = SINGLE_ZONE[code];
  if (single) return { zone: single.zone, how: "only" };
  const most = MOST_PEOPLE_ZONE[code];
  return most ? { zone: most, how: "most_people" } : null;
}

export interface PostingClock {
  hour: number;
  /** IANA zone, or null when nothing gives one. */
  zone: string | null;
  /** owner: set on /content; buyers: the first sell-to country; business: the business's own zone. */
  basis: "owner" | "buyers" | "business" | "none";
  /** For basis "buyers": whether the zone is the country's only one or where most people live. */
  how: "only" | "most_people" | null;
  /** The country the buyers' zone came from (ISO alpha-2), for the screen. */
  country: string | null;
  /** Why there is no zone, when there isn't one. */
  reason: string | null;
}

/** The hour and zone a business's posts are planned at. */
export async function postingClock(profileId: string): Promise<PostingClock> {
  const hourField = await readCurrentField<unknown>(profileId, POSTING_HOUR_KEY);
  const hour =
    hourField &&
    hourField.status === "answered" &&
    typeof hourField.value === "number" &&
    Number.isInteger(hourField.value) &&
    hourField.value >= 0 &&
    hourField.value <= 23
      ? hourField.value
      : DEFAULT_POSTING_HOUR;
  const zoneField = await answeredText(profileId, POSTING_ZONE_KEY);
  if (zoneField !== null && isValidZone(zoneField)) {
    return { hour, zone: zoneField, basis: "owner", how: null, country: null, reason: null };
  }
  const sellTo = await sellToCountries(profileId);
  for (const code of sellTo.codes) {
    const z = buyerZone(code);
    if (z) return { hour, zone: z.zone, basis: "buyers", how: z.how, country: code, reason: null };
  }
  const own = await ensureTimezone(profileId);
  if (own.zone !== null) {
    return { hour, zone: own.zone, basis: "business", how: null, country: null, reason: null };
  }
  return { hour, zone: null, basis: "none", how: null, country: null, reason: own.reason };
}

export class PostingClockError extends Error {
  readonly status = 422;
  constructor(message: string) {
    super(message);
    this.name = "PostingClockError";
  }
}

/** The owner sets the hour and, optionally, the zone posts are planned in. */
export async function setPostingClock(
  profileId: string,
  args: { hour: unknown; zone?: unknown },
): Promise<PostingClock> {
  const hour = args.hour;
  if (typeof hour !== "number" || !Number.isInteger(hour) || hour < 0 || hour > 23) {
    throw new PostingClockError("the hour is a whole number from 0 to 23");
  }
  const zone = typeof args.zone === "string" && args.zone.trim() !== "" ? args.zone.trim() : null;
  if (zone !== null && !isValidZone(zone)) {
    throw new PostingClockError(`"${zone}" isn't a time zone`);
  }
  const at = isoDateTime(new Date().toISOString());
  const write = (key: string, value: unknown) =>
    writeField(
      profileId,
      createField<unknown>({
        id: fieldId(key),
        value,
        status: "answered",
        confidence: confidence(0.95),
        source: { kind: "owner_input" },
        observed_at: at,
        recorded_at: at,
        note: null,
      }),
    );
  await write(POSTING_HOUR_KEY, hour);
  if (zone !== null) await write(POSTING_ZONE_KEY, zone);
  return postingClock(profileId);
}
