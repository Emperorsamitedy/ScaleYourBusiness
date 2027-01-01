"use client";

// Entity-list sub-form — Session O (P0-68/69, §4.3). Compact repeating
// rows: core sub-fields always visible, "Add detail" reveals the rest per
// row, "Add another" beneath. Five products with names and prices in
// under ninety seconds is the design target — so core-first, no modal,
// Enter records the whole list.

import { useEffect, useRef, useState } from "react";
import { readFormFigure, typedDecimal } from "@/lib/intake/amount-input";
import { estimatedCell, gapCell, readCell } from "@/lib/intake/basis";
import { amountWire, rowCurrencyChoices } from "@/lib/intake/row-currency";
import { saysUnknown } from "@/lib/intake/said-words";
import { MAX_OWN_WORDS, OTHER_CODE, ownWordsIn, tidyWords } from "@/lib/core/enum-value";
import { ownAnswer, plainly, saysAnything } from "@/lib/intake/own-answer";
import type { AppLocale } from "@/lib/i18n/locales";
import type { EntityField, IntakeQuestion, StoredRow } from "@/lib/intake/types";
import type { TypedReading } from "@/lib/parser/read-typed";
import { Explain } from "../Explain";
import { anchorOf } from "../in-words";
import type { Filled, OwnRead } from "../understand";
import {
  filledFrom,
  offerOf,
  ownReadFrom,
  unclearKey,
  understand,
  withNearest,
} from "../understand";
import { useIntakeWords } from "../words";
import { AmountChoice, settledDecimal } from "./AmountChoice";
import { OwnOffer } from "./OwnAnswer";
import { ReadBack } from "./ReadBack";

type Row = Record<string, unknown>;

/** Rows on file, opened to change (TASKS-TEDI 73). */
export interface StoredRows {
  rows: readonly StoredRow[];
  /** One row was opened, at this field: only it is shown, whole. */
  field: string | null;
  /** Rows on file can be taken off the list. */
  canRemove: boolean;
}

interface EntityListProps {
  question: IntakeQuestion;
  start?: StoredRows | undefined;
  /**
   * Fires on every edit with the buildable wire rows (empty = invalid), and
   * whether one of them still holds a figure that isn't settled.
   */
  onRowsChange: (rows: Row[], unread: boolean) => void;
  /** Enter inside a row asks the card to record the whole list. */
  onRequestSubmit: () => void;
}

/** A figure's settled reading, carried beside the typed text: "1.200" plus which one was meant. */
const PICK = "\u0000";

/** Where a row keeps the currency picked for one of its amounts (rule 1, S5). */
const currencyKey = (fieldKey: string): string => `${fieldKey}\u0000currency`;

/** Where a row keeps the reading of a hedged figure ("about 40"), while the box still holds it. */
const estimateKey = (fieldKey: string): string => `${fieldKey}\u0000estimate`;

/**
 * A choice's own words, as its cell holds them (TASKS-TEDI 100): typed and not
 * read yet, or kept as they are because no option says them.
 */
const TYPED = "\u0000own:";
const KEPT = "\u0000kept:";
/** Pure: the words of a cell, and whether they are settled; null for a code. */
export function ownCell(raw: unknown): { words: string; kept: boolean } | null {
  if (typeof raw !== "string") return null;
  if (raw.startsWith(KEPT)) return { words: raw.slice(KEPT.length), kept: true };
  return raw.startsWith(TYPED) ? { words: raw.slice(TYPED.length), kept: false } : null;
}

/** The amount's currency, picked beside the box; the reporting currency first. */
function CurrencyPick({
  field,
  value,
  onChange,
}: {
  field: EntityField;
  value: string | undefined;
  onChange: (code: string) => void;
}) {
  const reporting = field.currency;
  if (reporting === "") return null;
  return (
    <select
      className="ix-note ix-currency"
      aria-label={`${field.prompt}: currency`}
      value={value ?? reporting}
      onChange={(e) => onChange(e.target.value)}
    >
      {rowCurrencyChoices(reporting).map((c) => (
        <option key={c} value={c}>
          {c}
        </option>
      ))}
    </select>
  );
}

