// The writes a "not sure" makes beside its own record (TASKS-TEDI 101, 102):
// a question handed to Lex, by the person or because they did not know it
// five times, and what they said when it came back. Every one follows a
// record service.ts has just written; an answer closes the look-up in the
// field store itself. The looking is ./run.

import { and, desc, eq, inArray, isNull, ne } from "drizzle-orm";
import { db } from "../../../db";
import { businessProfiles, connections, fieldRecords, questionLookups } from "../../../db/schema";
import type { FieldStatus } from "../../core/field-status";
import { addressIn, socialOf } from "../../presence/detect";
import { normaliseLink } from "../recon-core";
import { lexDoes } from "./offered";
import {
  NEVER_LOOKED,
  TIMES_NOT_SURE,
  leftNotSure,
  lookedWith,
  somethingNew,
  timesNotSure,
} from "./standing";

const WEBSITE_KEY = "presence.website_url";

export type LookUp = typeof questionLookups.$inferSelect;

/** What there is to look at: the business's own website, and the accounts connected for reading. */
export interface Sources {
  site: string | null;
  providers: string[];
  /** The two as one line (./standing lookedWith). */
  with: string;
}

export async function sourcesOf(accountId: string, profileId: string): Promise<Sources> {
  const [website, connected] = await Promise.all([
    db
      .select({ status: fieldRecords.status, value: fieldRecords.value })
      .from(fieldRecords)
      .where(
        and(
          eq(fieldRecords.profile_id, profileId),
          eq(fieldRecords.field_key, WEBSITE_KEY),
          isNull(fieldRecords.superseded_at),
        ),
      ),
    db
      .select({ provider: connections.provider })
      .from(connections)
      .where(
        and(
          eq(connections.account_id, accountId),
          eq(connections.status, "connected"),
          ne(connections.purpose, "execute"),
        ),
      ),
  ]);
  const said = website[0]?.status === "answered" ? website[0].value : null;
  const address = typeof said === "string" ? addressIn(said) : null;
  // A page on someone else's platform is not the business's own site.
  const site = address === null || socialOf(address) !== null ? null : normaliseLink(address);
  const providers = [...new Set(connected.map((c) => c.provider))];
  return { site, providers, with: lookedWith(site, providers) };
}

export const liveOf = (profileId: string, key: string) =>
  and(
    eq(questionLookups.profile_id, profileId),
    eq(questionLookups.field_key, key),
    isNull(questionLookups.closed_at),
  );

interface Question {
  id: string;
  writes_to: string;
}

async function open(
  profileId: string,
  q: Question,
  why: "asked" | "five_times",
  /** Where it starts, when that is not with the looking. */
  as: Partial<Pick<LookUp, "state" | "looked_with" | "given_up_at">> = {},
): Promise<void> {
  await db
    .insert(questionLookups)
    .values({ profile_id: profileId, question_id: q.id, field_key: q.writes_to, why, ...as })
    // Two presses at once: one look-up.
    .onConflictDoNothing();
}

/**
 * The person asked Lex to check. One already looked for is looked for again
 * only when there is something new to look at: the same pages would say the
 * same.
 */
export async function handToLex(accountId: string, profileId: string, q: Question): Promise<void> {
  const [live] = await db.select().from(questionLookups).where(liveOf(profileId, q.writes_to));
  if (!live) return open(profileId, q, "asked");
  if (live.state !== "not_found") return;
  await db
    .update(questionLookups)
    .set(
      live.looked_with === (await sourcesOf(accountId, profileId)).with
        ? { given_up_at: live.given_up_at ?? new Date().toISOString() }
        : AGAIN,
    )
    .where(eq(questionLookups.id, live.id));
}

/** Back to looking, as if it had never been taken. What the person said since stays. */
export const AGAIN = {
  state: "looking",
  found: null,
  attempts: 0,
  started_at: null,
} as const;

