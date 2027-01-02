// Diagnosis findings — Session E (P1-22..27) / build-sequence step 42.
//
// The only Opus workload in the product (CLAUDE.md routing), and the one
// place the system is allowed to exercise judgement about a business. Two
// rules keep that judgement honest:
//
//   1. EVIDENCE IS ENFORCED IN CODE, NOT IN THE PROMPT (P1-24). A finding
//      whose evidence array is empty, or which references a field the
//      snapshot does not hold, is REJECTED — never repaired, never
//      quietly dropped. The rejects are returned alongside the keepers so
//      a bad batch is visible, not smoothed over.
//   2. The model reads a SNAPSHOT, not the live profile. The exact facts
//      a finding pointed at can be reproduced later, byte for byte.
//
// PROMPT STATUS: CALIBRATED (2026-09-11) against five real businesses
// run through production under the re-scoped P0-86 — physical DTC small
// (FTGU) and at scale with subscriptions (Beardbrand), booking service
// (Match Artist), digital courses (Justin Welsh), plus Ember & Oak.
// Across all five: zero invented numbers, every finding evidence-cited,
// refusals chosen over guesses, and cross-fact reasoning that held up
// (inventory history → missing tracking; international digital sales →
// VAT exposure; a service-branch answer → the key-man critical). The
// two changes real runs DID force were mechanical, not prompt: the
// threeSentences decimal split and widening close_gap to fillable keys.
// Recalibrate again only when a real run produces a grounding failure.

import { computeCompleteness } from "../scorer/completeness";
import { displaySourceKind } from "../connectors/measured";
import { saidAll } from "../core/enum-value";
import type { Field } from "../core/field";
import { answerWithWords, saidBeside, standsBeside } from "../core/own-words";
import { nearestShown } from "../intake/nearest-view";
import { readAnswer } from "../llm/answer";
import { anthropicClient } from "../llm/client";
import type { LlmCallRecord } from "../llm/cost-log";
import { buildCallRecord, recordLlmCall } from "../llm/cost-log";
import type { DiagnosisModel } from "../llm/models";
import { diagnosisModel, opusShape } from "../llm/models";
import { ownerLanguageLine, withLanguage } from "../llm/language";
import { OWN_WORDS_RULE, ownWordsSaid, withSaidBeside } from "../llm/own-words";
import type { AppLocale } from "../i18n/locales";
import { ensureSnapshot, readSnapshot } from "../profile/snapshot";
import { repr } from "../profile/factsheet";
import { isLeftOut, longProductList } from "../profile/product-lines";
import { openFindings } from "../validation/engine";

// CLAUDE.md routing: Opus only for the diagnosis report. WHICH Opus is
// DIAGNOSIS_MODEL (lib/llm/models.ts), unset = claude-opus-4-8.

export class DiagnosisError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DiagnosisError";
  }
}

/** The model declined (stop_reason "refusal"): nothing is parsed from it, the cost is logged. */
export class DiagnosisRefusalError extends DiagnosisError {
  readonly category: string;
  constructor(workload: string, model: string, category: string) {
    super(`the model declined the ${workload} (${model}: ${category})`);
    this.name = "DiagnosisRefusalError";
    this.category = category;
  }
}

/* ── the types (data-model §10) ── */

export const AREAS = [
  "marketing",
  "sales",
  "finance",
  "operations",
  "product",
  "customers",
] as const;
export type Area = (typeof AREAS)[number];

export const SEVERITIES = ["critical", "high", "medium", "low"] as const;
export type Severity = (typeof SEVERITIES)[number];

/** §7 of the UX spec: severity is a mono LABEL, never a colour. The
 * report screen renders these strings in the mono face and nothing else —
 * there is deliberately no colour map to import. */
export const SEVERITY_LABEL: Readonly<Record<Severity, string>> = {
  critical: "CRITICAL",
  high: "HIGH",
  medium: "MEDIUM",
  low: "LOW",
};

const SEVERITY_RANK: Readonly<Record<Severity, number>> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};

export interface DiagnosisFinding {
  area: Area;
  title: string;
  detail: string;
  /** Every claim traces to snapshot fields — enforced in code (P1-24). */
  evidence: string[];
  severity: Severity;
  confidence: number;
  /**
   * P5-13: "measured" for a finding SYB measured itself (the site audit,
   * lib/site/audit) rather than the diagnosis model's judgement. Absent on
   * the model's findings — site-audit §2: the report presents the two
   * differently. I-44a: "benchmark" for a large gap against Eurostat's
   * figure for similar businesses (lib/benchmarks/gap), set by a stated
   * threshold in code, never by the model.
   */
  kind?: "measured" | "benchmark";
}

export interface RejectedFinding {
  /** The model's raw output, kept for the audit trail. */
  raw: unknown;
  reason: string;
}

