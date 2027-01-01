// Solving a finding, step by step (TASKS-TEDI 173): pick, answer, start, done.
//
// The report names a problem; its owner picks the ways they like (several),
// says what they think, answers one or two questions and gets a plan to start
// with one press. Each step is one row moved on by a conditional update, so
// two presses at once can't both win, and the row keeps what was picked, said
// and answered.
//
// What the press does (rule 12): it begins what ScaleX can begin by itself,
// and each of those only writes a suggestion into the approval queue, where
// it waits for its own yes. Nothing here sends, posts or changes anything
// outside ScaleX. The press is in the decision log, like the yes or no to a
// recommendation.

import { createHash } from "node:crypto";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { db } from "../../db";
import { decisionLog, diagnosisReports, findingSolutions } from "../../db/schema";
import { QuotaError, assertWithinQuota } from "../billing/usage";
import { businessContext } from "../chat/service";
import { withinRateLimit } from "../core/rate-limit";
import { logSafeError } from "../core/log-safe";
import type { DiagnosisFinding } from "../diagnosis/findings";
import type { AppLocale } from "../i18n/locales";
import type { StoredRecommendation } from "../report/service";
import { respondToRecommendation } from "../report/service";
import type { Begin } from "./begin";
import { beginLive } from "./begin";
import { changeLinks } from "./change-links";
import type { SolutionRow as Row } from "./read";
import { solutionOf } from "./read";
import type { SolveLlm } from "./think";
import {
  PLAN_SCHEMA,
  PLAN_SYSTEM,
  QUESTIONS_SCHEMA,
  QUESTIONS_SYSTEM,
  SolveUnusableError,
  WAYS_SCHEMA,
  WAYS_SYSTEM,
  liveSolveLlm,
  readPlan,
  readQuestions,
  readWays,
  solveSystem,
} from "./think";
import type {
  FindingWays,
  FollowUp,
  PickedWay,
  PlanStep,
  Solution,
  SolutionPlan,
  SolutionStatus,
} from "./types";
import { SOLVE_LIMITS, allDone, solutionKey } from "./types";

export type SolveProblem =
  | "gone" // no such finding, or it has moved on since the screen was read
  | "nothing" // nothing picked and nothing said
  | "long"
  | "unanswered"
  | "busy" // the day's presses, or the month's allowance, are used up
  | "no_answer"; // the model's answer could not be used

const STATUS: Record<SolveProblem, number> = {
  gone: 409,
  nothing: 422,
  long: 422,
  unanswered: 422,
  busy: 429,
  no_answer: 502,
};

export class SolveError extends Error {
  readonly code: SolveProblem;
  readonly status: number;
  constructor(code: SolveProblem) {
    super(`solution: ${code}`);
    this.name = "SolveError";
    this.code = code;
    this.status = STATUS[code];
  }
}

type ReportRow = typeof diagnosisReports.$inferSelect;
const OPEN: SolutionStatus[] = ["asking", "ready", "started"];
const DAY_MS = 86_400_000;

/* ── asking the model, within its limits ── */

interface Asker {
  accountId: string;
  profileId: string;
  locale: AppLocale;
  llm?: SolveLlm | undefined;
}

/**
 * One call, counted before it is made: the plan's allowance (a hard cap) and
 * the day's presses. An answer that can't be used is not asked for again by
 * itself: the person sees it and may press once more.
 */
async function think<T>(
  who: Asker,
  what: { system: string; user: string; schema: Record<string, unknown> },
  read: (answer: string) => T,
): Promise<T> {
  try {
    await assertWithinQuota(who.accountId, who.profileId, "llm_tokens");
  } catch (error) {
    if (error instanceof QuotaError) throw new SolveError("busy");
    throw error;
  }
  if (!(await withinRateLimit(`solve:${who.profileId}`, SOLVE_LIMITS.per_day, DAY_MS))) {
    throw new SolveError("busy");
  }
  try {
    const answer = await (who.llm ?? liveSolveLlm)({
      system: solveSystem(what.system, who.locale),
      user: what.user,
      schema: what.schema,
      accountId: who.accountId,
    });
    return read(answer);
  } catch (error) {
    if (error instanceof SolveUnusableError) {
      console.warn(
        JSON.stringify({
          event: "solution_unusable",
          account_id: who.accountId,
          reason: error.message,
        }),
      );
      throw new SolveError("no_answer");
    }
    throw error;
  }
}

/* ── the ways ── */

