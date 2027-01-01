// The answer parser — P0-54..57 / steps 24-25.
//
// Free text → typed Field writes. Haiku (CLAUDE.md routing: Haiku for
// parsing) extracts wire values for the ASKED question and — P0-56 — any
// OTHER open question the same paragraph happens to answer. Estimates
// ("about", "roughly") arrive flagged with the owner's wording preserved;
// per §8.1 a precise owner answer enters at 0.75 confidence, an estimated
// one at 0.55, with the hedge kept in `note` (P0-55).
//
// The LLM boundary is injectable (`llm` param) so every deterministic
// behavior is provable offline; the live path is exercised by
// verify-parser.ts (P0-58) alongside Session L's deferred runs.
//
// No prompt caching here, deliberately: the parser's stable prefix (the
// system prompt, ~1.1k characters — roughly 350–450 tokens on Haiku 5.5's
// tokenizer) is under even Haiku 5.5's 512-token cacheable minimum, so a
// breakpoint would be a silent no-op. Everything after it (the question
// lines, the reply) changes per turn. Revisit with count_tokens against
// claude-haiku-5-5 once a key exists, or if the prompt grows.

import { readAnswer } from "../llm/answer";
import { anthropicClient } from "../llm/client";
import { buildCallRecord, recordLlmCall } from "../llm/cost-log";
import type { LlmCallRecord } from "../llm/cost-log";
import { FACTS_AS_GIVEN } from "../llm/language";
import { createField } from "../core/field";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import { writeField } from "../profile/field-store";
import type { ApplicableQuestion } from "../resolver/applicability";
import { vocabularyCodes } from "../vocab/validate";
import type { InputSpec } from "../interviewer/harness/answers";
import { coerceParsedValue } from "./coerce";
import {
  OWNER_ESTIMATE,
  OWNER_PRECISE,
  basisNote,
  basisOfAnswer,
  choiceSaysUnknown,
  ownerConfidence,
} from "../intake/basis";

export const PARSER_MODEL = "claude-haiku-5-5";

/** §8.1 base confidences: owner input, precise vs estimated (the values live in ../intake/basis). */
export const CONFIDENCE_PRECISE = OWNER_PRECISE;
export const CONFIDENCE_ESTIMATED = OWNER_ESTIMATE;

export class ParserError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ParserError";
  }
}

export interface ExtractedField {
  field_key: string;
  value: unknown;
  is_estimate: boolean;
  /** The owner's hedge wording, verbatim, when is_estimate. */
  estimate_wording: string | null;
}

export interface ParseOutcome {
  written: { field_key: string; confidence: number; note: string | null }[];
  rejected: { field_key: string; reason: string }[];
  calls: readonly LlmCallRecord[];
}

/** The LLM seam: given system+user prompts, return the extraction JSON text. */
export type ExtractionLlm = (args: {
  system: string;
  user: string;
  accountId: string;
}) => Promise<{ text: string; calls: LlmCallRecord[] }>;

const EXTRACTION_SCHEMA = {
  type: "object" as const,
  properties: {
    fields: {
      type: "array" as const,
      items: {
        type: "object" as const,
        properties: {
          field_key: { type: "string" as const },
          // Wire value — the concrete union of shapes the SYSTEM prompt
          // names. Still validated by the coercion layer, never trusted;
          // the API refuses an empty ({} = anything) schema here.
          value: {
            anyOf: [
              { type: "string" as const },
              { type: "number" as const },
              { type: "boolean" as const },
              { type: "array" as const, items: { type: "string" as const } },
              {
                type: "object" as const,
                properties: {
                  amount_major: { type: "number" as const },
                  currency: { type: "string" as const },
                },
                required: ["amount_major"],
                additionalProperties: false,
              },
            ],
          },
          is_estimate: { type: "boolean" as const },
          estimate_wording: { type: ["string", "null"] as unknown as "string" },
        },
        required: ["field_key", "value", "is_estimate", "estimate_wording"],
        additionalProperties: false,
      },
    },
  },
  required: ["fields"],
  additionalProperties: false,
};

