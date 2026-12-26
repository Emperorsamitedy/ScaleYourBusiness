// Guided set-up for the other places customers look (G-5): a Google Business
// Profile, an X account and a TikTok account. Pure, and the same three rules
// as ./kit: the owner creates on the platform's own site and ScaleX prepares
// what to type; no password field; free on every plan. Nothing here asks a
// platform for anything. A Business Profile is added and verified by the owner
// on Google's own site (verification by phone or text, email, video or mail,
// chosen by Google), so the write consent for Google reviews and hours
// (lib/google-business) is not touched or imported here.
//
// Limits are used only where the platform's own help page stated them
// (specs/page-setup-v1.md, "Other places"); X's two pages disagree on 15 or
// fewer than 15 for a username, so the smaller is kept.

import type { DerivedPiece, KitFacts, StatedPiece } from "./kit";
import { shortLine, usernameIdea } from "./kit";
import { addressIn } from "../presence/detect";

/** X, read on help.x.com on 2026-11-28. */
export const X_LIMITS = { name: 50, bio: 160, username: 14 } as const;
/** TikTok, read on TikTok's support pages on 2026-11-28. */
export const TIKTOK_LIMITS = { name: 30, bio: 80, username: 24 } as const;

/** The facts a Business Profile needs beyond the Page kit's (answered values only; null when not). */
export interface PlaceFacts extends KitFacts {
  /** legal.postal_address: the address the owner gave for the foot of marketing emails. */
  postal_address: string | null;
  /** presence.opening_hours, as the owner wrote them. */
  opening_hours: string | null;
  /** presence.customers_visit: whether customers come to the business's address. */
  customers_visit: boolean | null;
}

export const PLACE_FIELDS = {
  name: { field: "identity.legal_name", question: "1.1" },
  business_type: { field: "identity.business_type", question: "1.2" },
  description: { field: "identity.description", question: "1.3" },
  customers_visit: { field: "presence.customers_visit", question: "2.1.1.3" },
  opening_hours: { field: "presence.opening_hours", question: "2.1.1.7" },
  postal_address: { field: "legal.postal_address", question: "11.1e" },
} as const;

export type PlaceFactKey = keyof typeof PLACE_FIELDS;

export interface PlaceGap {
  key: PlaceFactKey;
  field: string;
  question: string;
}

export interface GoogleKit {
  name: StatedPiece | null;
  category_hint: StatedPiece | null;
  /** The address to give Google, when customers come to it. Null for a service-area business. */
  address: StatedPiece | null;
  /**
   * Customers don't come to the address (the owner said so): Google asks such a
   * business to leave its address off and name the areas it serves instead.
   */
  service_area: { derived_from: string } | null;
  hours: StatedPiece | null;
  website: StatedPiece | null;
  /** No question on the fact sheet asks for a phone number: the owner types the one customers call. */
  phone_on_sheet: false;
  gaps: PlaceGap[];
}

export interface SocialKit {
  name: DerivedPiece | null;
  bio: DerivedPiece | null;
  username: DerivedPiece | null;
  gaps: PlaceGap[];
}

const clean = (v: string | null): string | null => {
  const text = (v ?? "").replace(/\s+/g, " ").trim();
  return text === "" ? null : text;
};

const stated = (value: string | null, key: PlaceFactKey): StatedPiece | null =>
  value === null ? null : { value, source_field: PLACE_FIELDS[key].field };

const gap = (key: PlaceFactKey): PlaceGap => ({ key, ...PLACE_FIELDS[key] });

/** What to type into Google's own "Add your business" form, from the fact sheet. */
export function googleKit(facts: PlaceFacts): GoogleKit {
  const name = clean(facts.name);
  const type = clean(facts.business_type);
  const address = clean(facts.postal_address);
  const hours = clean(facts.opening_hours);
  // "none" (2.1.2.1) is no address.
  const website = facts.website && addressIn(facts.website) ? clean(facts.website) : null;
  const serviceArea = facts.customers_visit === false;

  const gaps: PlaceGap[] = [];
  if (name === null) gaps.push(gap("name"));
  if (type === null) gaps.push(gap("business_type"));
  if (facts.customers_visit === null) gaps.push(gap("customers_visit"));
  if (!serviceArea && address === null) gaps.push(gap("postal_address"));
  if (hours === null) gaps.push(gap("opening_hours"));

  return {
    name: stated(name, "name"),
    category_hint: stated(type, "business_type"),
    address: serviceArea ? null : stated(address, "postal_address"),
    service_area: serviceArea ? { derived_from: PLACE_FIELDS.customers_visit.field } : null,
    hours: stated(hours, "opening_hours"),
    website: website === null ? null : { value: website, source_field: "presence.website_url" },
    phone_on_sheet: false,
    gaps,
  };
}

/** A display name, a bio and an @name idea inside one platform's stated limits. */
function socialKit(
  facts: KitFacts,
  limits: { name: number; bio: number; username: number },
  sep: "." | "_",
): SocialKit {
  const name = clean(facts.name);
  const description = clean(facts.description);
  const shortName = name === null ? null : shortLine(name, limits.name);
  const bio = description === null ? null : shortLine(description, limits.bio);
  const handle = name === null ? null : usernameIdea(name, limits.username, sep);
  // X refuses a username with "admin" in it (help.x.com, read 2026-11-28): the owner picks one.
  const allowed = handle !== null && !(sep === "_" && handle.includes("admin")) ? handle : null;

  const gaps: PlaceGap[] = [];
  if (name === null) gaps.push(gap("name"));
  if (description === null) gaps.push(gap("description"));
  return {
    name:
      shortName === null
        ? null
        : {
            value: shortName.value,
            derived_from: PLACE_FIELDS.name.field,
            formula: shortName.formula,
          },
    bio:
      bio === null
        ? null
        : { value: bio.value, derived_from: PLACE_FIELDS.description.field, formula: bio.formula },
    username:
      allowed === null
        ? null
        : { value: allowed, derived_from: PLACE_FIELDS.name.field, formula: "handle" },
    gaps,
  };
}

/** X allows letters, numbers and underscores in a username: no full stops. */
export const xKit = (facts: KitFacts): SocialKit => socialKit(facts, X_LIMITS, "_");
/** TikTok allows letters, numbers, underscores and full stops, never a full stop at the end. */
export const tiktokKit = (facts: KitFacts): SocialKit => socialKit(facts, TIKTOK_LIMITS, ".");

/** Where the owner does each step: the platforms' own pages (specs/page-setup-v1.md). */
export const PLACE_LINKS = {
  /** Google's own "Add your business to Google" form. */
  google_add: "https://business.google.com/add",
  /** Google Business Profile Help, "Add or claim your Business Profile". */
  google_guide: "https://support.google.com/business/answer/2911778",
  /** Google Business Profile Help, "Verify your business on Google". */
  google_verify: "https://support.google.com/business/answer/7107242",
  /** X Help Center, "Signing up with X". */
  x_guide: "https://help.x.com/en/using-x/create-x-account",
  /** TikTok Support, "How to create an account". */
  tiktok_guide: "https://www.tiktok.com/support/faq_detail?id=7078299661441702406",
} as const;
