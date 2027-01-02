// Prepare, and confirm — feature 33, "the assistant acts".
//
// One owner message maps to ONE catalogue row (lib/assistant/intent.ts).
// This module turns that into one of three things, stored as an
// assistant_changes row beside the reply that carries it:
//
//   asked      the request is ambiguous or incomplete ("Which day?");
//              nothing is drafted, the owner's next message answers it
//   prepared   the exact change, drafted: the current value read and
//              quoted, the new one validated by the same code the screen
//              uses. NOTHING is written until the owner clicks.
//   link_only  the change needs the owner's own hands (a login, the
//              explicit settings path) — the deep link and what is set now
//
// A row whose kind starts "do." is an action, not a change: it is kept,
// pressed and undone in ./showing, which also takes the press on the rows
// here when it says what was on screen (specs/lex-shows-v1.md, 2026-12-28).
// That one press confirms, approves and publishes; the click below alone
// still only queues what a proposal row holds.
//
// confirmChange() is the click. It claims the row once (a double click
// changes nothing), refuses if what the change was drafted against has
// moved since (stale — the owner sees the new value, nothing is
// overwritten unseen), then writes through the existing path:
//
//   a fact / hours / size / a rule / a goal → the supersession store,
//     source "conversation" naming the owner's message, 0.70 (confirmed,
//     conversation-channel §2.3); writeField logs profile_change (rule 7)
//   reply time / ticket emails → the support settings service
//   the stop, and starting again → haltExecutions and resumeExecutions, the
//     same calls the stop button makes
//   a knowledge answer / a calendar item → a PROPOSAL in the queue,
//     never an action (rule 12); hard limits checked as for every source
//
// Every confirmed change also lands in the decision log as
// "assistant_change", hashing what was confirmed and what it wrote.
//
// Dispatch is a table keyed by catalogue kind — no if-chain on kinds.

import { createHash } from "node:crypto";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { db } from "../../db";
import type { DbTx } from "../../db";
import type { EnumValue } from "../core/enum-value";
import { MAX_OWN_WORDS, ownWordsIn, tidyWords } from "../core/enum-value";
import {
  accounts,
  assistantChanges,
  businessProfiles,
  decisionLog,
  fieldRecords,
  proposals,
  utterances,
} from "../../db/schema";
import { joinSentences } from "../../components/connections/patch";
import type { RowState } from "../connectors/standing";
import { EMAIL_ROW } from "../connectors/standing";
import { readStandings } from "../connectors/standing-read";
import { WANTED_NAMES, isWantedId } from "../connectors/wanted";
import { openPlatforms, openToService } from "../connectors/wanted-read";
import { confidence } from "../core/confidence";
import { createField } from "../core/field";
import type { Field } from "../core/field";
import { fieldId, utteranceId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import { isIsoCurrency, readAmount } from "../core/money";
import { isConfirmed, isOwnersAnswer } from "../core/source-ref";
import type { SizeBand } from "../core/size-features";
import { addGoal, listGoals, setGoalAttr } from "../content/goals";
import type { CalendarBasis, CalendarEdit } from "../content/calendar";
import {
  EDITABLE_STATUS,
  calendarSummary,
  isCalendarBasis,
  isCalendarEdit,
} from "../content/calendar";
import { contentQueue } from "../content/produce";
import { proposeCustomKnowledge, listKnowledge } from "../crm/knowledge";
import { ensureSupportSettings, setNotifyOwner, setReplyHours } from "../crm/support-settings";
import {
  haltExecutions,
  haltState,
  resumeExecutions,
  takeBackFromService,
} from "../execution/engine";
import type { OpenPeriod, OpeningSchedule, ScheduleLlm, Weekday } from "../hours/schedule";
import {
  HOURS_KEY,
  SCHEDULE_KEY,
  SCHEDULE_SYSTEM,
  WEEKDAYS,
  coerceSchedule,
  liveScheduleLlm,
} from "../hours/schedule";
import { TIMEZONE_KEY } from "../hours/timezone";
import { dayMonthYear } from "../i18n/format";
import type { AppLocale } from "../i18n/locales";
import { oneStopTr } from "../i18n/punctuation";
import { localeTr } from "../i18n/request-tr";
import { saysZero } from "../intake/said-words";
import { readTypedDate, todayInZone } from "../intake/typed-date";
import type { InputSpec } from "../interviewer/harness/answers";
import { isPercentSpec } from "../interviewer/harness/answers";
import { modeInForce } from "../mode/service";
import { coerceParsedValue } from "../parser/coerce";
import { isDynamicVocabulary } from "../profile/dynamic-vocab";
import type { FieldRecordRow } from "../profile/field-codec";
import { rowToField } from "../profile/field-codec";
import { settleBesideKey, wordsHome } from "../intake/nearest";
import type { NearestRead, ReadTypedLlm } from "../parser/read-typed";
import {
  answerWithWords,
  besideWhich,
  kindsFor,
  ownWordsListed,
  ownWordsOf,
  saidBeside,
  twinKey,
  withSaid,
  wordsFor,
} from "../core/own-words";
import { englishLabel } from "../bank/english-labels";
import { takesNearest, takesOwnWords } from "../intake/closed-lists";
import { nearestIn, ownAnswer, saidWith, saysAnything } from "../intake/own-answer";
import { understandReply } from "../intake/understand";
import { readChoices } from "../profile/choices";
import type { ListCalled, ListOp } from "./list-change";
import {
  listCalled,
  listsMeant,
  nearestTogether,
  thingsSaid,
  withThings,
  withoutThings,
} from "./list-change";
import type { ChoiceSaid, Chosen } from "./own-words";
import { choiceSaid, closestLine, namesOf, saidNow } from "./own-words";
import { otherThanOne } from "./one-figure";
import { buildFactSheet, repr } from "../profile/factsheet";
import { readCurrentField, runFieldValidation, writeField } from "../profile/field-store";
import { SIZE_BAND_KEY, TEAM_SIZE_KEY, resolveSizeBand } from "../profile/size-band";
import type { LimitLlm } from "../proposals/hard-limits";
import { BOUNDARIES_KEY, ensureHardLimits } from "../proposals/hard-limits";
import type { ApplicableQuestion } from "../resolver/applicability";
import { applicableQuestions } from "../resolver/applicability";
import { overlapScore, tokenize } from "../support/knowledge";
import { ruleToRemove } from "./rule-remove";
import { settingsForProfile } from "../support/settings";
import { vocabularyCodes } from "../vocab/validate";
import type { CatalogueEntry } from "./catalogue";
import { deepLink, entryFor, entryOwningField } from "./catalogue";
import type { ChangeParams, DetectedChange } from "./intent";
import { parseBand, parseDays, parseTimeRange } from "./intent";
import type { ChangeKind } from "./kinds";
import { proposeFromChat } from "./proposal";
import type { Role } from "../auth/roles";
import { refusalFor, roleAllows } from "../auth/roles";

export class ChangeError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "ChangeError";
    this.status = status;
  }
}

export type AssistantChangeRow = typeof assistantChanges.$inferSelect;

/** Conversation, confirmed by the owner — conversation-channel §2.3. */
export const CONFIRMED_CONVERSATION = 0.7;

export interface ChangeSeams {
  scheduleLlm?: ScheduleLlm;
  limitLlm?: LimitLlm;
  /** Reads what own words for a choice are nearest to (./own-words). */
  optionLlm?: ReadTypedLlm;
}

interface Ctx {
  profileId: string;
  accountId: string;
  /** The signed-in user confirming, when there is one — the stop records who. */
  userId?: string | null;
  ownerUtteranceId: string;
  ownerText: string;
  /** The asker's language; English when a caller doesn't say. */
  locale?: AppLocale;
  seams: ChangeSeams;
}

export type Prepared =
  | {
      status: "asked";
      reply: string;
      summary: string;
      link: string;
      /** What a yes or a no to it stands for, when that is what was asked (./own-words). */
      payload?: Record<string, unknown>;
    }
  | {
      status: "link_only";
      reply: string;
      summary: string;
      current: string | null;
      link: string;
    }
  | {
      status: "prepared";
      reply: string;
      summary: string;
      current: string | null;
      proposed: string;
      link: string;
      payload: Record<string, unknown>;
      basis: string | null;
    };

interface Applied {
  status: "applied" | "queued";
  result_text: string;
  result_ref: string;
  /** Fact keys written in the transaction: validation runs on them after the commit. */
  validate?: string[];
}

interface Handler {
  prepare(ctx: Ctx, change: DetectedChange, entry: CatalogueEntry): Promise<Prepared>;
  /** What the row was drafted against, read again now, and its words. */
  basisNow?(ctx: Ctx, row: AssistantChangeRow): Promise<{ basis: string | null; now: string }>;
  /** At the click: a reason the change may not go ahead now (the watch), or null. */
  refuse?(ctx: Ctx, row: AssistantChangeRow): Promise<string | null>;
  /**
   * Before the transaction opens: work that may call a model or create a
   * default row (the hard limits, the settings row), so no model call ever
   * runs inside the confirm's transaction.
   */
  before?(ctx: Ctx, row: AssistantChangeRow): Promise<void>;
  /** The write itself, inside the confirm's one transaction (review 2026-10-23, #21). */
  apply?(ctx: Ctx, row: AssistantChangeRow, tx: DbTx): Promise<Applied>;
}

/* ── shared reading and writing ── */

const DAY_NAME: Record<Weekday, string> = {
  mon: "Monday",
  tue: "Tuesday",
  wed: "Wednesday",
  thu: "Thursday",
  fri: "Friday",
  sat: "Saturday",
  sun: "Sunday",
};
const DAY_SHORT: Record<Weekday, string> = {
  mon: "Mon",
  tue: "Tue",
  wed: "Wed",
  thu: "Thu",
  fri: "Fri",
  sat: "Sat",
  sun: "Sun",
};

const quote = (s: string) => `“${s}”`;

/** The current record of a field and its storage id — the basis a change is drafted against. */
async function currentRecord(
  profileId: string,
  key: string,
): Promise<{ id: string; field: Field<unknown> } | null> {
  const [row] = await db
    .select()
    .from(fieldRecords)
    .where(
      and(
        eq(fieldRecords.profile_id, profileId),
        eq(fieldRecords.field_key, key),
        isNull(fieldRecords.superseded_at),
      ),
    );
  return row ? { id: row.id, field: rowToField<unknown>(row as unknown as FieldRecordRow) } : null;
}