const isFigure = (field: EntityField): boolean =>
  field.input_type === "number" || field.input_type === "money";

/**
 * A figure's cell, read as the form reads every figure (lib/intake/amount-input):
 * its decimal; undefined when it is left out, which "not sure" is too; null
 * while it can't be read or its reading isn't picked, and then the list isn't
 * sent, since it would go without it.
 */
export function cellDecimal(
  field: Pick<EntityField, "input_type" | "currency">,
  raw: string,
  currency: string | undefined,
  locale: AppLocale,
): string | null | undefined {
  const [typed = "", picked = null] = raw.split(PICK);
  if (typed.trim() === "" || saysUnknown(typed)) return undefined;
  const code = field.input_type === "money" ? (currency ?? field.currency) : null;
  return settledDecimal(readFormFigure(typed, code, locale), picked);
}

/**
 * A figure's cell as the row sends it: undefined when it is left out, null
 * while it isn't settled. One read from hedged words goes as an estimate,
 * until the person changes the box (TASKS-TEDI 45).
 */
export function figureWire(
  field: EntityField,
  row: Readonly<Record<string, unknown>>,
  locale: AppLocale,
): unknown {
  const raw = String(row[field.key] ?? "");
  const currency = currencyOf(row, field.key);
  const decimal = cellDecimal(field, raw, currency, locale);
  if (decimal === null || decimal === undefined) return decimal;
  const wire =
    field.input_type === "money"
      ? amountWire(decimal, currency ?? null, field.currency)
      : Number(decimal);
  return estimatedCell(wire, row[estimateKey(field.key)] === raw);
}

/**
 * Build the wire value for one sub-field from its raw input state (a figure:
 * cellDecimal). Null while a choice's own words are still to be read.
 */
export function wireOf(
  field: Pick<EntityField, "input_type">,
  raw: string | boolean | string[],
): unknown {
  const own = ownCell(raw);
  if (own) return tidyWords(own.words) === "" ? undefined : own.kept ? ownAnswer(own.words) : null;
  if (Array.isArray(raw)) {
    const parts = raw
      .map((c) => (ownCell(c) ? wireOf(field, c) : c))
      .filter((c) => c !== undefined);
    return parts.length === 0 ? undefined : parts.includes(null) ? null : parts;
  }
  if (raw === "" || raw === undefined) return undefined;
  return field.input_type === "boolean" ? raw === true || raw === "yes" : raw;
}

type Cells = Record<string, string | boolean | string[]>;

/** Where a row on file keeps its id. */
const ID = "\u0000id";
const idOf = (row: Cells): string | null => (typeof row[ID] === "string" ? row[ID] : null);

/** Pure: a row on file as its boxes hold it, each figure as the box itself reads it back. */
export function cellsOf(row: StoredRow, fields: readonly EntityField[], locale: AppLocale): Cells {
  const cells: Cells = { [ID]: row.id };
  for (const f of fields) {
    if (!(f.key in row.cells)) continue;
    const { wire, estimate } = readCell(row.cells[f.key]);
    if (f.input_type === "money") {
      const m = wire as { amount_major: string; currency: string };
      cells[f.key] = typedDecimal(m.amount_major, locale);
      cells[currencyKey(f.key)] = m.currency;
    } else if (f.input_type === "number") {
      cells[f.key] = typedDecimal(String(wire), locale);
    } else {
      const cell = (w: unknown) => {
        const own = ownWordsIn(w);
        return own === null ? w : `${KEPT}${own}`;
      };
      cells[f.key] = (Array.isArray(wire) ? wire.map(cell) : cell(wire)) as Cells[string];
    }
    if (estimate) cells[estimateKey(f.key)] = cells[f.key]!;
  }
  return cells;
}

/**
 * Pure: what a cell of a row on file sends when its box holds nothing to send:
 * "not sure" is that answer, a box emptied is one left out, and a box that was
 * empty all along says nothing.
 */