export interface DiagnosisResult {
  snapshot_id: string;
  /** Three plain-language sentences (§7), trimmed in code, never padded. */
  summary: string;
  /** Valid findings, severest first. */
  findings: DiagnosisFinding[];
  /** What the code refused, and why — a bad batch is visible, not repaired. */
  rejected: RejectedFinding[];
  completeness: number;
  calls: readonly LlmCallRecord[];
  cost_eur: number;
}

/* ── the model's output contract ── */

const OUTPUT_SCHEMA = {
  type: "object" as const,
  properties: {
    summary: { type: "string" as const },
    findings: {
      type: "array" as const,
      items: {
        type: "object" as const,
        properties: {
          area: { type: "string" as const, enum: [...AREAS] },
          title: { type: "string" as const },
          detail: { type: "string" as const },
          evidence: { type: "array" as const, items: { type: "string" as const } },
          severity: { type: "string" as const, enum: [...SEVERITIES] },
          confidence: { type: "number" as const },
        },
        required: ["area", "title", "detail", "evidence", "severity", "confidence"],
        additionalProperties: false,
      },
    },
  },
  required: ["summary", "findings"],
  additionalProperties: false,
};

// Calibrated — see the header for the five-run evidence.
const SYSTEM = `You are diagnosing a small business from its profile: a list of facts, each carrying its field key, value, status, confidence, and source.

Write findings — the specific places this business is losing or risking money — and a summary.

Rules that are checked by code after you answer, so violating them wastes the entire run:
- evidence: every finding lists the field keys it rests on, copied EXACTLY from the facts given. A finding with no evidence, or citing a key not in the list, is discarded.
- Only claim what the evidence supports. A gap (status unknown/never asked) can itself be a finding — "you don't know your unit cost" is a legitimate, evidenced finding citing that field.
- Never invent numbers. Reference the profile's own figures.
- ${OWN_WORDS_RULE}
- One problem is one finding: what a single fix puts right belongs together, and nothing is said twice.
- Titles and details are in everyday words, for someone who runs a barber shop or a gym: no technical terms or units (MB, ms, HTML, server, conversion rate), and never a field key.
- severity reflects money at stake relative to this business's revenue, not drama.
- confidence reflects the weakest evidence you cite, not your prose.
- summary: exactly three sentences, plain language, no jargon, addressed to the owner as "you". The single most expensive problem first.

Write 3 to 7 findings. Fewer, well-evidenced findings beat a padded list.`;

export type DiagnosisLlm = (args: {
  system: string;
  user: string;
  accountId: string;
}) => Promise<{ text: string; calls: LlmCallRecord[]; stop_reason?: string | null }>;

/** Today's cap on Opus 4.8; Opus 5.5 gets twice it (lib/llm/models.ts). */
const MAX_TOKENS = 8_000;

/** The live call on a named model — the recalibration harness runs both. */
export function diagnosisLlmFor(model: DiagnosisModel): DiagnosisLlm {
  return async ({ system, user, accountId }) => {
    const started = Date.now();
    // Opus 4.8 runs without thinking unless asked; the diagnosis is the
    // one workload where the thinking is worth its tokens. On Opus 5.5
    // thinking is always on and effort — sent explicitly — is the control.
    const shape = opusShape(MAX_TOKENS, model);
    const format = { type: "json_schema" as const, schema: OUTPUT_SCHEMA };
    const response = await anthropicClient().messages.create({
      model: shape.model,
      max_tokens: shape.max_tokens,
      thinking: shape.thinking,
      system,
      output_config: { ...shape.effort, format },
      messages: [{ role: "user", content: user }],
    });
    const record = buildCallRecord({
      workload: "diagnosis",
      account_id: accountId,
      model: shape.model,
      duration_ms: Date.now() - started,
      usage: {
        input_tokens: response.usage.input_tokens,
        output_tokens: response.usage.output_tokens,
        cache_creation_input_tokens: response.usage.cache_creation_input_tokens ?? 0,
        cache_read_input_tokens: response.usage.cache_read_input_tokens ?? 0,
      },
    });
    await recordLlmCall(record);
    // Refusal first, never parsed; the answer by block type, behind thinking.
    const { text, refusal } = readAnswer(response, record);
    if (refusal !== null) throw new DiagnosisRefusalError("diagnosis", shape.model, refusal);
    return { text, calls: [record], stop_reason: response.stop_reason };
  };
}

/** The live diagnosis on DIAGNOSIS_MODEL, read per call. */
export const liveDiagnosisLlm: DiagnosisLlm = (args) => diagnosisLlmFor(diagnosisModel())(args);

/* ── deterministic machinery, exported for tests ── */

