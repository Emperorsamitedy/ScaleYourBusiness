// The report service — Session G (P1-34..39) / build-sequence steps 44-46.
//
// A report reads a SNAPSHOT, not the live profile (P1-34): generation
// pins the snapshot id, and every later read renders from that frozen
// state. The cost guard is structural: if the latest report's snapshot
// matches the profile's current content hash, generation RETURNS THE
// EXISTING REPORT — the two Opus calls (~€0.12 measured) cannot be spent
// twice on identical facts.
//
// Responses (P1-38/39) mutate the recommendation's status in the report
// row — the current view — and append to the decision log in the same
// transaction — the history. The reason chips' text is the training
// corpus for every later proposal; it is stored verbatim in the log
// payload, hashed on the row.
//
// Phase 2 (P2-10/11): a connector measurement is labelled "measured", and
// where it superseded something the owner said, the economics block
// carries both figures (rule 11) rather than silently swapping them.
//
// P2-30: the trading-hours findings ride beside the economics as their
// own deterministic block, computed from measured hourly sales at
// generation and frozen on the row with the report.
//
// P5-13: the site audit's measured findings (lib/site/audit) join the
// findings list itself, marked `kind: "measured"`, citing presence.site_audit.
//
// I-44a: a large benchmark gap (lib/benchmarks/gap) joins it too, marked
// `kind: "benchmark"`, citing the margin's own fact keys. Neither prompt's
// text changes: the recommendations model reads it in its FINDINGS list.

import {
  answerWithWords,
  besideWhich,
  isNearestKey,
  saidBeside,
  standsBeside,
} from "../core/own-words";
import { logSafeError } from "../core/log-safe";
import { createHash } from "node:crypto";
import { and, desc, eq, gt, isNull } from "drizzle-orm";
import { db } from "../../db";
import bankFile from "../../specs/question-bank-v1.json";
import {
  accounts,
  businessProfiles,
  decisionLog,
  diagnosisReports,
  fieldRecords,
  profileSnapshots,
} from "../../db/schema";
import { displaySourceKind } from "../connectors/measured";
import { statedVsMeasured } from "../connectors/stated-vs-measured";
import type { Field } from "../core/field";
import { format, money } from "../core/money";
import { computeEconomics } from "../economics/unit-economics";
import type { EconomicsResult } from "../economics/unit-economics";
import type { DiagnosisFinding, DiagnosisLlm } from "../diagnosis/findings";
import { DiagnosisError, runDiagnosis, sortFindings } from "../diagnosis/findings";
import type { Recommendation, RecommendationsLlm } from "../diagnosis/recommendations";
import { runRecommendations } from "../diagnosis/recommendations";
import type { TradingHoursBlock } from "../hours/findings";
import { tradingFindings } from "../hours/findings";
import { tradingAnalysis } from "../hours/trading";
import {
  displayValue,
  entityNamesOf,
  gapBuys,
  ownChoice,
  readSupersededFacts,
  sourceDetail,
} from "../profile/factsheet";
import type { FactHistory, GapRow } from "../profile/factsheet";
import { inWordsOf } from "../profile/named-rows";
import { ensureSnapshot, readSnapshot } from "../profile/snapshot";
import { computeCompleteness } from "../scorer/completeness";
import { reportGapFinding } from "../benchmarks/gap-read";
import { SITE_AUDIT_KEY } from "../site/audit/findings";
import { withSiteFindings } from "../site/audit/plain";
import { siteFindingsForReport } from "../site/audit/service";
import { recordFunnelEvent } from "../intake/telemetry";
import { applicableQuestions } from "../resolver/applicability";
import type { AppLocale } from "../i18n/locales";
import { isAppLocale } from "../i18n/locales";
import { withinRateLimit } from "../core/rate-limit";
import type { Grade } from "../core/grade";
import { isGrade } from "../core/grade";
import { QuotaError, assertWithinQuota } from "../billing/usage";
import { diagnosisGrade } from "../diagnosis/diagnosis-grade";
import type { DiffableFinding, DiffableReport, ReportDiff } from "../diagnosis/diff";
import { diffReports } from "../diagnosis/diff";
import { registerLeaks } from "../diagnosis/leaks";
import type { PricedGap } from "../diagnosis/priced-gaps";
import { priceGaps } from "../diagnosis/priced-gaps";
import { solutionKey } from "../solutions/types";
import { runValidationForWrite } from "../validation/engine";
import type { ReportStep, RunningReport } from "./run-progress";
import { finishRun, moveRun, runningReport, startRun } from "./runs";