export function clearedCell(had: boolean, typed: unknown): unknown {
  if (typeof typed === "string" && saysUnknown(typed)) return gapCell("unknown");
  return had ? gapCell("skipped") : undefined;
}

/**
 * Pure: what a cell of a row on file sends: undefined when its box says what it
 * said when it was opened, so nobody's newer value is written over and an
 * estimate stays one; null while a figure in it isn't settled.
 */
export function storedCell(f: EntityField, row: Cells, had: Cells, locale: AppLocale): unknown {
  const raw = row[f.key];
  const said = (r: Cells) => JSON.stringify([r[f.key], isFigure(f) ? currencyOf(r, f.key) : null]);
  if (raw === undefined || said(row) === said(had)) return undefined;
  const wire = isFigure(f) ? figureWire(f, row, locale) : wireOf(f, raw);
  return wire === undefined || (typeof wire === "string" && wire.trim() === "")
    ? clearedCell(f.key in had, raw)
    : wire;
}

interface SubFieldProps {
  questionId: string;
  field: EntityField;
  value: string | boolean | string[];
  onChange: (v: string | boolean | string[]) => void;
  onEnter: () => void;
  currency?: string | undefined;
  onCurrency?: ((code: string) => void) | undefined;
  onEstimate: (text: string) => void;
}

/**
 * A field's box, with its "i" where the bank has words for it (TASKS-TEDI 40).
 * The name is drawn on a phone only, above the box, where it reads whole
 * (app/explain.css); on a wider screen the box carries it as its hint.
 */
export function SubField(props: SubFieldProps) {
  const { tr } = useIntakeWords();
  const { help, prompt } = props.field;
  const box = (
    <>
      <span className="ix-sub-name" aria-hidden="true" data-field={props.field.key}>
        {prompt}
      </span>
      <SubFieldBox {...props} />
    </>
  );
  if (!help)
    return (
      <div className="ix-sub-ask">
        <div className="ask-row">{box}</div>
      </div>
    );
  return (
    <Explain text={help} label={tr("entity.explain", { prompt })} className="ix-sub-ask">
      {box}
    </Explain>
  );
}