async function reportRow(profileId: string, reportId: string): Promise<ReportRow> {
  const [row] = await db
    .select()
    .from(diagnosisReports)
    .where(and(eq(diagnosisReports.id, reportId), eq(diagnosisReports.profile_id, profileId)));
  if (!row) throw new SolveError("gone");
  return row;
}

/** The advice the report already gives on a finding. */
const adviceOn = (row: ReportRow, finding: number): { at: number; rec: StoredRecommendation }[] =>
  (row.recommendations as StoredRecommendation[]).flatMap((rec, at) =>
    rec.addresses.includes(finding) ? [{ at, rec }] : [],
  );

/**
 * The ready-made ways of one report: written once, the first time its owner
 * opens it, and read from the report after that.
 */
export async function waysOf(who: Asker, reportId: string): Promise<FindingWays[]> {
  const row = await reportRow(who.profileId, reportId);
  const held = row.ways as FindingWays[] | null;
  if (held !== null) return held;
  const findings = row.findings as DiagnosisFinding[];
  if (findings.length === 0) return [];
  const user = [
    await businessContext(who.profileId),
    "",
    "THE PROBLEMS:",
    ...findings.flatMap((f, i) => [
      `[${i}] (${f.area}) ${f.title}: ${f.detail}`,
      ...adviceOn(row, i).map(({ rec }) => `    advice it already has: ${rec.title}`),
    ]),
  ].join("\n");
  const ways = await think(who, { system: WAYS_SYSTEM, user, schema: WAYS_SCHEMA }, (answer) =>
    readWays(answer, findings.length, user),
  );
  // Asked for twice at once: the first one kept is the one everybody sees.
  const [kept] = await db
    .update(diagnosisReports)
    .set({ ways })
    .where(and(eq(diagnosisReports.id, row.id), isNull(diagnosisReports.ways)))
    .returning({ ways: diagnosisReports.ways });
  if (kept) return ways;
  return ((await reportRow(who.profileId, reportId)).ways as FindingWays[] | null) ?? ways;
}

/* ── pick → questions ── */

/** Pure: the ids a person picked, as the ways and advice they name; an unknown one is refused. */
export function pickedFrom(
  ids: readonly unknown[],
  ways: FindingWays | undefined,
  advice: readonly { at: number; title: string }[],
): PickedWay[] {
  const known = new Map([
    ...advice.map((a) => [`r${a.at}`, a.title] as const),
    ...(ways?.ways ?? []).map((w) => [w.id, w.title] as const),
  ]);
  return [...new Set(ids)].map((id) => {
    const title = typeof id === "string" ? known.get(id) : undefined;
    if (title === undefined) throw new SolveError("gone");
    return { id: id as string, title };
  });
}

/** Pure: what a person typed in the field; null when they left it empty. */
export function ownWords(raw: unknown, max: number): string | null {
  const words = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim() : "";
  if (words.length > max) throw new SolveError("long");
  return words === "" ? null : words;
}

const problemLines = (s: {
  area: string;
  title: string;
  detail: string | null;
  picked: readonly string[];
  words: string | null;
}): string[] => [
  `THE PROBLEM (${s.area}): ${s.title}${s.detail ? `: ${s.detail}` : ""}`,
  s.picked.length > 0
    ? `WHAT THEY PICKED:\n${s.picked.map((p) => `- ${p}`).join("\n")}`
    : "THEY PICKED NONE OF THE READY-MADE WAYS.",
  s.words === null ? "THEY ADDED NO WORDS OF THEIR OWN." : `THEIR OWN WORDS: ${s.words}`,
];

