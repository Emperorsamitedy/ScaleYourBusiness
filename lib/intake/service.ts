// Intake service — Session N (steps 26-27). The seam between the intake
// UI and the engine: resolver + tier gate pick what can be asked,
// coercion validates what comes back, writeField records it with
// provenance, completeness feeds the honest fraction (P0-66).
//
// Question selection runs in one of two modes (INTERVIEWER_MODE):
//   "llm"           — pickNextQuestion (Sonnet), the production path
//   "deterministic" — first open candidate in natural bank order; used
//                     for UI development and offline demos. Same
//                     guarantees (tier gate, no repeats), no judgment.

import { englishLabel } from "../bank/english-labels";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "../../db";
import {
  accounts,
  bankQuestions,
  bankVersions,
  businessProfiles,
  fieldRecords,
  offers,
} from "../../db/schema";
import {
  channels,
  competitors,
  costItems,
  customerSegments,
  goals,
  staffRoles,
  suppliers,
} from "../../db/schema";
import type { EnumValue } from "../core/enum-value";
import { ALL_CODE, MAX_OWN_WORDS, OTHER_CODE, ownWordsIn, tidyWords } from "../core/enum-value";
import { answerWithWords, kindsFor, ownWordsListed, withSaid } from "../core/own-words";
import { createField } from "../core/field";
import type { FieldStatus } from "../core/field-status";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import { logSafeError } from "../core/log-safe";
import { withinRateLimit } from "../core/rate-limit";
import type { Money } from "../core/money";
import { presentAmount } from "../i18n/format";
import type { InputSpec } from "../interviewer/harness/answers";
import { pickNextQuestion } from "../interviewer/interviewer";
import { ASKED_CHARS, answerRepr } from "../interviewer/repr";
import { selectCandidates } from "../interviewer/select";
import { currencyForCountry } from "../core/country-currency";
import { isIsoCurrency } from "../core/currencies";
import type { AppLocale } from "../i18n/locales";
import { isAppLocale } from "../i18n/locales";
import { trFor } from "../i18n/server-tr";
import { findingWords } from "../validation/words";
import type { CoerceCode } from "../parser/coerce";
import { coerceParsedValue } from "../parser/coerce";
import type { NearestRead } from "../parser/read-typed";
import type { BankWords } from "../bank/words";
import { ENGLISH_WORDS, loadBankWords } from "../bank/words";
import { factWords } from "../bank/fact-words";
import { ownersFacts, readChoices } from "../profile/choices";
import { dynamicVocabularyOptions, isDynamicVocabulary } from "../profile/dynamic-vocab";
import { readFieldHistory, writeField } from "../profile/field-store";
import {
  MAX_IN_WORDS,
  inWordsOf,
  rowsComeOff,
  rowsOfList,
  rowsStillNamed,
} from "../profile/named-rows";
import type { CompetitorLookUpState } from "../research/pending";
import {
  competitorLookUpStates,
  lookUpPending,
  NOT_ASKED_COMPETITOR_FIELDS,
} from "../research/pending";
import { journeyFor } from "../journey/read";
import { recordFunnelEvent } from "./telemetry";
import { openFindings, resolveFinding } from "../validation/engine";
import type { ConditionExpr } from "../conditions/evaluate";
import { getProvider } from "../connectors/registry";
import type { ProviderId } from "../connectors/scopes";
import { PROVIDER_IDS } from "../connectors/scopes";
import type { ProfileSection } from "../profile/sections";
import { isProfileSection } from "../profile/sections";
import type { ApplicableQuestion } from "../resolver/applicability";
import { withinBudget } from "../interviewer/budget";
import { applyFirstInterview, measuredMetricsFor } from "../interviewer/first-interview";
import { applicableQuestions, buildConditionContext } from "../resolver/applicability";
import { UNPLACED_KIND, kindNotAsked, offerKinds } from "./offer-kind";
import type { AreaQuestion, ResponseKind } from "./areas";
import { computeAreas, naturalIdCompare, responseKindOf } from "./areas";
import type { CurrentRow } from "./record-view";
import { ENTITY_KEY, alreadyRead, areaRecord, buildRecord, listFacts } from "./record-view";
import { computeCompleteness, scoreQuestions } from "../scorer/completeness";
import { computeEconomics } from "../economics/unit-economics";
import { displaySourceKind } from "../connectors/measured";
import { VALUE_BEARING_STATUSES } from "../core/field-status";
import { isOwnersAnswer } from "../core/source-ref";
import type { ConditionContext } from "../conditions/evaluate";
import type { FieldRecordRow } from "../profile/field-codec";
import type { SnapshotEntity } from "../profile/snapshot";
import { sectionOfFieldKey } from "../profile/sections";
import { addReadProducts } from "../site-products/products";
import { filesAnswer } from "../uploads/files";
import { fileCountWords } from "../uploads/kinds";
import { currentRecordsView, liveReadingOf } from "./live-reading";
import { vocabularyCodes } from "../vocab/validate";
import type { EntityFieldSpec } from "./entities";
import {
  costBucketFor,
  entityChipDisplay,
  fieldsAsAsked,
  loadEntityFields,
  loadTableKeys,
  missingEntityFields,
  optionsOffered,
  rowFieldPrompt,
  setOfferKind,
  writeEntityRows,
} from "./entities";
import type { AnswerBasis } from "./basis";
import type { LookUps } from "./look-up/standing";
import {
  HANDED_NOTE,
  NO_LOOK_UPS,
  PASSED_OVER_NOTE,
  TIMES_NOT_SURE,
  isHeld,
} from "./look-up/standing";
import { canLookUp, lexDoes } from "./look-up/offered";
import {
  allLeftNotSure,
  handToLex,
  noteNotSure,
  notePassedOver,
  timesNotSureOf,
} from "./look-up/store";
import {
  GAP_CONFIDENCE,
  OWN_UNKNOWN_CODES,
  basisNote,
  basisOfAnswer,
  ownerConfidence,
  readCell,
  valueSaysUnknown,
} from "./basis";
import { fillRowName, givenAnotherWay, namingFirst, recordedForFill } from "./fill-fields";
import { unnamedLine, unnamedRow, type UnnamedRow } from "./unnamed-row";
import { decidesNext, takesNearestAt, takesOptionsAlone, takesOwnWords } from "./closed-lists";
import { forgetBeside, nearestSent, settleBeside, wordsGoTo } from "./nearest";
import { MAX_SAID, isChoice, ownOption, ownOptionWords, saysAnything } from "./own-answer";
import { PRESENCE_FIELDS } from "../presence/detect";
import { canSuggest } from "./suggest";
import type {
  AnswerAction,
  AnswerResponse,
  EntityField,
  FoundCheck,
  IntakeChip,
  IntakeFinding,
  IntakeOption,
  IntakeProgress,
  IntakeQuestion,
  IntakeState,
  IntakeUnlock,
  LeftOpen,
  LiveReading,
  ReconcileResponse,
  RecordFact,
} from "./types";

/**
 * Why the intake refused something, as a code the screen words in the
 * person's language (messages/*.json intake.error.*). The English message
 * stays for logs and for any caller without a catalogue.
 */
export type IntakeErrorCode =
  | CoerceCode
  | "needs_answer"
  | "reason_needed"
  | "not_askable"
  | "changed_since"
  | "no_answer_to_reopen"
  | "rows_range"
  | "not_entity"
  | "read_gone"
  | "unknown_field"
  | "finding_not_open"
  | "measured"
  | "invalid";

export class IntakeError extends Error {
  constructor(
    message: string,
    public readonly status = 400,
    public readonly code: IntakeErrorCode = "invalid",
    /** The figures or names the message mentions, for the translated line. */
    public readonly values: Record<string, string | number> = {},
  ) {
    super(message);
    this.name = "IntakeError";
  }
}

/** How long an owner waits for the interviewer before the list's next question is asked instead. */
const INTERVIEWER_PATIENCE_MS = 12_000;
/** After a call that failed, nobody on this server waits for another one for this long. */
const INTERVIEWER_REST_MS = 60_000;
let interviewerRestsUntil = 0;
/**
 * Each pick is a paid call, and the interview is open to anyone without signing
 * in: counted per business and for everyone. Past either, the list's order stands.
 */
export const PICKS_PER_DAY = 200;
export const PICKS_ALL_PER_DAY = 800;

/** The interviewer's pick, or null when the list's next question is to be asked: it never stops the interview. */
async function interviewersPick(
  args: Parameters<typeof pickNextQuestion>[0],
): Promise<ApplicableQuestion | null> {
  // Nobody has said anything yet: there is no answer for a question to follow from.
  if (args.asked.length === 0 || Date.now() < interviewerRestsUntil) return null;
  try {
    if (
      !(await withinRateLimit(`interviewer:${args.profileId}`, PICKS_PER_DAY, 86_400_000)) ||
      !(await withinRateLimit("interviewer:all", PICKS_ALL_PER_DAY, 86_400_000))
    ) {
      console.warn(JSON.stringify({ event: "interviewer_capped", account_id: args.accountId }));
      return null;
    }
    const picked = await pickNextQuestion({ ...args, patience_ms: INTERVIEWER_PATIENCE_MS });
    return picked?.question ?? null;
  } catch (error) {
    interviewerRestsUntil = Date.now() + INTERVIEWER_REST_MS;
    console.error(
      JSON.stringify({
        event: "interviewer_unavailable",
        account_id: args.accountId,
        ...logSafeError(error),
      }),
    );
    return null;
  }
}

/** Test hook: a failure in one test rests the interviewer for the next one too. */
export function wakeInterviewer(): void {
  interviewerRestsUntil = 0;
}

export function interviewerMode(): "llm" | "deterministic" {
  return process.env.INTERVIEWER_MODE === "llm" ? "llm" : "deterministic";
}

export { naturalIdCompare };