function SubFieldBox({
  questionId,
  field,
  value,
  onChange,
  onEnter,
  currency,
  onCurrency,
  onEstimate,
}: SubFieldProps) {
  const { tr } = useIntakeWords();
  const enter = (e: React.KeyboardEvent): void => {
    if (e.key === "Enter") {
      e.preventDefault();
      onEnter();
    }
  };
  switch (field.input_type) {
    case "single_select": {
      const select = (
        <select
          className="ix-input ix-select"
          aria-label={field.prompt}
          value={ownCell(value) ? TYPED : typeof value === "string" ? value : ""}
          onChange={(e) =>
            // "Other" is said in words: it opens their box.
            onChange(field.own_words && e.target.value === OTHER_CODE ? TYPED : e.target.value)
          }
        >
          <option value="">{tr("entity.choose", { prompt: field.prompt })}</option>
          {field.options.map((o) => (
            <option key={o.code} value={o.code}>
              {o.label}
            </option>
          ))}
          {field.own_words && <option value={TYPED}>{tr("own.choose")}</option>}
        </select>
      );
      return field.own_words ? (
        <OwnWords
          questionId={questionId}
          field={field}
          value={value}
          onChange={onChange}
          onEnter={enter}
        >
          {select}
        </OwnWords>
      ) : (
        select
      );
    }
    case "multi_select": {
      const selected = Array.isArray(value) ? value : [];
      const chips = (
        <div className="ix-chips" role="group" aria-label={field.prompt}>
          {field.options.map((o) => {
            const on = selected.includes(o.code);
            return (
              <button
                key={o.code}
                type="button"
                className="ix-chip"
                aria-pressed={on}
                onClick={() => {
                  if (on) return onChange(selected.filter((c) => c !== o.code));
                  if (!field.own_words || o.code !== OTHER_CODE) {
                    return onChange([...selected, o.code]);
                  }
                  // "Other" is said in words: it opens their box.
                  if (!selected.some((c) => ownCell(c))) onChange([...selected, TYPED]);
                }}
              >
                {o.label}
              </button>
            );
          })}
          {field.own_words && (
            <button
              type="button"
              className="ix-chip"
              aria-pressed={selected.some((c) => ownCell(c))}
              onClick={() =>
                onChange(
                  selected.some((c) => ownCell(c))
                    ? selected.filter((c) => !ownCell(c))
                    : [...selected, TYPED],
                )
              }
            >
              {tr("own.choose")}
            </button>
          )}
        </div>
      );
      return field.own_words ? (
        <OwnWords
          questionId={questionId}
          field={field}
          value={value}
          onChange={onChange}
          onEnter={enter}
        >
          {chips}
        </OwnWords>
      ) : (
        chips
      );
    }
    case "boolean":
      return (
        <select
          className="ix-input ix-select"
          aria-label={field.prompt}
          value={value === true ? "yes" : value === false ? "no" : ""}
          onChange={(e) => onChange(e.target.value === "yes")}
        >
          <option value="">{tr("entity.choose", { prompt: field.prompt })}</option>
          <option value="yes">{tr("question.yes")}</option>
          <option value="no">{tr("question.no")}</option>
        </select>
      );
    case "long_text":
      return (
        <input
          className="ix-input"
          type="text"
          placeholder={field.prompt}
          aria-label={field.prompt}
          value={typeof value === "string" ? value : ""}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={enter}
        />
      );
    case "money":
    case "number":
      return (
        <FigureField
          questionId={questionId}
          field={field}
          value={value}
          onChange={onChange}
          onEnter={enter}
          currency={currency}
          onCurrency={onCurrency}
          onEstimate={onEstimate}
        />
      );
    default:
      return (
        <input
          className="ix-input"
          type="text"
          placeholder={field.prompt}
          aria-label={field.prompt}
          value={typeof value === "string" ? value : ""}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={enter}
        />
      );
  }
}

/**
 * A row's choice with a box for words no option says (TASKS-TEDI 100). They are
 * read when the person leaves the box, and are the answer whatever was read: an
 * option that says the same is offered under them (TASKS-TEDI 152).
 */