/** The one fact write: superseding, conversation-sourced, naming the owner's message. */
async function writeConversationFact(
  ctx: Ctx,
  named: string,
  said: unknown,
  tx: DbTx,
  /** What own words were read as nearest to, when the draft has it (lib/intake/nearest). */
  nearest: NearestRead | null,
  /** What they wrote beside an option that can't hold it. */
  beside: string | null,
): Promise<{ id: string; key: string }> {
  const { key, value } = await wordsHome(ctx.profileId, named, said, tx);
  const at = isoDateTime(new Date().toISOString());
  const recordId = await writeField(
    ctx.profileId,
    createField<unknown>({
      id: fieldId(key),
      value,
      status: "answered",
      confidence: confidence(CONFIRMED_CONVERSATION),
      source: { kind: "conversation", utterance_id: utteranceId(ctx.ownerUtteranceId) },
      observed_at: at,
      recorded_at: at,
      note: withSaid("confirmed in chat", beside),
    }),
    { tx },
  );
  await settleBesideKey({ profileId: ctx.profileId, key, value, sent: nearest, tx });
  // The owner's message now wrote something: say so on it (§2.2).
  await tx
    .update(utterances)
    .set({
      confirmed: true,
      extracted_fields: sql`${utterances.extracted_fields} || ${JSON.stringify([key])}::jsonb`,
    })
    .where(eq(utterances.id, ctx.ownerUtteranceId));
  return { id: recordId, key };
}

function factBasis(rec: { id: string } | null): string {
  return rec ? rec.id : "none";
}

function factNow(rec: { field: Field<unknown> } | null): string {
  if (!rec) return "not in your profile";
  if (rec.field.status === "unknown") return "not known";
  if (rec.field.status === "skipped") return "skipped";
  return repr(rec.field.value) ?? "not in your profile";
}

const asked = (
  entry: CatalogueEntry,
  question: string,
  slot?: string | null,
  payload?: Record<string, unknown>,
): Prepared => ({
  status: "asked",
  reply: question,
  summary: question,
  link: deepLink(entry, slot),
  ...(payload ? { payload } : {}),
});

const linkOnly = (
  entry: CatalogueEntry,
  lead: string,
  current: string | null,
  slot?: string | null,
): Prepared => ({
  status: "link_only",
  reply: `${lead} ${entry.note}`.trim(),
  summary: lead,
  current,
  link: deepLink(entry, slot),
});

const already = (entry: CatalogueEntry, lead: string, current: string, slot?: string | null) =>
  linkOnly(entry, `${lead}, so there's nothing to change.`, current, slot);

function prepared(
  entry: CatalogueEntry,
  args: {
    nowLine: string;
    summary: string;
    current: string | null;
    proposed: string;
    payload: Record<string, unknown>;
    basis: string | null;
    slot?: string | null;
    extra?: string;
  },
): Prepared {
  const how =
    entry.kind === "knowledge_answer"
      ? "I've drafted it below. Customers don't see it before your yes."
      : entry.prepare === "proposal"
        ? "I've drafted it below. Nothing changes on your calendar before your yes."
        : `I've drafted the change below. Nothing changes until you press “${entry.confirm}”.`;
  return {
    status: "prepared",
    reply: [
      args.nowLine,
      args.extra,
      how,
      `Or open the ${entry.screen} page and change it yourself.`,
    ]
      .filter((s): s is string => typeof s === "string" && s !== "")
      .join(" "),
    summary: args.summary,
    current: args.current,
    proposed: args.proposed,
    link: deepLink(entry, args.slot),
    payload: args.payload,
    basis: args.basis,
  };
}

/* ── opening hours ── */

function periodsWords(periods: readonly OpenPeriod[] | null | undefined): string {
  if (periods === null || periods === undefined) return "not stated";
  if (periods.length === 0) return "closed";
  return periods.map((p) => `${p.open} to ${p.close}`).join(", ");
}

/** A schedule back into the words the hours answer is written in — deterministic, readable on the door. */
export function scheduleText(schedule: OpeningSchedule): string {
  const parts = WEEKDAYS.filter((d) => !schedule.unstated.includes(d)).map(
    (d) => `${DAY_SHORT[d]} ${periodsWords(schedule.days[d])}`,
  );
  return [...parts, ...schedule.unparsed].join("; ");
}

/**
 * The schedule as the hours screen reads it — but READ-ONLY: drafting a
 * change writes nothing (rule 12's spirit), so where the parse-once cache
 * is stale the owner's answer is parsed in memory and not stored. The
 * cost is one Haiku call, logged like every other.
 */
async function readSchedule(ctx: Ctx): Promise<OpeningSchedule | null> {
  const hours = await readCurrentField<string>(ctx.profileId, HOURS_KEY);
  if (!isOwnersAnswer(hours) || typeof hours.value !== "string") return null;
  const cached = await readCurrentField<OpeningSchedule>(ctx.profileId, SCHEDULE_KEY);
  if (cached && cached.status === "inferred" && cached.recorded_at >= hours.recorded_at) {
    return cached.value;
  }
  try {
    const llm = ctx.seams.scheduleLlm ?? liveScheduleLlm;
    const { text } = await llm({
      system: SCHEDULE_SYSTEM,
      user: hours.value,
      accountId: ctx.accountId,
    });
    return coerceSchedule(text);
  } catch {
    return null;
  }
}

const hoursHandler: Handler = {
  async prepare(ctx, change, entry) {
    const days = change.params.days ?? [];
    if (days.length === 0) return asked(entry, "Which day?");
    if (days.length > 1) {
      return asked(
        entry,
        `One day at a time, so nothing changes that you didn't mean. Which first: ${days
          .map((d) => DAY_NAME[d])
          .join(" or ")}?`,
      );
    }
    const day = days[0] as Weekday;
    const { open, close, closed } = change.params;
    if (!closed && (!open || !close)) {
      return asked(entry, `What hours on ${DAY_NAME[day]}? For example 10:00 to 16:00, or closed.`);
    }
    const schedule = await readSchedule(ctx);
    const known = schedule !== null && !schedule.unstated.includes(day);
    const before = known ? schedule.days[day] : null;
    const after: OpenPeriod[] = closed ? [] : [{ open: open as string, close: close as string }];
    const currentWords = periodsWords(before);
    const proposed = periodsWords(after);
    const nowLine =
      schedule === null
        ? "There are no opening hours in your profile yet."
        : `Your ${DAY_NAME[day]} hours are ${known ? currentWords : "not stated"} now.`;
    if (known && currentWords === proposed) {
      return already(entry, `${DAY_NAME[day]} is already ${currentWords}`, currentWords);
    }
    const base: OpeningSchedule = schedule ?? {
      days: Object.fromEntries(WEEKDAYS.map((d) => [d, []])) as unknown as Record<
        Weekday,
        OpenPeriod[]
      >,
      unstated: [...WEEKDAYS],
      unparsed: [],
    };
    const next: OpeningSchedule = {
      days: { ...base.days, [day]: after },
      unstated: base.unstated.filter((d) => d !== day),
      unparsed: base.unparsed,
    };
    const text = scheduleText(next);
    const rec = await currentRecord(ctx.profileId, HOURS_KEY);
    return prepared(entry, {
      nowLine,
      extra: `Your hours answer will then read ${quote(text)}.`,
      summary: closed
        ? `Mark ${DAY_NAME[day]} as closed`
        : `Set your ${DAY_NAME[day]} opening hours to ${proposed}`,
      current: schedule === null ? "no hours stated" : known ? currentWords : "not stated",
      proposed,
      payload: { key: HOURS_KEY, value: text, day },
      basis: factBasis(rec),
    });
  },
  basisNow: factBasisNow,
  apply: applyFact("Changed. Your hours answer is updated; the old one stays in its history."),
};

async function factBasisNow(ctx: Ctx, row: AssistantChangeRow) {
  const key = String(row.payload.key ?? "");
  const rec = await currentRecord(ctx.profileId, key);
  return { basis: factBasis(rec), now: factNow(rec) };
}

function applyFact(words: string) {
  return async (ctx: Ctx, row: AssistantChangeRow, tx: DbTx): Promise<Applied> => {
    const named = String(row.payload.key ?? "");
    if (named === "") throw new ChangeError("the drafted change names no fact", 500);
    const nearest = (row.payload.nearest as NearestRead | undefined) ?? null;
    const beside = typeof row.payload.said === "string" ? row.payload.said : null;
    const { value } = row.payload;
    const { id, key } = await writeConversationFact(ctx, named, value, tx, nearest, beside);
    return {
      status: "applied",
      result_text: words,
      result_ref: `field_record:${id}`,
      validate: [key],
    };
  };
}

/* ── any single-value fact (and size, which is one) ── */

const isEqualValue = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function keyLabel(key: string): string {
  const last = key.split(".").pop() ?? key;
  return last.replace(/_/g, " ");
}

function optionLabel(spec: InputSpec, code: string): string {
  return (
    spec.option_labels?.[code]?.en ??
    (spec.vocabulary_id ? englishLabel(spec.vocabulary_id, code) : undefined) ??
    code.replace(/_/g, " ")
  );
}

const CURRENCY_WORDS: readonly [RegExp, string][] = [
  [/€|\beuros?\b/i, "EUR"],
  [/\$|\bdollars?\b/i, "USD"],
  [/£|\bpounds?\b/i, "GBP"],
  [/\bforints?\b|\bft\b/i, "HUF"],
];

/** A question back to the owner instead of a value: the words can be read two ways. */
export interface AskBack {
  ask: string;
}

export function isAskBack(v: unknown): v is AskBack {
  return typeof v === "object" && v !== null && typeof (v as { ask?: unknown }).ask === "string";
}

/** The first amount in the owner's words, as they wrote it ("1 500", "12,50", "1.234,56"). */
function amountToken(text: string): string | null {
  const m = /-?\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?:[.,]\d+)?|-?\d[\d.,]*/.exec(text);
  return m ? m[0].replace(/[.,]+$/, "") : null;
}

/**
 * The owner's amount, read by the one exact reader (lib/core/money.ts): a
 * canonical decimal string ("1234.5"), or a question back when "1.500"
 * could be fifteen hundred or one and a half (review 2026-10-23, #4), or
 * when the words around it make it more, or less, than one figure.
 */
