// An answer opened from the record and changed (TASKS-TEDI 73).
//
// The strip of known facts opens the question that wrote a fact, or the row
// it belongs to, with today's answer in it. Saving writes the new answer over
// the old one, which stays in history (rule 3); what didn't change is not
// written at all, so an unchanged answer keeps its date and its source.
// Nothing here moves the interview: it goes on from the question the person
// was at.

import { isDeepStrictEqual } from "node:util";
import type { AppLocale } from "../i18n/locales";
import type { BankWords } from "../bank/words";
import { loadBankWords } from "../bank/words";
import { displaySourceKind, measuredProvider } from "../connectors/measured";
import { getProvider } from "../connectors/registry";
import type { ProviderId } from "../connectors/scopes";
import { PROVIDER_IDS } from "../connectors/scopes";
import { createField } from "../core/field";
import type { FieldStatus } from "../core/field-status";
import { VALUE_BEARING_STATUSES } from "../core/field-status";
import { fieldId } from "../core/ids";
import { isConfirmed } from "../core/source-ref";
import { isoDateTime } from "../core/iso";
import { ownWordsIn } from "../core/enum-value";
import { answerWithWords, ownWordsListed, saidBeside } from "../core/own-words";
import type { Money } from "../core/money";
import { toDecimalString } from "../core/money";
import type { InputSpec } from "../interviewer/harness/answers";
import { coerceParsedValue } from "../parser/coerce";
import type { NearestRead } from "../parser/read-typed";
import { writeField } from "../profile/field-store";
import { marginFact } from "../profile/fill-rows";
import { MARGIN_AMOUNT_FIELD, MARGIN_FIELD, marginPercent } from "../profile/margin";
import { inWordsOf, listAnswer, rowsComeOff, rowsOfList } from "../profile/named-rows";
import type { ProfileSection } from "../profile/sections";
import type { ApplicableQuestion } from "../resolver/applicability";
import { applicableQuestions } from "../resolver/applicability";
import {
  OWNER_ESTIMATE,
  basisNote,
  basisOfAnswer,
  estimatedCell,
  gapOfCell,
  ownerConfidence,
  readCell,
  valueSaysUnknown,
} from "./basis";
import type { EntityFieldSpec } from "./entities";
import { fieldsAsAsked, loadEntityFields, setOfferKind, writeEntityRows } from "./entities";
import { noteNotSure } from "./look-up/store";
import { nearestSent, settleBeside } from "./nearest";
import { ENTITY_KEY } from "./record-view";
import type { RecordsView } from "./service";
import {
  IntakeError,
  suggestedNote,
  followCountry,
  getIntakeState,
  loadRecords,
  nearestTold,
  optionsFor,
  reportingCurrency,
  rowLists,
  settle,
  takeRowsOff,
  toIntakeQuestion,
  whereItGoes,
  wordsForList,
} from "./service";
import type { AnswerAction, ChangeCard, IntakeState, Shown, StoredRow } from "./types";

const CHANGED = "changed by the owner";
const RESTATED = "the margin was given again";
const NO_LONGER_WORKED_OUT = "the price no longer gives this margin";
/** Where the person was, and in what language they read. */
export interface ChangeFrom {
  /** What the card showed when it was opened; without it, the record as it is now. */
  shown?: Shown | undefined;
  /** The question they were at. */
  back?: string | undefined;
  section?: ProfileSection | undefined;
  since?: string | undefined;
  locale?: AppLocale;
}

const holds = (status: string | undefined): boolean =>
  status !== undefined && VALUE_BEARING_STATUSES.has(status as FieldStatus);

const gone = (key: string): IntakeError =>
  new IntakeError(`${key} can't be changed here`, 409, "not_askable");

const changedSince = (key: string): IntakeError =>
  new IntakeError(`${key} was changed since it was opened`, 409, "changed_since");

/** Refuses to write over a fact newer than the one the person was shown. */
function notNewer(o: Opened, keys: readonly string[], shown: Shown | undefined): void {
  if (!shown) return;
  for (const key of keys) {
    const r = o.view.byKey.get(key);
    if (r && r.recorded_at > shown.at) throw changedSince(key);
  }
}