function OwnWords({
  questionId,
  field,
  value,
  onChange,
  onEnter,
  children,
}: {
  questionId: string;
  field: EntityField;
  value: string | boolean | string[];
  onChange: (v: string | string[]) => void;
  onEnter: (e: React.KeyboardEvent) => void;
  /** The options themselves. */
  children: React.ReactNode;
}) {
  const { tr, locale } = useIntakeWords();
  const cells = Array.isArray(value) ? value : null;
  const own = ownCell(cells ? cells.find((c) => ownCell(c)) : value);
  const codes = cells?.filter((c) => !ownCell(c)) ?? [];
  const [reading, setReading] = useState(false);
  /** The option the words were read as, while the box still holds them. */
  const [offer, setOffer] = useState<OwnRead | null>(null);
  /** The words that couldn't be read just now. */
  const [unread, setUnread] = useState<string | null>(null);
  const asked = useRef<string | null>(null);
  const cell = JSON.stringify(value);
  const now = useRef(cell);
  now.current = cell;

  const set = (words: string, kept: boolean): void => {
    const next = `${kept ? KEPT : TYPED}${words}`;
    onChange(cells ? [...codes, next] : next);
  };
  const readWords = async (): Promise<void> => {
    if (!own || own.kept) return;
    const words = tidyWords(own.words);
    if (!saysAnything(words) || words.length > MAX_OWN_WORDS || asked.current === cell) return;
    asked.current = cell;
    const plain = plainly(field.input_type, words, field.options);
    if (!plain) setReading(true);
    const out = plain ?? (await understand(questionId, field.key, words, true));
    setReading(false);
    asked.current = null;
    if (now.current !== cell) return;
    const found = ownReadFrom(out, words, field.options, codes, locale);
    // An option by its own name is that option.
    if (plain && found) return take(found);
    // "Not sure" itself is kept as said, and recorded as not known; beside ticks it adds nothing.
    if (plain && codes.length > 0) onChange(codes);
    else set(words, true);
    if (out.kind === "unread") setUnread(words);
    setOffer(found);
  };
  const take = (read: OwnRead): void => {
    setOffer(null);
    if (!cells) onChange(read.codes[0]!);
    else {
      const ticked = new Set([...codes, ...read.codes]);
      onChange([...ticked, ...(read.whole ? [] : [`${KEPT}${read.words}`])]);
    }
  };
  const offered = offerOf(offer, codes);

  return (
    <span className="ix-sub-own">
      {children}
      {own && (
        <input
          className="ix-input"
          type="text"
          autoFocus={own.words === ""}
          autoComplete="off"
          placeholder={tr("own.placeholder")}
          aria-label={`${field.prompt}: ${tr("own.choose")}`}
          value={own.words}
          onChange={(e) => set(e.target.value, false)}
          onBlur={() => void readWords()}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Enter") void readWords();
            onEnter(e);
          }}
        />
      )}
      {reading && (
        <p className="ix-note" role="status">
          {tr("typed.reading")}
        </p>
      )}
      {own && tidyWords(own.words).length > MAX_OWN_WORDS && (
        <p className="ix-err" role="alert">
          {tr("own.tooLong", { limit: MAX_OWN_WORDS })}
        </p>
      )}
      {unread !== null && own?.kept === true && own.words === unread && (
        <p className="ix-note" role="status">
          {tr("own.unreadRow")}
        </p>
      )}
      {offered && own?.kept === true && own.words === offered.words && (
        <OwnOffer read={offered} onTake={() => take(offered)} onKeep={() => setOffer(null)} />
      )}
    </span>
  );
}

/**
 * L-2: a row figure in the person's writing, with the "which did you mean?"
 * when it reads two ways. Words plain code can't read are read when the
 * person leaves the box, and put back in it to check (TASKS-TEDI 45).
 */
function FigureField({
  questionId,
  field,
  value,
  onChange,
  onEnter,
  currency,
  onCurrency,
  onEstimate,
}: {
  questionId: string;
  field: EntityField;
  value: string | boolean | string[];
  onChange: (v: string) => void;
  onEnter: (e: React.KeyboardEvent) => void;
  currency?: string | undefined;
  onCurrency?: ((code: string) => void) | undefined;
  /** The words hedged: this text in the box is an estimate. */
  onEstimate: (text: string) => void;
}) {
  const { tr, locale } = useIntakeWords();
  const [typed = "", picked = null] = (typeof value === "string" ? value : "").split(PICK);
  const money = field.input_type === "money";
  const figure = readFormFigure(typed, money ? (currency ?? field.currency) : null, locale);
  const [filled, setFilled] = useState<Filled | null>(null);
  /** The words being read, or the ones that couldn't be. */
  const [words, setWords] = useState<{ said: string; out: TypedReading | null } | null>(null);
  const now = useRef(typed);
  now.current = typed;

  const readWords = async (): Promise<void> => {
    if (figure.kind !== "unreadable" || saysUnknown(typed) || words?.said === typed) return;
    setWords({ said: typed, out: null });
    const out = await understand(questionId, field.key, typed.trim());
    if (now.current !== typed) return;
    const next = filledFrom(out, typed.trim(), { currency: currency ?? field.currency, locale });
    if (next === null) {
      setWords({ said: typed, out });
      return;
    }
    setWords(null);
    setFilled(next);
    if (next.currency !== null) onCurrency?.(next.currency);
    if (next.estimate) onEstimate(next.text);
    onChange(next.text);
  };

  return (
    <span className="ix-sub-money">
      <input
        className="ix-input"
        type="text"
        inputMode="decimal"
        placeholder={field.prompt}
        aria-label={field.prompt}
        value={typed}
        onChange={(e) => onChange(e.target.value)}
        onBlur={() => void readWords()}
        onKeyDown={(e) => {
          if (e.key === "Enter") void readWords();
          onEnter(e);
        }}
      />
      {money && <CurrencyPick field={field} value={currency} onChange={(c) => onCurrency?.(c)} />}
      <AmountChoice
        reading={figure}
        picked={picked}
        onPick={(d) => onChange(`${typed}${PICK}${d}`)}
        locale={locale}
      />
      {words !== null && words.said === typed && (
        <p className="ix-note" role="status">
          {words.out === null ? tr("typed.reading") : tr(unclearKey(words.out))}
        </p>
      )}
      <ReadBack filled={filled} text={typed} row />
    </span>
  );
}