/** How many times the person chose "not sure" for each of these fields since they last knew. */
export async function timesNotSureOf(
  profileId: string,
  keys: readonly string[],
): Promise<Map<string, number>> {
  const histories = await historiesOf(profileId, keys);
  return new Map(keys.map((key) => [key, timesNotSure(histories.get(key) ?? [])]));
}

/** Whether every one of these was come back to and left "not sure" (./standing leftNotSure). */
export async function allLeftNotSure(profileId: string, keys: readonly string[]): Promise<boolean> {
  const histories = await historiesOf(profileId, keys);
  return keys.length > 0 && keys.every((key) => leftNotSure(histories.get(key) ?? []));
}

/** Each field's records, newest first. */
async function historiesOf(
  profileId: string,
  keys: readonly string[],
): Promise<Map<string, { status: FieldStatus; note: string | null; source: unknown }[]>> {
  if (keys.length === 0) return new Map();
  const rows = await db
    .select({
      key: fieldRecords.field_key,
      status: fieldRecords.status,
      note: fieldRecords.note,
      source: fieldRecords.source,
    })
    .from(fieldRecords)
    .where(and(eq(fieldRecords.profile_id, profileId), inArray(fieldRecords.field_key, [...keys])))
    .orderBy(desc(fieldRecords.recorded_at));
  return new Map(
    keys.map((key) => [
      key,
      rows.filter((r) => r.key === key).map((r) => ({ ...r, status: r.status as FieldStatus })),
    ]),
  );
}

/** What there is to look at now, when the person already said no to what it gave the last time; else null. */
async function sameAsDeclined(profileId: string, key: string): Promise<string | null> {
  const [last] = await db
    .select({ state: questionLookups.state, looked_with: questionLookups.looked_with })
    .from(questionLookups)
    .where(and(eq(questionLookups.profile_id, profileId), eq(questionLookups.field_key, key)))
    .orderBy(desc(questionLookups.created_at))
    .limit(1);
  if (last?.state !== "declined") return null;
  const [profile] = await db
    .select({ account_id: businessProfiles.account_id })
    .from(businessProfiles)
    .where(eq(businessProfiles.id, profileId));
  if (!profile) return null;
  const now = (await sourcesOf(profile.account_id, profileId)).with;
  return somethingNew(last.looked_with, now) ? null : now;
}

/** "Not sure", chosen again: Lex gives up with them, or starts to look at the fifth. */
export async function noteNotSure(
  profileId: string,
  q: Question & { input: unknown },
): Promise<void> {
  const [live] = await db.select().from(questionLookups).where(liveOf(profileId, q.writes_to));
  if (live) {
    if (live.state === "not_found" && live.given_up_at === null) {
      await db
        .update(questionLookups)
        .set({ given_up_at: new Date().toISOString() })
        .where(eq(questionLookups.id, live.id));
    }
    return;
  }
  const times = (await timesNotSureOf(profileId, [q.writes_to])).get(q.writes_to) ?? 0;
  if (times < TIMES_NOT_SURE) return;
  if (lexDoes(q) === "nothing") {
    // Off the lists as it is; theirs to open from the fact sheet.
    return open(profileId, q, "five_times", {
      state: "not_found",
      looked_with: NEVER_LOOKED,
      given_up_at: new Date().toISOString(),
    });
  }
  // The same places would give the answer they said no to: asked in other words, without looking.
  const same = await sameAsDeclined(profileId, q.writes_to);
  await open(
    profileId,
    q,
    "five_times",
    same === null ? {} : { state: "not_found", looked_with: same },
  );
}

/** The question asked again was passed over: it stays open, as a skipped one does. */
export async function notePassedOver(profileId: string, q: Question): Promise<void> {
  await db
    .update(questionLookups)
    .set({ passed_at: new Date().toISOString() })
    .where(and(liveOf(profileId, q.writes_to), eq(questionLookups.state, "not_found")));
}