/** P1-24: the code, not the prompt, decides what survives. */
export function validateFindings(
  raw: unknown,
  knownFieldKeys: ReadonlySet<string>,
): { kept: DiagnosisFinding[]; rejected: RejectedFinding[] } {
  const kept: DiagnosisFinding[] = [];
  const rejected: RejectedFinding[] = [];
  const list = Array.isArray(raw) ? raw : [];

  for (const item of list) {
    const f = item as Partial<DiagnosisFinding>;
    const reject = (reason: string): void => {
      rejected.push({ raw: item, reason });
    };

    if (typeof f.title !== "string" || f.title.trim() === "") {
      reject("no title");
      continue;
    }
    if (typeof f.detail !== "string" || f.detail.trim() === "") {
      reject(`"${f.title}" · no detail`);
      continue;
    }
    if (!AREAS.includes(f.area as Area)) {
      reject(`"${f.title}" · unknown area "${String(f.area)}"`);
      continue;
    }
    if (!SEVERITIES.includes(f.severity as Severity)) {
      reject(`"${f.title}" · unknown severity "${String(f.severity)}"`);
      continue;
    }
    if (typeof f.confidence !== "number" || f.confidence < 0 || f.confidence > 1) {
      reject(`"${f.title}" · confidence out of range`);
      continue;
    }
    if (!Array.isArray(f.evidence) || f.evidence.length === 0) {
      reject(`"${f.title}" · empty evidence — a finding without evidence is not a finding`);
      continue;
    }
    const missing = f.evidence.filter((key) => typeof key !== "string" || !knownFieldKeys.has(key));
    if (missing.length > 0) {
      reject(`"${f.title}" · evidence not in the snapshot: ${missing.join(", ")}`);
      continue;
    }

    kept.push({
      area: f.area as Area,
      title: f.title.trim(),
      detail: f.detail.trim(),
      evidence: f.evidence as string[],
      severity: f.severity as Severity,
      confidence: f.confidence,
    });
  }

  return { kept, rejected };
}

/** P1-25: severest first; ties keep the model's order (stable sort). */
export function sortFindings(findings: readonly DiagnosisFinding[]): DiagnosisFinding[] {
  return [...findings].sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);
}

/** §7: three sentences. Trimmed in code — never padded, never trusted.
 * A sentence ends at .!? followed by whitespace and a capital — NOT at
 * the period inside "0.5L" or "4.5 million", which a naive split eats
 * (caught on the first live run, where the summary began mid-word).
 * L-5: in every language SYB writes — any capital letter (Cyrillic too),
 * Spanish ¿ ¡, French « and German „ may open a sentence; Chinese ends one
 * at 。！？ with no space after it, and is cut there without adding one. */
