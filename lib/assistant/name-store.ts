// The business's own name for Lex, stored and read (TASKS-TEDI 97).
//
// Read once for every request, so a business that kept Lex costs one small
// lookup, and a name is used only for someone who may see the business
// (lib/auth/access, the one door). Reading never fails a page: the words
// say Lex instead.

import { eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { cache } from "react";
import { db } from "../../db";
import { businessProfiles } from "../../db/schema";
import { INTAKE_COOKIE, parseProfileCookie, resolveAccess } from "../auth/access";
import { ASSISTANT } from "../core/assistant";
import { logSafeError } from "../core/log-safe";
import { type Manner, USUAL_MANNER, parseManner } from "./manner";

/** What this business calls its assistant: its own name, or Lex. */
export async function assistantNameOf(profileId: string): Promise<string> {
  const [row] = await db
    .select({ name: businessProfiles.assistant_name })
    .from(businessProfiles)
    .where(eq(businessProfiles.id, profileId));
  return row?.name ?? ASSISTANT;
}

/** Null puts it back to Lex. The name is checked first (parseAssistantName). */
export async function saveAssistantName(profileId: string, name: string | null): Promise<void> {
  await db
    .update(businessProfiles)
    .set({ assistant_name: name })
    .where(eq(businessProfiles.id, profileId));
}

/** How this business asked Lex to talk (TASKS-TEDI 110). */
export async function assistantMannerOf(profileId: string): Promise<Manner> {
  const [row] = await db
    .select({ manner: businessProfiles.assistant_manner })
    .from(businessProfiles)
    .where(eq(businessProfiles.id, profileId));
  return parseManner(row?.manner) ?? USUAL_MANNER;
}

export async function saveAssistantManner(profileId: string, manner: Manner): Promise<void> {
  await db
    .update(businessProfiles)
    .set({ assistant_manner: manner === USUAL_MANNER ? null : manner })
    .where(eq(businessProfiles.id, profileId));
}

/** The name in this request's words. */
export const requestAssistantName = cache(async (): Promise<string> => {
  const cookie = parseProfileCookie((await cookies()).get(INTAKE_COOKIE)?.value);
  if (!cookie) return ASSISTANT;
  try {
    const name = await assistantNameOf(cookie.profileId);
    if (name === ASSISTANT) return name;
    const access = await resolveAccess();
    return access?.profile_id === cookie.profileId ? name : ASSISTANT;
  } catch (error) {
    console.error(JSON.stringify({ event: "assistant_name_failed", ...logSafeError(error) }));
    return ASSISTANT;
  }
});
