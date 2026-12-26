// The check of the last open questions (TASKS-TEDI 42), read from and
// written to the database. lib/intake/leftover/findings holds the rules,
// ./model the one model call.
//
// Reading is free and never asks a model: what is stored is held against
// the live answers and shown while it still stands. A check is one Haiku
// call for the whole short list, made when the person opens a screen that
// shows it, and only when there is something new to read: the list has just
// become short, a question has joined it, or an answer changed. The daily
// caps stop a person who answers one question at a time from paying for
// each of them; past a cap, or with no key, the list is shown as it is.
//
// Nothing here is recorded without the person's press. Yes goes through the
// one write every answer takes (service.ts recordAnswer); leaving a question
// out writes a row beside the profile, never the question's own field.

import { createHash } from "node:crypto";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { num } from "../../../components/sheet/num";
import { db } from "../../../db";
import {
  bankQuestions,
  bankVersions,
  decisionLog,
  fieldRecords,
  leftoverChecks,
  offers,
  questionsLeftOut,
} from "../../../db/schema";
import { factWords } from "../../bank/fact-words";
import type { BankWords } from "../../bank/words";
import { ENGLISH_WORDS, loadBankWords } from "../../bank/words";
import type { FieldStatus } from "../../core/field-status";
import { withinRateLimit } from "../../core/rate-limit";
import { computeEconomics } from "../../economics/unit-economics";
import { env } from "../../env";
import { partialDate, presentMoney } from "../../i18n/format";
import type { AppLocale } from "../../i18n/locales";
import { trFor } from "../../i18n/server-tr";
import type { InputSpec } from "../../interviewer/harness/answers";
import { measuredMetricsFor } from "../../interviewer/first-interview";
import { coerceParsedValue } from "../../parser/coerce";
import { isDynamicVocabulary } from "../../profile/dynamic-vocab";
import type { EntityNames } from "../../profile/factsheet";
import { displayValue, entityNamesOf } from "../../profile/factsheet";
import type { FieldRecordRow } from "../../profile/field-codec";
import { gapBuysText } from "../../profile/gap-words";
import { stillOpen } from "../../profile/open-questions";
import type { ApplicableQuestion } from "../../resolver/applicability";
import {
  applicableQuestions,
  buildConditionContext,
  conditionHolds,
} from "../../resolver/applicability";
import { decimalsOf } from "../amount-input";
import { loadEntityFields } from "../entities";
import { currentRecordsView, liveReadingOf } from "../live-reading";
import { optionsFor, recordAnswer, reportingCurrency } from "../service";
import type { IntakeOption } from "../types";
import type { LeftoverFinding, ToldFact, WorkedOutMargin } from "./findings";
import {
  answersHash,
  derivedFindings,
  findingToken,
  leftoverQuestions,
  MAX_CHECKED,
  stands,
} from "./findings";
import type { LeftoverLlm, PromptFact } from "./model";
import { askAbout } from "./model";
import type { LeftoverItem, LeftoverItemFinding, LeftoverView, Said } from "./types";

/** Checks one business can start in a day: enough for a list worked through in a few sittings. */
export const CHECKS_PER_DAY = 6;
export const CHECKS_ALL_PER_DAY = 300;
/** A check that never finished (a crash, an outage) may be tried again after this. */
const RETRY_AFTER_MS = 86_400_000;
/** The answers the model is given: single answers first, then the rows of each list. */
const MAX_FACTS = 160;
/** The answers a finding names on the screen; the rest are a count. */
const SAID_SHOWN = 3;
const SAID_CHARS = 140;

export class LeftoverError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "LeftoverError";
  }
}