/** "physical_products" → "Physical products". */
export function humanizeCode(code: string): string {
  const words = code.replace(/_/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** A LocalizedText's English, trimmed: the bank's own words. */
function englishOf(text: unknown): string {
  return ((text as Record<string, string> | null)?.en ?? "").trim();
}

/** A question's prompt in the person's language (the bank's English underneath). */
function promptOf(q: { id: string; prompt: unknown }, words: BankWords): string {
  return words.prompt(q.id, englishOf(q.prompt));
}

const SPINES = [
  ["offers", offers],
  ["suppliers", suppliers],
  ["channels", channels],
  ["competitors", competitors],
  ["staff_roles", staffRoles],
  ["cost_items", costItems],
  ["customer_segments", customerSegments],
  ["goals", goals],
] as const;

export interface RecordsView {
  responded: Set<string>;
  skippedKeys: Set<string>;
  byKey: Map<
    string,
    {
      status: FieldStatus;
      value: unknown;
      source: unknown;
      recorded_at: string;
      note: string | null;
    }
  >;
  /** The current records in full, for the record sheet. */
  rows: CurrentRow[];
  /** The same rows as Field codec rows, for the live economics view. */
  fieldRows: FieldRecordRow[];
  /** Every entity row alive on the profile, with the kind the economics engine reads. */
  entities: SnapshotEntity[];
  /** writes_to → what its current response is, for the tile bars. */
  responseKinds: Map<string, ResponseKind>;
  /** Where the questions handed to Lex stand; only what asks questions needs it (withLookUps). */
  look_ups?: LookUps;
}

/**
 * The records as the asking of questions reads them: a "not sure" that is
 * back to be asked again, or whose found answer waits for a yes, is no
 * response any more, and one asked again and passed over is a skip
 * (lib/intake/look-up/standing).
 */
function withLookUps(view: RecordsView, look_ups: LookUps): RecordsView {
  if (look_ups.size === 0) return view;
  const open = [...look_ups].filter(([, s]) => !isHeld(s));
  const responded = new Set(view.responded);
  const skippedKeys = new Set(view.skippedKeys);
  for (const [key, s] of open) {
    responded.delete(key);
    if (s === "passed") skippedKeys.add(key);
  }
  return { ...view, responded, skippedKeys, look_ups };
}

export async function loadRecords(profileId: string): Promise<RecordsView> {
  const rows = await db
    .select({
      profile_id: fieldRecords.profile_id,
      section: fieldRecords.section,
      field_key: fieldRecords.field_key,
      status: fieldRecords.status,
      value: fieldRecords.value,
      source: fieldRecords.source,
      note: fieldRecords.note,
      confidence: fieldRecords.confidence,
      observed_at: fieldRecords.observed_at,
      recorded_at: fieldRecords.recorded_at,
    })
    .from(fieldRecords)
    .where(and(eq(fieldRecords.profile_id, profileId), isNull(fieldRecords.superseded_at)));
  const responded = new Set<string>();
  const skippedKeys = new Set<string>();
  const byKey: RecordsView["byKey"] = new Map();
  const responseKinds = new Map<string, ResponseKind>();
  for (const r of rows) {
    byKey.set(r.field_key, {
      status: r.status,
      value: r.value,
      source: r.source,
      recorded_at: r.recorded_at,
      note: r.note,
    });
    const kind = responseKindOf(r.status, displaySourceKind(r.source));
    if (kind !== null) responseKinds.set(r.field_key, kind);
    if (r.status === "answered" || r.status === "inferred" || r.status === "unknown") {
      responded.add(r.field_key);
    }
    if (r.status === "skipped") skippedKeys.add(r.field_key);
  }
  const entities: SnapshotEntity[] = [];
  for (const [key, table] of SPINES) {
    // Offers carry a kind and cost items a fixed/variable bucket — the
    // entity kind the economics engine reads (as lib/profile/snapshot does).
    const spine: { id: string; kind: string | null }[] =
      key === "offers"
        ? await db
            .select({ id: offers.id, kind: offers.kind })
            .from(offers)
            .where(eq(offers.profile_id, profileId))
        : key === "cost_items"
          ? await db
              .select({ id: costItems.id, kind: costItems.bucket })
              .from(costItems)
              .where(eq(costItems.profile_id, profileId))
          : (
              await db.select({ id: table.id }).from(table).where(eq(table.profile_id, profileId))
            ).map((r) => ({ id: r.id, kind: null }));
    const kept = rowsStillNamed(
      key,
      spine,
      (k) => byKey.get(k),
      (r) => r.kind ?? "",
    );
    if (kept.length > 0) responded.add(key);
    entities.push(...kept.map((r) => ({ spine: key, id: r.id, kind: r.kind ?? null })));
  }
  const fieldRows: FieldRecordRow[] = rows.map((r) => ({
    profile_id: r.profile_id,
    section: r.section,
    field_key: r.field_key,
    value: r.value,
    status: r.status,
    confidence: String(r.confidence),
    source: r.source,
    observed_at: r.observed_at,
    recorded_at: r.recorded_at,
    note: r.note,
  }));
  return { responded, skippedKeys, byKey, rows, fieldRows, entities, responseKinds };
}

/** Report readiness: the completeness scorer's own arithmetic over what is already loaded. */
function readinessOf(applicable: readonly ApplicableQuestion[], ctx: ConditionContext): number {
  return scoreQuestions(
    applicable.map((q) => {
      const view = ctx.get(q.writes_to);
      return {
        priority: q.priority,
        section: q.section,
        writes_to: q.writes_to,
        responded:
          view !== undefined &&
          (VALUE_BEARING_STATUSES.has(view.status) || view.status === "unknown"),
        unknown: view?.status === "unknown",
      };
    }),
    isoDateTime(new Date().toISOString()),
  ).overall;
}

/** The live reading on the current records; null when the engine refuses. */
function liveReading(
  profileId: string,
  view: RecordsView,
  currency: string,
  locale: AppLocale = "en",
): LiveReading | null {
  try {
    const records = currentRecordsView(
      profileId,
      view.fieldRows,
      view.entities,
      new Date().toISOString(),
    );
    // L-4a: the label and formula in the reader's language (lib/economics/words).
    const sold = view.entities.filter((e) => e.spine === "offers").length;
    return liveReadingOf(computeEconomics(records, currency), sold, {
      tr: trFor(locale, "econWords"),
      locale,
    });
  } catch {
    // A figure the engine cannot compute is not a reason to fail the intake.
    return null;
  }
}

/** The bank's `unlocks` for one question, each with whether it applies yet. */
function unlocksOf(
  q: ApplicableQuestion,
  bank: readonly BankQuestion[],
  applicable: readonly ApplicableQuestion[],
): IntakeUnlock[] {
  const ids = Array.isArray(q.unlocks)
    ? q.unlocks.filter((x): x is string => typeof x === "string")
    : [];
  return ids.flatMap((id) => {
    const target = bank.find((b) => b.id === id);
    if (!target) return [];
    return [
      {
        id,
        section: target.section,
        prompt: target.prompt,
        open: applicable.some((a) => a.id === id),
      },
    ];
  });
}

/** A bank question as the tiles and the unlock list read it. */
interface BankQuestion extends AreaQuestion {
  prompt: string;
}

/** Every question of the current bank with its condition — what the area tiles read. */
async function areaQuestions(words: BankWords): Promise<BankQuestion[]> {
  const rows = await db
    .select({
      id: bankQuestions.id,
      section: bankQuestions.section,
      writes_to: bankQuestions.writes_to,
      condition: bankQuestions.condition,
      prompt: bankQuestions.prompt,
    })
    .from(bankQuestions)
    .innerJoin(bankVersions, eq(bankQuestions.bank_version, bankVersions.version))
    .where(eq(bankVersions.is_current, true));
  return rows.map((r) => ({
    id: r.id,
    section: r.section,
    writes_to: r.writes_to,
    condition: (r.condition as ConditionExpr | null) ?? null,
    prompt: words.prompt(r.id, englishOf(r.prompt)),
  }));
}

/** "shopify" → "Shopify", from the connector registry; the id itself when unregistered. */
function providerLabel(id: string): string {
  if ((PROVIDER_IDS as readonly string[]).includes(id)) {
    return getProvider(id as ProviderId).label;
  }
  return id;
}

/** A preferred area from the wire: a real profile section, or nothing. */
export function parseSection(raw: unknown): ProfileSection | undefined {
  return typeof raw === "string" && isProfileSection(raw) ? raw : undefined;
}

/**
 * Going back through the open questions starts at a moment ("start" is now),
 * and that moment comes back with every request, so a reload carries on where
 * it was. A little ahead of this server's clock is now; anything else that is
 * not a past time is no walk at all.
 */
export function parseAgain(raw: unknown, now = new Date()): string | undefined {
  if (raw === "start") return now.toISOString();
  if (typeof raw !== "string") return undefined;
  const at = Date.parse(raw);
  if (Number.isNaN(at) || at > now.getTime() + 60_000) return undefined;
  return new Date(Math.min(at, now.getTime())).toISOString();
}

export async function optionsFor(
  profileId: string,
  spec: InputSpec,
  words: BankWords = ENGLISH_WORDS,
  questionId?: string,
): Promise<IntakeOption[]> {
  if (spec.type !== "single_select" && spec.type !== "multi_select") return [];
  if (!spec.vocabulary_id) return [];
  // Dynamic vocabularies are the owner's own entities, not bank codes.
  if (isDynamicVocabulary(spec.vocabulary_id)) {
    const own = await dynamicVocabularyOptions(profileId, spec.vocabulary_id, words.locale);
    if (own.length < 2) return own;
    // "All of them" is an answer too (TASKS-TEDI 154); where several can be picked it is each of them.
    const all = trFor(words.locale, "intake.question");
    return [
      ...own,
      { code: ALL_CODE, label: all(spec.type === "multi_select" ? "all" : "allAlike") },
    ];
  }
  const vocabularyId = spec.vocabulary_id;
  const codes = await vocabularyCodes(vocabularyId);
  // The bank's own words for a code when it carries them ("solo" reads "Just me"),
  // in the person's language when an overlay has them (L-2). The code stays the answer.
  const all = codes.map((code) => ({
    code,
    label: words.option(
      vocabularyId,
      code,
      spec.option_labels?.[code]?.en?.trim() ||
        englishLabel(vocabularyId, code) ||
        humanizeCode(code),
      questionId,
    ),
  }));
  const offered = optionsOffered(all, spec.options);
  if (!spec.words_from) return offered;
  // What they typed under the other choice is one of the things asked about here.
  const typed = ownWordsListed(
    answerWithWords(spec.words_from, ownersFacts(await readChoices(profileId, [spec.words_from]))),
  ).map(ownOption);
  const last = offered.findIndex((o) => o.code === OTHER_CODE);
  return last < 0
    ? [...offered, ...typed]
    : [...offered.slice(0, last), ...typed, ...offered.slice(last)];
}

/**
 * What an answer's words are nearest to, as sent with it. Words taken over from
 * another choice (the bank's `words_from`) come with what they are nearest to
 * there, where that is plain: they are one thing, and near one option.
 */
export async function nearestTold(
  profileId: string,
  spec: InputSpec,
  action: AnswerAction,
): Promise<NearestRead | null> {
  if (action.kind !== "value") return null;
  const words = typeof action.wire === "string" ? ownOptionWords(action.wire) : null;
  if (words === null || !spec.words_from) return nearestSent(action.wire);
  const facts = ownersFacts(await readChoices(profileId, [spec.words_from]));
  const typed = ownWordsListed(answerWithWords(spec.words_from, facts));
  const [near, ...more] = kindsFor(spec.words_from, facts).filter((k) => k.basis !== "stated");
  if (!near || more.length > 0 || typed.length !== 1 || typed[0] !== words) return null;
  return { codes: [near.code], near: near.near ?? "same_kind" };
}

/**
 * What a list's answer said in words, when the person took that answer back
 * to give it again, passing over the question since or not.
 */
async function wordsTakenBack(profileId: string, key: string): Promise<string | null> {
  const past = (await readFieldHistory<unknown>(profileId, key)).reverse();
  const last = past.findIndex(
    ({ field }) => field.status !== "unasked" && field.status !== "skipped",
  );
  return last > 0 ? inWordsOf(past[last]!.field.value) : null;
}

/**
 * A list's answer in words as it is kept: exactly as it was written, with no
 * space around it. Null when there is none; refused where the list takes none.
 */
export function wordsForList(spec: InputSpec, raw: unknown): string | null {
  if (typeof raw !== "string" || raw.trim() === "") return null;
  if (!spec.in_words) {
    throw new IntakeError("this list takes no answer in words", 422, "invalid");
  }
  const words = raw.trim();
  if (words.length > MAX_IN_WORDS) {
    throw new IntakeError(`at most ${MAX_IN_WORDS} characters`, 422, "words_too_long", {
      limit: MAX_IN_WORDS,
    });
  }
  return words;
}

export async function toIntakeQuestion(
  profileId: string,
  q: ApplicableQuestion,
  currency: string,
  area: { position: number; alreadyRead: RecordFact | null; unlocks: IntakeUnlock[] } = {
    position: 1,
    alreadyRead: null,
    unlocks: [],
  },
  words: BankWords = ENGLISH_WORDS,
): Promise<IntakeQuestion> {
  const spec = q.input as InputSpec;
  const options = await optionsFor(profileId, spec, words, q.id);
  const base: IntakeQuestion = {
    id: q.id,
    priority: q.priority,
    cost: q.cost,
    prompt: promptOf(q, words),
    help: words.help(q.id, englishOf(q.help_text) || null),
    input_type: spec.type,
    options,
    // A choice list that already holds its own "Unknown" or "Unsure"
    // (revenue trend, consent) shows that, not a second "I don't know"
    // beside it. The server still accepts an unknown (submitUnknown).
    allow_unknown:
      spec.allow_unknown !== false && !options.some((o) => OWN_UNKNOWN_CODES.has(o.code)),
    currency,
    entity_schema: spec.entity_schema ?? null,
    writes_to: q.writes_to,
    section: q.section,
    area_position: area.position,
    already_read: area.alreadyRead,
    missing_piece: area.alreadyRead !== null && area.alreadyRead.key !== q.writes_to,
    unlocks: area.unlocks,
  };
  // Beside the list's own "Not sure" too, where that stands in for ours.
  if (canLookUp(q)) base.can_look_up = true;
  if (q.writes_to === PRESENCE_FIELDS.social.field) base.finds_pages = true;
  if (spec.type === "date" && spec.precision === "day") base.date_precision = "day";
  if (takesOwnWords(spec)) base.own_words = true;
  if (takesOwnWords(spec) || takesOptionsAlone(spec)) {
    if (decidesNext(q.writes_to)) base.decides_next = true;
  }
  if (spec.suggest === true && (await canSuggest(profileId))) base.can_suggest = true;
  if (spec.type === "entity_list" && spec.entity_schema) {
    if (spec.allow_none === true) base.allow_none = true;
    if (spec.in_words) {
      base.in_words = {
        example: words.inWords(q.id, englishOf(spec.in_words)),
        said: await wordsTakenBack(profileId, q.writes_to),
      };
    }
    base.entity_fields = fieldsAsAsked(
      await loadEntityFields(
        spec.entity_schema,
        (s) => optionsFor(profileId, s, words),
        currency,
        words,
      ),
      spec.row_fields,
    );
  }
  return base;
}

function progressOf(
  applicable: readonly ApplicableQuestion[],
  responded: ReadonlySet<string>,
): IntakeProgress {
  const core = applicable.filter((q) => q.priority === "core");
  const done = core.filter((q) => responded.has(q.writes_to)).length;
  return {
    core_done: done,
    core_total: core.length,
    fraction: core.length === 0 ? 1 : done / core.length,
  };
}

export async function reportingCurrency(profileId: string): Promise<string> {
  const [row] = await db
    .select({ currency: accounts.reporting_currency })
    .from(businessProfiles)
    .innerJoin(accounts, eq(businessProfiles.account_id, accounts.id))
    .where(eq(businessProfiles.id, profileId));
  return row?.currency ?? "HUF";
}

/**
 * Create a fresh account+profile for an intake session (no auth in Phase 0).
 * L-1: with the first step's choices (lib/i18n/server pendingChoices), the
 * business starts in the person's language and the currency they chose;
 * without them, English and the default the country may later replace.
 */
export async function bootstrapIntake(
  choices: {
    language?: AppLocale | null;
    currency?: string | null;
    /** TASKS-IDEAS I-10: an idea is made one from the start; an operating business never becomes one. */
    kind?: "operating" | "idea";
  } = {},
): Promise<{ account_id: string; profile_id: string }> {
  const currency = choices.currency && isIsoCurrency(choices.currency) ? choices.currency : null;
  const [account] = await db
    .insert(accounts)
    .values({
      reporting_currency: currency ?? "HUF",
      reporting_currency_chosen_at: currency ? new Date().toISOString() : null,
      locale: "en-GB",
    })
    .returning();
  if (!account) throw new IntakeError("account creation failed", 500);
  const [profile] = await db
    .insert(businessProfiles)
    .values({
      account_id: account.id,
      schema_version: "1.0.0",
      language: isAppLocale(choices.language) ? choices.language : "en",
      kind: choices.kind ?? "operating",
    })
    .returning();
  if (!profile) throw new IntakeError("profile creation failed", 500);
  await recordFunnelEvent(profile.id, "funnel_intake_started");
  return { account_id: account.id, profile_id: profile.id };
}

/**
 * The business of an account, made if the account has none yet (L8 of
 * docs/DASHBOARD-OVERHAUL.md): a person who signs up before any interview
 * lands in the app and is offered the interview there. Unlike
 * bootstrapIntake it opens no account and records no funnel stage: nothing
 * has been asked yet, and "intake started" is recorded when the interview
 * is first opened (app/api/intake).
 */
export async function ensureProfile(
  accountId: string,
  choices: { language?: AppLocale | null } = {},
): Promise<{ profile_id: string; created: boolean }> {
  const [existing] = await db
    .select({ id: businessProfiles.id })
    .from(businessProfiles)
    .where(eq(businessProfiles.account_id, accountId))
    .limit(1);
  if (existing) return { profile_id: existing.id, created: false };
  const [profile] = await db
    .insert(businessProfiles)
    .values({
      account_id: accountId,
      schema_version: "1.0.0",
      language: isAppLocale(choices.language) ? choices.language : "en",
      kind: "operating",
    })
    // One account, one business, held by the database (the unique account_id).
    // Of two sign-ins at the same moment only one insert lands; the other
    // reads what it made and is told it created nothing.
    .onConflictDoNothing({ target: businessProfiles.account_id })
    .returning({ id: businessProfiles.id });
  if (profile) return { profile_id: profile.id, created: true };
  const [raced] = await db
    .select({ id: businessProfiles.id })
    .from(businessProfiles)
    .where(eq(businessProfiles.account_id, accountId))
    .limit(1);
  if (!raced) throw new IntakeError("profile creation failed", 500);
  return { profile_id: raced.id, created: false };
}

/**
 * What was asked and answered, in the order it was answered: the interviewer
 * follows on from the last of these (TASKS-TEDI 175). In the bank's order it
 * followed on from whichever question stands last in the bank.
 */
export function askedEntries(
  applicable: readonly Pick<ApplicableQuestion, "id" | "writes_to">[],
  view: Pick<RecordsView, "byKey">,
): { question_id: string; answer_repr: string }[] {
  const entries: { question_id: string; answer_repr: string; at: string }[] = [];
  for (const q of applicable) {
    const record = view.byKey.get(q.writes_to);
    if (!record) continue;
    if (isOwnersAnswer(record) || record.status === "unknown" || record.status === "skipped") {
      entries.push({
        question_id: q.id,
        answer_repr: isOwnersAnswer(record)
          ? answerRepr(q.writes_to, record.value, view.byKey, ASKED_CHARS)
          : record.status,
        at: record.recorded_at,
      });
    }
  }
  return entries
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
    .map(({ question_id, answer_repr }) => ({ question_id, answer_repr }));
}

/**
 * Map a finding's field_keys to the applicable questions that wrote them —
 * exact key or the key's sub-tree (so "costs" reaches 5.1 and 5.2).
 */
function findingQuestionIds(fieldKeys: string[], applicable: ApplicableQuestion[]): string[] {
  const ids = new Set<string>();
  for (const key of fieldKeys) {
    for (const q of applicable) {
      if (q.writes_to === key || q.writes_to.startsWith(`${key}.`)) ids.add(q.id);
      // One field of a saved row belongs to the list it stands in.
      else if (ENTITY_KEY.test(key) && q.writes_to === key.split(".")[0]) ids.add(q.id);
    }
  }
  return [...ids].sort(naturalIdCompare);
}

/** Open findings shaped for the wire (P0-82). */
async function intakeFindings(
  profileId: string,
  applicable: ApplicableQuestion[],
  locale: AppLocale = "en",
): Promise<IntakeFinding[]> {
  const rows = await openFindings(profileId);
  const tr = trFor(locale, "validationWords");
  return rows.map((row) => ({
    id: row.id,
    rule_id: row.rule_id,
    kind: row.kind,
    // L-4a: the stored sentence in the reader's language (lib/validation/words).
    message: findingWords(row.rule_id, row.message as { en?: unknown }, tr, locale),
    question_ids: findingQuestionIds(row.field_keys as string[], applicable),
  }));
}

/** Open questions in one area in bank order, then (unless one was just skipped) that area's skips. */
function pickInSection(
  applicable: readonly ApplicableQuestion[],
  view: RecordsView,
  section: ProfileSection,
  justSkipped = false,
): ApplicableQuestion | undefined {
  // One Lex could not answer is asked again after those never asked.
  const back = (q: ApplicableQuestion) => Number(view.look_ups?.get(q.writes_to) === "back");
  const inArea = applicable
    .filter((q) => q.section === section && !view.responded.has(q.writes_to))
    .sort((a, b) => back(a) - back(b) || naturalIdCompare(a.id, b.id));
  const open = inArea.find((q) => !view.skippedKeys.has(q.writes_to));
  return open ?? (justSkipped ? undefined : inArea[0]);
}

/** What the person gave this field so far, when it was no answer: a skip, or "I don't know". */
function gapOf(view: RecordsView, key: string): "skipped" | "unknown" | null {
  const standing = view.look_ups?.get(key);
  if (standing === "passed") return "skipped";
  if (standing === "back" || standing === "found") return null;
  const status = view.byKey.get(key)?.status;
  if (status === "unknown") return "unknown";
  return status === "skipped" && !view.responded.has(key) ? "skipped" : null;
}

/**
 * May the person answer this question when they come to it themselves?
 * Never asked, skipped, or "I don't know": a gap is not an answer, so
 * filling it needs no reason and supersedes it (rule 3). An answer changes
 * through reopen.
 */
const mayAnswer = (view: RecordsView, q: ApplicableQuestion): boolean =>
  !view.responded.has(q.writes_to) || gapOf(view, q.writes_to) === "unknown";

/** Files are added to and taken away on their own question, however often it was answered. */
const takesFiles = (q: ApplicableQuestion): boolean => (q.input as InputSpec).type === "file";

/**
 * A list whose rows are what answers it (offers, suppliers, channels,
 * competitors) can't be taken back whole: the rows stay, so it would never be
 * asked again, and the fields left out of them could not be reached either.
 */
const rowsAnswer = (view: RecordsView, q: ApplicableQuestion): boolean =>
  view.entities.some((e) => e.spine === q.writes_to);

/** Something without an answer: a question, or one field of a saved row (`row`: its key). */
interface OpenItem {
  question: ApplicableQuestion;
  row: string | null;
}

const keyOf = (item: OpenItem): string => item.row ?? item.question.writes_to;

const PRIORITY_ORDER: Readonly<Record<string, number>> = { core: 0, important: 1, deep: 2 };

/**
 * Every question still without an answer, in the interview's own order (core
 * first, then the bank's): never asked, skipped, and "I don't know". One a
 * live connection measures is not asked for the first time here either. Only
 * the person's own press leads here; the automatic picker reads none of it.
 */
function leftOpen(
  applicable: readonly ApplicableQuestion[],
  view: RecordsView,
  measured: ReadonlySet<string>,
): ApplicableQuestion[] {
  // One Lex looks for, or gave up on, is nobody's to answer now (lib/profile/open-questions).
  const open = applicable.filter(
    (q) => mayAnswer(view, q) && !isHeld(view.look_ups?.get(q.writes_to)),
  );
  // What Lex found waits for a yes, whatever a connection measures: it was asked.
  const met = (q: ApplicableQuestion) =>
    gapOf(view, q.writes_to) !== null || view.look_ups?.get(q.writes_to) === "found";
  const neverAsked = open.filter((q) => !met(q));
  const order = (q: ApplicableQuestion) => PRIORITY_ORDER[q.priority] ?? 3;
  return [...open.filter(met), ...withinBudget(neverAsked, null, measured)].sort(
    (a, b) => order(a) - order(b) || naturalIdCompare(a.id, b.id),
  );
}

/**
 * Not yet come to in a walk that began at `since`. Skipping or "I don't
 * know" again writes a newer record, so each is met once and the walk ends.
 */
function notYetMet(view: RecordsView, key: string, since: string): boolean {
  if (gapOf(view, key) === null) return true;
  return Date.parse(view.byKey.get(key)!.recorded_at) < Date.parse(since);
}

const ROW_GAPS: ReadonlySet<string> = new Set(["skipped", "unknown", "unasked"]);

/**
 * The fields of live rows the person was asked for and gave no value
 * (TASKS-TEDI 46): left out, "not sure", or an answer taken back and not given
 * again ("unasked"). In the tables' own order. A cost's amount or share the
 * other one stands in for is not wanted, nor one they were not sure of five
 * times (102): it stays on the fact sheet, theirs to fill in.
 */
async function openRowFields(
  profileId: string,
  applicable: readonly ApplicableQuestion[],
  view: RecordsView,
): Promise<OpenItem[]> {
  const gaps = new Map<string, string[]>();
  for (const r of view.rows) {
    const [, prefix, id, field] = ENTITY_KEY.exec(r.field_key) ?? [];
    if (!field || !ROW_GAPS.has(r.status) || displaySourceKind(r.source) !== "owner_input")
      continue;
    const row = `${prefix}.${id}`;
    gaps.set(row, [...(gaps.get(row) ?? []), field]);
  }
  if (gaps.size === 0) return [];
  const [tables, unsure] = await Promise.all([
    loadTableKeys(),
    timesNotSureOf(
      profileId,
      [...gaps].flatMap(([row, fields]) =>
        fields.map((f) => `${row}.${f}`).filter((key) => view.byKey.get(key)?.status === "unknown"),
      ),
    ),
  ]);
  return rowLists(applicable, view)
    .sort((a, b) => naturalIdCompare(a.question.id, b.question.id))
    .flatMap((list) =>
      list.ids.flatMap((id) => {
        const row = `${list.prefix}.${id}`;
        const open = gaps.get(row);
        if (!open) return [];
        const statusOf = (field: string) => view.byKey.get(`${row}.${field}`)?.status;
        const table = tables.get(list.schema) ?? [];
        const held = new Set(table.filter((f) => hasAnswer(statusOf(f))));
        const zeroShare = view.byKey.get(`${row}.share_of_sale`)?.value === 0;
        return table
          .filter(
            (f) =>
              open.includes(f) &&
              (unsure.get(`${row}.${f}`) ?? 0) < TIMES_NOT_SURE &&
              (statusOf(f) === "unasked" || !givenAnotherWay(list.schema, f, held, zeroShare)),
          )
          .map((f) => ({ question: list.question, row: `${row}.${f}` }));
      }),
    );
}

/** What going back through the interview asks, counted: each kind of gap apart (rule 5). */
async function countLeft(
  profileId: string,
  view: RecordsView,
  left: readonly OpenItem[],
): Promise<LeftOpen> {
  const out: LeftOpen = {
    skipped: 0,
    unknown: 0,
    not_asked: 0,
    details: { skipped: 0, unknown: 0 },
    files: 0,
    settled: false,
  };
  for (const item of left) {
    const gap = gapOf(view, keyOf(item));
    if (gap === null) out.not_asked += 1;
    else if (item.row !== null) out.details[gap] += 1;
    else {
      out[gap] += 1;
      if ((item.question.input as InputSpec).type === "file") out.files += 1;
    }
  }
  // Only "not sure" is left, with nothing Lex found or asks again: was each come back to?
  const theirs = (item: OpenItem) => {
    const standing = item.row === null ? view.look_ups?.get(item.question.writes_to) : undefined;
    return gapOf(view, keyOf(item)) === "unknown" && standing !== "found" && standing !== "back";
  };
  if (left.length > 0 && left.every(theirs)) {
    out.settled = await allLeftNotSure(profileId, left.map(keyOf));
  }
  return out;
}

/** The same counts for a screen that only names the button (the report before there is one). */
export async function leftOpenOf(accountId: string, profileId: string): Promise<LeftOpen> {
  const [applicable, records, ctx, measured] = await Promise.all([
    applicableQuestions(profileId),
    loadRecords(profileId),
    buildConditionContext(profileId),
    measuredMetricsFor(accountId),
  ]);
  const view = withLookUps(records, ctx.look_ups ?? NO_LOOK_UPS);
  return countLeft(profileId, view, [
    ...leftOpen(applicable, view, measured).map((question) => ({ question, row: null })),
    ...(await openRowFields(profileId, applicable, view)),
  ]);
}

/**
 * The masthead's business name: identity.legal_name (bank 1.1) when it
 * holds a value, else an identity.business_name a test seed or an older
 * path recorded. Null when neither does — the masthead then names none.
 */
function legalName(view: RecordsView): string | null {
  for (const key of ["identity.legal_name", "identity.business_name"]) {
    const record = view.byKey.get(key);
    if (!record || (record.status !== "answered" && record.status !== "inferred")) continue;
    if (typeof record.value === "string" && record.value.trim() !== "") return record.value.trim();
  }
  return null;
}

/** The current intake state: what to ask now, what's next, honest progress. */
export async function getIntakeState(
  accountId: string,
  profileId: string,
  preferId?: string,
  preferSection?: ProfileSection,
  locale: AppLocale = "en",
  /** `since`: the person is going back through what is open (parseAgain). `justSkipped`: they just skipped one. */
  walk: { since?: string | undefined; justSkipped?: boolean } = {},
): Promise<IntakeState> {
  const words = await loadBankWords(locale);
  const [applicable, records, currency, bank, ctx, profileRow] = await Promise.all([
    applicableQuestions(profileId),
    loadRecords(profileId),
    reportingCurrency(profileId),
    areaQuestions(words),
    buildConditionContext(profileId),
    db
      .select({ next_question_id: businessProfiles.next_question_id })
      .from(businessProfiles)
      .where(eq(businessProfiles.id, profileId))
      .then((rows) => rows[0]),
  ]);

  const lookUps = ctx.look_ups ?? NO_LOOK_UPS;
  const view = withLookUps(records, lookUps);
  const standing = (q: ApplicableQuestion) => lookUps.get(q.writes_to);

  // A skipped question was asked this session — never re-surfaced here.
  const skippedIds = new Set(
    applicable.filter((q) => view.skippedKeys.has(q.writes_to)).map((q) => q.id),
  );
  // What Lex found is asked about in its own card, never as the question itself.
  const askable = applicable.filter((q) => standing(q) !== "found");
  // Nor is one it could not answer weighed with those never asked: it comes after all of them.
  const picked = selectCandidates(
    askable.filter((q) => standing(q) !== "back"),
    view.responded,
    skippedIds,
  );
  // The v1 spec §6.5: nothing a live connection measures, and the first
  // interview's 8-minute budget (lib/interviewer/first-interview.ts).
  const fits = await applyFirstInterview({
    profileId,
    accountId,
    applicable,
    candidates: picked.candidates,
  });
  // One Lex could not answer is asked once more, last, whatever those minutes say.
  const again = askable.filter((q) => standing(q) === "back");
  const allowed =
    fits.length > 0 || again.length === 0
      ? fits
      : withinBudget(again, null, await measuredMetricsFor(accountId));
  const selection = {
    ...picked,
    candidates: allowed,
    tier: allowed.length > 0 ? (picked.tier ?? "deep") : null,
  };
  const progress = progressOf(applicable, records.responded);
  // P1-52: the core-complete funnel stage, recorded the first time the
  // fraction reaches 1 (recordFunnelEvent deduplicates). Read-side on
  // purpose: completion is a property of the profile's state, not of
  // whichever write happened to tip it over.
  if (progress.core_total > 0 && progress.core_done >= progress.core_total) {
    await recordFunnelEvent(profileId, "funnel_core_completed");
  }

  const findings = await intakeFindings(profileId, applicable, locale);

  // An explicit ask names the question the owner wants — a gap on the
  // fact sheet or a reopen. It resolves against everything applicable
  // and unanswered, NOT the auto-selection candidates, for two reasons
  // the candidates cannot cover. Skips and "I don't know"s: auto-selection
  // never re-surfaces them, but the owner pressing "Answer now" on that gap
  // is the owner changing their mind. Finished interviews: once tier is
  // null there are no candidates at all, yet a finished interview is
  // exactly where the gaps view matters — it is the only state with a
  // report. Found live: every "Answer now" on a completed profile landed
  // on the done screen with no question.
  // A row's field left out is asked for by its own key, as a question of its own.
  const rowField =
    preferId && ENTITY_KEY.test(preferId)
      ? await rowFieldOf(profileId, preferId, applicable, view, currency, words)
      : null;
  const whole = (question: ApplicableQuestion | undefined): OpenItem | undefined =>
    question && { question, row: null };
  const preferred: OpenItem | undefined =
    rowField && !hasAnswer(rowField.status)
      ? { question: rowField.question, row: rowField.key }
      : preferId
        ? whole(applicable.find((q) => q.id === preferId && (mayAnswer(view, q) || takesFiles(q))))
        : undefined;

  // The person going back through what is open. The usual questions still
  // come first; then each of these once, with no model asked which, and the
  // fields left out of their lists last.
  const rowFields = await openRowFields(profileId, applicable, view);
  const left: OpenItem[] =
    selection.tier === null || walk.since
      ? [
          ...leftOpen(applicable, view, await measuredMetricsFor(accountId)).map((question) => ({
            question,
            row: null,
          })),
          ...rowFields,
        ]
      : [];
  const since = walk.since;
  const toMeet = since
    ? left.filter((i) => standing(i.question) !== "found" && notYetMet(view, keyOf(i), since))
    : [];

  const ordered = [...selection.candidates].sort((a, b) => naturalIdCompare(a.id, b.id));

  // A row's field whose answer was taken back is asked next, as a question
  // taken back returns in the usual order: it is never just gone.
  const takenBack = preferred
    ? []
    : rowFields.filter((i) => view.byKey.get(keyOf(i))?.status === "unasked");
  const inSection = (i: OpenItem) => i.question.section === preferSection;

  // An area tile names a section the owner wants to work on. Within it:
  // the auto-selection candidates first (the tier gate still orders the
  // area), then anything open there, then — the owner having chosen the
  // area — what they skipped in it earlier, as a gap link would.
  const sectionPick =
    !preferred && preferSection
      ? (takenBack.find(inSection) ??
        whole(ordered.find((q) => q.section === preferSection)) ??
        (since
          ? toMeet.find(inSection)
          : (whole(pickInSection(askable, view, preferSection, walk.justSkipped)) ??
            (walk.justSkipped
              ? undefined
              : rowFields.find((i) => inSection(i) && gapOf(view, keyOf(i)) === "skipped")))))
      : undefined;
  const walkPick =
    preferred || sectionPick
      ? undefined
      : (takenBack[0] ?? (selection.tier === null ? toMeet[0] : undefined));

  // The record sheet, the masthead name and the area tiles, for every state.
  const questionIdByKey = new Map(applicable.map((q) => [q.writes_to, q.id]));
  const changes = await changeableKeys(applicable, view);
  const listed = listFacts({
    rows: view.rows,
    canChange: (key) => changes.has(key),
    takesNearest: takesNearestAt,
    fileKeys: new Set(applicable.filter(takesFiles).map((q) => q.writes_to)),
    questionIdByKey,
    liveRows: new Set(
      rowLists(applicable, view).flatMap((l) => l.ids.map((id) => `${l.prefix}.${id}`)),
    ),
    keptLists: new Set(applicable.filter((q) => rowsAnswer(view, q)).map((q) => q.writes_to)),
    lookUps,
    neverLooked: new Set(applicable.filter((q) => lexDoes(q) !== "looks").map((q) => q.writes_to)),
    providerLabel,
    factWords: factWords(words),
  });
  const record = buildRecord(listed, lookUps);
  const businessName = legalName(view);
  const areasFor = (activeSection: string | null, activeQuestionId: string | null) =>
    computeAreas({
      questions: bank,
      ctx,
      responded: view.responded,
      skippedKeys: view.skippedKeys,
      activeSection,
      activeQuestionId,
      responseKinds: view.responseKinds,
      rowFields: rowFields.flatMap((i) => {
        const gap = gapOf(view, keyOf(i));
        // "Not sure" is an answer: nothing is left to ask for it here.
        return gap === "unknown"
          ? []
          : [{ section: i.question.section, key: keyOf(i), skipped: gap === "skipped" }];
      }),
    });
  const readiness = readinessOf(applicable, ctx);
  const live = liveReading(profileId, view, currency, locale);
  // A fact's area: the section of the question that writes it, else its key's home.
  const sectionByQuestion = new Map<string, string>(applicable.map((q) => [q.id, q.section]));
  const sectionOfFact = (f: RecordFact): string | null => {
    const byQuestion = f.question_id ? sectionByQuestion.get(f.question_id) : undefined;
    if (byQuestion) return byQuestion;
    try {
      return sectionOfFieldKey(f.key);
    } catch {
      return null;
    }
  };

  const check = await waitingCheck(
    profileId,
    lookUps,
    locale,
    preferId === undefined ? undefined : (preferred?.question.writes_to ?? null),
  );

  if (selection.tier === null && !preferred && !sectionPick && !walkPick) {
    const [score, journey] = await Promise.all([
      computeCompleteness(profileId),
      journeyFor(accountId, profileId),
    ]);
    return {
      profile_id: profileId,
      business_name: businessName,
      areas: areasFor(null, null),
      record,
      readiness,
      live_reading: live,
      check,
      area_record: null,
      done: true,
      question: null,
      on_deck: null,
      progress,
      findings,
      again: null,
      readout: {
        answered: applicable.filter((q) => !mayAnswer(view, q)).length,
        ...(await countLeft(profileId, view, left)),
        completeness: score.overall,
        interview_done: journey.steps.some((s) => s.step === "interview" && s.done),
        core_open: progress.core_total - progress.core_done,
        keep_answering: journey.keep_answering,
        next: journey.next,
      },
    };
  }

  // A preferred question (reopen, gap link) goes straight to the centre
  // (P0-75, §4.1) — even when it is not an auto-selection candidate. An
  // area pick is the owner's choice too, so the interviewer is not asked.
  const pick = preferred ?? sectionPick ?? walkPick;
  let chosen = pick?.question ?? ordered[0];
  // The interviewer reads the record, where one asked again is still an "I don't know":
  // it is never offered that one, so with nothing else left it isn't asked.
  if (!pick && chosen && standing(chosen) !== "back" && interviewerMode() === "llm") {
    // Reuse the last pick when it is still an open candidate.
    //
    // This function runs on every read of the intake state — every page
    // load, every poll, and again after each answer — and the interviewer
    // is a Sonnet call. Re-picking each time meant an owner who refreshed
    // the page five times paid for five calls to be shown the question
    // already on their screen. Measured on a live run: 192 calls for ~50
    // answers, ~3.8x what the interview actually needs, against a €50/month
    // budget.
    //
    // The stored id is a cache, not a fact, so it is honoured only while it
    // is still in the candidate set. That makes it self-invalidating —
    // answering the question removes it from the candidates and forces
    // exactly one fresh pick — with no explicit invalidation to keep in
    // sync with the write path.
    const cached = profileRow?.next_question_id
      ? ordered.find((q) => q.id === profileRow.next_question_id && standing(q) !== "back")
      : undefined;
    if (cached) {
      chosen = cached;
    } else {
      // With no pick, the next question on the list is asked, and kept like a
      // pick, so reading the screen again doesn't call again for it.
      chosen =
        (await interviewersPick({
          accountId,
          profileId,
          asked: askedEntries(applicable, view),
          locale: words.locale,
        })) ?? chosen;
    }
  }
  if (!chosen) throw new IntakeError("no candidate despite open tier", 500);
  // One field of a saved row, asked as a question of its own.
  const asked =
    pick && pick.row !== null
      ? pick === preferred
        ? rowField
        : await rowFieldOf(profileId, pick.row, applicable, view, currency, words)
      : null;
  // Only what the list could ask next is kept: a question opened by its link is
  // not, or each reload would put it over the pick and pay for a new one.
  if (
    !asked &&
    chosen.id !== profileRow?.next_question_id &&
    ordered.some((q) => q.id === chosen.id)
  ) {
    await db
      .update(businessProfiles)
      .set({ next_question_id: chosen.id })
      .where(eq(businessProfiles.id, profileId));
  }

  const chosenId = chosen.id;
  const onDeck = [...ordered, ...toMeet.flatMap((i) => (i.row === null ? [i.question] : []))].find(
    (q) => q.id !== chosenId,
  );
  const earlierInArea = applicable.filter(
    (q) =>
      q.section === chosen.section &&
      q.id !== chosen.id &&
      (view.responded.has(q.writes_to) || view.skippedKeys.has(q.writes_to)),
  ).length;
  return {
    profile_id: profileId,
    business_name: businessName,
    areas: areasFor(chosen.section, asked?.key ?? chosen.id),
    record,
    readiness,
    live_reading: live,
    check,
    area_record: areaRecord(listed, chosen.section, sectionOfFact),
    done: false,
    question: asked
      ? rowFieldQuestion(asked, earlierInArea + 1)
      : await inOtherWords(
          profileId,
          standing(chosen),
          await toIntakeQuestion(
            profileId,
            chosen,
            currency,
            {
              position: earlierInArea + 1,
              alreadyRead: alreadyRead(chosen.writes_to, listed),
              unlocks: unlocksOf(chosen, bank, applicable),
            },
            words,
          ),
          chosen.input as InputSpec,
          words.locale,
        ),
    on_deck: onDeck ? promptOf(onDeck, words) || null : null,
    progress,
    findings,
    again: since
      ? { since, left: toMeet.filter((i) => i.question.section === chosen.section).length }
      : null,
    readout: null,
  };
}

/**
 * The found answer to show now: the one for the question they came for, else
 * the first that waits. `only`: that question's field; null when they came
 * for something with nothing found. Imported when needed, because it reads
 * back through this file.
 */
async function waitingCheck(
  profileId: string,
  lookUps: LookUps,
  locale: AppLocale,
  only: string | null | undefined,
): Promise<FoundCheck | null> {
  if (only === null || (only !== undefined && lookUps.get(only) !== "found")) return null;
  if (![...lookUps.values()].includes("found")) return null;
  const { foundChecks } = await import("./look-up/view");
  return (await foundChecks(profileId, locale, only))[0] ?? null;
}

/** A question that came back is asked the other way, with the bank's own words under its "i". */
async function inOtherWords(
  profileId: string,
  standing: ReturnType<LookUps["get"]>,
  question: IntakeQuestion,
  input: InputSpec,
  locale: AppLocale,
): Promise<IntakeQuestion> {
  if (standing === undefined) return question;
  // Lex is looking, or has looked: no tile, since the same places would say the same.
  const asked = { ...question };
  delete asked.can_look_up;
  if (standing !== "back" && standing !== "passed") return asked;
  const { otherWording } = await import("./look-up/view");
  return {
    ...asked,
    prompt: await otherWording(profileId, question, input, locale),
    help: [question.prompt, question.help].filter(Boolean).join("\n"),
  };
}

/**
 * Resolve a finding the owner has looked at (P0-83, §4.5). "Both are
 * right" records a confirmation and clears the flag. "Let me fix one"
 * records a correction and returns the involved questions to the centre
 * in sequence — the same supersede-to-unasked mechanic as reopen, so
 * both original values stay in history.
 */
export async function reconcileFinding(
  accountId: string,
  profileId: string,
  findingId: string,
  choice: "confirm" | "fix",
  locale: AppLocale = "en",
  since?: string,
): Promise<ReconcileResponse> {
  const findings = await openFindings(profileId);
  const finding = findings.find((f) => f.id === findingId);
  if (!finding) {
    throw new IntakeError(
      `finding ${findingId} is not open on this profile`,
      404,
      "finding_not_open",
    );
  }

  if (choice === "confirm") {
    await resolveFinding(findingId, "owner_confirmed", "both are right");
    return {
      reopened: [],
      state: await getIntakeState(accountId, profileId, undefined, undefined, locale, { since }),
    };
  }

  await resolveFinding(findingId, "owner_corrected", "let me fix one");
  const [applicable, view] = await Promise.all([
    applicableQuestions(profileId),
    loadRecords(profileId),
  ]);
  const involved = findingQuestionIds(finding.field_keys as string[], applicable);
  const reopened: string[] = [];
  for (const id of involved) {
    const q = applicable.find((c) => c.id === id);
    if (!q || !view.responded.has(q.writes_to) || rowsAnswer(view, q)) continue;
    const at = isoDateTime(new Date().toISOString());
    await writeField(
      profileId,
      createField<unknown>({
        id: fieldId(q.writes_to),
        value: null,
        status: "unasked",
        confidence: GAP_CONFIDENCE,
        source: { kind: "owner_input" },
        observed_at: at,
        recorded_at: at,
        note: `reconcile: ${finding.rule_id}`,
      }),
    );
    await forgetBeside(profileId, q.writes_to);
    reopened.push(q.id);
  }
  // One field of a saved row: that field alone is asked again, by its own key.
  for (const key of finding.field_keys as string[]) {
    if (!ENTITY_KEY.test(key) || view.byKey.get(key)?.status !== "answered") continue;
    const at = isoDateTime(new Date().toISOString());
    await writeField(
      profileId,
      createField<unknown>({
        id: fieldId(key),
        value: null,
        status: "unasked",
        confidence: GAP_CONFIDENCE,
        source: { kind: "owner_input" },
        observed_at: at,
        recorded_at: at,
        note: `reconcile: ${finding.rule_id}`,
      }),
    );
    await forgetBeside(profileId, key);
    reopened.push(key);
  }
  return {
    reopened,
    state: await getIntakeState(accountId, profileId, reopened[0], undefined, locale, { since }),
  };
}

function displayOf(spec: InputSpec, value: unknown, options: readonly IntakeOption[]): string {
  switch (spec.type) {
    case "money": {
      const m = value as Money;
      return `${presentAmount(m, "en")} ${m.currency}`;
    }
    case "boolean":
      return value === true ? "Yes" : "No";
    case "single_select":
    case "multi_select":
      return ((Array.isArray(value) ? value : [value]) as EnumValue[])
        .map(
          (v) =>
            ownWordsIn(v) ?? options.find((o) => o.code === v.code)?.label ?? humanizeCode(v.code),
        )
        .join(", ");
    default: {
      const s = String(value);
      return s.length > 68 ? `${s.slice(0, 68)}…` : s;
    }
  }
}

/** What one answer is recorded as: its status, its value, what it rests on. */
export interface Settled {
  status: FieldStatus;
  value: unknown;
  basis: AnswerBasis;
  note: string | null;
  display: string;
}

/** What was typed beside the option picked, as it is kept: only where the option can't hold it. */
function saidOf(spec: InputSpec, raw: unknown): string | null {
  if (typeof raw !== "string" || !isChoice(spec.type) || takesOwnWords(spec)) return null;
  const words = tidyWords(raw);
  if (!saysAnything(words)) return null;
  if (words.length > MAX_SAID) {
    throw new IntakeError(`at most ${MAX_SAID} characters`, 422, "words_too_long", {
      limit: MAX_SAID,
    });
  }
  return words;
}

/** Pure: a typed value, "I don't know" or a skip, as the record it becomes. */
export function settle(
  spec: InputSpec,
  action: Exclude<AnswerAction, { kind: "reopen" }>,
  options: readonly IntakeOption[],
  currency: string,
  /** What the field holds now. */
  now: FieldStatus | undefined,
  readFrom?: string,
  /** The own words it holds now, sent back as they are (coerceParsedValue). */
  kept: readonly string[] = [],
): Settled {
  const gap = (status: FieldStatus, display: string, note: string | null = null): Settled => ({
    status,
    value: null,
    basis: "stated",
    note,
    display,
  });
  if (action.kind === "unknown") {
    if (spec.allow_unknown === false) {
      throw new IntakeError("this question needs an answer", 422, "needs_answer");
    }
    return gap("unknown", "Not known");
  }
  if (action.kind === "look_up") {
    if (spec.allow_unknown === false || spec.type === "file") {
      throw new IntakeError("this question needs an answer", 422, "needs_answer");
    }
    return gap("unknown", "Not known", HANDED_NOTE);
  }
  if (action.kind === "none") {
    if (spec.type !== "entity_list" || spec.allow_none !== true) {
      throw new IntakeError('this question has no "None"', 422, "needs_answer");
    }
    return {
      status: "answered",
      value: { entity_ids: [] },
      basis: "stated",
      note: null,
      display: "None",
    };
  }
  if (action.kind === "skip") {
    // Passing over an "I don't know" again takes nothing back: it was an
    // answer (rule 5), and a skip in its place would empty the profile. The
    // new record is what tells a walk through the open questions it was met.
    return now === "unknown"
      ? gap("unknown", "Not known", PASSED_OVER_NOTE)
      : gap("skipped", "Skipped for now");
  }
  const coerced = coerceParsedValue(
    spec,
    action.wire,
    options.map((o) => o.code),
    currency,
    kept,
  );
  if (!coerced.ok) {
    throw new IntakeError(coerced.reason, 422, coerced.code, coerced.values ?? {});
  }
  const display = displayOf(spec, coerced.value, options);
  const words = saidOf(spec, action.said);
  const from = (note: string | null): string | null =>
    withSaid([note, readFrom].filter(Boolean).join("; ") || null, words);
  if (
    (spec.type === "single_select" || spec.allow_unknown !== false) &&
    valueSaysUnknown(spec.type, coerced.value)
  ) {
    // "Unsure", or "not sure" typed, is the owner saying they don't know, in
    // their own words: a gap with its wording kept, never an answer (rule 5, S2).
    return gap("unknown", display, from(`owner chose "${display}"`));
  }
  // §8.1 (S1): the estimate button, or the answer's own "Estimate:" /
  // "Research:" words, lower the base from 0.75.
  const basis = basisOfAnswer(coerced.value, action.estimate === true);
  return { status: "answered", value: coerced.value, basis, note: from(basisNote(basis)), display };
}

/**
 * Pure: an answer as it is recorded, and where. The words of an "Other" are kept
 * in the choice itself (data-model §3.4), so the question that asks for them
 * after a bare "Other" ("What would you call it?") answers the choice.
 */
export function whereItGoes(
  question: ApplicableQuestion,
  settled: Settled,
  applicable: readonly ApplicableQuestion[],
  view: Pick<RecordsView, "byKey">,
): { question: ApplicableQuestion; settled: Settled } {
  const into =
    settled.status === "answered" && typeof settled.value === "string"
      ? wordsGoTo(question, applicable, (key) => view.byKey.get(key))
      : null;
  if (into === null) return { question, settled };
  const words = tidyWords(settled.value as string);
  if (words.length > MAX_OWN_WORDS) {
    throw new IntakeError(`at most ${MAX_OWN_WORDS} characters`, 422, "words_too_long", {
      limit: MAX_OWN_WORDS,
    });
  }
  return { question: into.question, settled: { ...settled, value: into.value(words) } };
}

/** Whose sentence it is, when ScaleX suggested it and the owner kept it as it stands (rule 2). */
export function suggestedNote(spec: InputSpec, action: AnswerAction): string | undefined {
  return spec.suggest === true && action.kind === "value" && action.suggested === true
    ? "suggested by ScaleX, kept by the owner"
    : undefined;
}

/**
 * The answer to a file question is the files this business has saved, never a
 * list the browser sends (TASKS-TEDI 49). None saved is not an answer.
 */
async function settleFiles(profileId: string): Promise<Settled> {
  const files = await filesAnswer(profileId);
  if (files === null) throw new IntakeError("no file has been saved yet", 422, "needs_answer");
  return {
    status: "answered",
    value: files,
    basis: "stated",
    note: null,
    display: fileCountWords(files) ?? "",
  };
}

/**
 * The reporting currency follows the country, because nothing in the
 * bank ever asks for it and the account is created with a default.
 * Without this, an owner outside that default's country gets every
 * figure in their report labelled in the wrong currency — found live,
 * where a US candle maker's $18 printed as "18 HUF". Only ever set
 * from a recognised country; an unrecognised answer leaves it alone.
 * Money records carry their own currency, so anything already written
 * keeps its label and the economics layer still refuses to blend.
 * L-1: a currency the owner chose themselves (at sign-up or in settings)
 * is never replaced by the country's.
 */
export async function followCountry(
  accountId: string,
  country: unknown,
  currency: string,
): Promise<void> {
  const resolved = currencyForCountry(country);
  if (resolved === null || resolved === currency) return;
  await db
    .update(accounts)
    .set({ reporting_currency: resolved })
    .where(and(eq(accounts.id, accountId), isNull(accounts.reporting_currency_chosen_at)));
}

/** Record an answer (typed value, explicit unknown, or skip) and advance. */
/** Rows taken off a list: nothing they said counts, and all of it stays in history (rule 3). */
export async function takeRowsOff(
  profileId: string,
  view: RecordsView,
  writesTo: string,
  ids: readonly string[],
): Promise<void> {
  const rows = ids.map((id) => `${writesTo.split(".")[0]}.${id}.`);
  for (const r of view.rows) {
    if (r.status === "not_applicable" || !rows.some((p) => r.field_key.startsWith(p))) continue;
    const at = isoDateTime(new Date().toISOString());
    await writeField(
      profileId,
      createField<unknown>({
        id: fieldId(r.field_key),
        value: null,
        status: "not_applicable",
        confidence: GAP_CONFIDENCE,
        source: { kind: "owner_input" },
        observed_at: at,
        recorded_at: at,
        note: "taken off the list by the owner",
      }),
    );
  }
}

export async function submitAnswer(
  accountId: string,
  profileId: string,
  questionId: string,
  action: AnswerAction,
  preferSection?: ProfileSection,
  locale: AppLocale = "en",
  /**
   * note is server-only: where a confirmed answer was read from (recon R1),
   * never from the wire. since: the walk through the open questions this
   * answer is part of (parseAgain).
   */
  opts: { note?: string; since?: string | undefined } = {},
): Promise<AnswerResponse> {
  if (ENTITY_KEY.test(questionId)) {
    const words = await loadBankWords(locale);
    const [applicable, view, currency] = await Promise.all([
      applicableQuestions(profileId),
      loadRecords(profileId),
      reportingCurrency(profileId),
    ]);
    return submitRowField(accountId, profileId, questionId, action, {
      applicable,
      view,
      currency,
      words,
      locale,
      preferSection,
      since: opts.since,
    });
  }
  // P0-75: reopen has the inverse gate — the question must already be
  // responded. The old value stays in history (supersession); the new
  // current record is `unasked` carrying the owner's reason, which makes
  // the question a candidate again and returns it to the centre.
  if (action.kind === "reopen") {
    const words = await loadBankWords(locale);
    const [applicable, view] = await Promise.all([
      applicableQuestions(profileId),
      loadRecords(profileId),
    ]);
    // The reason arrives from an HTTP body the route only casts, never
    // checks, so a missing one used to reach .trim() and 500 — an input
    // mistake reported as our fault. It is the same 422 as an empty one.
    const reason = typeof action.reason === "string" ? action.reason.trim() : "";
    if (reason === "") {
      throw new IntakeError("a reason is needed to change an answer", 422, "reason_needed");
    }
    const target = applicable.find((q) => q.id === questionId);
    if (!target || !view.responded.has(target.writes_to) || rowsAnswer(view, target)) {
      throw new IntakeError(
        `question ${questionId} has no answer to reopen`,
        409,
        "no_answer_to_reopen",
      );
    }
    const reopenAt = isoDateTime(new Date().toISOString());
    await writeField(
      profileId,
      createField<unknown>({
        id: fieldId(target.writes_to),
        value: null,
        status: "unasked",
        confidence: GAP_CONFIDENCE,
        source: { kind: "owner_input" },
        observed_at: reopenAt,
        recorded_at: reopenAt,
        note: `reopened: ${reason}`,
      }),
    );
    await forgetBeside(profileId, target.writes_to);
    return {
      chip: {
        question_id: target.id,
        prompt: promptOf(target, words),
        display: "Reopened",
        provenance: `${target.id} · reopened`,
        dot: "hollow",
      },
      state: await getIntakeState(accountId, profileId, target.id, undefined, locale, {
        since: opts.since,
      }),
    };
  }

  const chip = await recordAnswer(accountId, profileId, questionId, action, locale, opts);
  return {
    chip,
    state: await getIntakeState(accountId, profileId, undefined, preferSection, locale, {
      since: opts.since,
      justSkipped: action.kind === "skip",
    }),
  };
}

/**
 * Record one answer, unknown or skip, and nothing after it: the write every
 * answer goes through, without choosing the next question.
 */
export async function recordAnswer(
  accountId: string,
  profileId: string,
  questionId: string,
  action: Exclude<AnswerAction, { kind: "reopen" }>,
  locale: AppLocale = "en",
  opts: {
    note?: string;
    /**
     * Server-only (lib/intake/leftover): the person said yes to a value their
     * earlier answers give. It is written as what it is, inferred from those
     * facts (rule 6), and the yes is the owner's in the decision log.
     */
    derived?: {
      from: readonly string[];
      method: string;
      confidence: number;
      /** When it was measured, for a measurement (lib/intake/look-up). */
      observed_at?: string;
    };
  } = {},
): Promise<IntakeChip> {
  const words = await loadBankWords(locale);
  const [applicable, view, currency] = await Promise.all([
    applicableQuestions(profileId),
    loadRecords(profileId),
    reportingCurrency(profileId),
  ]);
  const skippedIds = new Set(
    applicable.filter((q) => view.skippedKeys.has(q.writes_to)).map((q) => q.id),
  );
  const selection = selectCandidates(applicable, view.responded, skippedIds);
  // Candidates first; then anything applicable and unanswered, so a
  // question reached through a gap link — skipped or "I don't know"
  // earlier, or after the interview finished — can actually be answered.
  // Answered questions still 409 here: changing an answer goes through reopen, with a
  // reason, so the supersession trail says why. Files are the exception: the
  // saved ones are the answer, whatever the browser says (settleFiles).
  const asked =
    selection.candidates.find((q) => q.id === questionId) ??
    applicable.find(
      (q) =>
        q.id === questionId && (mayAnswer(view, q) || (action.kind === "value" && takesFiles(q))),
    );
  if (!asked) {
    throw new IntakeError(`question ${questionId} is not currently askable`, 409, "not_askable");
  }
  const spec = asked.input as InputSpec;
  if (action.kind === "look_up" && !canLookUp(asked)) {
    throw new IntakeError(`${asked.id} is not looked up`, 422, "needs_answer");
  }
  const options = await optionsFor(profileId, spec, words, asked.id);
  const at = isoDateTime(new Date().toISOString());

  const said =
    spec.type === "file" && action.kind === "value"
      ? await settleFiles(profileId)
      : settle(
          spec,
          action,
          options,
          currency,
          view.byKey.get(asked.writes_to)?.status,
          opts.note ?? suggestedNote(spec, action),
        );
  const { question, settled } = whereItGoes(asked, said, applicable, view);
  const { value, basis, note, display } = settled;
  const derived = settled.status === "answered" ? opts.derived : undefined;
  const status: FieldStatus = derived ? "inferred" : settled.status;

  await writeField(
    profileId,
    createField<unknown>({
      id: fieldId(question.writes_to),
      value,
      status,
      confidence: derived?.confidence ?? ownerConfidence(status, basis),
      source: derived
        ? {
            kind: "inferred",
            derived_from: derived.from.map(fieldId),
            method: derived.method,
            confirmed: true,
          }
        : { kind: "owner_input" },
      observed_at: derived?.observed_at ? isoDateTime(derived.observed_at) : at,
      recorded_at: at,
      note,
    }),
    derived ? { actor: "owner" } : {},
  );
  // A rule of theirs: what waits or is approved is checked against it now.
  if (question.writes_to === "goals.owner_boundaries") {
    const { lookAtRulesSoon } = await import("../proposals/new-rule");
    lookAtRulesSoon(profileId);
  }
  if (action.kind === "look_up") await handToLex(accountId, profileId, question);
  else if (status === "unknown") {
    if (action.kind === "skip") await notePassedOver(profileId, question);
    else await noteNotSure(profileId, question);
  }

  // Nothing is on the list: rows an earlier answer named don't come back if this one changes.
  if (action.kind === "none") {
    await takeRowsOff(
      profileId,
      view,
      question.writes_to,
      rowsOfList(question.writes_to, view.entities),
    );
  }

  const into = question.input as InputSpec;
  const offered = into === spec ? options : await optionsFor(profileId, into, words, question.id);
  await settleBeside({
    profileId,
    key: question.writes_to,
    spec: into,
    offered: offered.map((o) => o.code),
    value,
    sent: await nearestTold(profileId, into, action),
  });

  if (question.writes_to === "legal.country" && status === "answered") {
    await followCountry(accountId, value, currency);
  }

  const provenance = derived
    ? `${question.id} · from an earlier answer`
    : status === "answered"
      ? `${question.id} · owner · ${basis}`
      : status === "unknown"
        ? `${question.id} · gap · will revisit`
        : `${question.id} · skipped · will return`;

  return {
    question_id: question.id,
    prompt: promptOf(question, words),
    display,
    provenance,
    dot: value !== null ? "solid" : "hollow",
  };
}

const ENTITY_TABLES: Record<string, typeof suppliers> = {
  supplier: suppliers,
  channel: channels as unknown as typeof suppliers,
  competitor: competitors as unknown as typeof suppliers,
  staff_role: staffRoles as unknown as typeof suppliers,
  cost_item: costItems as unknown as typeof suppliers,
  customer_segment: customerSegments as unknown as typeof suppliers,
  goal: goals as unknown as typeof suppliers,
};

/**
 * The real entity sub-form handler — Session O (P0-68..70). Rows of
 * { fieldKey: wire } become spine records + per-entity field records; the
 * chip collapses to "4 products · 3 with costs" with expandable detail.
 */
export async function submitEntities(
  accountId: string,
  profileId: string,
  questionId: string,
  rows: readonly Record<string, unknown>[],
  preferSection?: ProfileSection,
  locale: AppLocale = "en",
  /** note is server-only (recon R1), never from the wire; since: as in submitAnswer. */
  opts: {
    note?: string;
    since?: string | undefined;
    /** Ticked from a reading of the business's site (TASKS-TEDI 50), with or without typed rows. */
    products?: { read_id?: unknown; picks?: unknown } | undefined;
    /** The list in the person's own words, with or without rows (TASKS-TEDI 153). */
    words?: unknown;
  } = {},
): Promise<AnswerResponse> {
  const fromSite = opts.products;
  const written = typeof opts.words === "string" && opts.words.trim() !== "";
  if (!Array.isArray(rows) || rows.length < (fromSite || written ? 0 : 1) || rows.length > 20) {
    throw new IntakeError("between 1 and 20 rows required", 422, "rows_range", {
      min: 1,
      max: 20,
    });
  }
  const words = await loadBankWords(locale);
  const applicable = await applicableQuestions(profileId);
  const view = await loadRecords(profileId);
  const skippedIds = new Set(
    applicable.filter((q) => view.skippedKeys.has(q.writes_to)).map((q) => q.id),
  );
  const selection = selectCandidates(applicable, view.responded, skippedIds);
  // Same widening as submitAnswer: a gap link may point at an entity
  // question that was skipped or that outlived the interview.
  const question =
    selection.candidates.find((q) => q.id === questionId) ??
    applicable.find((q) => q.id === questionId && mayAnswer(view, q));
  if (!question) {
    throw new IntakeError(`question ${questionId} is not currently askable`, 409, "not_askable");
  }
  const spec = question.input as InputSpec;
  if (spec.type !== "entity_list" || !spec.entity_schema) {
    throw new IntakeError("not an entity question", 422, "not_entity");
  }
  const said = wordsForList(spec, opts.words);
  if (fromSite && spec.entity_schema !== "offer") {
    throw new IntakeError("only products are read from a site", 422, "not_entity");
  }
  const currency = await reportingCurrency(profileId);
  const fields = await loadEntityFields(
    spec.entity_schema,
    (s) => optionsFor(profileId, s, words),
    currency,
    words,
  );
  try {
    const result = await writeEntityRows({
      profileId,
      question,
      schemaKey: spec.entity_schema,
      fields,
      rows,
      currency,
      words: said,
      note: opts.note ?? null,
      locale,
      ...(fromSite
        ? {
            read: (typed: string[]) =>
              addReadProducts({
                profileId,
                writesTo: question.writes_to,
                readId: fromSite.read_id,
                picks: fromSite.picks,
                typed,
                price: fields.find((f) => f.key === "price")?.input ?? null,
                currency,
              }),
          }
        : {}),
    });
    const chip: IntakeChip = {
      question_id: question.id,
      prompt: promptOf(question, words),
      display: said !== null && result.entity_ids.length === 0 ? said : entityChipDisplay(result),
      provenance: `${question.id} · owner · stated`,
      dot: "solid",
      detail: result.detail,
    };
    return {
      chip,
      left_out: result.left_out,
      // Words alone make no row, so that answer can be taken back whole.
      kept_list:
        result.entity_ids.length > 0 && SPINES.some(([spine]) => spine === question.writes_to),
      state: await getIntakeState(accountId, profileId, undefined, preferSection, locale, {
        since: opts.since,
        // A field left out of a row is a skip too: the interview moves on from it.
        justSkipped: result.left_out.some((f) => f.status === "skipped"),
      }),
    };
  } catch (error) {
    const e = error as {
      status?: number;
      code?: IntakeErrorCode;
      values?: Record<string, string | number>;
    };
    if (e.status === 422) {
      throw new IntakeError((error as Error).message, 422, e.code ?? "invalid", e.values ?? {});
    }
    throw error;
  }
}

/**
 * Interim entity_list handler for Session N: create `count` entities and
 * the marker record. Session O replaces this with the real sub-form
 * (P0-68) — names, per-row fields, "Add detail".
 */
export async function submitEntityCount(
  accountId: string,
  profileId: string,
  questionId: string,
  count: number,
): Promise<AnswerResponse> {
  if (!Number.isInteger(count) || count < 1 || count > 20) {
    throw new IntakeError("count must be between 1 and 20", 422, "rows_range", { min: 1, max: 20 });
  }
  const applicable = await applicableQuestions(profileId);
  const question = applicable.find((q) => q.id === questionId);
  if (!question) {
    throw new IntakeError(`question ${questionId} is not applicable`, 409, "not_askable");
  }
  const spec = question.input as InputSpec;
  if (spec.type !== "entity_list" || !spec.entity_schema) {
    throw new IntakeError("not an entity question", 422, "not_entity");
  }

  let ids: string[];
  if (spec.entity_schema === "offer") {
    const view = await loadRecords(profileId);
    const sold = offerKinds(view.byKey);
    const kinds = Array.from({ length: count }, (_, i) => sold[i % sold.length] ?? UNPLACED_KIND);
    const rows = await db
      .insert(offers)
      .values(kinds.map((kind) => ({ profile_id: profileId, kind })))
      .returning({ id: offers.id });
    ids = rows.map((r) => r.id);
    if (sold.length === 0) for (const id of ids) await writeField(profileId, kindNotAsked(id));
  } else {
    const table = ENTITY_TABLES[spec.entity_schema];
    if (!table) {
      throw new IntakeError(`unknown entity schema ${spec.entity_schema}`, 422, "not_entity");
    }
    const base = { profile_id: profileId } as Record<string, unknown>;
    if (spec.entity_schema === "cost_item") {
      base.bucket = costBucketFor(question.writes_to);
      base.scales_with_sales = base.bucket === "variable";
    }
    if (spec.entity_schema === "competitor") base.source = { kind: "owner_input" };
    const rows = await db
      .insert(table)
      .values(Array.from({ length: count }, () => ({ ...base }) as typeof table.$inferInsert))
      .returning({ id: table.id });
    ids = rows.map((r) => r.id);
  }

  const at = isoDateTime(new Date().toISOString());
  await writeField(
    profileId,
    createField<unknown>({
      id: fieldId(question.writes_to),
      value: { entity_ids: ids },
      status: "answered",
      confidence: 0.75,
      source: { kind: "owner_input" },
      observed_at: at,
      recorded_at: at,
      note: null,
    }),
  );

  const chip: IntakeChip = {
    question_id: question.id,
    prompt: englishOf(question.prompt),
    display: `${count} recorded, details next session`,
    provenance: `${question.id} · owner · stated`,
    dot: "solid",
  };
  return { chip, state: await getIntakeState(accountId, profileId) };
}

/* ── one field of a saved row, asked on its own (TASKS-TEDI 46) ── */

interface RowField {
  key: string;
  /** The table the row belongs to. */
  question: ApplicableQuestion;
  /** The row's own name, or what an unnamed one is called until it has one. */
  name: string;
  field: EntityFieldSpec;
  status: FieldStatus | undefined;
}

const hasAnswer = (status: FieldStatus | undefined): boolean =>
  status !== undefined && VALUE_BEARING_STATUSES.has(status);

/** "offers.<id>.price" on a row the current answer names; null for anything else. */
async function rowFieldOf(
  profileId: string,
  key: string,
  applicable: readonly ApplicableQuestion[],
  view: RecordsView,
  currency: string,
  words: BankWords,
): Promise<RowField | null> {
  const [, prefix, id, fieldKey] = ENTITY_KEY.exec(key) ?? [];
  const list = rowLists(applicable, view).find((l) => l.prefix === prefix && l.ids.includes(id!));
  if (!list) return null;
  const fields = await loadEntityFields(
    list.schema,
    (s) => optionsFor(profileId, s, words),
    currency,
    words,
  );
  const field = fieldsAsAsked(fields, (list.question.input as InputSpec).row_fields).find(
    (f) => f.key === fieldKey,
  );
  if (!field) return null;
  return {
    key,
    question: list.question,
    name:
      fillRowName(fields, (k) => view.byKey.get(`${prefix}.${id}.${k}`)?.value) ??
      unnamedLine(unnamedOf(list, id!, fields, view, words.locale)),
    field,
    status: view.byKey.get(key)?.status,
  };
}

/** The field as a question, so the form and Lex ask it as they ask any other. */
function rowFieldQuestion(r: RowField, position: number): IntakeQuestion {
  const { field } = r;
  return {
    id: r.key,
    priority: field.priority,
    cost: 1,
    prompt: rowFieldPrompt(r.name, field),
    help: null,
    input_type: field.input_type,
    options: field.options,
    allow_unknown: !field.options.some((o) => OWN_UNKNOWN_CODES.has(o.code)),
    ...(field.own_words ? { own_words: true as const } : {}),
    currency: field.currency,
    entity_schema: null,
    ...(field.input.type === "date" && field.input.precision === "day"
      ? { date_precision: "day" as const }
      : {}),
    writes_to: r.key,
    section: r.question.section,
    area_position: position,
    already_read: null,
    missing_piece: false,
    unlocks: [],
    row_field: { question_id: r.question.id, field: field.key },
  };
}

/**
 * Answer one field of a saved row that was left out, or take its answer back.
 * The gates are a question's own: a gap is filled as it is (rule 3 keeps it in
 * history), an answer is changed only through reopen, with a reason.
 */
async function submitRowField(
  accountId: string,
  profileId: string,
  key: string,
  action: AnswerAction,
  now: {
    applicable: readonly ApplicableQuestion[];
    view: RecordsView;
    currency: string;
    words: BankWords;
    locale: AppLocale;
    preferSection: ProfileSection | undefined;
    since: string | undefined;
  },
): Promise<AnswerResponse> {
  const { applicable, view, currency, words, since } = now;
  if (action.kind === "look_up") {
    throw new IntakeError(`${key} is not looked up`, 422, "needs_answer");
  }
  const row = await rowFieldOf(profileId, key, applicable, view, currency, words);
  const reopen = action.kind === "reopen";
  const reason = reopen && typeof action.reason === "string" ? action.reason.trim() : "";
  if (reopen && reason === "") {
    throw new IntakeError("a reason is needed to change an answer", 422, "reason_needed");
  }
  if (
    !row ||
    (reopen ? !hasAnswer(row.status) && row.status !== "unknown" : hasAnswer(row.status))
  ) {
    throw reopen
      ? new IntakeError(`${key} has no answer to reopen`, 409, "no_answer_to_reopen")
      : new IntakeError(`${key} is not currently askable`, 409, "not_askable");
  }
  const settled: Settled =
    action.kind === "reopen"
      ? {
          status: "unasked",
          value: null,
          basis: "stated",
          note: `reopened: ${reason}`,
          display: "Reopened",
        }
      : settle(row.field.input, action, row.field.options, currency, row.status);
  const at = isoDateTime(new Date().toISOString());
  await writeField(
    profileId,
    createField<unknown>({
      id: fieldId(key),
      value: settled.value,
      status: settled.status,
      confidence: ownerConfidence(settled.status, settled.basis),
      source: { kind: "owner_input" },
      observed_at: at,
      recorded_at: at,
      note: settled.note,
    }),
  );
  await settleBeside({
    profileId,
    key,
    spec: row.field.input,
    offered: row.field.options.map((o) => o.code),
    value: settled.value,
    sent: action.kind === "value" ? nearestSent(action.wire) : null,
  });
  if (key.startsWith("offers.") && row.field.key === "kind" && settled.status === "answered") {
    await setOfferKind(key.split(".")[1]!, (settled.value as { code: string }).code);
  }
  return {
    chip: {
      question_id: key,
      prompt: rowFieldPrompt(row.name, row.field),
      display: settled.display,
      provenance: `${row.question.id} · ${reopen ? "reopened" : `owner · ${settled.status}`}`,
      dot: settled.status === "answered" ? "solid" : "hollow",
    },
    state: await getIntakeState(
      accountId,
      profileId,
      reopen ? key : undefined,
      reopen ? undefined : now.preferSection,
      now.locale,
      { since, justSkipped: action.kind === "skip" },
    ),
  };
}

/* ── filling one empty field on a saved row ── */

/** The lists whose rows the fact sheet shows one by one, and so can fill. */
const FILL_SPINES: ReadonlySet<string> = new Set([
  "offers",
  "suppliers",
  "competitors",
  "channels",
  "costs",
]);

/**
 * The fields a saved row was given, by their own keys. One left out, or
 * taken back to be asked again, is still to be filled.
 */
function recordedFieldsOf(entity: string, records: RecordsView["byKey"]): Set<string> {
  const out = new Set<string>();
  for (const [key, { status }] of records) {
    if (status === "skipped" || status === "unasked") continue;
    if (key.startsWith(`${entity}.`)) out.add(key.slice(entity.length + 1));
  }
  return out;
}

export interface RowList {
  question: ApplicableQuestion;
  schema: string;
  prefix: string;
  ids: string[];
}

/** Pure: every table answered with rows, and the rows its current answer names. */
export function rowLists(applicable: readonly ApplicableQuestion[], view: RecordsView): RowList[] {
  const lists: RowList[] = [];
  for (const q of applicable) {
    const spec = q.input as InputSpec;
    if (spec.type !== "entity_list" || !spec.entity_schema) continue;
    const marker = view.byKey.get(q.writes_to)?.value as { entity_ids?: unknown } | undefined;
    const ids = Array.isArray(marker?.entity_ids)
      ? marker.entity_ids.filter((id): id is string => typeof id === "string")
      : [];
    const prefix = q.writes_to.split(".")[0] ?? q.writes_to;
    if (ids.length > 0) lists.push({ question: q, schema: spec.entity_schema, prefix, ids });
  }
  return lists;
}

/**
 * The keys whose answer can be opened again and changed (TASKS-TEDI 73): each
 * question's own, a file aside, and every field its table asks, on the rows
 * its answer names.
 */
async function changeableKeys(
  applicable: readonly ApplicableQuestion[],
  view: RecordsView,
): Promise<Set<string>> {
  const keys = new Set(
    applicable.filter((q) => (q.input as InputSpec).type !== "file").map((q) => q.writes_to),
  );
  const lists = rowLists(applicable, view);
  const tables = lists.length === 0 ? new Map<string, string[]>() : await loadTableKeys();
  for (const l of lists) {
    const own = (l.question.input as InputSpec).row_fields;
    for (const f of tables.get(l.schema) ?? []) {
      if (own?.[f]?.asked !== false) for (const id of l.ids) keys.add(`${l.prefix}.${id}.${f}`);
    }
  }
  return keys;
}

/** What a row with no name yet is called, from its list and what it holds (TASKS-TEDI 127). */
function unnamedOf(
  list: RowList,
  id: string,
  fields: readonly EntityFieldSpec[],
  view: RecordsView,
  locale: AppLocale,
): UnnamedRow {
  const entity = `${list.prefix}.${id}`;
  const answer = view.byKey.get(list.question.writes_to);
  return unnamedRow({
    prefix: list.prefix,
    writesTo: list.question.writes_to,
    fields,
    valueOf: (key) => view.byKey.get(`${entity}.${key}`)?.value,
    n: list.ids.indexOf(id) + 1,
    of: list.ids.length,
    blank: recordedFieldsOf(entity, view.byKey).size === 0,
    // Only an answer the owner gave can be opened to take a row off it (./change).
    removable:
      rowsComeOff(list.question.writes_to) &&
      answer !== undefined &&
      ["owner_input", "conversation"].includes(displaySourceKind(answer.source)),
    tr: trFor(locale, "factsheet.noName"),
    locale,
  });
}

export interface FillableRow {
  /** "offers.<id>": the prefix the row's field keys share. */
  entity: string;
  question_id: string;
  /** The row's own name, when it has one. */
  name: string | null;
  /** What it is called until it has one, and what tells it from the others; null once named. */
  unnamed: UnnamedRow | null;
  fields: EntityField[];
  /** A competitor ScaleX hasn't looked up yet: its site's facts are still to come (D109). */
  looking_up: boolean;
}

/** The live rows of every list the sheet shows: its question, its schema and the ids the answer names. */
async function liveEntityRows(profileId: string) {
  const [applicable, view] = await Promise.all([
    applicableQuestions(profileId),
    loadRecords(profileId),
  ]);
  return { lists: rowLists(applicable, view).filter((l) => FILL_SPINES.has(l.prefix)), view };
}

/**
 * Every saved row's fields still to be given, for the fact sheet. Only rows the
 * current answer names count: a row a later answer replaced is history.
 */
export async function fillableEntityRows(
  profileId: string,
  locale: AppLocale = "en",
): Promise<FillableRow[]> {
  const words = await loadBankWords(locale);
  const currency = await reportingCurrency(profileId);
  const { lists, view } = await liveEntityRows(profileId);
  const lookUps = lists.some((l) => l.prefix === "competitors")
    ? new Map((await competitorLookUpStates(profileId)).map((c) => [c.id, c]))
    : new Map<string, CompetitorLookUpState>();
  const out: FillableRow[] = [];
  for (const list of lists) {
    const fields = fieldsAsAsked(
      await loadEntityFields(list.schema, (s) => optionsFor(profileId, s, words), currency, words),
      (list.question.input as InputSpec).row_fields,
    );
    for (const id of list.ids) {
      const entity = `${list.prefix}.${id}`;
      const name = fillRowName(fields, (key) => view.byKey.get(`${entity}.${key}`)?.value);
      const recorded = recordedForFill(list.prefix, recordedFieldsOf(entity, view.byKey), name);
      // D109: a competitor's site facts are looked up, never asked of the owner.
      const missing = namingFirst(
        list.prefix,
        missingEntityFields(
          list.schema,
          fields,
          recorded,
          view.byKey.get(`${entity}.share_of_sale`)?.value === 0,
          view.byKey.get(`${entity}.kind`)?.status === "unasked",
        ),
      ).filter((f) => list.prefix !== "competitors" || !NOT_ASKED_COMPETITOR_FIELDS.has(f.key));
      const state = list.prefix === "competitors" ? lookUps.get(id) : undefined;
      const lookingUp = state !== undefined && lookUpPending(state);
      if (missing.length === 0 && !lookingUp) continue;
      out.push({
        entity,
        question_id: list.question.id,
        name,
        unnamed: name === null ? unnamedOf(list, id, fields, view, locale) : null,
        // The wire shape the interview's rows use; the input spec stays on the server.
        fields: missing.map((f) => ({
          key: f.key,
          prompt: f.prompt,
          input_type: f.input_type,
          options: f.options,
          priority: f.priority,
          currency: f.currency,
        })),
        looking_up: lookingUp,
      });
    }
  }
  return out;
}

/**
 * Fill one never-recorded field on a saved row, as the owner stated it.
 * The value is coerced exactly as the interview coerces a row's field and
 * written through the field store (rule 3 and the decision log, rule 7).
 * A field that already holds an answer, "I don't know" included, is changed
 * by answering its question again, not here; one that was left out is filled.
 */
export async function fillEntityField(
  profileId: string,
  entity: string,
  fieldKey: string,
  wire: unknown,
  locale: AppLocale = "en",
): Promise<{ field_key: string }> {
  const { lists, view } = await liveEntityRows(profileId);
  const dot = entity.indexOf(".");
  const prefix = dot > 0 ? entity.slice(0, dot) : "";
  const id = dot > 0 ? entity.slice(dot + 1) : "";
  const list = lists.find((l) => l.prefix === prefix && l.ids.includes(id));
  if (!list) {
    throw new IntakeError(`${entity} is not a saved row`, 404, "not_entity");
  }
  const words = await loadBankWords(locale);
  const currency = await reportingCurrency(profileId);
  const fields = await loadEntityFields(
    list.schema,
    (s) => optionsFor(profileId, s, words),
    currency,
    words,
  );
  const field = fields.find((f) => f.key === fieldKey);
  if (!field) {
    throw new IntakeError(`unknown field "${fieldKey}"`, 422, "unknown_field", { field: fieldKey });
  }
  const key = `${entity}.${fieldKey}`;
  const recorded = recordedForFill(
    prefix,
    recordedFieldsOf(entity, view.byKey),
    fillRowName(fields, (k) => view.byKey.get(`${entity}.${k}`)?.value),
  );
  const zeroShare = view.byKey.get(`${entity}.share_of_sale`)?.value === 0;
  const kindOpen = view.byKey.get(`${entity}.kind`)?.status === "unasked";
  if (missingEntityFields(list.schema, [field], recorded, zeroShare, kindOpen).length === 0) {
    throw new IntakeError(`${key} already holds an answer`, 409, "not_askable");
  }
  const cell = readCell(wire);
  if (cell.wire === null || cell.wire === undefined || cell.wire === "") {
    throw new IntakeError("a value is needed", 422, "needs_answer");
  }
  const coerced = coerceParsedValue(
    field.input,
    cell.wire,
    field.options.map((o) => o.code),
    currency,
  );
  if (!coerced.ok) {
    throw new IntakeError(`${field.prompt}: ${coerced.reason}`, 422, coerced.code, {
      ...(coerced.values ?? {}),
      field: field.prompt,
    });
  }
  const at = isoDateTime(new Date().toISOString());
  // The same rules as an interview answer: "Unsure" is a gap (rule 5), and
  // the answer's own "Estimate:" / "Research:" words, or a hedge in what was
  // typed ("about 40"), lower its basis (§8.1).
  const saysUnknown = valueSaysUnknown(field.input.type, coerced.value);
  const status = saysUnknown ? "unknown" : "answered";
  const basis = basisOfAnswer(coerced.value, cell.estimate);
  await writeField(
    profileId,
    createField<unknown>({
      id: fieldId(key),
      value: saysUnknown ? null : coerced.value,
      status,
      confidence: ownerConfidence(status, basis),
      source: { kind: "owner_input" },
      observed_at: at,
      recorded_at: at,
      note: saysUnknown ? "owner chose unsure" : basisNote(basis),
    }),
  );
  await settleBeside({
    profileId,
    key,
    spec: field.input,
    offered: field.options.map((o) => o.code),
    value: saysUnknown ? null : coerced.value,
    sent: nearestSent(cell.wire),
  });
  if (prefix === "offers" && fieldKey === "kind" && status === "answered") {
    await setOfferKind(id, (coerced.value as { code: string }).code);
  }
  return { field_key: key };
}
