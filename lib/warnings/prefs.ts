// Warnings sent at once: the email's switch, written. The rule is pure, in
// ./switch; the owner row is read by lib/summary/prefs accountOwner (the same
// owner the weekly summary goes to). This sets the one key, keeping every
// other preference.

import { eq, sql } from "drizzle-orm";
import { db } from "../../db";
import { pushSubscriptions, users } from "../../db/schema";
import { WARNING_PREF_KEY, verifyWarningStopToken, warningPref } from "./switch";

export { WARNING_STOP_TOKEN_RE, verifyWarningStopToken, warningStopToken } from "./switch";

/** Set the switch. Returns the account, or null for no such user. */
export async function setWarningPref(userId: string, enabled: boolean): Promise<string | null> {
  const rows = await db
    .update(users)
    .set({
      notification_prefs: sql`${users.notification_prefs} || jsonb_build_object(${WARNING_PREF_KEY}::text, ${enabled}::boolean)`,
    })
    .where(eq(users.id, userId))
    .returning({ account_id: users.account_id });
  return rows[0]?.account_id ?? null;
}

/**
 * W-6, the stop page's read: null = not a link SYB minted. `phone` is whether
 * this person has a device switched on for phone alerts, so the page only says
 * warnings still reach a phone when one is. Writes nothing.
 */
export async function viewWarningStop(
  token: string,
): Promise<{ stopped: boolean; phone: boolean } | null> {
  const userId = verifyWarningStopToken(token);
  if (!userId) return null;
  const [row] = await db
    .select({ prefs: users.notification_prefs })
    .from(users)
    .where(eq(users.id, userId));
  if (!row) return null;
  const devices = await db
    .select({ id: pushSubscriptions.id })
    .from(pushSubscriptions)
    .where(eq(pushSubscriptions.user_id, userId))
    .limit(1);
  return { stopped: warningPref(row.prefs) === false, phone: devices.length > 0 };
}

/** W-6, the POST: switch warning emails off, now. Idempotent. Null = not a link SYB minted. */
export async function stopWarningEmails(token: string): Promise<{ stopped: true } | null> {
  const userId = verifyWarningStopToken(token);
  if (!userId) return null;
  const accountId = await setWarningPref(userId, false);
  if (!accountId) return null;
  // Ids only, never the address.
  console.log(
    JSON.stringify({
      event: "warning_emails_switched",
      account_id: accountId,
      on: false,
      via: "link",
    }),
  );
  return { stopped: true };
}