/** The codes a stored choice holds; the person's own words are no option's code. */
const codesIn = (value: unknown): string[] =>
  (Array.isArray(value) ? value : [value]).flatMap((v) => {
    if (ownWordsIn(v) !== null) return [];
    const code = (v as { code?: unknown } | null)?.code;
    return typeof code === "string" ? [code] : [];
  });

/** A question's options with the ones already chosen among them: a choice no longer offered stays kept. */
function withChosen(spec: InputSpec, values: readonly unknown[]): InputSpec {
  if (!spec.options) return spec;
  return { ...spec, options: [...new Set([...spec.options, ...values.flatMap(codesIn)])] };
}

/** A stored value as an answer is sent. */
export function wireOf(type: InputSpec["type"], value: unknown): unknown {
  if (type === "money") {
    const m = value as Money;
    return { amount_major: toDecimalString(m), currency: m.currency };
  }
  if (type === "single_select") return ownWordsIn(value) ? value : (codesIn(value)[0] ?? null);
  if (type === "multi_select") {
    const own = (Array.isArray(value) ? (value as unknown[]) : []).filter((v) => ownWordsIn(v));
    return [...codesIn(value), ...own];
  }
  return value;
}

interface Opened {
  question: ApplicableQuestion;
  spec: InputSpec;
  view: RecordsView;
  currency: string;
  words: BankWords;
  applicable: readonly ApplicableQuestion[];
  /** A list with rows, or one opened to get some: the ids its answer names, and its fields. */
  list: { ids: string[]; prefix: string; fields: EntityFieldSpec[] } | null;
  /** The one row opened, and the field pressed. */
  row: { id: string; field: string } | null;
}

/** The question, or the row, a fact opens; refused for one the owner didn't give. */
export async function openAnswer(
  profileId: string,
  key: string,
  locale: AppLocale,
): Promise<Opened> {
  const words = await loadBankWords(locale);
  const [applicable, view, currency] = await Promise.all([
    applicableQuestions(profileId),
    loadRecords(profileId),
    reportingCurrency(profileId),
  ]);
  const current = view.rows.find((r) => r.field_key === key);
  const said = current ? displaySourceKind(current.source) : "";
  // What Lex worked out and they said yes to is their answer too, so they can take it back.
  const theirs = said === "owner_input" || said === "conversation" || isConfirmed(current?.source);
  if (!current || !theirs) throw gone(key);

  const [, prefix, rowId, field] = ENTITY_KEY.exec(key) ?? [];
  const lists = rowLists(applicable, view);
  const found = rowId
    ? lists.find((l) => l.prefix === prefix && l.ids.includes(rowId))
    : lists.find((l) => l.question.writes_to === key);
  const question = found?.question ?? applicable.find((q) => q.writes_to === key);
  if (!question || (rowId && !found)) throw gone(key);
  const own = question.input as InputSpec;
  if (own.type === "file") throw gone(key);
  const base = { question, view, currency, words, applicable };
  if (own.type !== "entity_list" || !own.entity_schema) {
    return { ...base, spec: withChosen(own, [current.value]), list: null, row: null };
  }

  const ids = found?.ids ?? [];
  const at = question.writes_to.split(".")[0] ?? question.writes_to;
  const chosen = (f: string) => ids.map((id) => view.byKey.get(`${at}.${id}.${f}`)?.value);
  const row_fields =
    own.row_fields &&
    Object.fromEntries(
      Object.entries(own.row_fields).map(([f, o]) => [
        f,
        o.options
          ? { ...o, options: [...new Set([...o.options, ...chosen(f).flatMap(codesIn)])] }
          : o,
      ]),
    );
  const spec: InputSpec = row_fields ? { ...own, row_fields } : own;
  const fields = fieldsAsAsked(
    await loadEntityFields(
      own.entity_schema,
      (s) => optionsFor(profileId, s, words),
      currency,
      words,
    ),
    row_fields,
  );
  if (rowId && !fields.some((f) => f.key === field)) throw gone(key);
  return {
    ...base,
    spec,
    list: { ids: rowId ? [rowId] : ids, prefix: at, fields },
    row: rowId && field ? { id: rowId, field } : null,
  };
}