/** A finding's key across versions: its area and its title, normalised. */
function findingKey(f: { area?: string; title: string; severity: string }): DiffableFinding {
  return { key: solutionKey(f), title: f.title, severity: f.severity };
}

function moneyOrNull(m: unknown): { amount_minor: number; currency: string } | null {
  const v = m as { amount_minor?: unknown; currency?: unknown } | null | undefined;
  return v && Number.isSafeInteger(v.amount_minor) && typeof v.currency === "string"
    ? { amount_minor: v.amount_minor as number, currency: v.currency }
    : null;
}

/** The economics figures a diff compares: minor units or numbers, never words. */
function figuresOf(e: EconomicsResult): Record<string, number | null> {
  const m = (c: { value: { amount_minor: number } } | null | undefined) =>
    c?.value.amount_minor ?? null;
  return {
    blended_margin_pct: e.blended_margin_pct?.value ?? null,
    average_order_value: m(e.average_order_value),
    cost_per_acquisition: m(e.cost_per_acquisition),
    fixed_costs_monthly: m(e.fixed_costs_monthly),
    break_even_revenue: e.break_even?.value.revenue_per_month.amount_minor ?? null,
  };
}

function diffable(row: typeof diagnosisReports.$inferSelect): DiffableReport {
  return {
    id: row.id,
    generated_at: row.generated_at,
    grade: isGrade(row.diagnosis_grade) ? (row.diagnosis_grade as Grade) : null,
    findings: (row.findings as DiagnosisFinding[]).map(findingKey),
    figures: figuresOf(row.unit_economics as EconomicsResult),
  };
}

/** The bank's question id → the fact key it writes (gaps carry the id). */
let writesTo: Map<string, string> | null = null;
function fieldKeyOf(questionId: string): string {
  if (!writesTo) {
    writesTo = new Map(
      (bankFile as { questions: { id: string; writes_to: string }[] }).questions.map((q) => [
        q.id,
        q.writes_to,
      ]),
    );
  }
  return writesTo.get(questionId) ?? questionId;
}

export class ReportError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "ReportError";
    this.status = status;
  }
}

/** A report is being written for this business already: the caller shows that one. */
export class ReportBeingWritten extends ReportError {
  readonly running: RunningReport | null;
  constructor(running: RunningReport | null) {
    super("your report is being written already", 409);
    this.name = "ReportBeingWritten";
    this.running = running;
  }
}

const DAY_MS = 24 * 60 * 60_000;
// Generous for genuine use (a few real re-diagnoses after real edits in a
// day); far below the "hundreds per minute" an unbounded loop could do.
const REPORT_FRESH_DAILY_LIMIT = 10;

export type RecommendationResponse = "look_into" | "not_for_us";

export interface StoredRecommendation extends Recommendation {
  status: "proposed" | "accepted" | "rejected";
  rejection_reason: string | null;
}