const SENTENCE_BREAK = /(?<=[.!?])\s+(?=[\p{Lu}"“„«¿¡(])|(?<=[。！？])\s*(?=\S)/gu;

export function threeSentences(text: string): string {
  const clean = text.replace(/\s+/g, " ").trim();
  let seen = 0;
  for (const m of clean.matchAll(SENTENCE_BREAK)) {
    seen += 1;
    if (seen === 3) return clean.slice(0, m.index).trimEnd();
  }
  return clean;
}

/**
 * Pure: the facts of a snapshot that stand for themselves. What stands beside
 * an answer in the owner's own words is said with it, and is no evidence: a
 * finding never rests on ScaleX's own reading as if the owner had said it.
 */
export const factsOfOwn = (
  facts: ReadonlyMap<string, Field<unknown>>,
): [string, Field<unknown>][] =>
  [...facts].filter(([key]) => !standsBeside(key, (k) => facts.has(k)));

/** Pure: an answer that holds the owner's own words, as a model is given it; null for any other. */
export const ownWordsLine = (
  key: string,
  facts: ReadonlyMap<string, Field<unknown>>,
): string | null =>
  ownWordsSaid(
    answerWithWords(key, facts),
    nearestShown(key, facts, (code) => repr({ code }) ?? code),
    repr,
  );

/** One fact, one line — the profile as the model sees it. `facts`: what may stand beside it. */
export function factLine(
  key: string,
  field: Field<unknown>,
  facts: ReadonlyMap<string, Field<unknown>> = new Map([[key, field]]),
): string {
  // A connector measurement reads as source=connector, not inferred: to the
  // diagnosis it is the strongest evidence in the profile, not a derivation
  // from the owner's other answers (Phase 2, P2-10).
  const source = displaySourceKind(field.source);
  const value =
    field.status === "answered" || field.status === "inferred"
      ? saidAll(field.value)
        ? "all of them (no single one is named)"
        : withSaidBeside(
            ownWordsLine(key, facts) ?? repr(field.value) ?? "—",
            saidBeside(field.note).said,
          )
      : `(${field.status})`;
  return `${key} = ${value} · status=${field.status} · confidence=${field.confidence} · source=${source}`;
}

/* ── the run ── */

/** Exactly what the diagnosis sends for one snapshot, and what it checks the answer against. */
export interface DiagnosisPrompt {
  snapshot_id: string;
  system: string;
  user: string;
  /** The snapshot's field keys — the only evidence a finding may cite (P1-24). */
  fact_keys: ReadonlySet<string>;
  completeness: number;
}

/**
 * The prompt for a STORED snapshot. Read-only: it takes no snapshot and
 * writes nothing, so the recalibration harness can run the diagnosis on a
 * real business without touching its profile. Completeness and the open
 * validation findings are the live profile's, as in every report.
 */
export async function buildDiagnosisPrompt(
  profileId: string,
  snapshotId: string,
  /** L-5: the language of the person generating the report (rule 5). */
  locale: AppLocale = "en",
): Promise<DiagnosisPrompt> {
  const [view, completeness, validation] = await Promise.all([
    readSnapshot(snapshotId),
    computeCompleteness(profileId),
    openFindings(profileId),
  ]);

  if (view.facts.size === 0) {
    throw new DiagnosisError("the profile holds no facts: nothing to diagnose");
  }

  const own = factsOfOwn(view.facts);
  const factKeys = new Set(own.map(([key]) => key));
  const products = longProductList(view.facts);
  const lines = own
    .filter(([key]) => !isLeftOut(key, products.left_out))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, field]) => factLine(key, field, view.facts));
  if (products.line !== null) lines.push(`offers: ${products.line}`);

  const user = [
    `PROFILE (${own.length} facts, completeness ${(completeness.overall * 100).toFixed(0)}%, ` +
      `known ${(completeness.known * 100).toFixed(0)}%):`,
    // S4: the facts the owner said they don't know, named, so a high
    // completeness never reads as "everything is known".
    ...(completeness.unknown_gaps.length > 0
      ? [
          `UNKNOWN TO THE OWNER (${completeness.unknown_gaps.length}): ${completeness.unknown_gaps.join(", ")}`,
        ]
      : []),
    ...lines,
    "",
    validation.length > 0
      ? `VALIDATION FINDINGS ALREADY DETECTED BY RULES (${validation.length}):`
      : "No validation findings are currently open.",
    ...validation.map(
      (v) =>
        `- [${v.kind}/${v.severity}] ${v.rule_id}: fields ${(v.field_keys as string[]).join(", ")}`,
    ),
  ].join("\n");

  return {
    snapshot_id: snapshotId,
    // The language goes last: summary, titles and details in the reader's
    // language; area, severity and evidence keys stay the schema's English.
    system: withLanguage(SYSTEM, ownerLanguageLine(locale)),
    user,
    fact_keys: factKeys,
    completeness: completeness.overall,
  };
}

/** The model's text → payload. Pure; throws DiagnosisError on non-JSON. */
export function parseDiagnosisText(text: string): { summary?: unknown; findings?: unknown } {
  try {
    return JSON.parse(text) as { summary?: unknown; findings?: unknown };
  } catch {
    throw new DiagnosisError(`diagnosis returned non-JSON: ${text.slice(0, 160)}`);
  }
}

export async function runDiagnosis(args: {
  accountId: string;
  profileId: string;
  llm?: DiagnosisLlm;
  locale?: AppLocale;
}): Promise<DiagnosisResult> {
  // The diagnosis reads a frozen snapshot — reproducible, never shifting.
  const summary = await ensureSnapshot(args.profileId, "report");
  return diagnoseSnapshot({ ...args, snapshotId: summary.id });
}

/**
 * The diagnosis of one stored snapshot — the dry-run entry point. Writes
 * nothing but the llm_calls row every model call writes; runDiagnosis is
 * this after ensureSnapshot.
 */
export async function diagnoseSnapshot(args: {
  accountId: string;
  profileId: string;
  snapshotId: string;
  llm?: DiagnosisLlm;
  locale?: AppLocale;
}): Promise<DiagnosisResult> {
  const prompt = await buildDiagnosisPrompt(args.profileId, args.snapshotId, args.locale);
  const llm = args.llm ?? liveDiagnosisLlm;
  const { text, calls } = await llm({
    system: prompt.system,
    user: prompt.user,
    accountId: args.accountId,
  });

  const payload = parseDiagnosisText(text);
  const { kept, rejected } = validateFindings(payload.findings, prompt.fact_keys);
  if (kept.length === 0) {
    throw new DiagnosisError(
      `every finding was rejected (${rejected.map((r) => r.reason).join(" | ")})`,
    );
  }

  return {
    snapshot_id: prompt.snapshot_id,
    summary: threeSentences(typeof payload.summary === "string" ? payload.summary : ""),
    findings: sortFindings(kept),
    rejected,
    completeness: prompt.completeness,
    calls,
    // P1-27: measured against the €1.78 estimate, per run.
    cost_eur: calls.reduce((sum, c) => sum + c.cost_eur, 0),
  };
}