/** They picked, or said what they think: the questions that settle the plan. */
export async function pickWays(
  who: Asker & { userId: string | null },
  given: { reportId: string; finding: number; picked: readonly unknown[]; words: unknown },
): Promise<Solution> {
  const row = await reportRow(who.profileId, given.reportId);
  const finding = (row.findings as DiagnosisFinding[])[given.finding];
  if (!finding) throw new SolveError("gone");
  const ways = (row.ways as FindingWays[] | null)?.find((w) => w.finding === given.finding);
  const advice = adviceOn(row, given.finding);
  const picked = pickedFrom(
    given.picked,
    ways,
    advice.map(({ at, rec }) => ({ at, title: rec.title })),
  );
  const words = ownWords(given.words, SOLVE_LIMITS.words);
  if (picked.length === 0 && words === null) throw new SolveError("nothing");

  const howOf = (p: PickedWay): string => {
    const how = ways?.ways.find((w) => w.id === p.id)?.how;
    const why = advice.find((a) => `r${a.at}` === p.id)?.rec.rationale;
    return [p.title, how ?? why].filter(Boolean).join(": ");
  };
  const user = [
    await businessContext(who.profileId),
    "",
    ...problemLines({ ...finding, picked: picked.map(howOf), words }),
  ].join("\n");
  const questions = await think(
    who,
    { system: QUESTIONS_SYSTEM, user, schema: QUESTIONS_SCHEMA },
    (answer) => readQuestions(answer, user),
  );

  // Advice they picked is a yes to it, recorded as one (P1-38/39).
  for (const { at, rec } of advice) {
    if (rec.status === "proposed" && picked.some((p) => p.id === `r${at}`)) {
      await respondToRecommendation({
        profileId: who.profileId,
        reportId: row.id,
        index: at,
        response: "look_into",
      });
    }
  }
  const key = solutionKey(finding);
  const made = await db.transaction(async (tx) => {
    // Begun again: the one that was open is put aside with everything in it.
    await tx
      .update(findingSolutions)
      .set({ status: "dropped", updated_at: new Date().toISOString() })
      .where(
        and(
          eq(findingSolutions.profile_id, who.profileId),
          eq(findingSolutions.finding_key, key),
          inArray(findingSolutions.status, OPEN),
        ),
      );
    const [inserted] = await tx
      .insert(findingSolutions)
      .values({
        profile_id: who.profileId,
        report_id: row.id,
        finding_key: key,
        area: finding.area,
        title: finding.title,
        picked,
        own_words: words,
        questions,
      })
      .onConflictDoNothing()
      .returning();
    return inserted;
  });
  if (!made) throw new SolveError("gone");
  return solutionOf(made);
}

/* ── answers → plan ── */

async function solutionRow(profileId: string, id: string): Promise<Row> {
  const [row] = await db
    .select()
    .from(findingSolutions)
    .where(and(eq(findingSolutions.id, id), eq(findingSolutions.profile_id, profileId)));
  if (!row) throw new SolveError("gone");
  return row;
}

/** Pure: each question with its answer; "not sure" is one, silence isn't. */
export function withAnswers(questions: readonly FollowUp[], given: readonly unknown[]): FollowUp[] {
  return questions.map((q, i) => {
    const a = given[i] as { answer?: unknown; unsure?: unknown } | undefined;
    if (a?.unsure === true) return { ...q, answer: null, unsure: true };
    const answer = ownWords(a?.answer, SOLVE_LIMITS.answer);
    if (answer === null) throw new SolveError("unanswered");
    return { ...q, answer, unsure: false };
  });
}

/** They answered: the plan, ready to start. */
export async function answerQuestions(
  who: Asker,
  given: { id: string; answers: readonly unknown[] },
): Promise<Solution> {
  const row = await solutionRow(who.profileId, given.id);
  if (row.status !== "asking") throw new SolveError("gone");
  const questions = withAnswers(row.questions as FollowUp[], given.answers);
  const user = [
    await businessContext(who.profileId),
    "",
    ...problemLines({
      area: row.area,
      title: row.title,
      detail: null,
      picked: (row.picked as PickedWay[]).map((p) => p.title),
      words: row.own_words,
    }),
    "WHAT THEY ANSWERED:",
    ...questions.map((q) => `- ${q.ask} ${q.unsure ? "(they're not sure)" : q.answer}`),
  ].join("\n");
  const plan = await think(who, { system: PLAN_SYSTEM, user, schema: PLAN_SCHEMA }, (answer) =>
    readPlan(answer, user),
  );
  const [moved] = await db
    .update(findingSolutions)
    .set({ status: "ready", questions, plan, updated_at: new Date().toISOString() })
    .where(and(eq(findingSolutions.id, row.id), eq(findingSolutions.status, "asking")))
    .returning();
  if (!moved) throw new SolveError("gone");
  return solutionOf(moved);
}

/* ── start, tick, put aside ── */

async function logged(
  row: Row,
  kind: "approval" | "rejection",
  userId: string | null,
  tx: Pick<typeof db, "insert"> = db,
): Promise<void> {
  await tx.insert(decisionLog).values({
    profile_id: row.profile_id,
    actor: "owner",
    kind,
    ref_id: `solution:${row.id}`,
    payload_hash: createHash("sha256")
      .update(
        JSON.stringify({
          solution_id: row.id,
          finding: row.title,
          picked: row.picked,
          own_words: row.own_words,
          questions: row.questions,
          plan: row.plan,
        }),
      )
      .digest("hex"),
    user_id: userId,
  });
}