export interface ReportView {
  id: string;
  profile_id: string;
  snapshot_id: string;
  generated_at: string;
  summary: string;
  completeness: number;
  cost_eur: number;
  unit_economics: EconomicsResult;
  findings: DiagnosisFinding[];
  recommendations: StoredRecommendation[];
  data_gaps: GapRow[];
  /** P2-30: null when no stated hours or no hourly sales are measured. */
  trading_hours: TradingHoursBlock | null;
  /** Evidence rendering (P1-36): key → value/status/confidence/source. */
  fact_map: Record<
    string,
    {
      value: string | null;
      status: string;
      confidence: number;
      source_kind: string;
      /** When the fact was true, a question id / URL / method, and any note — printed beside it. */
      observed_at: string;
      source_detail: string | null;
      note: string | null;
      /** A list told in the person's own words: never shown to a reader of a shared report. */
      in_words?: true;
      /** The stored answer, where it holds the person's own words: no reader of a shared report sees it. */
      choice?: unknown;
      /** On a shared link: the owner's own words stood here, and only the options they picked are in `value`. */
      withheld?: true;
    }
  >;
  /**
   * The derivation sheet's "history": every superseded record of the
   * profile's facts, by key, newest first (rule 3 — superseded, never
   * erased). Read at view time, so a correction made after the report
   * was issued still shows against the figure it would have changed.
   */
  history: FactHistory;
  /** The report issued before this one, for the "prior" column; null when this is the first. */
  prior: PriorReport | null;
  /**
   * L-5: the language the model wrote this report's words in — its
   * generator's. A reader in another language reads it as written.
   */
  language: AppLocale;
  /** The v1 spec §6.2: A or B may lead with money; C and D may not. Older reports read as D. */
  diagnosis_grade: Grade;
  /** §6.4: the version, and what moved since the report before (null on the first). */
  version: number;
  diff: ReportDiff | null;
  /** §6.3: every gap priced and ranked; the first three are the first week. */
  priced_gaps: PricedGap[];
  /**
   * Audit 2026-12-20, S8: the facts recorded after this report's snapshot,
   * read at view time. A report is never rewritten under the reader (its
   * numbers stay reproducible); it says instead that the facts under it
   * have moved, and which.
   */
  changed_since: ChangedSince;
}

export interface ChangedSince {
  /** The snapshot the report was written from was taken at this instant. */
  since: string;
  count: number;
  /** The changed field keys, sorted, at most CHANGED_KEYS_SHOWN of them. */
  keys: string[];
}

export const CHANGED_KEYS_SHOWN = 20;

/** Pure: the current records recorded after `since`, one per key. */
export function changedSince(
  rows: readonly { field_key: string; recorded_at: string }[],
  since: string,
): ChangedSince {
  const at = Date.parse(since);
  const keys = [
    ...new Set(rows.filter((r) => Date.parse(r.recorded_at) > at).map((r) => r.field_key)),
  ].sort();
  return { since, count: keys.length, keys: keys.slice(0, CHANGED_KEYS_SHOWN) };
}

/** The profile's current facts recorded after the report's snapshot was taken. */
async function factsChangedSince(profileId: string, snapshotId: string): Promise<ChangedSince> {
  const [snap] = await db
    .select({ taken_at: profileSnapshots.taken_at })
    .from(profileSnapshots)
    .where(eq(profileSnapshots.id, snapshotId));
  if (!snap) return { since: "", count: 0, keys: [] };
  const rows = await db
    .select({ field_key: fieldRecords.field_key, recorded_at: fieldRecords.recorded_at })
    .from(fieldRecords)
    .where(
      and(
        eq(fieldRecords.profile_id, profileId),
        isNull(fieldRecords.superseded_at),
        gt(fieldRecords.recorded_at, snap.taken_at),
      ),
    );
  // What stands beside an answer moves with it, and is no change of its own (data-model §3.4).
  return changedSince(
    rows.filter((r) => besideWhich(r.field_key) === null),
    snap.taken_at,
  );
}

export interface PriorReport {
  id: string;
  generated_at: string;
  unit_economics: EconomicsResult;
}

/**
 * Pure: the snapshot's facts as the report names them. What stands beside an
 * answer in the owner's own words is no fact of its own (data-model §3.4). A
 * report from before that may rest a finding on the words kept apart, so those
 * stay where `cited` says so.
 */