/** What a row's cell holds now. An offer's kind lives on its own row of the table. */
function cellNow(o: Opened, id: string, field: string): { status: FieldStatus; value: unknown } {
  const at = o.view.byKey.get(`${o.list!.prefix}.${id}.${field}`);
  if (at && at.status !== "unasked") return { status: at.status, value: at.value };
  // One filed without knowing its kind, or taken back, shows none (./offer-kind).
  const kind =
    o.list!.prefix === "offers" && field === "kind" && at === undefined
      ? o.view.entities.find((e) => e.id === id)?.kind
      : null;
  return kind
    ? { status: "answered", value: { code: kind } }
    : { status: at?.status ?? "unasked", value: null };
}

const wasEstimate = (o: Opened, key: string): boolean => {
  const r = o.view.rows.find((x) => x.field_key === key);
  return (
    r !== undefined &&
    displaySourceKind(r.source) === "owner_input" &&
    Number(r.confidence) === OWNER_ESTIMATE
  );
};

/** Open a fact of the record: its question with today's answer, or its row. */
export async function openChange(
  profileId: string,
  key: string,
  locale: AppLocale = "en",
): Promise<ChangeCard> {
  const o = await openAnswer(profileId, key, locale);
  const { question: q, view, list } = o;
  const question = await toIntakeQuestion(
    profileId,
    { ...q, input: o.spec },
    o.currency,
    undefined,
    o.words,
  );
  const current = view.byKey.get(key)!;
  const shown: Shown = {
    ids: list?.ids ?? [],
    at: view.rows.reduce((at, r) => (r.recorded_at > at ? r.recorded_at : at), ""),
  };
  if (!list || (list.ids.length === 0 && !holds(current.status))) {
    return {
      key,
      question,
      shown,
      now: holds(current.status)
        ? {
            kind: "value",
            wire: wireOf(o.spec.type, answerWithWords(key, view.byKey)),
            estimate: wasEstimate(o, key),
          }
        : current.status === "unknown"
          ? { kind: "unknown" }
          : { kind: "empty" },
    };
  }

  const rows: StoredRow[] = list.ids.map((id) => ({
    id,
    cells: Object.fromEntries(
      list.fields.flatMap((f) => {
        const now = cellNow(o, id, f.key);
        if (!holds(now.status)) return [];
        const wire = wireOf(f.input_type, now.value);
        return [[f.key, estimatedCell(wire, wasEstimate(o, `${list.prefix}.${id}.${f.key}`))]];
      }),
    ),
  }));
  const can_remove = o.row === null && rowsComeOff(q.writes_to);
  // With rows on it, a list is changed row by row; only an empty one is "None" or "Not sure".
  if (o.row || (rows.length > 0 && !can_remove)) delete question.allow_none;
  if (rows.length > 0) question.allow_unknown = false;
  return {
    key,
    question,
    shown,
    now: {
      kind: "rows",
      rows,
      words: o.row ? null : inWordsOf(current.value),
      field: o.row?.field ?? null,
      can_remove,
    },
  };
}

const write = async (
  profileId: string,
  key: string,
  f: { status: FieldStatus; value: unknown; confidence: number; note: string | null },
): Promise<void> => {
  const at = isoDateTime(new Date().toISOString());
  await writeField(
    profileId,
    createField<unknown>({
      id: fieldId(key),
      ...f,
      source: { kind: "owner_input" },
      observed_at: at,
      recorded_at: at,
    }),
  );
};
const noted = (note: string | null): string => [note, CHANGED].filter(Boolean).join("; ");

const backTo = (accountId: string, profileId: string, from: ChangeFrom): Promise<IntakeState> =>
  getIntakeState(accountId, profileId, from.back, from.section, from.locale ?? "en", {
    since: from.since,
  });

