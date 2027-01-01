// Goals, end to end — Phase 3 Session C (P3-14).
//
// The spine has existed since P0-22 and intake fills it from 13.1; what
// was missing is a service that reads a goal as one coherent view,
// lets the owner add and refine goals OUTSIDE the interview, and
// suggests goals from the diagnosis — suggested, never auto-written:
// a goal is the owner's intent, and intent is not inferred.
//
// Every attribute write goes through the supersession store, so a goal
// edited in March still shows what it said in January (rule 3), and
// the trust layer (P3-25) can score outcomes against the statement
// that was true at approval time, not the one edited afterwards.

import { and, desc, eq, inArray, isNull, like, notInArray } from "drizzle-orm";
import { db } from "../../db";
import type { DbTx } from "../../db";
import { diagnosisReports, fieldRecords, goals } from "../../db/schema";
import { confidence } from "../core/confidence";
import { createField } from "../core/field";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import type { SourceRef } from "../core/source-ref";
import { writeField } from "../profile/field-store";
import type { StoredRecommendation } from "../report/service";
import { vocabularyCodes } from "../vocab/validate";
import { enumCode } from "../core/enum-value";
import { kindFor, wordsFor } from "../core/own-words";
import { readChoices } from "../profile/choices";

export class GoalError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "GoalError";
    this.status = status;
  }
}

export interface GoalView {
  goal_id: string;
  created_at: string;
  statement: string | null;
  /** goal_horizon vocabulary code — "3m", "6m", "12m"-class values — or the owner's own words for it. */
  horizon: string | null;
  /**
   * focus_area vocabulary code. For an area in the owner's own words it is what
   * they placed it under, else an option of the same kind; null when the words
   * are only loosely like one, as when no area was asked.
   */
  area: string | null;
  /** The area in the owner's own words: what a screen shows. */
  area_words?: string;
  target_value: string | null;
}

const ATTRS = ["statement", "horizon", "area", "target_value"] as const;
type GoalAttr = (typeof ATTRS)[number];

/** The ids of the goals the person took off: nothing they said of one stands, all of it is kept (rule 3). */
export async function goalsTakenOff(profileId: string): Promise<Set<string>> {
  const rows = await db
    .select({ key: fieldRecords.field_key })
    .from(fieldRecords)
    .where(
      and(
        eq(fieldRecords.profile_id, profileId),
        like(fieldRecords.field_key, "goals.%.statement"),
        eq(fieldRecords.status, "not_applicable"),
        isNull(fieldRecords.superseded_at),
      ),
    );
  return new Set(rows.map((r) => r.key.split(".")[1]!));
}

/** The goals that stand, oldest first: every reader of a business's goals starts here. */
export async function liveGoals(profileId: string): Promise<{ id: string; created_at: string }[]> {
  const off = [...(await goalsTakenOff(profileId))];
  return db
    .select({ id: goals.id, created_at: goals.created_at })
    .from(goals)
    .where(
      and(
        eq(goals.profile_id, profileId),
        off.length === 0 ? undefined : notInArray(goals.id, off),
      ),
    )
    .orderBy(goals.created_at);
}

export async function listGoals(profileId: string): Promise<GoalView[]> {
  const spine = await liveGoals(profileId);
  const views: GoalView[] = [];
  for (const row of spine) {
    const view: GoalView = {
      goal_id: row.id,
      created_at: row.created_at,
      statement: null,
      horizon: null,
      area: null,
      target_value: null,
    };
    const facts = await readChoices(
      profileId,
      ATTRS.map((attr) => `goals.${row.id}.${attr}`),
    );
    for (const attr of ATTRS) {
      const key = `goals.${row.id}.${attr}`;
      // horizon and area are single-selects: the intake stores {code}.
      const words = wordsFor(key, facts);
      if (attr === "area" && words !== null) {
        const kind = kindFor(key, facts);
        view.area = kind !== null && kind.near !== "loosely" ? kind.code : null;
        view.area_words = words;
        continue;
      }
      const v = words ?? enumCode(facts.get(key)?.value);
      if (v !== null) view[attr] = v;
    }
    views.push(view);
  }
  return views;
}

export interface GoalInput {
  statement: string;
  horizon?: string | null;
  area?: string | null;
  target_value?: string | null;
}

async function validateCodes(input: Partial<GoalInput>): Promise<void> {
  if (input.horizon) {
    const codes = await vocabularyCodes("goal_horizon");
    if (!codes.includes(input.horizon)) {
      throw new GoalError(`horizon must be one of: ${codes.join(", ")}`, 422);
    }
  }
  if (input.area) {
    const codes = await vocabularyCodes("focus_area");
    if (!codes.includes(input.area)) {
      throw new GoalError(`area must be one of: ${codes.join(", ")}`, 422);
    }
  }
}

/**
 * Who stated it. The goals screen writes owner_input at 0.75; the chat
 * (feature 33) writes the owner's confirmed message — conversation at
 * 0.70, naming the utterance (conversation-channel §2.1, §2.3).
 */
export interface GoalWriteSource {
  source: SourceRef;
  confidence: number;
}
const OWNER_INPUT: GoalWriteSource = { source: { kind: "owner_input" }, confidence: 0.75 };

async function writeAttr(
  profileId: string,
  goalId: string,
  attr: GoalAttr,
  value: string,
  by: GoalWriteSource = OWNER_INPUT,
  tx?: DbTx,
): Promise<string> {
  const at = isoDateTime(new Date().toISOString());
  return writeField(
    profileId,
    createField<string>({
      id: fieldId(`goals.${goalId}.${attr}`),
      value,
      status: "answered",
      confidence: confidence(by.confidence),
      source: by.source,
      observed_at: at,
      recorded_at: at,
    }),
    tx ? { tx } : {},
  );
}