export function factMapOf(
  facts: ReadonlyMap<string, Field<unknown>>,
  cited: (key: string) => boolean,
): ReportView["fact_map"] {
  const out: ReportView["fact_map"] = {};
  const names = entityNamesOf(facts);
  for (const [key, f] of facts) {
    if (standsBeside(key, (k) => facts.has(k)) && (isNearestKey(key) || !cited(key))) continue;
    const value = f.value === null ? null : answerWithWords(key, facts);
    out[key] = {
      value: displayValue(value, names),
      status: f.status,
      confidence: f.confidence,
      source_kind: displaySourceKind(f.source),
      observed_at: f.observed_at,
      source_detail: sourceDetail(f.source),
      // What the owner typed beside an option is on their fact sheet, and in no copy of a report.
      note: saidBeside(f.note).note,
      ...(inWordsOf(f.value) === null ? {} : { in_words: true as const }),
      ...ownChoice(value),
    };
  }
  return out;
}

async function factMap(row: typeof diagnosisReports.$inferSelect): Promise<ReportView["fact_map"]> {
  const said = JSON.stringify([row.findings, row.recommendations]);
  const { facts } = await readSnapshot(row.snapshot_id);
  return factMapOf(facts, (key) => said.includes(JSON.stringify(key)));
}

/** Pure: the prior-report slice of an earlier row, or null when there is none. */
export function priorOf(row: typeof diagnosisReports.$inferSelect | undefined): PriorReport | null {
  if (!row) return null;
  return {
    id: row.id,
    generated_at: row.generated_at,
    unit_economics: row.unit_economics as EconomicsResult,
  };
}

/** The report issued immediately before `row` for the same profile. */
async function priorReport(row: typeof diagnosisReports.$inferSelect): Promise<PriorReport | null> {
  const rows = await db
    .select()
    .from(diagnosisReports)
    .where(eq(diagnosisReports.profile_id, row.profile_id))
    .orderBy(desc(diagnosisReports.generated_at))
    .limit(12);
  const at = rows.findIndex((r) => r.id === row.id);
  return priorOf(at >= 0 ? rows[at + 1] : undefined);
}

async function viewOf(row: typeof diagnosisReports.$inferSelect): Promise<ReportView> {
  const [facts, history, prior, changed] = await Promise.all([
    factMap(row),
    readSupersededFacts(row.profile_id),
    priorReport(row),
    factsChangedSince(row.profile_id, row.snapshot_id),
  ]);
  return rowToView(row, facts, history, prior, changed);
}

function rowToView(
  row: typeof diagnosisReports.$inferSelect,
  facts: ReportView["fact_map"],
  history: FactHistory,
  prior: PriorReport | null,
  changed: ChangedSince,
): ReportView {
  return {
    id: row.id,
    profile_id: row.profile_id,
    snapshot_id: row.snapshot_id,
    generated_at: row.generated_at,
    summary: row.summary,
    completeness: Number(row.completeness),
    cost_eur: Number(row.cost_eur),
    unit_economics: row.unit_economics as EconomicsResult,
    findings: row.findings as DiagnosisFinding[],
    recommendations: row.recommendations as StoredRecommendation[],
    data_gaps: row.data_gaps as GapRow[],
    trading_hours: (row.trading_hours as TradingHoursBlock | null) ?? null,
    fact_map: facts,
    history,
    prior,
    language: isAppLocale(row.language) ? row.language : "en",
    diagnosis_grade: isGrade(row.diagnosis_grade) ? row.diagnosis_grade : "D",
    version: row.version ?? 1,
    diff: (row.diff as ReportDiff | null) ?? null,
    priced_gaps: (row.priced_gaps as PricedGap[] | null) ?? [],
    changed_since: changed,
  };
}

export async function latestReport(profileId: string): Promise<ReportView | null> {
  const [row] = await db
    .select()
    .from(diagnosisReports)
    .where(eq(diagnosisReports.profile_id, profileId))
    .orderBy(desc(diagnosisReports.generated_at))
    .limit(1);
  if (!row) return null;
  return viewOf(row);
}

/**
 * One report by id, only if it belongs to this profile — what a shared link
 * (idea 51, lib/report/share.ts) renders: the report the link was made for,
 * never whichever is latest.
 */
