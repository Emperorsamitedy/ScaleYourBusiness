// Competitors fill themselves (D109, the store team's note of 2026-12-19).
//
// The owner names a competitor; ScaleX reads the rest from the public web.
// "Their weaknesses", "their opening hours", "what do they promise on
// delivery" are questions an owner can't answer, so the fact sheet no
// longer asks them. This module finds the named competitors nobody has
// looked up yet and runs Session C's researchCompetitor on each, under
// every cap that run already has: the daily allowance, one run at a time
// per business, and the one-day cooldown per competitor.
//
// Nothing is invented (research rule 3): a field the pages don't state is
// recorded as unknown. A look-up that finds nothing writes one attempt
// fact, so the next try waits a week instead of paying again every visit.
// Read scope only, forever: this fetches and reads, and writes nothing
// anywhere but the field store.

import { and, eq, isNull, like } from "drizzle-orm";
import { db } from "../../db";
import { businessProfiles, competitors, fieldRecords } from "../../db/schema";
import { createField } from "../core/field";
import { logSafeError } from "../core/log-safe";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import { writeField } from "../profile/field-store";
import {
  CALLS_PER_RESEARCH,
  RESEARCH_FIELDS,
  ResearchError,
  researchCompetitor,
  researchRefusal,
  researchUsage,
} from "./competitor";
import type { ResearchUsage } from "./competitor";

/** What a look-up fills from the competitor's pages: never asked of the owner. */
export const LOOKED_UP_FIELDS: ReadonlySet<string> = new Set(
  RESEARCH_FIELDS.filter((f) => f !== "name"),
);

/**
 * The competitor fields the fact sheet never asks: the looked-up ones, and
 * the extra links the weekly reader can use. An owner who has them may
 * still add them on the Competitors screen.
 */
export const NOT_ASKED_COMPETITOR_FIELDS: ReadonlySet<string> = new Set([
  ...LOOKED_UP_FIELDS,
  "listing_url",
  "price_pages",
]);

/** The attempt fact: when ScaleX last tried, and what came of it. */
export const LOOKUP_FIELD = "lookup";

/** A look-up that found nothing is tried again after a week, not on every visit. */
export const LOOKUP_RETRY_MS = 7 * 24 * 60 * 60 * 1000;

/** Look-ups one pass starts: each is two paid calls and up to half a minute. */
export const LOOKUPS_PER_PASS = 2;

export interface LookUpAttempt {
  outcome: "found" | "not_found";
  at: string;
  /** Why nothing was recorded, in the research module's own words. */
  reason: string | null;
}

export interface CompetitorLookUpState {
  id: string;
  name: string | null;
  tracked: boolean;
  /** Set when a look-up succeeded (competitors.researched_at). */
  researched_at: string | null;
  /** The row's fields that hold anything, "unknown" included; one the owner left out holds nothing. */
  recorded: ReadonlySet<string>;
  attempt: LookUpAttempt | null;
}

/** Pure: whether ScaleX should look this competitor up now. */
export function needsLookUp(c: CompetitorLookUpState, now: Date): boolean {
  if (!c.tracked || c.name === null || c.researched_at !== null) return false;
  if (![...LOOKED_UP_FIELDS].some((f) => !c.recorded.has(f))) return false;
  if (c.attempt === null) return true;
  return now.getTime() - Date.parse(c.attempt.at) >= LOOKUP_RETRY_MS;
}

/** Pure: whether the fact sheet should say a look-up is still to come. */
export function lookUpPending(c: CompetitorLookUpState): boolean {
  return (
    c.tracked &&
    c.name !== null &&
    c.researched_at === null &&
    c.attempt === null &&
    [...LOOKED_UP_FIELDS].some((f) => !c.recorded.has(f))
  );
}

/** Every competitor of a profile, as the look-up decides on it. */
export async function competitorLookUpStates(profileId: string): Promise<CompetitorLookUpState[]> {
  const rows = await db
    .select({ id: competitors.id, researched_at: competitors.researched_at })
    .from(competitors)
    .where(eq(competitors.profile_id, profileId))
    .orderBy(competitors.created_at);
  if (rows.length === 0) return [];
  const facts = await db
    .select({ key: fieldRecords.field_key, value: fieldRecords.value, status: fieldRecords.status })
    .from(fieldRecords)
    .where(
      and(
        eq(fieldRecords.profile_id, profileId),
        like(fieldRecords.field_key, "competitors.%"),
        isNull(fieldRecords.superseded_at),
      ),
    );
  const byRow = new Map<string, Map<string, { value: unknown; status: string }>>();
  for (const f of facts) {
    const [, id, ...rest] = f.key.split(".");
    if (!id || rest.length === 0) continue;
    const row = byRow.get(id) ?? new Map<string, { value: unknown; status: string }>();
    row.set(rest.join("."), { value: f.value, status: f.status });
    byRow.set(id, row);
  }
  return rows.map((r) => {
    const own = byRow.get(r.id) ?? new Map<string, { value: unknown; status: string }>();
    const name = own.get("name");
    const tracked = own.get("tracked");
    const attempt = own.get(LOOKUP_FIELD);
    return {
      id: r.id,
      name:
        name?.status === "answered" && typeof name.value === "string" && name.value.trim() !== ""
          ? name.value.trim()
          : null,
      tracked: !(tracked?.status === "answered" && tracked.value === false),
      researched_at: r.researched_at,
      recorded: new Set([...own].filter(([, f]) => f.status !== "skipped").map(([k]) => k)),
      attempt: attempt?.status === "answered" ? (attempt.value as LookUpAttempt) : null,
    };
  });
}