/** What the person told ScaleX themselves, typed or said. A measurement or a page read is not theirs. */
const TOLD: ReadonlySet<string> = new Set(["owner_input", "conversation"]);
const ENTITY_ROW =
  /^([a-z_]+)\.([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.(.+)$/;
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/;

interface Told extends ToldFact {
  confidence: number;
  /** The question that asked for it; for a row's field, the question the list answers. */
  question: ApplicableQuestion;
}

interface Situation {
  profileId: string;
  applicable: ApplicableQuestion[];
  statusOf: (key: string) => FieldStatus | undefined;
  /** The skipped and "not sure" questions, while few are open; the first MAX_CHECKED of them. */
  questions: ApplicableQuestion[];
  /** All of them: one that moves up when another is settled is not new. */
  candidates: string[];
  told: Map<string, Told>;
  names: EntityNames;
  currency: string;
  margin: WorkedOutMargin | null;
}

/** A list answer's rows, as the current answer names them: a row a later answer replaced is history. */
function rowIds(value: unknown): string[] {
  const ids = (value as { entity_ids?: unknown } | null)?.entity_ids;
  return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : [];
}

async function readSituation(accountId: string, profileId: string): Promise<Situation> {
  const [applicable, rows, measured, currency] = await Promise.all([
    applicableQuestions(profileId),
    db
      .select()
      .from(fieldRecords)
      .where(and(eq(fieldRecords.profile_id, profileId), isNull(fieldRecords.superseded_at))),
    measuredMetricsFor(accountId),
    reportingCurrency(profileId),
  ]);
  const byKey = new Map(rows.map((r) => [r.field_key, r]));
  const statusOf = (key: string) => byKey.get(key)?.status as FieldStatus | undefined;
  const open = stillOpen(applicable, statusOf, measured).length;
  const all = leftoverQuestions(applicable, statusOf, open);
  const questions = all.slice(0, MAX_CHECKED);

  // Only answers in force: to a question that applies, or on a row its list still names.
  const told = new Map<string, Told>();
  const isTold = (r: (typeof rows)[number]) =>
    r.status === "answered" &&
    r.value !== null &&
    TOLD.has(String((r.source as { kind?: unknown } | null)?.kind));
  const listOf = new Map<string, ApplicableQuestion>();
  for (const q of applicable) {
    const row = byKey.get(q.writes_to);
    if (!row || row.status !== "answered") continue;
    const add = { key: q.writes_to, value: row.value, confidence: Number(row.confidence) };
    if (isTold(row)) told.set(q.writes_to, { ...add, question: q });
    for (const id of rowIds(row.value)) listOf.set(id, q);
  }
  for (const row of rows) {
    const list = listOf.get(ENTITY_ROW.exec(row.field_key)?.[2] ?? "");
    if (!list || !isTold(row)) continue;
    told.set(row.field_key, {
      key: row.field_key,
      value: row.value,
      confidence: Number(row.confidence),
      question: list,
    });
  }

  return {
    profileId,
    applicable,
    statusOf,
    questions,
    candidates: all.map((q) => q.id),
    told,
    names: entityNamesOf(rows.map((r) => [r.field_key, { value: r.value }] as const)),
    currency,
    margin: questions.some((q) => q.writes_to === "costs.gross_margin")
      ? await workedOutMargin(profileId, rows as unknown as FieldRecordRow[], listOf, currency)
      : null,
  };
}

/**
 * The share of each sale that is kept, as the interview's own reading works
 * it out, and the facts it used. Only when nothing sold is missing from it:
 * an average over some of the products answers another question.
 */
async function workedOutMargin(
  profileId: string,
  rows: readonly FieldRecordRow[],
  listOf: ReadonlyMap<string, ApplicableQuestion>,
  currency: string,
): Promise<WorkedOutMargin | null> {
  const sold = (
    await db
      .select({ id: offers.id, kind: offers.kind })
      .from(offers)
      .where(eq(offers.profile_id, profileId))
  ).filter((o) => listOf.has(o.id));
  if (sold.length === 0) return null;
  try {
    const view = currentRecordsView(
      profileId,
      rows,
      sold.map((o) => ({ spine: "offers", id: o.id, kind: o.kind })),
      new Date().toISOString(),
    );
    const economics = computeEconomics(view, currency);
    const reading = liveReadingOf(economics, sold.length);
    if (reading.basis !== "takings" || reading.value_pct === null) return null;
    const keys = economics.offers.flatMap((o) => [
      ...(o.margin_pct?.derived_from ?? []),
      ...(o.volume !== null && sold.length > 1 ? [`offers.${o.offer_id}.volume_period`] : []),
    ]);
    return { value_pct: reading.value_pct, formula: reading.formula, keys: [...new Set(keys)] };
  } catch {
    // Figures the engine refuses give no answer to offer.
    return null;
  }
}

/* ── words ── */

const clip = (s: string): string =>
  s.length > SAID_CHARS ? `${s.slice(0, SAID_CHARS - 1).trimEnd()}…` : s;

const promptIn = (q: { id: string; prompt: unknown }, words: BankWords): string =>
  words.prompt(q.id, ((q.prompt as { en?: string } | null)?.en ?? q.id).trim());

/** A value as a person reads it in this language; null when it can't be said in words. */
function inWords(
  spec: InputSpec,
  key: string,
  value: unknown,
  words: BankWords,
  names: EntityNames,
  options: readonly IntakeOption[] = [],
): string | null {
  const { locale } = words;
  if (typeof value === "boolean") return trFor(locale, "leftover")(value ? "yes" : "no");
  if (typeof value === "number") return num(value, decimalsOf(String(value)), locale);
  if (spec.type === "money") {
    return presentMoney(value as { amount_minor: number; currency: string }, locale);
  }
  if (spec.type === "date" && typeof value === "string") return partialDate(value, locale);
  const codes = (Array.isArray(value) ? value : [value]).map(
    (v) => (v as { code?: unknown } | null)?.code,
  );
  if (options.length > 0) {
    const labels = codes.map((c) => options.find((o) => o.code === c)?.label);
    if (labels.every((l): l is string => l !== undefined)) return labels.join(", ");
  }
  const own = spec.vocabulary_id !== undefined && isDynamicVocabulary(spec.vocabulary_id);
  const text = (own ? null : factWords(words).value(key, value)) ?? displayValue(value, names);
  return text === null || text.trim() === "" || UUID.test(text) ? null : text;
}

type Teller = (fact: Told) => { question: string; answer: string } | null;

/** Says the person's answers back in one language: a row's field by its product's or supplier's name. */
async function tellerIn(words: BankWords, s: Situation): Promise<Teller> {
  const schemas = new Set(
    [...s.told.values()].flatMap((f) => (f.question.input as InputSpec).entity_schema ?? []),
  );
  const fields = new Map(
    await Promise.all(
      [...schemas].map(
        async (schema) =>
          [schema, await loadEntityFields(schema, async () => [], s.currency, words)] as const,
      ),
    ),
  );
  return (fact) => {
    const spec = fact.question.input as InputSpec;
    const row = ENTITY_ROW.exec(fact.key);
    if (!row) {
      const answer = inWords(spec, fact.key, fact.value, words, s.names);
      return answer === null ? null : { question: promptIn(fact.question, words), answer };
    }
    const field = fields.get(spec.entity_schema ?? "")?.find((f) => f.key === row[3]);
    const name = s.names.get(row[2] ?? "");
    if (!field || !name) return null;
    const answer = inWords(field.input, fact.key, fact.value, words, s.names);
    return answer === null ? null : { question: `${name}: ${field.prompt}`, answer };
  };
}

/* ── findings that stand ── */

type Checked = { question: ApplicableQuestion; finding: LeftoverFinding | null };

/** Each question with what is known about it now: plain code's answer first, then the last check's. */
async function checked(
  s: Situation,
  stored: readonly LeftoverFinding[],
  words: BankWords,
): Promise<{ list: Checked[]; options: Map<string, IntakeOption[]> }> {
  const derived = derivedFindings(s.questions, s.told, s.margin);
  const options = new Map(
    await Promise.all(
      s.questions.map(
        async (q) =>
          [q.id, await optionsFor(s.profileId, q.input as InputSpec, words, q.id)] as const,
      ),
    ),
  );
  const list = s.questions.map((question): Checked => {
    const codes = (options.get(question.id) ?? []).map((o) => o.code);
    const finding = [...derived, ...stored].find(
      (f) =>
        f.question_id === question.id &&
        stands(f, { question, told: s.told, codes, currency: s.currency }),
    );
    return { question, finding: finding ?? null };
  });
  return { list, options };
}

type CheckRow = typeof leftoverChecks.$inferSelect;

const lastCheck = async (profileId: string): Promise<CheckRow | undefined> =>
  (await db.select().from(leftoverChecks).where(eq(leftoverChecks.profile_id, profileId)))[0];

/** The questions only a model can read, and whether they are worth sending now. */
function dueFor(
  s: Situation,
  row: CheckRow | undefined,
): { ask: ApplicableQuestion[]; answers: string; run_key: string; due: boolean } {
  const settled = new Set(derivedFindings(s.questions, s.told, s.margin).map((f) => f.question_id));
  const ask = s.questions.filter((q) => !settled.has(q.id));
  const answers = answersHash(s.told);
  const list = createHash("sha256")
    .update([...s.candidates].sort().join("\n"))
    .digest("hex");
  // Read already, or being read (or failed) today, from these answers and with these questions there.
  const known =
    row !== undefined &&
    ask.every((q) => row.question_ids.includes(q.id)) &&
    (row.answers_hash === answers ||
      (row.run_key.startsWith(answers) &&
        Date.parse(row.claimed_at) > Date.now() - RETRY_AFTER_MS));
  return {
    ask,
    answers,
    run_key: `${answers}:${list}`,
    due: ask.length > 0 && s.told.size > 0 && !known,
  };
}

/** The questions left out right now, worded for the person. */
async function leftOut(profileId: string, words: BankWords): Promise<LeftoverView["left_out"]> {
  const ctx = await buildConditionContext(profileId);
  const keys = [...(ctx.left_out ?? [])];
  if (keys.length === 0) return [];
  const rows = await db
    .select({
      id: bankQuestions.id,
      prompt: bankQuestions.prompt,
      condition: bankQuestions.condition,
    })
    .from(bankQuestions)
    .innerJoin(
      bankVersions,
      and(eq(bankVersions.version, bankQuestions.bank_version), eq(bankVersions.is_current, true)),
    )
    .where(inArray(bankQuestions.writes_to, keys));
  return rows
    .filter((q) => conditionHolds(q.condition, ctx))
    .map((q) => ({ question_id: q.id, prompt: promptIn(q, words) }));
}

const ORDER: Record<LeftoverItemFinding["kind"], number> = { answered: 0, settled: 1, matters: 2 };

/** What the panel shows, in the reader's language. Asks no model and writes nothing. */
export async function leftoverView(
  accountId: string,
  profileId: string,
  locale: AppLocale,
): Promise<LeftoverView> {
  const words = await loadBankWords(locale);
  const [s, row, left_out] = await Promise.all([
    readSituation(accountId, profileId),
    lastCheck(profileId),
    leftOut(profileId, words),
  ]);
  if (s.questions.length === 0) return { items: [], left_out, due: false };
  const { list, options } = await checked(s, row?.findings ?? [], words);
  const tell = await tellerIn(words, s);

  const items = list.map(({ question: q, finding: f }): LeftoverItem => {
    const said = (rests: readonly { key: string }[]): Said[] =>
      rests.flatMap(({ key }) => {
        const fact = s.told.get(key);
        const spoken = fact ? tell(fact) : null;
        return spoken ? [{ question: spoken.question, answer: clip(spoken.answer) }] : [];
      });
    const base = {
      question_id: q.id,
      prompt: promptIn(q, words),
      status: s.statusOf(q.writes_to) === "skipped" ? ("skipped" as const) : ("unknown" as const),
    };
    if (f === null) return { ...base, finding: null };
    if (f.kind === "matters") {
      // A reason is in the language it was asked for; in another, the fact sheet's own line.
      const reason =
        row?.locale === locale
          ? f.reason
          : gapBuysText(
              q.priority,
              Array.isArray(q.unlocks) ? q.unlocks.length : 0,
              trFor(locale, "reportWords"),
            );
      return { ...base, finding: { kind: "matters", reason } };
    }
    const all = said(f.rests_on);
    // A finding whose answers can't be shown can't be judged by the person.
    if (all.length === 0) return { ...base, finding: null };
    const shown = {
      token: findingToken(f),
      said: all.slice(0, SAID_SHOWN),
      more: Math.max(0, all.length - SAID_SHOWN),
    };
    if (f.kind === "settled") return { ...base, finding: { kind: "settled", ...shown } };
    const spec = q.input as InputSpec;
    const opts = options.get(q.id) ?? [];
    const value = coerceParsedValue(
      spec,
      f.wire,
      opts.map((o) => o.code),
      s.currency,
    );
    const answer = value.ok ? inWords(spec, q.writes_to, value.value, words, s.names, opts) : null;
    return {
      ...base,
      finding: answer === null ? null : { kind: "answered", ...shown, answer },
    };
  });
  const rank = (i: LeftoverItem) => (i.finding ? ORDER[i.finding.kind] : 3);
  return {
    // Array sort is stable: within a kind the order stays the list's own.
    items: items.sort((a, b) => rank(a) - rank(b)),
    left_out,
    due: dueFor(s, row).due && hasKey(),
  };
}

function hasKey(): boolean {
  try {
    return env.ANTHROPIC_API_KEY !== "";
  } catch {
    return false;
  }
}

/**
 * Read the short list against the answers, once. Does nothing when nothing
 * is new, a cap is reached, no key is set, or another tab got here first.
 */
export async function checkLeftover(args: {
  accountId: string;
  profileId: string;
  locale: AppLocale;
  llm?: LeftoverLlm;
}): Promise<"checked" | "not_due" | "capped" | "failed"> {
  const { accountId, profileId, locale } = args;
  if (!args.llm && !hasKey()) return "not_due";
  const s = await readSituation(accountId, profileId);
  const { ask, answers, run_key, due } = dueFor(s, await lastCheck(profileId));
  if (!due) return "not_due";
  if (
    !(await withinRateLimit(`leftover:${profileId}`, CHECKS_PER_DAY, 86_400_000)) ||
    !(await withinRateLimit("leftover:all", CHECKS_ALL_PER_DAY, 86_400_000))
  ) {
    return "capped";
  }
  const claimed_at = new Date().toISOString();
  const [mine] = await db
    .insert(leftoverChecks)
    .values({ profile_id: profileId, run_key, claimed_at, question_ids: s.candidates })
    .onConflictDoUpdate({
      target: leftoverChecks.profile_id,
      set: { run_key, claimed_at, question_ids: s.candidates },
      setWhere: sql`${leftoverChecks.run_key} <> ${run_key} OR ${leftoverChecks.claimed_at} < ${new Date(Date.now() - RETRY_AFTER_MS).toISOString()}`,
    })
    .returning({ profile_id: leftoverChecks.profile_id });
  if (!mine) return "not_due";

  const tell = await tellerIn(ENGLISH_WORDS, s);
  const facts = [...s.told.values()]
    .sort((a, b) => Number(ENTITY_ROW.test(a.key)) - Number(ENTITY_ROW.test(b.key)))
    .flatMap((f): PromptFact[] => {
      const said = tell(f);
      return said ? [{ key: f.key, value: f.value, ...said }] : [];
    })
    .slice(0, MAX_FACTS);
  const questions = await Promise.all(
    ask.map(async (q) => ({
      id: q.id,
      prompt: promptIn(q, ENGLISH_WORDS),
      priority: q.priority,
      input: q.input as InputSpec,
      options: await optionsFor(profileId, q.input as InputSpec, ENGLISH_WORDS, q.id),
    })),
  );
  const found = await askAbout({
    accountId,
    questions,
    facts,
    locale,
    ...(args.llm ? { llm: args.llm } : {}),
  });
  if (found === null) return "failed";
  const by = new Map(ask.map((q) => [q.id, q]));
  const findings = found.filter((f) => {
    const question = by.get(f.question_id);
    const codes = questions.find((q) => q.id === f.question_id)?.options.map((o) => o.code) ?? [];
    return question && stands(f, { question, told: s.told, codes, currency: s.currency });
  });
  await db
    .update(leftoverChecks)
    .set({ answers_hash: answers, locale, findings })
    // A newer check of newer answers has the row by now: this one is out of date.
    .where(and(eq(leftoverChecks.profile_id, profileId), eq(leftoverChecks.run_key, run_key)));
  return "checked";
}

/* ── the person's press ── */

/** The finding the person was shown, if it still stands exactly as shown. */
async function shownFinding(
  accountId: string,
  profileId: string,
  questionId: string,
  token: string,
): Promise<{ s: Situation; question: ApplicableQuestion; finding: LeftoverFinding }> {
  const [s, row] = await Promise.all([readSituation(accountId, profileId), lastCheck(profileId)]);
  const { list } = await checked(s, row?.findings ?? [], ENGLISH_WORDS);
  const at = list.find((c) => c.question.id === questionId);
  if (!at?.finding || findingToken(at.finding) !== token) {
    throw new LeftoverError(`what was shown for question ${questionId} no longer stands`, 409);
  }
  return { s, question: at.question, finding: at.finding };
}

/** "Yes": the value the earlier answers give, written as inferred from them (rule 6, §8.1). */
export async function sayYes(
  accountId: string,
  profileId: string,
  questionId: string,
  token: string,
  locale: AppLocale,
): Promise<void> {
  const { s, finding } = await shownFinding(accountId, profileId, questionId, token);
  if (finding.kind !== "answered") throw new LeftoverError("nothing to say yes to", 409);
  const from = finding.rests_on.map((f) => f.key);
  const weakest = Math.min(...from.map((key) => s.told.get(key)?.confidence ?? 0));
  await recordAnswer(
    accountId,
    profileId,
    questionId,
    { kind: "value", wire: finding.wire },
    locale,
    {
      derived: {
        from,
        method: finding.method,
        confidence: Math.round(weakest * 0.9 * 1000) / 1000,
      },
    },
  );
}

const logged = (profileId: string, id: string, payload: unknown) => ({
  profile_id: profileId,
  actor: "owner" as const,
  kind: "profile_change" as const,
  ref_id: id,
  payload_hash: createHash("sha256").update(JSON.stringify(payload)).digest("hex"),
});

/** "Leave it out": the question stops applying while the answers it rests on stay as they are. */
export async function leaveOut(
  accountId: string,
  profileId: string,
  questionId: string,
  token: string,
): Promise<void> {
  const { question, finding } = await shownFinding(accountId, profileId, questionId, token);
  if (finding.kind !== "settled") throw new LeftoverError("nothing settles this question", 409);
  const at = new Date().toISOString();
  await db.transaction(async (tx) => {
    // An older one whose facts have changed since: closed, and kept.
    await tx
      .update(questionsLeftOut)
      .set({ taken_back_at: at })
      .where(
        and(
          eq(questionsLeftOut.profile_id, profileId),
          eq(questionsLeftOut.field_key, question.writes_to),
          isNull(questionsLeftOut.taken_back_at),
        ),
      );
    const row = {
      profile_id: profileId,
      question_id: question.id,
      field_key: question.writes_to,
      rests_on: finding.rests_on,
      left_out_at: at,
    };
    const [made] = await tx
      .insert(questionsLeftOut)
      .values(row)
      .returning({ id: questionsLeftOut.id });
    await tx.insert(decisionLog).values(logged(profileId, made!.id, { left_out: row }));
  });
}

/** "Put it back": the question is open again, holding what it held before. */
export async function putBack(profileId: string, questionId: string): Promise<void> {
  const at = new Date().toISOString();
  await db.transaction(async (tx) => {
    const [question] = await tx
      .select({ writes_to: bankQuestions.writes_to })
      .from(bankQuestions)
      .innerJoin(bankVersions, eq(bankVersions.version, bankQuestions.bank_version))
      .where(and(eq(bankVersions.is_current, true), eq(bankQuestions.id, questionId)));
    const rows = question
      ? await tx
          .update(questionsLeftOut)
          .set({ taken_back_at: at })
          .where(
            and(
              eq(questionsLeftOut.profile_id, profileId),
              eq(questionsLeftOut.field_key, question.writes_to),
              isNull(questionsLeftOut.taken_back_at),
            ),
          )
          .returning({ id: questionsLeftOut.id })
      : [];
    if (!rows[0]) throw new LeftoverError(`question ${questionId} is not left out`, 409);
    await tx.insert(decisionLog).values(logged(profileId, rows[0].id, { put_back: at }));
  });
}