function readOwnerAmount(text: string, question: string): string | AskBack | null {
  // "Free" and "none yet" are 0 (TASKS-TEDI 44).
  if (saysZero(text)) return "0";
  const token = amountToken(text);
  const other = otherThanOne(text, token, question);
  if (other !== null) return { ask: other };
  if (token === null) return null;
  const read = readAmount(token, null);
  if (!read.ok) {
    if (read.reason !== "ambiguous") return null;
    const [lead = "", tail = ""] = token.replace(/^-/, "").split(/[.,]/);
    const thousands = `${lead}${tail}`;
    const fraction = tail.replace(/0+$/, "");
    const decimal = fraction === "" ? lead : `${lead}.${fraction}`;
    return {
      ask: `Did you mean ${thousands} or ${decimal}? Write it as ${thousands} or ${decimal} and I'll take it exactly.`,
    };
  }
  return `${read.negative ? "-" : ""}${read.whole}${read.fraction === "" ? "" : `.${read.fraction}`}`;
}

/** The currency these words name, as a code or a word; undefined when they name none. */
const currencyIn = (text: string): string | undefined =>
  isoCodeIn(text) ?? CURRENCY_WORDS.find(([re]) => re.test(text))?.[1];

/** The first ISO 4217 code the owner wrote ("incl VAT 27 EUR" is EUR, never "VAT"). */
function isoCodeIn(text: string): string | undefined {
  for (const m of text.matchAll(/\b([A-Z]{3})\b/g)) {
    if (m[1] !== undefined && isIsoCurrency(m[1])) return m[1];
  }
  return undefined;
}

/**
 * The owner's words → the parser's neutral wire value for this input type,
 * null when there is none, or an AskBack when the words read two ways.
 */