type ResearchArgs = Parameters<typeof researchCompetitor>[0];

export interface LookUpArgs {
  accountId: string;
  profileId: string;
  search: ResearchArgs["search"];
  fetchPage: ResearchArgs["fetchPage"];
  llm?: ResearchArgs["llm"];
  usage?: ResearchUsage;
  max?: number;
  now?: () => Date;
}

export interface LookUpResult {
  found: number;
  not_found: number;
  /** Why the pass stopped before the queue ran out (the daily cap, a run in progress). */
  stopped: string | null;
}

async function recordAttempt(profileId: string, id: string, attempt: LookUpAttempt): Promise<void> {
  await writeField(
    profileId,
    createField<unknown>({
      id: fieldId(`competitors.${id}.${LOOKUP_FIELD}`),
      value: attempt,
      status: "answered",
      confidence: 1,
      // ScaleX's own bookkeeping, not a fact about the competitor.
      source: { kind: "system_default" },
      observed_at: isoDateTime(attempt.at),
      recorded_at: isoDateTime(attempt.at),
      note: null,
    }),
  );
}

/**
 * Look up the named competitors nobody has read yet, a few per pass. The
 * daily allowance is checked before each one; a refusal ends the pass and
 * records nothing, so the competitor stays first in line for tomorrow.
 */
export async function lookUpCompetitors(args: LookUpArgs): Promise<LookUpResult> {
  const now = args.now ?? (() => new Date());
  const usage = args.usage ?? researchUsage;
  const queue = (await competitorLookUpStates(args.profileId))
    .filter((c) => needsLookUp(c, now()))
    .slice(0, args.max ?? LOOKUPS_PER_PASS);
  const result: LookUpResult = { found: 0, not_found: 0, stopped: null };
  for (const c of queue) {
    const refusal = researchRefusal(await usage(args.accountId, now()), CALLS_PER_RESEARCH);
    if (refusal !== null) {
      result.stopped = refusal;
      break;
    }
    try {
      await researchCompetitor({
        accountId: args.accountId,
        profileId: args.profileId,
        competitorName: c.name!,
        competitorId: c.id,
        search: args.search,
        fetchPage: args.fetchPage,
        usage,
        ...(args.llm ? { llm: args.llm } : {}),
      });
      await recordAttempt(args.profileId, c.id, {
        outcome: "found",
        at: now().toISOString(),
        reason: null,
      });
      result.found++;
    } catch (error) {
      if (!(error instanceof ResearchError)) throw error;
      // Another run holds the business's research lock: stop, try later.
      if (error.message.startsWith("a search for this business is already running")) {
        result.stopped = error.message;
        break;
      }
      await recordAttempt(args.profileId, c.id, {
        outcome: "not_found",
        at: now().toISOString(),
        reason: error.message,
      });
      result.not_found++;
    }
  }
  return result;
}

/**
 * The same pass, for a route to start after its response (next/server
 * `after`): it never throws, and logs one line with the account id.
 */
export async function lookUpCompetitorsQuietly(args: LookUpArgs): Promise<void> {
  try {
    const result = await lookUpCompetitors(args);
    if (result.found + result.not_found > 0 || result.stopped !== null) {
      console.log(
        JSON.stringify({ event: "competitor_lookup", account_id: args.accountId, ...result }),
      );
    }
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "competitor_lookup_failed",
        account_id: args.accountId,
        ...logSafeError(error),
      }),
    );
  }
}

/**
 * The weekly backstop: every business with a named competitor still to
 * look up, one look-up each, while time remains. Competitors named before
 * D109, or whose after-response look-up was cut short, are caught here.
 */
export async function lookUpForAll(
  args: Omit<LookUpArgs, "accountId" | "profileId" | "max"> & {
    deadline: number;
    clock?: () => number;
  },
): Promise<{ profiles: number; found: number; not_found: number }> {
  const clock = args.clock ?? Date.now;
  const rows = await db
    .selectDistinct({ profile_id: competitors.profile_id, account_id: businessProfiles.account_id })
    .from(competitors)
    .innerJoin(businessProfiles, eq(businessProfiles.id, competitors.profile_id))
    .where(isNull(competitors.researched_at));
  const out = { profiles: 0, found: 0, not_found: 0 };
  for (const row of rows) {
    if (clock() >= args.deadline) break;
    try {
      const r = await lookUpCompetitors({
        ...args,
        accountId: row.account_id,
        profileId: row.profile_id,
        max: 1,
      });
      if (r.found + r.not_found > 0) out.profiles++;
      out.found += r.found;
      out.not_found += r.not_found;
    } catch (error) {
      console.error(
        JSON.stringify({
          event: "competitor_lookup_failed",
          account_id: row.account_id,
          ...logSafeError(error),
        }),
      );
    }
  }
  return out;
}