/** Exported for the live check (npm run verify:models). */
export const PARSER_SYSTEM = `You extract structured answers from a small-business owner's free-text reply during an intake interview.

You are given the question that was asked, plus other still-open questions the reply might also answer. Extract a value for every question the reply genuinely answers — owners often answer three questions in one sentence. Never guess or fill fields the reply does not address.

Wire formats by input type:
- text/long_text: string
- number: plain number
- money: {"amount_major": <number in major units, with word-units expanded to digits: "4 and a half million" → 4500000, "20k" → 20000>, "currency": "<ISO code if the owner names one, else omit>"}
- boolean: true/false
- date: "YYYY-MM-DD", or "YYYY-MM" or "YYYY" when that is all the reply says (never add a day or a month)
- single_select: one code from the question's listed codes
- multi_select: array of codes from the question's listed codes

Estimates: if the owner hedges a value ("about", "roughly", "maybe", "körülbelül", "talán"), set is_estimate true and put the owner's exact hedge phrase in estimate_wording.

Return JSON only: {"fields": [{"field_key", "value", "is_estimate", "estimate_wording"}]}

${FACTS_AS_GIVEN} Codes, numbers and dates always take the wire formats above.`;

type PromptQuestion = Pick<ApplicableQuestion, "writes_to" | "input" | "prompt">;

function questionLine(q: PromptQuestion, codes: readonly string[]): string {
  const spec = q.input as InputSpec;
  const codesPart = codes.length > 0 ? ` codes=[${codes.join(", ")}]` : "";
  const promptEn = ((q.prompt as Record<string, string> | null)?.en ?? "").trim();
  return `- ${q.writes_to} (${spec.type}${codesPart}): ${promptEn}`;
}

async function codesFor(q: ApplicableQuestion): Promise<string[]> {
  const spec = q.input as InputSpec;
  if (spec.type !== "single_select" && spec.type !== "multi_select") return [];
  if (!spec.vocabulary_id || spec.vocabulary_id.startsWith("__")) return [];
  return vocabularyCodes(spec.vocabulary_id);
}

/** The parser's user turn: the asked question, the other open ones, the reply. Pure. */
export function parserUserMessage(
  asked: PromptQuestion,
  otherOpen: readonly PromptQuestion[],
  codesByKey: ReadonlyMap<string, readonly string[]>,
  rawText: string,
): string {
  return [
    "QUESTION ASKED:",
    questionLine(asked, codesByKey.get(asked.writes_to) ?? []),
    "",
    "OTHER OPEN QUESTIONS (extract only if the reply answers them):",
    ...otherOpen.map((q) => questionLine(q, codesByKey.get(q.writes_to) ?? [])),
    "",
    `OWNER'S REPLY: ${rawText}`,
  ].join("\n");
}

/**
 * One Haiku call of the parser's: free text in, JSON of the given schema out,
 * metered under workload "parser". `options` bounds the client's own retries
 * and wait where a person is waiting on the answer.
 */
export async function callParser(
  { system, user, accountId }: { system: string; user: string; accountId: string },
  schema: { [key: string]: unknown },
  {
    workload = "parser",
    ...options
  }: {
    maxRetries?: number;
    timeout?: number;
    /** What it is metered as. */ workload?: string;
  } = {},
): Promise<{ text: string; calls: LlmCallRecord[] }> {
  const started = Date.now();
  const response = await anthropicClient().messages.create(
    {
      model: PARSER_MODEL,
      // Room for adaptive thinking ahead of the extracted fields.
      max_tokens: 2_000,
      system,
      output_config: {
        // Free text to typed wire values is extraction: the lowest effort.
        effort: "low",
        format: { type: "json_schema", schema },
      },
      messages: [{ role: "user", content: user }],
    },
    options,
  );
  const record = buildCallRecord({
    workload,
    account_id: accountId,
    model: PARSER_MODEL,
    duration_ms: Date.now() - started,
    usage: {
      input_tokens: response.usage.input_tokens,
      output_tokens: response.usage.output_tokens,
      cache_creation_input_tokens: response.usage.cache_creation_input_tokens ?? 0,
      cache_read_input_tokens: response.usage.cache_read_input_tokens ?? 0,
    },
  });
  await recordLlmCall(record);
  // A refusal is checked first and never parsed: nothing is written from it.
  const { text, refusal } = readAnswer(response, record);
  if (refusal !== null)
    throw new ParserError(`the model declined to parse this reply (${refusal})`);
  if (response.stop_reason !== "end_turn") {
    throw new ParserError(`unexpected stop_reason "${response.stop_reason}"`);
  }
  return { text, calls: [record] };
}