/** Save a changed answer: a value, "Not sure", or "None" on a list. */
export async function changeAnswer(
  accountId: string,
  profileId: string,
  opened: string,
  action: AnswerAction,
  from: ChangeFrom = {},
): Promise<IntakeState> {
  const o = await openAnswer(profileId, opened, from.locale ?? "en");
  const { question, spec, list } = o;
  if (action.kind === "skip" || action.kind === "reopen" || action.kind === "look_up" || o.row) {
    throw gone(opened);
  }
  const rows = list?.ids ?? [];
  if (rows.length > 0 && (action.kind !== "none" || !rowsComeOff(question.writes_to))) {
    throw gone(opened);
  }
  const options = await optionsFor(profileId, spec, o.words, question.id);
  const now = o.view.byKey.get(opened)!;
  const said = settle(
    spec,
    action,
    options,
    o.currency,
    now.status,
    suggestedNote(spec, action),
    ownWordsListed(answerWithWords(opened, o.view.byKey)),
  );
  const { question: into, settled: next } = whereItGoes(question, said, o.applicable, o.view);
  const key = into.writes_to;
  // "Not sure" chosen once more is a choice of its own, and counted (lib/intake/look-up).
  const notSure = next.status === "unknown";
  const same =
    !notSure &&
    next.status === now.status &&
    isDeepStrictEqual(next.value, now.value) &&
    // Said again with other words beside it, it says something new; with none, what was said stays.
    [null, saidBeside(now.note).said].includes(saidBeside(next.note).said) &&
    (next.basis === "estimate") === wasEstimate(o, key);
  if (!same) {
    notNewer(o, [key], from.shown);
    await write(profileId, key, {
      status: next.status,
      value: next.value,
      confidence: ownerConfidence(next.status, next.basis),
      note: notSure && now.status === "unknown" ? next.note : noted(next.note),
    });
    if (notSure) await noteNotSure(profileId, question);
    // Rows an earlier answer named go too: none of them comes back when this one changes.
    if (rowsComeOff(key))
      await takeRowsOff(profileId, o.view, key, rowsOfList(key, o.view.entities));
    if (key === "legal.country" && next.status === "answered") {
      await followCountry(accountId, next.value, o.currency);
    }
  }
  // The same words sent once more can still bring what they are nearest to.
  const choice = into.input as InputSpec;
  const offered =
    into === question ? options : await optionsFor(profileId, choice, o.words, into.id);
  await settleBeside({
    profileId,
    key,
    spec: choice,
    offered: offered.map((x) => x.code),
    value: next.value,
    sent: await nearestTold(profileId, choice, action),
  });
  return backTo(accountId, profileId, from);
}

type CellWrite = {
  id: string;
  field: string;
  status: FieldStatus;
  value: unknown;
  est: boolean;
  /** What its own words were read as nearest to. */
  nearest: NearestRead | null;
};