/**
 * The press. The start is recorded first and can happen once; then each of
 * ScaleX's own steps begins on its own, and one that can't says why without
 * holding the others back. Pressed again on one under way, it tries only what
 * could not begin.
 */
export async function startSolution(who: Starter, id: string): Promise<Solution> {
  const row = await solutionRow(who.profileId, id);
  if (row.status === "started" && stuck(row.plan as SolutionPlan)) return beginSteps(who, row);
  const at = new Date().toISOString();
  const started = await db.transaction(async (tx) => {
    const [moved] = await tx
      .update(findingSolutions)
      .set({ status: "started", started_at: at, started_by: who.userId, updated_at: at })
      .where(and(eq(findingSolutions.id, row.id), eq(findingSolutions.status, "ready")))
      .returning();
    if (moved) await logged(moved, "approval", who.userId, tx);
    return moved;
  });
  if (!started) throw new SolveError("gone");
  return beginSteps(who, started);
}

interface Starter {
  profileId: string;
  accountId: string;
  userId: string | null;
  begin?: Begin;
}

/** Something ScaleX should have begun could not begin. */
const stuck = (plan: SolutionPlan): boolean =>
  plan.steps.some((s) => s.problem !== null && !s.done);

async function beginSteps(who: Starter, row: Row): Promise<Solution> {
  const steps: PlanStep[] = [];
  for (const step of (row.plan as SolutionPlan).steps) {
    if (step.start === null || step.done) {
      steps.push(step);
      continue;
    }
    try {
      const { href } = await (who.begin ?? beginLive)(step.start, {
        profileId: who.profileId,
        userId: who.userId,
      });
      steps.push({ ...step, href, done: true, problem: null });
    } catch (error) {
      const said = error as { status?: unknown; message?: unknown };
      // A refusal the part words itself (the watch, a missing channel) is the person's to read.
      const refusal =
        typeof said.status === "number" && said.status < 500 && typeof said.message === "string";
      if (!refusal) {
        console.error(
          JSON.stringify({
            event: "solution_step_failed",
            account_id: who.accountId,
            solution_id: row.id,
            start: step.start,
            ...logSafeError(error),
          }),
        );
      }
      steps.push({ ...step, problem: refusal ? (said.message as string) : "" });
    }
  }
  return saveSteps(row, steps);
}

async function saveSteps(row: Row, steps: PlanStep[]): Promise<Solution> {
  const plan = { ...(row.plan as SolutionPlan), steps };
  const [saved] = await db
    .update(findingSolutions)
    .set({ plan, status: allDone(plan) ? "done" : "started", updated_at: new Date().toISOString() })
    .where(
      and(eq(findingSolutions.id, row.id), inArray(findingSolutions.status, ["started", "done"])),
    )
    .returning();
  if (!saved) throw new SolveError("gone");
  return solutionOf(saved);
}

/** One of their own steps is done, or isn't after all. */
export async function tickStep(
  profileId: string,
  given: { id: string; step: number; done: boolean },
): Promise<Solution> {
  const row = await solutionRow(profileId, given.id);
  const steps = (row.plan as SolutionPlan | null)?.steps;
  const step = steps?.[given.step];
  if (!steps || !step || !["started", "done"].includes(row.status)) throw new SolveError("gone");
  return saveSteps(
    row,
    steps.map((s, i) => (i === given.step ? { ...s, done: given.done } : s)),
  );
}

/** Not this after all. What ScaleX already began keeps waiting for its own yes or no. */
export async function dropSolution(
  profileId: string,
  userId: string | null,
  id: string,
): Promise<void> {
  const row = await solutionRow(profileId, id);
  await db.transaction(async (tx) => {
    const [dropped] = await tx
      .update(findingSolutions)
      .set({ status: "dropped", updated_at: new Date().toISOString() })
      .where(and(eq(findingSolutions.id, row.id), inArray(findingSolutions.status, OPEN)))
      .returning();
    if (!dropped) throw new SolveError("gone");
    await logged(dropped, "rejection", userId, tx);
  });
}

/* ── reading ── */

/** What the report page needs beside the report: its ways, and where each fact is changed. */
export async function reportSolving(
  profileId: string,
  reportId: string,
): Promise<{ ways: FindingWays[] | null; change: Record<string, string> }> {
  const row = await reportRow(profileId, reportId);
  const keys = (row.findings as DiagnosisFinding[]).flatMap((f) => f.evidence);
  return {
    ways: (row.ways as FindingWays[] | null) ?? null,
    change: await changeLinks(profileId, keys),
  };
}