/** Default live implementation of the LLM seam. */
export const liveExtractionLlm: ExtractionLlm = (args) => callParser(args, EXTRACTION_SCHEMA);

/**
 * Parse a raw reply against the asked question plus other open questions
 * (P0-56), coerce every extraction, and write the survivors as owner_input
 * fields with §8.1 confidences (P0-55). Fields written here make their
 * questions non-candidates on the next pick — the interviewer skips what
 * the paragraph already answered (P0-57, via the selection layer).
 */
export async function parseAndWriteAnswer(args: {
  accountId: string;
  profileId: string;
  asked: ApplicableQuestion;
  otherOpen: readonly ApplicableQuestion[];
  rawText: string;
  reportingCurrency: string;
  llm?: ExtractionLlm;
}): Promise<ParseOutcome> {
  const llm = args.llm ?? liveExtractionLlm;
  const all = [args.asked, ...args.otherOpen];
  const codesByKey = new Map<string, string[]>();
  for (const q of all) codesByKey.set(q.writes_to, await codesFor(q));

  const user = parserUserMessage(args.asked, args.otherOpen, codesByKey, args.rawText);
  const { text, calls } = await llm({ system: PARSER_SYSTEM, user, accountId: args.accountId });

  let payload: { fields: ExtractedField[] };
  try {
    payload = JSON.parse(text) as { fields: ExtractedField[] };
  } catch {
    throw new ParserError(`parser returned non-JSON: ${text.slice(0, 200)}`);
  }

  const byKey = new Map(all.map((q) => [q.writes_to, q]));
  const written: ParseOutcome["written"] = [];
  const rejected: ParseOutcome["rejected"] = [];
  const at = isoDateTime(new Date().toISOString());

  for (const extracted of payload.fields) {
    const question = byKey.get(extracted.field_key);
    if (!question) {
      rejected.push({ field_key: extracted.field_key, reason: "not an open question" });
      continue;
    }
    const coerced = coerceParsedValue(
      question.input as InputSpec,
      extracted.value,
      codesByKey.get(question.writes_to) ?? [],
      args.reportingCurrency,
    );
    if (!coerced.ok) {
      rejected.push({ field_key: extracted.field_key, reason: coerced.reason });
      continue;
    }
    // Rule 5 (S2): "Unsure" picked in the owner's words is a gap, not an answer.
    const saysUnknown =
      (question.input as InputSpec).type === "single_select" && choiceSaysUnknown(coerced.value);
    // §8.1 (S1): the hedge the model heard, or the answer's own "Estimate:"
    // or "Research:" words, set the base.
    const basis = basisOfAnswer(coerced.value, extracted.is_estimate);
    const status = saysUnknown ? "unknown" : "answered";
    const confidence = ownerConfidence(status, basis);
    const note = saysUnknown
      ? "owner said unsure"
      : extracted.is_estimate
        ? extracted.estimate_wording?.trim() || "estimated"
        : basisNote(basis);
    await writeField(
      args.profileId,
      createField<unknown>({
        id: fieldId(question.writes_to),
        value: saysUnknown ? null : coerced.value,
        status,
        confidence,
        source: { kind: "owner_input" },
        observed_at: at,
        recorded_at: at,
        note,
      }),
    );
    written.push({ field_key: question.writes_to, confidence, note });
  }

  return { written, rejected, calls };
}