/** One sent cell against what is on file; null when it says the same. */
function cellChange(
  o: Opened,
  id: string,
  key: string,
  raw: unknown,
  first: boolean,
): CellWrite | null {
  const field = o.list!.fields.find((f) => f.key === key);
  if (!field) {
    throw new IntakeError(`unknown field "${key}"`, 422, "unknown_field", { field: key });
  }
  const at = `${o.list!.prefix}.${id}.${key}`;
  const now = cellNow(o, id, key);
  const { wire, estimate } = readCell(raw);
  let next: CellWrite;
  const gap = gapOfCell(raw);
  if (gap !== null) {
    // The field that names the row can't be emptied: a row is taken off whole.
    if (first) {
      throw new IntakeError(`${key} names the row`, 422, "needs_answer", { field: field.prompt });
    }
    next = { id, field: key, status: gap, value: null, est: false, nearest: null };
  } else {
    const c = coerceParsedValue(
      field.input,
      wire,
      field.options.map((x) => x.code),
      o.currency,
      ownWordsListed(answerWithWords(at, o.view.byKey)),
    );
    if (!c.ok) {
      throw new IntakeError(`${field.prompt}: ${c.reason}`, 422, c.code, {
        ...(c.values ?? {}),
        field: field.prompt,
      });
    }
    const unsure =
      (field.input_type === "single_select" || !first) &&
      valueSaysUnknown(field.input_type, c.value);
    next = {
      id,
      field: key,
      status: unsure ? "unknown" : "answered",
      value: unsure ? null : c.value,
      est: !unsure && basisOfAnswer(c.value, estimate) === "estimate",
      nearest: nearestSent(wire),
    };
  }
  if (
    holds(next.status) === holds(now.status) &&
    (holds(next.status) ? isDeepStrictEqual(next.value, now.value) : next.status === now.status) &&
    next.est === wasEstimate(o, at)
  ) {
    return null;
  }
  const source = o.view.rows.find((r) => r.field_key === at)?.source;
  const provider = measuredProvider(source);
  if (provider !== null) {
    const name = (PROVIDER_IDS as readonly string[]).includes(provider)
      ? getProvider(provider as ProviderId).label
      : provider;
    throw new IntakeError(`${at} is measured`, 409, "measured", { provider: name });
  }
  return next;
}

/**
 * Save changed rows. Each row sent with its id is one on file, with the cells
 * the person changed; one without is new; one shown and not sent is taken off,
 * where the list allows it. A cell not sent stays as it is, and so does a row
 * put on the list since it was opened. What someone else changed since then is
 * never written over: the save is refused, whole. `sent` is the list in the
 * person's own words (TASKS-TEDI 153): not sent, it stays as it is; with
 * words, a list may be left without a row.
 */
export async function changeRows(
  accountId: string,
  profileId: string,
  key: string,
  rows: readonly Record<string, unknown>[],
  from: ChangeFrom = {},
  sent?: unknown,
): Promise<IntakeState> {
  const o = await openAnswer(profileId, key, from.locale ?? "en");
  const { question, list } = o;
  if (!list || (o.row && sent !== undefined)) throw gone(key);
  const had = o.row ? null : inWordsOf(o.view.byKey.get(key)?.value);
  const words = o.row || sent === undefined ? had : wordsForList(o.spec, sent);
  if (!Array.isArray(rows) || rows.length < (words === null ? 1 : 0) || rows.length > 20) {
    throw new IntakeError("between 1 and 20 rows required", 422, "rows_range", { min: 1, max: 20 });
  }
  const kept: string[] = [];
  const added: Record<string, unknown>[] = [];
  const writes: CellWrite[] = [];
  // Everything is checked before anything is written.
  for (const { id, ...cells } of rows) {
    if (id === undefined) {
      added.push(cells);
      continue;
    }
    if (typeof id === "string" && !list.ids.includes(id) && from.shown?.ids.includes(id)) {
      throw changedSince(key);
    }
    if (typeof id !== "string" || !list.ids.includes(id) || kept.includes(id)) throw gone(key);
    kept.push(id);
    for (const [cell, raw] of Object.entries(cells)) {
      const first = cell === list.fields[0]?.key;
      const changed = cellChange(o, id, cell, raw, first);
      if (changed) writes.push(changed);
    }
  }
  const shown = from.shown?.ids ?? list.ids;
  const off = list.ids.filter((id) => shown.includes(id) && !kept.includes(id));
  const stay = list.ids.filter((id) => !off.includes(id));
  if ((o.row && added.length > 0) || (off.length > 0 && (o.row || !rowsComeOff(key)))) {
    throw gone(key);
  }
  if (stay.length + added.length > 20) {
    throw new IntakeError("at most 20 rows", 422, "rows_range", { min: 1, max: 20 });
  }
  const offKeys = [...o.view.byKey.keys()].filter((k) =>
    off.some((id) => k.startsWith(`${list.prefix}.${id}.`)),
  );
  const reworded = words !== had;
  notNewer(
    o,
    [
      ...writes.map((w) => `${list.prefix}.${w.id}.${w.field}`),
      ...offKeys,
      ...(reworded ? [key] : []),
    ],
    from.shown,
  );

  if (added.length > 0) {
    try {
      await writeEntityRows({
        profileId,
        question,
        schemaKey: o.spec.entity_schema!,
        fields: list.fields,
        rows: added,
        currency: o.currency,
        locale: from.locale ?? "en",
        keep: stay,
        words,
      });
    } catch (error) {
      const e = error as Error & Partial<Pick<IntakeError, "status" | "code" | "values">>;
      if (e.status !== 422) throw error;
      throw new IntakeError(e.message, 422, e.code ?? "invalid", e.values ?? {});
    }
  } else if (off.length > 0 || reworded) {
    await write(profileId, key, {
      status: "answered",
      value: listAnswer(stay, words),
      confidence: ownerConfidence("answered"),
      note: CHANGED,
    });
  }
  for (const w of writes) {
    const basis = w.est ? "estimate" : basisOfAnswer(w.value, false);
    await write(profileId, `${list.prefix}.${w.id}.${w.field}`, {
      status: w.status,
      value: w.value,
      confidence: ownerConfidence(w.status, basis),
      note: noted(basisNote(basis)),
    });
    const field = list.fields.find((f) => f.key === w.field)!;
    await settleBeside({
      profileId,
      key: `${list.prefix}.${w.id}.${w.field}`,
      spec: field.input,
      offered: field.options.map((x) => x.code),
      value: w.value,
      sent: w.nearest,
    });
    if (list.prefix === "offers" && w.field === "kind" && w.status === "answered") {
      await setOfferKind(w.id, codesIn(w.value)[0] ?? "");
    }
    if (list.prefix === "offers" && w.field === "price") {
      await workOutMargin(profileId, o, w, writes);
    }
    if (list.prefix === "offers" && w.field === MARGIN_FIELD) {
      await dropMarginAmount(profileId, o, w.id);
    }
  }
  await takeRowsOff(profileId, o.view, key, off);
  return backTo(accountId, profileId, from);
}