/**
 * One attribute of one goal, superseding — the chat's single-change
 * write (feature 33). Returns the new field record's id.
 */
export async function setGoalAttr(
  profileId: string,
  goalId: string,
  attr: "statement" | "target_value",
  value: string,
  by: GoalWriteSource,
  /** Join the caller's transaction (the chat's confirm, #21); validation is then the caller's. */
  tx?: DbTx,
): Promise<string> {
  const [spine] = await db
    .select({ id: goals.id, profile_id: goals.profile_id })
    .from(goals)
    .where(eq(goals.id, goalId));
  if (!spine || spine.profile_id !== profileId) throw new GoalError("no such goal", 404);
  if (value.trim() === "") throw new GoalError("a goal needs words", 422);
  return writeAttr(profileId, goalId, attr, value.trim(), by, tx);
}

/** Add a goal the owner states outside the interview. */
export async function addGoal(
  profileId: string,
  input: GoalInput,
  by: GoalWriteSource = OWNER_INPUT,
  /** Join the caller's transaction (the chat's confirm, #21); validation is then the caller's. */
  tx?: DbTx,
): Promise<GoalView> {
  if (input.statement.trim() === "") {
    throw new GoalError("a goal needs a statement: what do you want to achieve?", 422);
  }
  await validateCodes(input);
  const [row] = await (tx ?? db)
    .insert(goals)
    .values({ profile_id: profileId })
    .returning({ id: goals.id, created_at: goals.created_at });
  if (!row) throw new GoalError("could not create the goal", 500);
  await writeAttr(profileId, row.id, "statement", input.statement.trim(), by, tx);
  if (input.horizon) await writeAttr(profileId, row.id, "horizon", input.horizon, by, tx);
  if (input.area) await writeAttr(profileId, row.id, "area", input.area, by, tx);
  if (input.target_value) {
    await writeAttr(profileId, row.id, "target_value", input.target_value, by, tx);
  }
  if (tx) {
    // Uncommitted: the read path can't see it yet, so the view is what was written.
    return {
      goal_id: row.id,
      created_at: row.created_at,
      statement: input.statement.trim(),
      horizon: input.horizon ?? null,
      area: input.area ?? null,
      target_value: input.target_value ?? null,
    };
  }
  const [view] = (await listGoals(profileId)).filter((g) => g.goal_id === row.id);
  return view as GoalView;
}

/** Refine a goal — each changed attribute supersedes, never overwrites. */
export async function updateGoal(
  profileId: string,
  goalId: string,
  patch: Partial<GoalInput>,
): Promise<GoalView> {
  const [spine] = await db
    .select({ id: goals.id, profile_id: goals.profile_id })
    .from(goals)
    .where(eq(goals.id, goalId));
  if (!spine || spine.profile_id !== profileId) throw new GoalError("no such goal", 404);
  await validateCodes(patch);
  for (const attr of ATTRS) {
    const value = patch[attr];
    if (typeof value === "string" && value.trim() !== "") {
      await writeAttr(profileId, goalId, attr, value.trim());
    }
  }
  const [view] = (await listGoals(profileId)).filter((g) => g.goal_id === goalId);
  return view as GoalView;
}

/**
 * Take a goal off the list. Every field of it is superseded by "not
 * applicable", so what it said stays in history (rule 3) and nothing
 * reads it as a goal any more.
 */
export async function removeGoal(profileId: string, goalId: string): Promise<void> {
  const [live] = (await liveGoals(profileId)).filter((g) => g.id === goalId);
  if (!live) throw new GoalError("no such goal", 404);
  const said = await db
    .select({ key: fieldRecords.field_key })
    .from(fieldRecords)
    .where(
      and(
        eq(fieldRecords.profile_id, profileId),
        like(fieldRecords.field_key, `goals.${goalId}.%`),
        isNull(fieldRecords.superseded_at),
        inArray(fieldRecords.status, ["answered", "inferred", "unknown", "skipped", "unasked"]),
      ),
    );
  // The statement last: until it is gone the goal still stands, so a try cut short can be made again.
  const statement = `goals.${goalId}.statement`;
  const keys = [...said.map((r) => r.key).filter((k) => k !== statement), statement];
  for (const key of keys) {
    const at = isoDateTime(new Date().toISOString());
    await writeField(
      profileId,
      createField<unknown>({
        id: fieldId(key),
        value: null,
        status: "not_applicable",
        confidence: confidence(0),
        source: { kind: "owner_input" },
        observed_at: at,
        recorded_at: at,
        note: "taken off the list by the owner",
      }),
    );
  }
}

export interface GoalSuggestion {
  statement: string;
  /** Where it came from — the recommendation on the report, by index. */
  source: string;
}

/**
 * Suggest goals from the latest diagnosis — deterministic, from the
 * recommendations' own titles. SUGGESTED, never written: the screen
 * offers each as one click, and only the owner's click writes.
 */
export async function suggestGoalsFromReport(profileId: string): Promise<GoalSuggestion[]> {
  const [report] = await db
    .select({ id: diagnosisReports.id, recommendations: diagnosisReports.recommendations })
    .from(diagnosisReports)
    .where(eq(diagnosisReports.profile_id, profileId))
    .orderBy(desc(diagnosisReports.generated_at))
    .limit(1);
  if (!report) return [];
  const recs = report.recommendations as StoredRecommendation[];
  const existing = new Set(
    (await listGoals(profileId)).map((g) => g.statement?.toLowerCase().trim()).filter(Boolean),
  );
  return recs
    .filter((r) => r.status !== "rejected")
    .map((r, i) => ({ statement: r.title, source: `report:${report.id}:rec:${i}` }))
    .filter((s) => !existing.has(s.statement.toLowerCase().trim()));
}