export async function reportForProfile(
  profileId: string,
  reportId: string,
): Promise<ReportView | null> {
  const [row] = await db
    .select()
    .from(diagnosisReports)
    .where(and(eq(diagnosisReports.id, reportId), eq(diagnosisReports.profile_id, profileId)));
  if (!row) return null;
  return viewOf(row);
}

/**
 * Generate — or return the report that already covers this exact profile
 * state. The Opus spend happens at most once per snapshot content.
 */
export async function generateReport(args: {
  accountId: string;
  profileId: string;
  findingsLlm?: DiagnosisLlm;
  recommendationsLlm?: RecommendationsLlm;
  /**
   * L-5: the language of the person generating it; the model writes in it
   * and the row records it. The cost guard is unchanged: a report already
   * covering this snapshot is returned in the language it was written in.
   */
  locale?: AppLocale;
}): Promise<{ report: ReportView; fresh: boolean }> {
  const locale = args.locale ?? "en";
  const snapshot = await ensureSnapshot(args.profileId, "report");

  const [existing] = await db
    .select()
    .from(diagnosisReports)
    .where(eq(diagnosisReports.profile_id, args.profileId))
    .orderBy(desc(diagnosisReports.generated_at))
    .limit(1);
  if (existing && existing.snapshot_id === snapshot.id) {
    return { report: await viewOf(existing), fresh: false };
  }
  // Asked for again while it is being written (the page was left and opened
  // again): never a second one beside it, and nothing counted against the day.
  const going = await runningReport(args.profileId);
  if (going) throw new ReportBeingWritten(going);
  // The multi-market spec §B.4: a plan's AI allowance is a hard cap.
  try {
    await assertWithinQuota(args.accountId, args.profileId, "llm_tokens");
  } catch (error) {
    if (error instanceof QuotaError) throw new ReportError(error.message, 429);
    throw error;
  }

  // Security review 2026-11-09: the cost guard above only skips an
  // UNCHANGED profile — nothing bounded how often a signed-in owner could
  // force a fresh (paid, ~€0.12 per the comment above) generation by
  // toggling any fact back and forth in a loop. A fixed daily cap per
  // profile closes the unbounded-spend path without touching the
  // legitimate case of a handful of genuine re-diagnoses after real edits.
  if (
    !(await withinRateLimit(`report:fresh:${args.profileId}`, REPORT_FRESH_DAILY_LIMIT, DAY_MS))
  ) {
    throw new ReportError(
      "too many fresh reports requested for this business today: try again tomorrow",
      429,
    );
  }

  const runId = await startRun(args.profileId);
  if (runId === null) throw new ReportBeingWritten(await runningReport(args.profileId));
  try {
    const report = await writeReport({
      ...args,
      locale,
      snapshotId: snapshot.id,
      existing: existing ?? null,
      onStep: (step) => moveRun(runId, step),
    });
    await finishRun(runId, "done", report.id);
    return { report, fresh: true };
  } catch (error) {
    // The run's own row must never hide why it failed.
    await finishRun(runId, "failed").catch(() => undefined);
    throw error;
  }
}