export function wireFor(
  spec: InputSpec,
  raw: string,
  codes: readonly string[],
  currentCurrency: string | null,
  /** The business's own day, for "today" and "last month" (TASKS-TEDI 43). */
  today: string = todayInZone(null),
  /** The question's own words: what may stand beside its figure ("5 people"). */
  question = "",
): unknown {
  const text = raw.trim();
  switch (spec.type) {
    case "text":
    case "long_text":
      return text.replace(/^["“']|["”']$/g, "");
    case "number": {
      const amount = readOwnerAmount(text, question);
      return typeof amount === "string" ? Number(amount) : amount;
    }
    case "money": {
      const amount = readOwnerAmount(text, question);
      if (amount === null || isAskBack(amount)) return amount;
      const code = currencyIn(text) ?? currentCurrency ?? undefined;
      return { amount_major: amount, ...(code ? { currency: code } : {}) };
    }
    case "boolean":
      if (/^(yes|yep|true|we do|it is|on)\b/i.test(text)) return true;
      if (/^(no|nope|false|we don'?t|it isn'?t|off)\b/i.test(text)) return false;
      return null;
    case "date": {
      // This catalogue is English, so a date is read the English way; the
      // summary the owner confirms says what was read.
      const read = readTypedDate(text, { today, locale: "en", precision: spec.precision });
      if (read.kind === "value") return read.date;
      return /\d{4}-\d{2}-\d{2}/.exec(text)?.[0] ?? null;
    }
    case "single_select": {
      // By its name or not at all: no option is looked for inside the words (./own-words reads those).
      const t = text.toLowerCase().replace(/^(a|an|the)\s+/, "");
      return (
        codes.find(
          (c) => c === t || optionLabel(spec, c).toLowerCase() === t || c.replace(/_/g, " ") === t,
        ) ?? null
      );
    }
    default:
      return null;
  }
}

/** The ways wireFor takes a yes or a no, said with nothing beside them. */
const YES_NO_ALONE =
  /^(?:yes|yep|true|we do|it is|on|no|nope|false|we don['’]?t|it isn['’]?t|off)$/i;

const TYPE_WORD: Partial<Record<InputSpec["type"], string>> = {
  number: "a number",
  money: "an amount",
  boolean: "a yes or a no",
  date: "a date like 2026-11-01",
  single_select: "one of the listed options",
};

/** A fact that isn't the owner's to change in chat: one measured, or worked out from others. */
function notTheirs(
  entry: CatalogueEntry,
  rec: { field: Field<unknown> } | null,
  is: string,
  now: string,
  slot: string,
): Prepared | null {
  if (rec && rec.field.source.kind === "connector") {
    return linkOnly(
      entry,
      `${is} ${now}, measured from your connection. I don't overwrite a measurement from chat: the page shows it beside what you told me.`,
      now,
      slot,
    );
  }
  // A worked-out value the owner said yes to is their answer, and is changed as one.
  if (rec && rec.field.status === "inferred" && !isConfirmed(rec.field.source)) {
    return linkOnly(
      entry,
      `${is} ${now}, which I worked out from other answers. Change those, and it follows.`,
      now,
      slot,
    );
  }
  return null;
}

async function prepareFact(
  ctx: Ctx,
  entry: CatalogueEntry,
  key: string,
  rawValue: string | undefined,
  /** A yes or a no to the option asked about, already settled. */
  chosen?: Chosen,
): Promise<Prepared> {
  const slot = key;
  const label = keyLabel(key);
  const question = (await applicableQuestions(ctx.profileId)).find((q) => q.writes_to === key);
  const rec = await currentRecord(ctx.profileId, key);
  const now = factNow(rec);
  if (!question) {
    return linkOnly(
      entry,
      `Your ${label} is ${now}. That one isn't an answer I can change from chat: the page shows where it comes from.`,
      now,
      slot,
    );
  }
  const spec = question.input as InputSpec;
  const vocab = spec.vocabulary_id ?? null;
  if (
    !["text", "long_text", "number", "money", "boolean", "date", "single_select"].includes(
      spec.type,
    ) ||
    (vocab !== null && isDynamicVocabulary(vocab))
  ) {
    return linkOnly(
      entry,
      `Your ${label} is ${now}. It's a list, not one value, so it's changed on the page where you can see every entry.${
        spec.type === "multi_select" && takesOwnWords(spec) && !isDynamicVocabulary(vocab ?? "")
          ? " Or tell me one thing to add to it, or to take off it."
          : ""
      }`,
      now,
      slot,
    );
  }
  const not = notTheirs(entry, rec, `Your ${label} is`, now, slot);
  if (not) return not;
  if (!chosen && (rawValue === undefined || rawValue.trim() === "")) {
    return asked(entry, `Your ${label} is ${now} now. What should it be?`, slot);
  }
  const codes = vocab !== null ? await vocabularyCodes(vocab) : [];
  const currentCurrency =
    rec && typeof rec.field.value === "object" && rec.field.value !== null
      ? (((rec.field.value as { currency?: unknown }).currency as string | undefined) ?? null)
      : null;
  const zone =
    spec.type === "date" ? (await currentRecord(ctx.profileId, TIMEZONE_KEY))?.field.value : null;
  const today = todayInZone(typeof zone === "string" ? zone : null);
  // A figure given in answer to a question of ours is that reply's, not the message's before it.
  const figure = spec.type === "number" || spec.type === "money";
  const reply = saidNow(rawValue ?? "", ctx.ownerText);
  const raw = figure ? reply.words : (rawValue ?? "");
  const currency = (reply.before && currencyIn(reply.before)) || currentCurrency;
  const prompt = (question.prompt as { en?: string } | null)?.en ?? "";
  let wire = chosen ? null : wireFor(spec, raw, codes, currency, today, prompt);
  if (isAskBack(wire)) return asked(entry, wire.ask, slot);
  let nearest: NearestRead | null = null;
  let near: string | null = null;
  /** "Yes, but only in summer": the rest of it, for an answer that can't hold it. */
  let beside: string | null = null;
  if (spec.type === "boolean" && typeof wire === "boolean") {
    beside = YES_NO_ALONE.test(reply.words) ? null : saidWith("boolean", reply.words, [], false);
  }
  if (spec.type === "single_select" && wire === null) {
    const said =
      chosen?.said ??
      (await choiceSaid({
        ...{ accountId: ctx.accountId, profileId: ctx.profileId, question, value: raw },
        ...{ message: ctx.ownerText, locale: ctx.locale ?? "en" },
        ...(ctx.seams.optionLlm ? { llm: ctx.seams.optionLlm } : {}),
      }));
    if (said.kind === "ask") {
      const open = said.open ? { choosing: said.open } : undefined;
      return asked(entry, `Your ${label} ${said.why}`, slot, open);
    }
    if (said.kind === "words") ({ nearest, near } = said);
    else beside = said.said ?? null;
    wire = said.kind === "option" ? said.code : ownAnswer(said.words);
  }
  // A share asked as a percent, answered as a fraction: "0.35" is 35 %, or a
  // typo for 0.35 % — ask, never store 0.35 points (review 2026-10-23, #13).
  if (
    typeof wire === "number" &&
    isPercentSpec(spec) &&
    wire !== 0 &&
    Math.abs(wire) <= 1 &&
    !/%/.test(raw)
  ) {
    const pct = Math.round(wire * 100 * 1000) / 1000;
    return asked(
      entry,
      `Did you mean ${pct} %? I keep your ${label} as the number of percent: ${pct} for ${pct} %. Say ${pct} %, or ${wire} % if it really is that small.`,
      slot,
    );
  }
  const [account] = await db
    .select({ currency: accounts.reporting_currency })
    .from(accounts)
    .innerJoin(businessProfiles, eq(businessProfiles.account_id, accounts.id))
    .where(eq(businessProfiles.id, ctx.profileId));
  const coerced =
    wire === null
      ? ({ ok: false, reason: "" } as const)
      : coerceParsedValue(spec, wire, codes, account?.currency ?? "EUR");
  if (!coerced.ok) {
    const want =
      spec.type === "single_select"
        ? `one of: ${codes.map((c) => optionLabel(spec, c)).join(", ")}`
        : spec.type === "number" && (spec.min !== undefined || spec.max !== undefined)
          ? `a number${spec.min !== undefined ? ` from ${spec.min}` : ""}${spec.max !== undefined ? ` ${spec.min !== undefined ? "to" : "up to"} ${spec.max}` : ""}`
          : (TYPE_WORD[spec.type] ?? "a value");
    return asked(entry, `I need ${want} for your ${label}. What should it be?`, slot);
  }
  const value = coerced.value;
  const proposed =
    spec.type === "single_select"
      ? (ownWordsIn(value) ?? optionLabel(spec, (value as { code: string }).code))
      : (repr(value) ?? String(value));
  const current =
    rec && spec.type === "single_select" && typeof rec.field.value === "object" && rec.field.value
      ? ((await wordsOn(ctx.profileId, key, rec.field)) ??
        optionLabel(spec, String((rec.field.value as { code?: unknown }).code ?? now)))
      : now;
  if (
    rec &&
    isOwnersAnswer(rec.field) &&
    isEqualValue(rec.field.value, value) &&
    [null, saidBeside(rec.field.note).said].includes(beside)
  ) {
    return already(entry, `Your ${label} is already ${current}`, current, slot);
  }
  return prepared(entry, {
    nowLine: `Your ${label} is ${current} now.`,
    summary: `Set your ${label} to ${proposed}`,
    ...(near ? { extra: closestLine(near) } : {}),
    ...(beside ? { extra: `What you wrote stays with it: ${quote(beside)}.` } : {}),
    current,
    proposed,
    payload: {
      ...{ key, value, question_id: question.id },
      ...(beside ? { said: beside } : {}),
      ...(nearest ? { nearest } : {}),
      ...(near ? { near } : {}),
    },
    basis: factBasis(rec),
    slot,
  });
}

/**
 * One thing added to, or taken off, an answer that holds several (./list-change):
 * the rest of it stays. The same guards as any fact, and the same words for it.
 */
async function prepareList(
  ctx: Ctx,
  entry: CatalogueEntry,
  list: Pick<ListCalled, "key" | "name">,
  question: ApplicableQuestion,
  op: ListOp,
  rawValue: string,
  /** A yes or a no to the option asked about, already settled: that is what goes on it. */
  chosen?: Chosen,
): Promise<Prepared> {
  const { key, name } = list;
  const spec = question.input as InputSpec;
  const locale = ctx.locale ?? "en";
  const [facts, { options, label, named }] = await Promise.all([
    readChoices(ctx.profileId, [key]),
    namesOf(ctx.profileId, question, locale),
  ]);
  const rec = await currentRecord(ctx.profileId, key);
  const value = answerWithWords(key, facts);
  const words = (v: unknown): string =>
    (Array.isArray(v) ? (v as EnumValue[]) : [])
      .map((x) => (ownWordsIn(x) === null ? label(x.code) : quote(ownWordsIn(x)!)))
      .join(", ");
  const held = words(value);
  const now = held === "" ? factNow(rec) : held;
  const lead = `${name.charAt(0).toUpperCase()}${name.slice(1)}`;
  const not = notTheirs(entry, rec, `${lead} is`, now, key);
  if (not) return not;

  const raw = tidyWords(saidNow(rawValue, ctx.ownerText).words.replace(/^["“„«']+|["”»']+$/g, ""));
  if (!chosen && !saysAnything(raw)) {
    return asked(
      entry,
      `${lead} now: ${now}. What should I ${op === "add" ? "add to it" : "take off it"}?`,
      key,
    );
  }

  const before = kindsFor(key, facts).filter((k) => k.basis !== "stated");
  const was: NearestRead | null =
    before.length === 0
      ? null
      : {
          codes: before.map((k) => k.code),
          near: before.every((k) => k.near !== "loosely") ? "same_kind" : "loosely",
        };
  let next: EnumValue[] | null;
  let nearest = was;
  let near: string | null = null;
  let left_out = false;
  let thing: string;
  if (op === "remove") {
    next = withoutThings(value, raw, named);
    thing = quote(raw);
    if (next === null) {
      return linkOnly(entry, `I can't find ${thing} there. ${lead} now: ${now}.`, now, key);
    }
    if (next.length === 0) {
      return linkOnly(
        entry,
        `${thing} is the only thing there, and it can't be left empty. Put what it should be in its place on the page.`,
        now,
        key,
      );
    }
    // What was near may have been near to the words that went: the ones left are read again.
    const left = ownWordsOf(next);
    if (left !== null && left !== ownWordsOf(value) && takesNearest(spec)) {
      const again = await understandReply({
        ...{ accountId: ctx.accountId, profileId: ctx.profileId, questionId: question.id },
        ...{ field: null, text: left, today: null, locale },
        ...(ctx.seams.optionLlm ? { llm: ctx.seams.optionLlm } : {}),
      });
      nearest = nearestIn(again);
    }
  } else {
    let said: { codes: string[]; words: string | null };
    if (chosen) {
      if (chosen.said.kind === "ask") return askWhich(entry, lead, chosen.said, key, label);
      const also = chosen.said.also ?? [];
      said =
        chosen.said.kind === "option"
          ? { codes: [chosen.said.code, ...also], words: null }
          : { codes: also, words: chosen.said.words };
      if (chosen.said.kind === "words") {
        nearest = nearestTogether(was, chosen.said.nearest);
        near = chosen.said.near;
      }
    } else {
      said = thingsSaid(raw, named);
      if (said.words !== null) {
        const there = (Array.isArray(value) ? (value as EnumValue[]) : []).map((v) => v.code);
        const also = said.codes.filter((c) => !there.includes(c));
        const read = await choiceSaid({
          ...{ accountId: ctx.accountId, profileId: ctx.profileId, question, locale },
          ...{ value: said.words, message: said.words },
          ...{ there, also },
          ...(ctx.seams.optionLlm ? { llm: ctx.seams.optionLlm } : {}),
        });
        if (read.kind === "ask") {
          // What they named goes on now; only the rest has to be said again.
          if (read.open || also.length === 0) return askWhich(entry, lead, read, key, label);
          left_out = true;
          said = { codes: said.codes, words: null };
        } else if (read.kind === "words") {
          nearest = nearestTogether(was, read.nearest);
          near = read.near;
        } else said = { codes: [...said.codes, read.code], words: null };
      }
    }
    thing = [...said.codes.map(label), ...(said.words === null ? [] : [quote(said.words)])].join(
      ", ",
    );
    next = withThings(value, said.codes, said.words);
    if (next === null) return already(entry, `${thing} is there already`, now, key);
    if (said.words !== null && (ownWordsOf(next) ?? "").length > MAX_OWN_WORDS) {
      return asked(
        entry,
        `${lead} can hold at most ${MAX_OWN_WORDS} characters of your own words. How would you say it shorter?`,
        key,
      );
    }
  }
  const coerced = coerceParsedValue(
    spec,
    next.map((v) => (ownWordsIn(v) === null ? v.code : v)),
    options.map((o) => o.code),
    "EUR",
    ownWordsListed(value),
  );
  if (!coerced.ok) return asked(entry, `${lead} now: ${now}. What should be on it?`, key);
  return prepared(entry, {
    nowLine: `${lead} now: ${now}.`,
    summary: op === "add" ? `Add ${thing} to ${name}` : `Take ${thing} off ${name}`,
    ...(near ? { extra: closestLine(near) } : {}),
    ...(left_out
      ? { extra: `The rest isn't on it yet: say it again, in at most ${MAX_OWN_WORDS} characters.` }
      : {}),
    current: now,
    proposed: words(coerced.value),
    payload: {
      ...{ key, value: coerced.value, question_id: question.id },
      ...(nearest ? { nearest } : {}),
      ...(near ? { near } : {}),
    },
    basis: factBasis(rec),
    slot: key,
  });
}

/** What ./own-words asks back about a list, with what a yes or a no to it stands for. */
const askWhich = (
  entry: CatalogueEntry,
  lead: string,
  said: Extract<ChoiceSaid, { kind: "ask" }>,
  key: string,
  label: (code: string) => string,
): Prepared => {
  const also = said.open?.also ?? [];
  const either = also.length === 0 ? "" : ` Either way I add ${also.map(label).join(", ")}.`;
  return asked(
    ...([entry, `${lead} ${said.why}${either}`, key] as const),
    said.open ? { choosing: said.open } : undefined,
  );
};

/** The questions with several answers that apply to this business and chat can change. */
async function listsOf(profileId: string): Promise<(ListCalled & { q: ApplicableQuestion })[]> {
  return (await applicableQuestions(profileId)).flatMap((q) => {
    const spec = q.input as InputSpec;
    return spec.type === "multi_select" && !isDynamicVocabulary(spec.vocabulary_id ?? "")
      ? [{ ...listCalled(q.writes_to, (q.prompt as { en?: string } | null)?.en ?? ""), q }]
      : [];
  });
}

/** The owner's own words for a choice, the ones an old "Other" kept apart included. */
async function wordsOn(
  profileId: string,
  key: string,
  field: Field<unknown>,
): Promise<string | null> {
  const twin = (await currentRecord(profileId, twinKey(key)))?.field;
  return wordsFor(key, (k) => (k === key ? field : twin));
}

/** Score the profile's facts against the owner's name for one; the best unique match wins. */
async function matchFact(
  profileId: string,
  subject: string,
): Promise<{ key: string } | { ambiguous: string[] } | null> {
  const sheet = await buildFactSheet(profileId);
  const asked = new Set(tokenize(subject));
  if (asked.size === 0) return null;
  const scored = sheet.sections
    .flatMap((s) => s.facts)
    .map((f) => {
      const words = new Set(tokenize(f.key.replace(/[._]/g, " ")));
      let score = 0;
      for (const w of asked) if (words.has(w) || words.has(w.replace(/s$/, ""))) score += 1;
      return { key: f.key, score };
    })
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score);
  if (scored.length === 0) return null;
  // What is kept beside an answer is changed by changing the answer: it is never the one offered.
  const best = scored.filter((s) => s.score === scored[0]!.score);
  const tied = [...new Set(best.map((s) => besideWhich(s.key) ?? s.key))];
  return tied.length === 1 ? { key: tied[0]! } : { ambiguous: tied.slice(0, 3) };
}

const factHandler: Handler = {
  async prepare(ctx, change, entry) {
    if (change.chosen) {
      const { key } = change.chosen;
      const own = entryOwningField(key);
      const list = (await listsOf(ctx.profileId)).find((l) => l.key === key);
      if (list) return prepareList(ctx, entry, list, list.q, "add", "", change.chosen);
      return own
        ? HANDLERS[own.kind].prepare(ctx, { ...change, kind: own.kind }, own)
        : prepareFact(ctx, entry, key, undefined, change.chosen);
    }
    const subject = change.params.subject;
    if (!subject) {
      return asked(
        entry,
        "Which fact do you mean? Name it as the fact sheet does, for example “average order value”.",
      );
    }
    const { list: op } = change.params;
    if (op) {
      const { lists } = listsMeant(subject, await listsOf(ctx.profileId));
      const [meant] = lists;
      if (meant && lists.length === 1) {
        return prepareList(ctx, entry, meant, meant.q, op, change.params.value ?? "");
      }
      if (lists.length > 1) {
        const names = lists.slice(0, 3).map((l) => quote(l.name));
        return asked(entry, `Which one: ${names.join(" or ")}?`);
      }
    }
    const match = await matchFact(ctx.profileId, subject);
    if (match === null) {
      return linkOnly(
        entry,
        `I couldn't find ${quote(subject)} among the facts I hold. The fact sheet lists every one.`,
        null,
      );
    }
    if ("ambiguous" in match) {
      return asked(
        entry,
        `Which one: ${match.ambiguous.map((k) => quote(keyLabel(k))).join(" or ")}?`,
      );
    }
    // A fact another row owns is changed by that row's rules (the hours by the day).
    const owner = entryOwningField(match.key);
    if (owner) {
      const value = change.params.value ?? "";
      const params: ChangeParams = {
        days: parseDays(value),
        ...(parseTimeRange(value) ?? {}),
        value,
      };
      return HANDLERS[owner.kind].prepare(ctx, { ...change, kind: owner.kind, params }, owner);
    }
    // One thing to add is no whole new value: where it can't be added, they say what it should be.
    return prepareFact(ctx, entry, match.key, op ? undefined : change.params.value);
  },
  basisNow: factBasisNow,
  apply: applyFact("Changed. The old value stays in its history, with your message as the source."),
};

const BAND_WORDS: Record<SizeBand, string> = {
  solo: "just you",
  small: "a small team",
  medium: "a medium-sized business",
  large: "a larger business",
};

const sizeHandler: Handler = {
  async prepare(ctx, change, entry) {
    // The size as they said it, else the one the model read; a yes to an option asked about is that one.
    const { chosen } = change;
    const value = saidNow(change.params.value ?? "", ctx.ownerText).words;
    const band = chosen
      ? chosen.said.kind === "option"
        ? parseBand(chosen.said.code)
        : undefined
      : value === ""
        ? change.params.band
        : parseBand(value);
    const [stated, team] = await Promise.all([
      currentRecord(ctx.profileId, SIZE_BAND_KEY),
      currentRecord(ctx.profileId, TEAM_SIZE_KEY),
    ]);
    const resolved = resolveSizeBand(stated?.field ?? null, team?.field ?? null);
    const own = ownWordsIn(stated?.field.value);
    const nowWords =
      own !== null
        ? quote(own)
        : resolved
          ? `${BAND_WORDS[resolved.band]}${resolved.via === "inferred" ? " (worked out from your headcount)" : ""}`
          : "not stated";
    if (!band && (chosen || value !== "")) {
      const inWords = await prepareFact(ctx, entry, SIZE_BAND_KEY, value, chosen);
      return inWords.status === "prepared" ? { ...inWords, current: nowWords } : inWords;
    }
    if (!band) {
      return asked(
        entry,
        `Your size is ${nowWords} now. Which describes it: just you, a small team, medium-sized or larger?`,
      );
    }
    if (resolved?.via === "stated" && resolved.band === band) {
      return already(entry, `Your size is already ${BAND_WORDS[band]}`, BAND_WORDS[band]);
    }
    const prep = await prepareFact(ctx, entry, SIZE_BAND_KEY, band);
    if (prep.status !== "prepared") return prep;
    return {
      ...prep,
      summary: `Set the size of your business to ${BAND_WORDS[band]}`,
      current: nowWords,
      proposed: BAND_WORDS[band],
      reply: prep.reply.replace(/^Your [^.]+ now\./, `Your size is ${nowWords} now.`),
    };
  },
  basisNow: factBasisNow,
  apply: applyFact("Changed. The menu shows what fits that size from your next page."),
};

/* ── standing rules ── */

const ruleHandler: Handler = {
  async prepare(ctx, change, entry) {
    const rule = (change.params.value ?? "").trim();
    if (rule === "") return asked(entry, "What should the rule say, in your words?");
    const rec = await currentRecord(ctx.profileId, BOUNDARIES_KEY);
    const existing =
      rec && isOwnersAnswer(rec.field) && typeof rec.field.value === "string"
        ? rec.field.value
        : "";
    if (existing.toLowerCase().includes(rule.toLowerCase())) {
      return already(entry, `That's already one of your rules`, existing);
    }
    return prepared(entry, {
      nowLine:
        existing === ""
          ? "You have no standing rules yet."
          : `Your standing rules now read ${quote(existing.replace(/\n/g, " · "))}.`,
      extra: "Every future proposal is held against it until you remove it.",
      summary: `Add the standing rule ${quote(rule)}`,
      current: existing === "" ? "no standing rules" : existing.replace(/\n/g, " · "),
      proposed: rule,
      payload: { key: BOUNDARIES_KEY, value: existing === "" ? rule : `${existing}\n${rule}` },
      basis: factBasis(rec),
    });
  },
  basisNow: factBasisNow,
  apply: applyFact(
    "Added. I'll hold every future proposal against it; anything it blocks shows in the queue's held-back section.",
  ),
};

// TASKS-LEX LX-O5 (the owner, 2026-11-29): a rule can be removed in chat.
// The message names ONE rule; a tie or no match is a question back. The
// removal supersedes the boundaries fact, so the old rules stay in its
// history, and every future proposal is held against what remains.
const ruleRemoveHandler: Handler = {
  async prepare(ctx, _change, entry) {
    const rec = await currentRecord(ctx.profileId, BOUNDARIES_KEY);
    const existing =
      rec && isOwnersAnswer(rec.field) && typeof rec.field.value === "string"
        ? rec.field.value
        : "";
    const pick = ruleToRemove(existing === "none" ? "" : existing, ctx.ownerText);
    if (pick.kind === "none") return already(entry, "You have no standing rules", "none");
    if (pick.kind === "which") {
      return asked(
        entry,
        `Which rule should go? Your rules read ${quote(pick.rules.join(" · "))}.`,
      );
    }
    return prepared(entry, {
      nowLine: `Your standing rules now read ${quote(existing.replace(/\n/g, " · "))}.`,
      extra:
        "Removed, it stops holding back proposals from now on; it stays in the rule's history.",
      summary: `Remove the standing rule ${quote(pick.rule)}`,
      current: existing.replace(/\n/g, " · "),
      proposed: pick.remaining === "" ? "no standing rules" : pick.remaining.replace(/\n/g, " · "),
      payload: { key: BOUNDARIES_KEY, value: pick.remaining === "" ? "none" : pick.remaining },
      basis: factBasis(rec),
    });
  },
  basisNow: factBasisNow,
  apply: applyFact(
    "Removed. Proposals are no longer held against that rule; the old wording stays in the history.",
  ),
};

/* ── goals ── */

const goalHandler: Handler = {
  async prepare(ctx, change, entry) {
    const goals = (await listGoals(ctx.profileId)).filter((g) => g.statement !== null);
    const value = change.params.value?.trim();
    const wantsNew = /\b(add|another)\b[^.?!]{0,20}\b(goal|target)\b|\bnew (goal|target)\b/i.test(
      ctx.ownerText,
    );
    if (goals.length === 0 || wantsNew) {
      if (!value) return asked(entry, "What's the goal, in your words?");
      return prepared(entry, {
        nowLine:
          goals.length === 0
            ? "You have no goals yet."
            : `You have ${goals.length} goal${goals.length === 1 ? "" : "s"} now.`,
        summary: `Add the goal ${quote(value)}`,
        current: goals.length === 0 ? "no goals" : null,
        proposed: value,
        payload: { op: "add", statement: value },
        basis: `goals:${goals.length}`,
      });
    }
    let goal = goals.length === 1 ? goals[0] : undefined;
    if (change.params.subject) {
      const scored = goals
        .map((g) => ({
          g,
          score: overlapScore(change.params.subject as string, {
            question: g.statement ?? "",
            answer: g.target_value ?? "",
          }),
        }))
        .filter((s) => s.score > 0)
        .sort((a, b) => b.score - a.score);
      if (scored[0] && (scored.length === 1 || (scored[1] && scored[1].score < scored[0].score))) {
        goal = scored[0].g;
      }
    }
    if (!goal) {
      return asked(
        entry,
        `Which goal: ${goals
          .slice(0, 3)
          .map((g) => quote(g.statement ?? ""))
          .join(" or ")}?`,
      );
    }
    const attr = /\btarget\b/i.test(ctx.ownerText) ? "target_value" : "statement";
    const now = (attr === "target_value" ? goal.target_value : goal.statement) ?? "not set";
    if (!value) {
      return asked(
        entry,
        `That goal's ${attr === "target_value" ? "target" : "wording"} is ${quote(now)} now. What should it be?`,
        goal.goal_id,
      );
    }
    if (now === value)
      return already(entry, `That goal already says ${quote(now)}`, now, goal.goal_id);
    const rec = await currentRecord(ctx.profileId, `goals.${goal.goal_id}.${attr}`);
    return prepared(entry, {
      nowLine: `That goal's ${attr === "target_value" ? "target" : "wording"} is ${quote(now)} now.`,
      summary:
        attr === "target_value"
          ? `Set the target of ${quote(goal.statement ?? "")} to ${value}`
          : `Reword the goal to ${quote(value)}`,
      current: now,
      proposed: value,
      payload: {
        op: "update",
        goal_id: goal.goal_id,
        attr,
        value,
        key: `goals.${goal.goal_id}.${attr}`,
      },
      basis: factBasis(rec),
      slot: goal.goal_id,
    });
  },
  async basisNow(ctx, row) {
    if (row.payload.op === "add") {
      const goals = (await listGoals(ctx.profileId)).filter((g) => g.statement !== null);
      return { basis: `goals:${goals.length}`, now: `${goals.length} goals` };
    }
    return factBasisNow(ctx, row);
  },
  async apply(ctx, row, tx) {
    const by = {
      source: { kind: "conversation" as const, utterance_id: utteranceId(ctx.ownerUtteranceId) },
      confidence: CONFIRMED_CONVERSATION,
    };
    if (row.payload.op === "add") {
      const goal = await addGoal(
        ctx.profileId,
        { statement: String(row.payload.statement) },
        by,
        tx,
      );
      await markUtterance(ctx, `goals.${goal.goal_id}.statement`, tx);
      return {
        status: "applied",
        result_text: "Added. It's on your Goals page; content and proposals will name it.",
        result_ref: `goal:${goal.goal_id}`,
        validate: [`goals.${goal.goal_id}.statement`],
      };
    }
    const attr = row.payload.attr === "target_value" ? "target_value" : "statement";
    const recordId = await setGoalAttr(
      ctx.profileId,
      String(row.payload.goal_id),
      attr,
      String(row.payload.value),
      by,
      tx,
    );
    const key = `goals.${String(row.payload.goal_id)}.${attr}`;
    await markUtterance(ctx, key, tx);
    return {
      status: "applied",
      result_text: "Changed. The goal's earlier wording stays in its history.",
      result_ref: `field_record:${recordId}`,
      validate: [key],
    };
  },
};

async function markUtterance(ctx: Ctx, key: string, tx: DbTx): Promise<void> {
  await tx
    .update(utterances)
    .set({
      confirmed: true,
      extracted_fields: sql`${utterances.extracted_fields} || ${JSON.stringify([key])}::jsonb`,
    })
    .where(eq(utterances.id, ctx.ownerUtteranceId));
}

/* ── support settings ── */

const hoursWords = (h: number | null) =>
  h === null
    ? "no reply time set"
    : h % 24 === 0 && h >= 24
      ? `${h / 24} day${h === 24 ? "" : "s"} (${h} hours)`
      : `${h} hour${h === 1 ? "" : "s"}`;

const replyTimeHandler: Handler = {
  async prepare(ctx, change, entry) {
    const settings = await settingsForProfile(ctx.profileId);
    const current = settings?.reply_hours ?? null;
    if (change.params.hours === undefined) {
      return asked(
        entry,
        `Your reply time is ${hoursWords(current)} now. How many hours should a customer wait at most?`,
      );
    }
    const hours = change.params.hours;
    if (hours !== null && (!Number.isInteger(hours) || hours < 1 || hours > 720)) {
      return asked(entry, "A reply time is a whole number of hours, from 1 to 720. How many?");
    }
    if (hours === current)
      return already(entry, `It's already ${hoursWords(current)}`, hoursWords(current));
    return prepared(entry, {
      nowLine: `Your reply time is ${hoursWords(current)} now.`,
      summary:
        hours === null ? "Remove your reply time" : `Set your reply time to ${hoursWords(hours)}`,
      current: hoursWords(current),
      proposed: hoursWords(hours),
      payload: { hours },
      basis: String(current ?? "none"),
    });
  },
  async basisNow(ctx) {
    const current = (await settingsForProfile(ctx.profileId))?.reply_hours ?? null;
    return { basis: String(current ?? "none"), now: hoursWords(current) };
  },
  before: async (ctx) => {
    await ensureSupportSettings(ctx.profileId);
  },
  async apply(ctx, row, tx) {
    const hours = row.payload.hours === null ? null : Number(row.payload.hours);
    const settings = await setReplyHours(ctx.profileId, hours, tx);
    return {
      status: "applied",
      result_text:
        hours === null
          ? "Removed. Support no longer marks tickets overdue."
          : `Changed. Support marks a ticket overdue after ${hoursWords(hours)}.`,
      result_ref: `support_settings:${settings.profile_id}`,
    };
  },
};

const notifyHandler: Handler = {
  async prepare(ctx, change, entry) {
    const settings = await settingsForProfile(ctx.profileId);
    const current = settings?.notify_owner ?? true;
    const words = (on: boolean) => (on ? "on: you're emailed" : "off: no email");
    if (change.params.on === undefined) {
      return asked(entry, `Ticket emails are ${words(current)} now. On or off?`);
    }
    const on = change.params.on;
    if (on === current) return already(entry, `They're already ${words(on)}`, words(on));
    return prepared(entry, {
      nowLine: `Ticket emails are ${words(current)} now.`,
      summary: on
        ? "Email me when a new support ticket arrives"
        : "Stop emailing me about new tickets",
      current: words(current),
      proposed: words(on),
      payload: { on },
      basis: String(current),
    });
  },
  async basisNow(ctx) {
    const current = (await settingsForProfile(ctx.profileId))?.notify_owner ?? true;
    return { basis: String(current), now: current ? "on" : "off" };
  },
  before: async (ctx) => {
    await ensureSupportSettings(ctx.profileId);
  },
  async apply(ctx, row, tx) {
    const on = row.payload.on === true;
    const settings = await setNotifyOwner(ctx.profileId, on, tx);
    return {
      status: "applied",
      result_text: on
        ? "Changed. A new email ticket also lands in your inbox."
        : "Changed. New tickets wait on the Support page; no email.",
      result_ref: `support_settings:${settings.profile_id}`,
    };
  },
};

/* ── the stop ── */

const stopHandler: Handler = {
  async prepare(ctx, _change, entry) {
    const state = await haltState(ctx.accountId);
    if (state.halted) {
      return already(
        entry,
        `Everything is already stopped, since ${(state.halted_at ?? "").slice(0, 10)}`,
        "stopped",
      );
    }
    return prepared(entry, {
      nowLine: "Everything is running now.",
      summary: "Stop everything I do for you: anything queued or scheduled is held",
      current: "running",
      proposed: "stopped",
      payload: {},
      basis: "running",
    });
  },
  async basisNow(ctx) {
    const state = await haltState(ctx.accountId);
    return {
      basis: state.halted ? "stopped" : "running",
      now: state.halted ? "stopped" : "running",
    };
  },
  async apply(ctx, row, tx) {
    void row;
    await haltExecutions({
      accountId: ctx.accountId,
      userId: ctx.userId ?? null,
      reason: "stopped from chat",
      tx,
    });
    return {
      status: "applied",
      result_text:
        "Stopped. Nothing I do runs until an owner starts it again: one press at the top of any screen, or by telling me.",
      result_ref: `execution_halts:${ctx.accountId}`,
    };
  },
};

const resumeHandler: Handler = {
  async prepare(ctx, _change, entry) {
    const state = await haltState(ctx.accountId);
    if (!state.halted) return already(entry, "Everything is running already", "running");
    return prepared(entry, {
      nowLine: `Everything is stopped, since ${(state.halted_at ?? "").slice(0, 10)}.`,
      summary:
        "Start things up again: approved work that is due goes out at the next scheduled run",
      current: "stopped",
      proposed: "running",
      payload: {},
      // This stop, not a later one.
      basis: state.halted_at,
    });
  },
  async basisNow(ctx) {
    const state = await haltState(ctx.accountId);
    return {
      basis: state.halted ? state.halted_at : "running",
      now: state.halted ? "stopped" : "running",
    };
  },
  async apply(ctx, row, tx) {
    void row;
    await resumeExecutions(ctx.accountId, ctx.userId ?? null, tx);
    return {
      status: "applied",
      result_text:
        "Everything runs again. Approved work that is due goes out at the next scheduled run.",
      result_ref: `execution_halts:${ctx.accountId}`,
    };
  },
};

/* ── connections ── */

/**
 * Answered from the one list of platforms (lib/connectors/standing), in the
 * page's own names and words. Only what is working is said to be connected.
 */
const connectionHandler: Handler = {
  async prepare(ctx, change, entry) {
    const locale = ctx.locale ?? "en";
    const [rows, words, cn] = await Promise.all([
      readStandings(ctx.accountId),
      localeTr(locale, "chat"),
      localeTr(locale, "connections"),
    ]);
    const tr = oneStopTr(words);
    const nameOf = (r: { id: string; label: string }) =>
      r.id === EMAIL_ROW ? cn("write.label.email_campaign") : r.label;
    const answer = (
      lead: string,
      how: string,
      current: string | null,
      slot?: string,
    ): Prepared => ({
      status: "link_only",
      reply: joinSentences([lead, tr(`connection.${how}`)], locale),
      summary: lead,
      current,
      link: deepLink(entry, slot),
    });

    const which = change.params.provider ?? null;
    const row = rows.find((r) => r.id === which);
    if (row !== undefined) {
      const name = nameOf(row);
      switch (row.state) {
        case "connected": {
          const read = row.last_read;
          const lead =
            read === null
              ? tr("connection.connected", { name })
              : tr("connection.connectedRead", {
                  name,
                  date: dayMonthYear(read.slice(0, 10), locale),
                });
          return answer(lead, "howChange", cn("status.connected"), row.id);
        }
        case "needs_fixing":
          return answer(
            tr("connection.needsFixing", { name }),
            "howFix",
            cn("status.needsFixing"),
            row.id,
          );
        case "not_reading":
          return answer(
            tr("connection.notRead", { name }),
            "howConnect",
            cn("status.notReading"),
            row.id,
          );
        case "not_connected":
          if (
            row.id === EMAIL_ROW ||
            (isWantedId(row.id) && openPlatforms(await openToService(ctx.accountId)).has(row.id))
          ) {
            return answer(
              tr("connection.notConnected", { name }),
              "howConnect",
              cn("status.notConnected"),
              row.id,
            );
          }
      }
    }
    // Named, and nothing ScaleX can connect today.
    if (isWantedId(which)) {
      return answer(
        tr("connection.unavailable", { name: WANTED_NAMES[which] }),
        "howAll",
        cn("status.unavailable"),
      );
    }
    const named = (state: RowState) =>
      rows
        .filter((r) => r.state === state)
        .map(nameOf)
        .join(locale === "zh-Hans" ? "、" : ", ");
    const [on, fix, unread] = [named("connected"), named("needs_fixing"), named("not_reading")];
    const said = [
      on === "" ? "" : tr("connection.all", { names: on }),
      fix === "" ? "" : tr("connection.allFixing", { names: fix }),
      unread === "" ? "" : tr("connection.allNotRead", { names: unread }),
    ].filter((s) => s !== "");
    return answer(
      said.length === 0 ? tr("connection.none") : joinSentences(said, locale),
      "howAll",
      on === "" ? null : on,
    );
  },
};

/* ── the two that become proposals ── */

async function watchingLink(ctx: Ctx, entry: CatalogueEntry): Promise<Prepared | null> {
  const decision = await modeInForce(ctx.profileId);
  if (decision?.mode !== "watching") return null;
  return linkOnly(
    entry,
    `I can't queue anything while I'm watching: the watch runs to ${decision.review_at.slice(0, 10)} and blocks every request, however it's phrased. The page shows what's there now.`,
    null,
  );
}

/**
 * The watch, re-checked at the click (review 2026-10-23, #21): a card
 * drafted before the watch began must not queue anything once it runs.
 */
async function watchRefusal(ctx: Ctx): Promise<string | null> {
  const decision = await modeInForce(ctx.profileId);
  if (decision?.mode !== "watching") return null;
  return `Not queued: I'm watching until ${decision.review_at.slice(0, 10)}, and nothing can be queued while the watch runs.`;
}

/** The hard limits, read (and parsed once, by a model if need be) before the transaction. */
async function warmLimits(ctx: Ctx): Promise<void> {
  await ensureHardLimits(ctx.profileId, ctx.seams.limitLlm);
}

const knowledgeHandler: Handler = {
  async prepare(ctx, change, entry) {
    const watching = await watchingLink(ctx, entry);
    if (watching) return watching;
    const answer = change.params.value?.trim();
    const subject = change.params.subject?.trim();
    const entries = (await listKnowledge(ctx.profileId)).filter((e) => e.status === "public");
    const match = subject
      ? entries
          .map((e) => ({ e, score: overlapScore(subject, { question: e.question, answer: "" }) }))
          .filter((s) => s.score > 0)
          .sort((a, b) => b.score - a.score)[0]?.e
      : undefined;
    if (!subject && !answer) {
      return asked(entry, "Which customer question, and what should the assistant answer?");
    }
    if (!subject) return asked(entry, "Which customer question is that the answer to?");
    if (!answer) {
      return asked(
        entry,
        match
          ? `The assistant answers ${quote(match.question)} with ${quote(match.answer)} now. What should it say instead?`
          : `What should the assistant answer to ${quote(subject)}?`,
      );
    }
    const question = match?.question ?? subject;
    return prepared(entry, {
      nowLine: match
        ? `The assistant answers ${quote(match.question)} with ${quote(match.answer)} now.`
        : `The assistant has no answer for ${quote(subject)} yet.`,
      summary: match
        ? `Change the assistant's answer to ${quote(question)}`
        : `Add an answer for ${quote(question)}`,
      current: match ? match.answer : "no answer",
      proposed: answer,
      payload: { question, answer },
      basis: match ? `entry:${match.id}` : "entry:none",
    });
  },
  async basisNow(ctx, row) {
    const question = String(row.payload.question ?? "");
    const live = (await listKnowledge(ctx.profileId)).find(
      (e) => e.status === "public" && e.question === question,
    );
    return {
      basis: live ? `entry:${live.id}` : "entry:none",
      now: live ? live.answer : "no answer",
    };
  },
  refuse: watchRefusal,
  before: warmLimits,
  async apply(ctx, row, tx) {
    const proposal = await proposeCustomKnowledge(
      ctx.profileId,
      { question: String(row.payload.question), answer: String(row.payload.answer) },
      { ...(ctx.seams.limitLlm ? { limitLlm: ctx.seams.limitLlm } : {}), tx },
    );
    return {
      status: "queued",
      result_text:
        proposal.status === "blocked"
          ? "Held back: one of your standing rules forbids it. It's in the queue's held-back section so you can see why."
          : "It's in your approval queue. The assistant starts giving this answer once you approve it there.",
      result_ref: `proposal:${proposal.id}`,
    };
  },
};

const dayOf = (iso: string | null) =>
  iso ? (WEEKDAYS[(new Date(`${iso}T12:00:00Z`).getUTCDay() + 6) % 7] as Weekday) : null;

const addDays = (iso: string, n: number) =>
  new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

const TARGET_DAY =
  /\b(?:to|on|for|until|till)\s+(?:next\s+|this\s+)?(mon(?:day)?|tues?(?:day)?|wed(?:nesday)?|thu(?:rs?)?(?:day)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)s?\b/i;
const TARGET_ISO = /\b(?:to|on|for)\s+(\d{4}-\d{2}-\d{2})\b/i;
const TARGET_TOMORROW = /\b(?:to|for|until|till)?\s*tomorrow\b/i;
const RETITLE =
  /\b(?:rename|retitle|re-title)\b[^.?!]*?\b(?:to|as)\s+["“'‘]?(.+?)["”'’]?\s*[.!]?$|\bcall it\s+["“'‘]?(.+?)["”'’]?\s*[.!]?$/i;

/**
 * What the owner asked of a calendar item, as one edit the content module
 * can make (review 2026-10-23, #8): another day ("move Friday's reel to
 * Saturday", "to 2026-11-02", "to tomorrow"), or another title ("rename it
 * to Autumn colours"). A weekday lands in the item's own Monday-to-Sunday
 * week, so Friday's reel moved to Saturday is the next day; one already
 * past moves a week on. Null when it is neither, so the chat says what it
 * can do instead of guessing. Pure.
 */
export function calendarEditFrom(
  text: string,
  item: { title: string; scheduled_for: string | null },
  today: string,
): { edit: CalendarEdit; rest: string } | { past: string } | null {
  const iso = TARGET_ISO.exec(text);
  const day = TARGET_DAY.exec(text);
  const tomorrow = TARGET_TOMORROW.exec(text);
  let to: string | null = null;
  let clause: string | null = null;
  if (iso?.[1]) {
    to = iso[1];
    clause = iso[0];
  } else if (day?.[1]) {
    const weekday = parseDays(day[1])[0] as Weekday;
    const anchor = item.scheduled_for ?? today;
    const monday = addDays(anchor, -WEEKDAYS.indexOf(dayOf(anchor) as Weekday));
    to = addDays(monday, WEEKDAYS.indexOf(weekday));
    if (item.scheduled_for === null || to <= today) {
      while (to <= today) to = addDays(to, 7);
    }
    clause = day[0];
  } else if (tomorrow) {
    to = addDays(today, 1);
    clause = tomorrow[0];
  }
  if (to !== null && clause !== null) {
    if (Number.isNaN(Date.parse(`${to}T00:00:00Z`))) return null;
    if (to < today) return { past: to };
    return {
      edit: { op: "reschedule", from: item.scheduled_for, to },
      rest: text.replace(clause, " "),
    };
  }
  const m = RETITLE.exec(text);
  const title = (m?.[1] ?? m?.[2])?.trim();
  if (title && title.length >= 2 && title.length <= 200 && title !== item.title) {
    return { edit: { op: "retitle", from: item.title, to: title }, rest: text };
  }
  return null;
}

const itemBasis = (i: {
  id: string;
  status: string;
  scheduled_for: string | null;
  title: string;
}) =>
  `item:${i.id}:${i.status}:${i.scheduled_for ?? "unscheduled"}:${createHash("sha256").update(i.title).digest("hex").slice(0, 16)}`;

const contentHandler: Handler = {
  async prepare(ctx, change, entry) {
    const watching = await watchingLink(ctx, entry);
    if (watching) return watching;
    const items = (await contentQueue(ctx.profileId)).filter(
      (i) => i.status !== "published" && i.status !== "withdrawn",
    );
    if (items.length === 0) {
      return linkOnly(entry, "There's nothing on your content calendar yet.", "nothing scheduled");
    }
    const text = `${change.params.subject ?? ""} ${ctx.ownerText}`;
    const today = new Date().toISOString().slice(0, 10);
    // The day the owner names the item BY, not the day they move it TO.
    const named = text.replace(TARGET_DAY, " ").replace(TARGET_ISO, " ");
    const days = parseDays(named);
    const subject = change.params.subject ?? "";
    let pool = items;
    if (days.length > 0) {
      const onDay = items.filter((i) => {
        const d = dayOf(i.scheduled_for);
        return d !== null && d === days[0];
      });
      if (onDay.length > 0) pool = onDay;
    }
    if (pool.length > 1 && subject !== "") {
      const scored = pool
        .map((i) => ({ i, score: overlapScore(subject, { question: i.title, answer: "" }) }))
        .filter((s) => s.score > 0)
        .sort((a, b) => b.score - a.score);
      if (scored[0] && (scored.length === 1 || (scored[1]?.score ?? 0) < scored[0].score)) {
        pool = [scored[0].i];
      }
    }
    const describe = (i: { title: string; scheduled_for: string | null }) =>
      `${quote(i.title)}${i.scheduled_for ? ` on ${i.scheduled_for}` : ""}`;
    if (pool.length > 1) {
      return asked(entry, `Which one: ${pool.slice(0, 3).map(describe).join(" or ")}?`);
    }
    const item = pool[0] as (typeof items)[number];
    if (item.status !== EDITABLE_STATUS) {
      return linkOnly(
        entry,
        `${describe(item)} is ${item.status === "queued" ? "already queued to publish" : item.status}: I only change drafts from chat.`,
        describe(item),
      );
    }
    if (item.publish_proposal_id !== null) {
      const [publish] = await db
        .select({ status: proposals.status })
        .from(proposals)
        .where(eq(proposals.id, item.publish_proposal_id));
      if (publish && (publish.status === "pending" || publish.status === "approved")) {
        return linkOnly(
          entry,
          `${describe(item)} already has a publish proposal in your queue, which carries its own day and title. Decline that one first, then ask me again.`,
          describe(item),
        );
      }
    }
    const read = calendarEditFrom(change.params.value ?? ctx.ownerText, item, today);
    if (read === null) {
      return asked(
        entry,
        `From chat I can move ${describe(item)} to another day, or rename it. Which day should it be, or what should it be called?`,
      );
    }
    if ("past" in read) {
      return asked(
        entry,
        `${read.past} has already passed. Which day should ${describe(item)} move to?`,
      );
    }
    const { edit } = read;
    const basis: CalendarBasis = {
      status: item.status,
      scheduled_for: item.scheduled_for,
      title: item.title,
    };
    const after =
      edit.op === "reschedule"
        ? describe({ title: item.title, scheduled_for: edit.to })
        : describe({ title: edit.to, scheduled_for: item.scheduled_for });
    return prepared(entry, {
      nowLine: `On your calendar now: ${describe(item)}.`,
      summary: calendarSummary(item.title, edit),
      current: describe(item),
      proposed: after,
      payload: { item_id: item.id, title: item.title, edit, basis },
      basis: itemBasis(item),
    });
  },
  async basisNow(ctx, row) {
    const item = (await contentQueue(ctx.profileId)).find((i) => i.id === row.payload.item_id);
    return {
      basis: item ? itemBasis(item) : "gone",
      now: item
        ? `${quote(item.title)}${item.scheduled_for ? ` on ${item.scheduled_for}` : ""}`
        : "no longer on the calendar",
    };
  },
  refuse: watchRefusal,
  before: warmLimits,
  async apply(ctx, row, tx) {
    const edit = row.payload.edit;
    const basis = row.payload.basis;
    if (!isCalendarEdit(edit) || !isCalendarBasis(basis)) {
      throw new ChangeError("the drafted change names no calendar edit", 500);
    }
    const { proposal } = await proposeFromChat({
      profileId: ctx.profileId,
      ownerUtteranceId: ctx.ownerUtteranceId,
      kind: "content_publishing",
      summary: row.summary,
      rationale:
        "You asked for this in chat. Approving it makes the change on your calendar, once, if the item is still as quoted here; nothing is posted by it.",
      extra: {
        content_item_id: row.payload.item_id,
        requested_change: row.summary,
        calendar_edit: edit,
        calendar_basis: basis,
      },
      ...(ctx.seams.limitLlm ? { limitLlm: ctx.seams.limitLlm } : {}),
      tx,
    });
    return {
      status: "queued",
      result_text:
        proposal.status === "blocked"
          ? "Held back: one of your standing rules forbids it. It's in the queue's held-back section."
          : "It's in your approval queue. Approving it there makes the change on your calendar; nothing changes before that.",
      result_ref: `proposal:${proposal.id}`,
    };
  },
};

/** The dispatch table: one handler per catalogue kind (rule 4 — data, not an if-chain). */
const HANDLERS: Record<ChangeKind, Handler> = {
  stop: stopHandler,
  resume: resumeHandler,
  reply_time: replyTimeHandler,
  support_notify: notifyHandler,
  opening_hours: hoursHandler,
  size_band: sizeHandler,
  standing_rule_remove: ruleRemoveHandler,
  standing_rule: ruleHandler,
  goal: goalHandler,
  knowledge_answer: knowledgeHandler,
  content_item: contentHandler,
  connection: connectionHandler,
  fact_value: factHandler,
};

/* ── the public half ── */

/** Draft one change — reads only. More than one change named is a question, never a chain. */
export async function prepareChange(
  args: {
    profileId: string;
    accountId: string;
    ownerUtteranceId: string;
    ownerText: string;
    locale?: AppLocale;
  },
  change: DetectedChange,
  seams: ChangeSeams = {},
): Promise<Prepared> {
  const entry = entryFor(change.kind);
  if (change.count > 1) {
    return asked(
      entry,
      "That's more than one change. I make one at a time, so nothing changes that you didn't mean. Which should I do first?",
    );
  }
  const ctx: Ctx = { ...args, seams };
  return HANDLERS[change.kind].prepare(ctx, change, entry);
}

/** Store the drafted change beside the reply that carries it. */
export async function recordPrepared(args: {
  profileId: string;
  ownerUtteranceId: string;
  replyUtteranceId: string;
  kind: ChangeKind;
  prepared: Prepared;
}): Promise<AssistantChangeRow> {
  const p = args.prepared;
  const [row] = await db
    .insert(assistantChanges)
    .values({
      profile_id: args.profileId,
      owner_utterance_id: args.ownerUtteranceId,
      reply_utterance_id: args.replyUtteranceId,
      kind: args.kind,
      status: p.status,
      summary: p.summary,
      current_text: p.status === "asked" ? null : p.current,
      proposed_text: p.status === "prepared" ? p.proposed : null,
      link: p.link,
      payload: p.status === "link_only" ? {} : (p.payload ?? {}),
      basis: p.status === "prepared" ? p.basis : null,
    })
    .returning();
  return row as AssistantChangeRow;
}

/** The question the assistant last asked, if the owner's next message may be answering it. */
export async function openQuestion(
  profileId: string,
): Promise<{ row: AssistantChangeRow; ownerText: string } | null> {
  const [last] = await db
    .select()
    .from(utterances)
    .where(eq(utterances.thread_id, profileId))
    .orderBy(desc(utterances.at))
    .limit(1);
  if (!last || last.role !== "system") return null;
  const [row] = await db
    .select()
    .from(assistantChanges)
    .where(
      and(eq(assistantChanges.reply_utterance_id, last.id), eq(assistantChanges.status, "asked")),
    );
  if (!row) return null;
  const [owner] = await db
    .select({ text: utterances.text })
    .from(utterances)
    .where(eq(utterances.id, row.owner_utterance_id));
  return owner ? { row, ownerText: owner.text } : null;
}

export async function supersede(rowId: string): Promise<void> {
  await db
    .update(assistantChanges)
    .set({ status: "superseded", decided_at: new Date().toISOString() })
    .where(and(eq(assistantChanges.id, rowId), eq(assistantChanges.status, "asked")));
}

export async function listChanges(profileId: string): Promise<AssistantChangeRow[]> {
  return db
    .select()
    .from(assistantChanges)
    .where(eq(assistantChanges.profile_id, profileId))
    .orderBy(assistantChanges.created_at);
}

function hashConfirmed(row: AssistantChangeRow, ref: string): string {
  return createHash("sha256")
    .update(
      JSON.stringify({
        profile_id: row.profile_id,
        change_id: row.id,
        kind: row.kind,
        summary: row.summary,
        payload: row.payload,
        result_ref: ref,
      }),
    )
    .digest("hex");
}

/**
 * The click. Idempotent (a second click returns the first click's row),
 * stale-safe (a moved basis writes nothing), and logged (rule 7).
 */
export async function confirmChange(args: {
  profileId: string;
  accountId: string;
  changeId: string;
  signedIn: boolean;
  userId?: string | null;
  /**
   * Idea 52: the confirming person's role. A change asks for the role its
   * screen's own route asks for (the catalogue's role_action); omitted, the
   * caller is the business's only person (the anonymous intake, or a test).
   */
  role?: Role | null;
  seams?: ChangeSeams;
}): Promise<AssistantChangeRow> {
  const [row] = await db
    .select()
    .from(assistantChanges)
    .where(
      and(eq(assistantChanges.id, args.changeId), eq(assistantChanges.profile_id, args.profileId)),
    );
  if (!row) throw new ChangeError("no such change", 404);
  if (row.status !== "prepared") {
    if (row.status === "applied" || row.status === "queued" || row.status === "stale") return row;
    throw new ChangeError("there's nothing to confirm on that one", 409);
  }
  if (!isKind(row.kind)) throw new ChangeError("not a change I know", 409);
  const entry = entryFor(row.kind);
  if (entry.signed_in && !args.signedIn) {
    throw new ChangeError(
      `changing ${entry.thing} needs you signed in: the ${entry.screen} page asks the same`,
      401,
    );
  }
  if (args.role !== undefined) {
    if (args.role === null || !roleAllows(args.role, entry.role_action)) {
      throw new ChangeError(refusalFor(entry.role_action), args.role === null ? 401 : 403);
    }
  }
  const handler = HANDLERS[row.kind];
  const ctx: Ctx = {
    profileId: args.profileId,
    accountId: args.accountId,
    userId: args.userId ?? null,
    ownerUtteranceId: row.owner_utterance_id,
    ownerText: "",
    seams: args.seams ?? {},
  };

  if (!handler.apply) throw new ChangeError("that one is changed on its own page", 409);
  const apply = handler.apply;
  // Work that may call a model, or create a default row, runs before the transaction.
  if (handler.before) await handler.before(ctx, row);

  // ONE transaction (review 2026-10-23, #21): the claim, the write, its
  // decision-log entry and the status. A crash leaves all or nothing, so a
  // write can't exist without its log row and a proposal can't be queued
  // twice. A second click waits on the row's lock, then finds it decided.
  const outcome = await db.transaction(async (tx) => {
    const [claimed] = await tx
      .update(assistantChanges)
      .set({ decided_at: new Date().toISOString() })
      .where(
        and(
          eq(assistantChanges.id, row.id),
          eq(assistantChanges.status, "prepared"),
          isNull(assistantChanges.decided_at),
        ),
      )
      .returning();
    if (!claimed) return null;
    // "refused" beside the words tells a refusal (the watch) from a value that moved.
    const settle = async (result_text: string, result_ref: string | null = null) => {
      const [stale] = await tx
        .update(assistantChanges)
        .set({ status: "stale", result_text, result_ref })
        .where(eq(assistantChanges.id, row.id))
        .returning();
      return { row: stale as AssistantChangeRow, validate: [] as string[] };
    };
    const refusal = handler.refuse ? await handler.refuse(ctx, row) : null;
    if (refusal !== null) return settle(refusal, "refused");
    if (handler.basisNow && row.basis !== null) {
      const live = await handler.basisNow(ctx, row);
      if (live.basis !== row.basis) {
        return settle(
          `Not changed: it moved since I drafted this (it's ${live.now} now). Ask me again if you still want it.`,
        );
      }
    }
    const applied = await apply(ctx, row, tx);
    await tx.insert(decisionLog).values({
      profile_id: args.profileId,
      actor: "owner",
      kind: "assistant_change",
      ref_id: row.id,
      user_id: args.userId ?? null,
      payload_hash: hashConfirmed(row, applied.result_ref),
    });
    const [done] = await tx
      .update(assistantChanges)
      .set({
        status: applied.status,
        result_text: applied.result_text,
        result_ref: applied.result_ref,
      })
      .where(eq(assistantChanges.id, row.id))
      .returning();
    return { row: done as AssistantChangeRow, validate: applied.validate ?? [] };
  });
  if (outcome === null) {
    const [now] = await db.select().from(assistantChanges).where(eq(assistantChanges.id, row.id));
    return now as AssistantChangeRow;
  }
  // The stop has committed: what still waits at the posting service is asked back (TASKS-TEDI 144).
  if (row.kind === "stop" && outcome.row.status === "applied") {
    await takeBackFromService(args.accountId);
  }
  // Validation reads committed rows, so it runs after the commit (P0-81).
  for (const key of outcome.validate) await runFieldValidation(args.profileId, key);
  // A rule of theirs: what waits or is approved is checked against it now.
  if (outcome.validate.includes(BOUNDARIES_KEY)) {
    const { lookAtRulesSoon } = await import("../proposals/new-rule");
    lookAtRulesSoon(args.profileId);
  }
  return outcome.row;
}

function isKind(v: string): v is ChangeKind {
  return Object.hasOwn(HANDLERS, v);
}

/** Every kind the dispatch table handles — the catalogue test holds it to the catalogue. */
export const HANDLED_KINDS: readonly string[] = Object.keys(HANDLERS);