function currencyOf(row: Record<string, unknown>, fieldKey: string): string | undefined {
  const v = row[currencyKey(fieldKey)];
  return typeof v === "string" ? v : undefined;
}

export function EntityListControl({
  question,
  start,
  onRowsChange,
  onRequestSubmit,
}: EntityListProps) {
  const { tr, locale } = useIntakeWords();
  const fields = question.entity_fields ?? [];
  const oneRow = start?.field != null;
  const anchor = anchorOf(fields);
  // Where no field is asked at once, the one that names the row is; the rest is its detail.
  const asked = fields.filter((f) => f.priority === "core");
  const core = asked.length > 0 || !anchor ? asked : [anchor];
  const rest = fields.filter((f) => !core.includes(f));

  const [first] = useState<Cells[]>(() =>
    start && start.rows.length > 0 ? start.rows.map((r) => cellsOf(r, fields, locale)) : [{}],
  );
  const [rows, setRows] = useState<Cells[]>(first);
  const [detailOpen, setDetailOpen] = useState<Set<number>>(new Set(oneRow ? [0] : []));
  const firstInput = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const box = firstInput.current;
    // Its prompt is on top of the card; a field pressed further down is brought into view.
    const pressed = start?.field
      ? box?.querySelector(`[data-field="${start.field}"]`)?.closest(".ix-sub-ask")
      : box;
    pressed
      ?.querySelector<HTMLElement>(start ? "input, select, button.ix-chip" : "input")
      ?.focus({ preventScroll: true });
    if (!start?.field || !pressed) return;
    // After the stage has placed the card (IntakeStage useStayingQuestion).
    const later = window.setTimeout(() =>
      pressed.scrollIntoView({ block: "center", behavior: "instant" }),
    );
    return () => window.clearTimeout(later);
  }, []);

  const report = (nextRows: Cells[]): void => {
    const named = (r: Cells): boolean => {
      const v = anchor ? r[anchor.key] : undefined;
      const own = ownCell(v);
      if (own) return own.words.trim() !== "";
      return typeof v === "string" ? v.trim() !== "" : v !== undefined;
    };
    const valid = nextRows.filter((r) => idOf(r) !== null || named(r));
    // A row on file keeps the field that names it: emptied, the list isn't sent, nor words without it.
    if (valid.some((r) => !named(r) && named(first.find((x) => idOf(x) === idOf(r)) ?? {}))) {
      onRowsChange([], true);
      return;
    }
    // Something about a row nobody named: without its name it would be dropped, words or not.
    const told = (r: Cells): boolean =>
      fields.some((f) => {
        const v = r[f.key];
        return typeof v === "string"
          ? v.trim() !== ""
          : Array.isArray(v)
            ? v.length > 0
            : v != null;
      });
    if (valid.length === 0 && nextRows.some(told)) {
      onRowsChange([], true);
      return;
    }
    let unread = false;
    const wires = valid.map((r) => {
      const id = idOf(r);
      const had = id === null ? undefined : first.find((x) => idOf(x) === id);
      const out: Row = id === null ? {} : { id };
      for (const f of fields) {
        const raw = r[f.key];
        if (raw === undefined) continue;
        if (had) {
          const cell = storedCell(f, r, had, locale);
          if (cell === null) unread = true;
          else if (cell !== undefined) out[f.key] = withNearest(question.id, f.key, cell);
          continue;
        }
        if (isFigure(f)) {
          const wire = figureWire(f, r, locale);
          if (wire === null) unread = true;
          if (wire !== null && wire !== undefined) out[f.key] = wire;
          continue;
        }
        const wire = wireOf(f, raw);
        if (wire === null) unread = true;
        else if (wire !== undefined) out[f.key] = withNearest(question.id, f.key, wire);
      }
      return out;
    });
    onRowsChange(wires, unread);
  };

  const submit = (): void => onRequestSubmit();

  // Tell the parent after the rows change, never from inside a state
  // update (React forbids a parent setState during this one's render), and
  // for every change — removing a row included. Not on mount: nothing has
  // been typed yet, and the parent's "nothing typed" stays null.
  const mounted = useRef(false);
  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    report(rows);
  }, [rows]);

  // An empty list on file that can be "None" may be left without a row again.
  const mayEmpty = start?.canRemove === true && question.allow_none === true;
  const removable = (row: Cells): boolean =>
    !oneRow && (idOf(row) === null || start?.canRemove === true) && (rows.length > 1 || mayEmpty);

  const setCell = (i: number, key: string, v: string | boolean | string[]): void => {
    setRows((prev) => prev.map((r, idx) => (idx === i ? { ...r, [key]: v } : r)));
  };

  return (
    <div className={start ? "ix-entities stored" : "ix-entities"} ref={firstInput}>
      {rows.map((row, i) => (
        <div className="ix-entity" key={idOf(row) ?? i}>
          <div className="ix-entity-grid">
            {core.map((f) => (
              <SubField
                key={f.key}
                questionId={question.id}
                field={f}
                value={row[f.key] ?? (f.input_type === "multi_select" ? [] : "")}
                onChange={(v) => setCell(i, f.key, v)}
                onEnter={submit}
                currency={currencyOf(row, f.key)}
                onCurrency={(c) => setCell(i, currencyKey(f.key), c)}
                onEstimate={(t) => setCell(i, estimateKey(f.key), t)}
              />
            ))}
          </div>
          {detailOpen.has(i) && (
            <div className="ix-entity-grid detail">
              {rest.map((f) => (
                <SubField
                  key={f.key}
                  questionId={question.id}
                  field={f}
                  value={row[f.key] ?? (f.input_type === "multi_select" ? [] : "")}
                  onChange={(v) => setCell(i, f.key, v)}
                  onEnter={submit}
                  currency={currencyOf(row, f.key)}
                  onCurrency={(c) => setCell(i, currencyKey(f.key), c)}
                  onEstimate={(t) => setCell(i, estimateKey(f.key), t)}
                />
              ))}
            </div>
          )}
          <div className="ix-entity-actions">
            {rest.length > 0 && !oneRow && (
              <button
                type="button"
                className="ix-link"
                aria-expanded={detailOpen.has(i)}
                onClick={() =>
                  setDetailOpen((prev) => {
                    const next = new Set(prev);
                    if (next.has(i)) next.delete(i);
                    else next.add(i);
                    return next;
                  })
                }
              >
                {detailOpen.has(i) ? tr("entity.hideDetail") : tr("entity.addDetail")}
              </button>
            )}
            {removable(row) && (
              <button
                type="button"
                className="ix-link"
                aria-label={tr("entity.removeRow", { row: i + 1 })}
                onClick={() => {
                  setRows((prev) => prev.filter((_, idx) => idx !== i));
                  setDetailOpen(new Set());
                }}
              >
                {tr("entity.remove")}
              </button>
            )}
          </div>
        </div>
      ))}
      {!oneRow && (
        <button
          type="button"
          className="ix-link ix-add"
          disabled={rows.length >= 20}
          onClick={() => setRows((prev) => [...prev, {}])}
        >
          {tr("entity.addRow")}
        </button>
      )}
    </div>
  );
}

export type { Row as EntityRow };
