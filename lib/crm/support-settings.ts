// Support settings, the OWNER side — Phase 4 Session B (P4-07).
//
// Creating and rotating the public site key, and copying the business
// name across so the support tier can greet without reading the
// profile. This module sits on the trusted side (it reads a profile
// field); lib/support only ever reads the row it writes.

import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "../../db";
import type { DbOrTx } from "../../db";
import { businessProfiles, supportSettings } from "../../db/schema";
import { readCurrentField } from "../profile/field-store";
import type { SupportSettingsRow } from "../support/settings";
import { DEFAULT_BUSINESS_NAME, settingsForProfile } from "../support/settings";
import { isOwnersAnswer } from "../core/source-ref";

export class SupportSettingsError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "SupportSettingsError";
    this.status = status;
  }
}

export const BUSINESS_NAME_KEY = "identity.legal_name";
// One default, owned by the support tier it is shown in (lib/crm may import lib/support, never the reverse).
export { DEFAULT_BUSINESS_NAME };

function newSiteKey(): string {
  return randomBytes(16).toString("hex");
}

async function businessName(profileId: string): Promise<string> {
  const field = await readCurrentField<string>(profileId, BUSINESS_NAME_KEY);
  const value = isOwnersAnswer(field) ? field.value : null;
  return typeof value === "string" && value.trim() !== "" ? value.trim() : DEFAULT_BUSINESS_NAME;
}

/** The profile's settings, created on first call with a fresh key. */
export async function ensureSupportSettings(profileId: string): Promise<SupportSettingsRow> {
  const existing = await settingsForProfile(profileId);
  if (existing) return existing;
  const [profile] = await db
    .select({ account_id: businessProfiles.account_id })
    .from(businessProfiles)
    .where(eq(businessProfiles.id, profileId));
  if (!profile) throw new SupportSettingsError("no such profile", 404);
  const [row] = await db
    .insert(supportSettings)
    .values({
      profile_id: profileId,
      account_id: profile.account_id,
      site_key: newSiteKey(),
      business_name: await businessName(profileId),
    })
    .onConflictDoNothing()
    .returning();
  return row ?? ((await settingsForProfile(profileId)) as SupportSettingsRow);
}

/** A new key; the old one stops working the moment this returns. Also refreshes the name. */
export async function rotateSiteKey(profileId: string): Promise<SupportSettingsRow> {
  await ensureSupportSettings(profileId);
  const [row] = await db
    .update(supportSettings)
    .set({
      site_key: newSiteKey(),
      business_name: await businessName(profileId),
      rotated_at: new Date().toISOString(),
    })
    .where(eq(supportSettings.profile_id, profileId))
    .returning();
  if (!row) throw new SupportSettingsError("no such profile", 404);
  console.log(JSON.stringify({ event: "support_site_key_rotated", account_id: row.account_id }));
  return row;
}

/**
 * P4-09: a new inbound routing token. Mail to the old address stops
 * filing tickets the moment this returns (it is acknowledged and dropped),
 * so the owner must update their forwarding rule.
 */
export async function rotateInboundToken(profileId: string): Promise<SupportSettingsRow> {
  await ensureSupportSettings(profileId);
  const [row] = await db
    .update(supportSettings)
    .set({ inbound_token: newSiteKey(), inbound_rotated_at: new Date().toISOString() })
    .where(eq(supportSettings.profile_id, profileId))
    .returning();
  if (!row) throw new SupportSettingsError("no such profile", 404);
  console.log(JSON.stringify({ event: "support_inbound_rotated", account_id: row.account_id }));
  return row;
}

/**
 * P4-11: "I reply within N hours", in the owner's own words — a whole
 * number of clock hours from 1 to 720, or null to say no reply time.
 * Stored with when it was set; never defaulted.
 */
export async function setReplyHours(
  profileId: string,
  hours: number | null,
  executor: DbOrTx = db,
): Promise<SupportSettingsRow> {
  if (hours !== null && (!Number.isInteger(hours) || hours < 1 || hours > 720)) {
    throw new SupportSettingsError("a reply time is a whole number of hours, from 1 to 720", 422);
  }
  await ensureSupportSettings(profileId);
  const [row] = await executor
    .update(supportSettings)
    .set({
      reply_hours: hours,
      reply_hours_set_at: hours === null ? null : new Date().toISOString(),
    })
    .where(eq(supportSettings.profile_id, profileId))
    .returning();
  if (!row) throw new SupportSettingsError("no such profile", 404);
  return row;
}

/** P4-11: whether a new email ticket emails the owner's own account address. */
export async function setNotifyOwner(
  profileId: string,
  on: boolean,
  executor: DbOrTx = db,
): Promise<SupportSettingsRow> {
  await ensureSupportSettings(profileId);
  const [row] = await executor
    .update(supportSettings)
    .set({ notify_owner: on })
    .where(eq(supportSettings.profile_id, profileId))
    .returning();
  if (!row) throw new SupportSettingsError("no such profile", 404);
  return row;
}