/** The report itself, step by step: each step is said as it begins. */
async function writeReport(args: {
  accountId: string;
  profileId: string;
  findingsLlm?: DiagnosisLlm;
  recommendationsLlm?: RecommendationsLlm;
  locale: AppLocale;
  snapshotId: string;
  /** The report before this one. */
  existing: typeof diagnosisReports.$inferSelect | null;
  onStep: (step: ReportStep) => Promise<void>;
}): Promise<ReportView> {
  const { locale, existing } = args;
  // A product said to cost nothing is asked about again (lib/validation/rules),
  // also when it was answered before that question existed.
  await runValidationForWrite(args.profileId, "offers.", ["product_costs_nothing"]);

  // The expensive part — findings, then recommendations addressing them.
  await args.onStep("findings");
  const diagnosis = await runDiagnosis({
    accountId: args.accountId,
    profileId: args.profileId,
    locale,
    ...(args.findingsLlm ? { llm: args.findingsLlm } : {}),
  });
  // P5-13: the site audit's measured findings ride beside the model's —
  // from the audit the snapshot's presence.site_audit fact names, each
  // citing that fact (P1-24), marked measured, severest first with the rest.
  // What the diagnosis already says of the website isn't said a second time.
  const view = await readSnapshot(args.snapshotId);
  let findings = diagnosis.findings;
  try {
    const measured = await siteFindingsForReport(
      view.facts.get(SITE_AUDIT_KEY),
      args.profileId,
      locale,
    );
    findings = sortFindings(withSiteFindings(measured, diagnosis.findings));
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "report_site_audit_failed",
        account_id: args.accountId,
        profile_id: args.profileId,
        ...logSafeError(error),
      }),
    );
  }
  // I-44a: a large, like-for-like gap against Eurostat's figure for similar
  // businesses joins the findings the same way, as structured input marked
  // `kind: "benchmark"` — decided by lib/benchmarks/gap's stated threshold,
  // never by the model. Computed from the snapshot's facts, frozen on the row.
  try {
    const gap = await reportGapFinding(args.profileId, view.facts);
    if (gap) findings = sortFindings([gap, ...findings]);
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "report_benchmark_gap_failed",
        account_id: args.accountId,
        profile_id: args.profileId,
        ...logSafeError(error),
      }),
    );
  }

  await args.onStep("recommendations");
  const recs = await runRecommendations({
    accountId: args.accountId,
    profileId: args.profileId,
    findings,
    locale,
    ...(args.recommendationsLlm ? { llm: args.recommendationsLlm } : {}),
  });

  await args.onStep("writing");
  // The deterministic parts — economics and gaps, from the same snapshot.
  const [acct] = await db
    .select({ currency: accounts.reporting_currency })
    .from(businessProfiles)
    .innerJoin(accounts, eq(accounts.id, businessProfiles.account_id))
    .where(eq(businessProfiles.id, args.profileId));
  // Rule 11: where a connector superseded the owner's figure, carry both.
  const economics: EconomicsResult = {
    ...computeEconomics(view, acct?.currency ?? "EUR"),
    stated_vs_measured: await statedVsMeasured(args.snapshotId),
  };

  const completeness = await computeCompleteness(args.profileId);
  const responded = new Set(
    [...view.facts.entries()]
      .filter(
        ([, f]) => f.status === "answered" || f.status === "inferred" || f.status === "unknown",
      )
      .map(([key]) => key),
  );
  const blocking = new Set(completeness.blocking_gaps);
  const gaps: GapRow[] = (await applicableQuestions(args.profileId))
    .filter((q) => !responded.has(q.writes_to))
    .map((q) => ({
      question_id: q.id,
      prompt:
        typeof (q.prompt as { en?: unknown })?.en === "string"
          ? (q.prompt as { en: string }).en
          : q.id,
      section: q.section,
      priority: q.priority,
      buys: gapBuys(q),
      blocking: blocking.has(q.writes_to),
    }))
    .sort((a, b) => Number(b.blocking) - Number(a.blocking))
    .slice(0, 8);

  // P2-30: deterministic, from measured hourly sales; never fails the report.
  let tradingHours: TradingHoursBlock | null = null;
  try {
    tradingHours = tradingFindings(
      await tradingAnalysis(args.profileId, new Date(), (m, c) => format(money(m, c))),
    );
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "report_trading_hours_failed",
        account_id: args.accountId,
        profile_id: args.profileId,
        ...logSafeError(error),
      }),
    );
  }

  const stored: StoredRecommendation[] = recs.recommendations.map((r) => ({
    ...r,
    status: "proposed",
    rejection_reason: null,
  }));

  // The v1 spec §6: the Diagnosis Grade, the gaps priced against the
  // recommendations resting on them, and — after the first — the diff
  // against the report before. Deterministic; no model call.
  const grade = await diagnosisGrade(args.accountId);
  const stakes = recs.recommendations.map((r) => ({
    cites: [...new Set(r.addresses.flatMap((i) => findings[i]?.evidence ?? []))],
    low: moneyOrNull(r.scenario.downside_case?.profit_delta_monthly),
    high: moneyOrNull(r.scenario.upside_case?.profit_delta_monthly),
  }));
  const pricedGaps = priceGaps(
    gaps.map((g) => ({
      question_id: g.question_id,
      field_key: fieldKeyOf(g.question_id),
      prompt: g.prompt,
    })),
    stakes,
  );
  const version = existing ? (existing.version ?? 1) + 1 : 1;
  const diff = existing
    ? diffReports(
        diffable(existing),
        {
          id: "next",
          generated_at: new Date().toISOString(),
          grade: grade.grade,
          findings: findings.map(findingKey),
          figures: figuresOf(economics),
        },
        version,
      )
    : null;

  const [row] = await db
    .insert(diagnosisReports)
    .values({
      profile_id: args.profileId,
      snapshot_id: args.snapshotId,
      summary: diagnosis.summary,
      completeness: String(diagnosis.completeness),
      cost_eur: String(diagnosis.cost_eur + recs.cost_eur),
      unit_economics: economics,
      findings,
      recommendations: stored,
      data_gaps: gaps,
      trading_hours: tradingHours,
      language: locale,
      diagnosis_grade: grade.grade,
      version,
      diff,
      priced_gaps: pricedGaps,
    })
    .returning();
  if (!row) throw new DiagnosisError("report insert failed");

  // §6.4: the open leak register — each finding a recommendation prices,
  // opened once and kept across re-diagnoses.
  await registerLeaks(
    args.profileId,
    row.id,
    recs.recommendations.flatMap((r) =>
      r.addresses
        .map((i) => findings[i])
        .filter((f): f is DiagnosisFinding => f !== undefined)
        .map((f) => ({
          key: findingKey(f).key,
          title: f.title,
          low: moneyOrNull(r.scenario.downside_case?.profit_delta_monthly),
          high: moneyOrNull(r.scenario.upside_case?.profit_delta_monthly),
          grade: grade.grade,
        })),
    ),
  ).catch((error: unknown) =>
    console.error(
      JSON.stringify({
        event: "leak_register_failed",
        account_id: args.accountId,
        ...logSafeError(error),
      }),
    ),
  );

  await recordFunnelEvent(args.profileId, "funnel_report_delivered");
  return viewOf(row);
}