/** A margin given again, in percent, replaces the amount it was first given as: one margin, not two. */
async function dropMarginAmount(profileId: string, o: Opened, id: string): Promise<void> {
  const key = `offers.${id}.${MARGIN_AMOUNT_FIELD}`;
  if (!holds(o.view.byKey.get(key)?.status)) return;
  await write(profileId, key, {
    status: "not_applicable",
    value: null,
    confidence: 0,
    note: RESTATED,
  });
}

/**
 * A margin given in money, and shown as a share of the price, follows the
 * price (rule 6). A price it can't be worked out from leaves no share: one
 * worked out from the old price is no longer true.
 */
async function workOutMargin(
  profileId: string,
  o: Opened,
  price: CellWrite,
  writes: readonly CellWrite[],
): Promise<void> {
  const entity = `offers.${price.id}`;
  const amount = o.view.rows.find((r) => r.field_key === `${entity}.${MARGIN_AMOUNT_FIELD}`);
  const percent = o.view.byKey.get(`${entity}.${MARGIN_FIELD}`);
  const restated = writes.some((w) => w.id === price.id && w.field === MARGIN_FIELD);
  if (!amount || !holds(amount.status) || percent?.status === "answered" || restated) return;
  const margin = amount.value as Money;
  const reading = marginPercent(margin, holds(price.status) ? (price.value as Money) : null);
  if (!reading.ok) {
    if (percent?.status !== "inferred") return;
    await write(profileId, `${entity}.${MARGIN_FIELD}`, {
      status: "unasked",
      value: null,
      confidence: ownerConfidence("unasked"),
      note: NO_LONGER_WORKED_OUT,
    });
    return;
  }
  const inputs = Math.min(
    Number(amount.confidence),
    ownerConfidence("answered", price.est ? "estimate" : "stated"),
  );
  const at = isoDateTime(new Date().toISOString());
  await writeField(
    profileId,
    marginFact(entity, margin, price.value as Money, reading.percent, inputs, at),
  );
}