/**
 * P1-38/39: the owner's answer to a recommendation. The report row holds
 * the current status; the decision log holds every response ever given,
 * append-only, reason verbatim in the hashed payload.
 */
export async function respondToRecommendation(args: {
  profileId: string;
  reportId: string;
  index: number;
  response: RecommendationResponse;
  reason?: string;
}): Promise<StoredRecommendation> {
  const [row] = await db
    .select()
    .from(diagnosisReports)
    .where(eq(diagnosisReports.id, args.reportId));
  if (!row || row.profile_id !== args.profileId) {
    throw new DiagnosisError("no such report for this profile");
  }
  const recs = row.recommendations as StoredRecommendation[];
  const rec = recs[args.index];
  if (!rec) throw new DiagnosisError(`no recommendation at index ${args.index}`);

  rec.status = args.response === "look_into" ? "accepted" : "rejected";
  rec.rejection_reason =
    args.response === "not_for_us" && args.reason && args.reason.trim() !== ""
      ? args.reason.trim()
      : null;

  const payload = {
    report_id: args.reportId,
    recommendation_index: args.index,
    recommendation_title: rec.title,
    response: args.response,
    reason: rec.rejection_reason,
  };

  await db.transaction(async (tx) => {
    await tx
      .update(diagnosisReports)
      .set({ recommendations: recs })
      .where(eq(diagnosisReports.id, args.reportId));
    await tx.insert(decisionLog).values({
      profile_id: args.profileId,
      actor: "owner",
      kind: args.response === "look_into" ? "approval" : "rejection",
      ref_id: `${args.reportId}#${args.index}`,
      payload_hash: createHash("sha256").update(JSON.stringify(payload)).digest("hex"),
    });
  });

  await recordFunnelEvent(args.profileId, "funnel_recommendation_response", {
    response: args.response,
    recommendation_index: args.index,
  });

  return rec;
}
