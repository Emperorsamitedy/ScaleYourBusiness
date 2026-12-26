"use client";

// Entity-list sub-form — Session O (P0-68/69, §4.3). Compact repeating
// rows: core sub-fields always visible, "Add detail" reveals the rest per
// row, "Add another" beneath. Five products with names and prices in
// under ninety seconds is the design target — so core-first, no modal,
// Enter records the whole list.

import { useEffect, useRef, useState } from "react";
import { readFormFigure } from "@/lib/intake/amount-input";
import { estimatedCell } from "@/lib/intake/basis";
import { amountWire, rowCurrencyChoices } from "@/lib/intake/row-currency";
import { saysUnknown } from "@/lib/intake/said-words";
import type { AppLocale } from "@/lib/i18n/locales";
import type { EntityField, IntakeQuestion } from "@/lib/intake/types";
import { Explain } from "../Explain";
import type { Filled } from "../understand";
import { filledFrom, understand } from "../understand";
import { useIntakeWords } from "../words";
import { AmountChoice, settledDecimal } from "./AmountChoice";
import { ReadBack } from "./ReadBack";

type Row = Record<string, unknown>;

interface EntityListProps {
  question: IntakeQuestion;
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

/** Build the wire value for one sub-field from its raw input state (a figure: cellDecimal). */
function wireOf(field: EntityField, raw: string | boolean | string[]): unknown {
  if (raw === "" || raw === undefined || (Array.isArray(raw) && raw.length === 0)) return undefined;
  return field.input_type === "boolean" ? raw === true || raw === "yes" : raw;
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
      <span className="ix-sub-name" aria-hidden="true">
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
    case "single_select":
      return (
        <select
          className="ix-input ix-select"
          aria-label={field.prompt}
          value={typeof value === "string" ? value : ""}
          onChange={(e) => onChange(e.target.value)}
        >
          <option value="">{tr("entity.choose", { prompt: field.prompt })}</option>
          {field.options.map((o) => (
            <option key={o.code} value={o.code}>
              {o.label}
            </option>
          ))}
        </select>
      );
    case "multi_select": {
      const selected = Array.isArray(value) ? value : [];
      return (
        <div className="ix-chips" role="group" aria-label={field.prompt}>
          {field.options.map((o) => {
            const on = selected.includes(o.code);
            return (
              <button
                key={o.code}
                type="button"
                className="ix-chip"
                aria-pressed={on}
                onClick={() =>
                  onChange(on ? selected.filter((c) => c !== o.code) : [...selected, o.code])
                }
              >
                {o.label}
              </button>
            );
          })}
        </div>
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
  const [words, setWords] = useState<{ said: string; state: "reading" | "failed" } | null>(null);
  const now = useRef(typed);
  now.current = typed;

  const readWords = async (): Promise<void> => {
    if (figure.kind !== "unreadable" || saysUnknown(typed) || words?.said === typed) return;
    setWords({ said: typed, state: "reading" });
    const out = await understand(questionId, field.key, typed.trim());
    if (now.current !== typed) return;
    const next = filledFrom(out, typed.trim(), { currency: currency ?? field.currency, locale });
    if (next === null) {
      setWords({ said: typed, state: "failed" });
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
          {words.state === "reading" ? tr("typed.reading") : tr("amount.unreadable")}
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

export function EntityListControl({ question, onRowsChange, onRequestSubmit }: EntityListProps) {
  const { tr, locale } = useIntakeWords();
  const fields = question.entity_fields ?? [];
  const core = fields.filter((f) => f.priority === "core");
  const rest = fields.filter((f) => f.priority !== "core");
  const anchor = core[0] ?? fields[0];

  const [rows, setRows] = useState<Record<string, string | boolean | string[]>[]>([{}]);
  const [detailOpen, setDetailOpen] = useState<Set<number>>(new Set());
  const firstInput = useRef<HTMLDivElement>(null);

  useEffect(() => {
    firstInput.current?.querySelector("input")?.focus({ preventScroll: true });
  }, []);

  const report = (nextRows: Record<string, string | boolean | string[]>[]): void => {
    const valid = nextRows.filter((r) => {
      const v = anchor ? r[anchor.key] : undefined;
      return typeof v === "string" ? v.trim() !== "" : v !== undefined;
    });
    let unread = false;
    const wires = valid.map((r) => {
      const out: Row = {};
      for (const f of fields) {
        const raw = r[f.key];
        if (raw === undefined) continue;
        if (isFigure(f)) {
          const wire = figureWire(f, r, locale);
          if (wire === null) unread = true;
          if (wire !== null && wire !== undefined) out[f.key] = wire;
          continue;
        }
        const wire = wireOf(f, raw);
        if (wire !== undefined) out[f.key] = wire;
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

  const setCell = (i: number, key: string, v: string | boolean | string[]): void => {
    setRows((prev) => prev.map((r, idx) => (idx === i ? { ...r, [key]: v } : r)));
  };

  return (
    <div className="ix-entities" ref={firstInput}>
      {rows.map((row, i) => (
        <div className="ix-entity" key={i}>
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
            {rest.length > 0 && (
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
            {rows.length > 1 && (
              <button
                type="button"
                className="ix-link"
                aria-label={tr("entity.removeRow", { row: i + 1 })}
                onClick={() => setRows((prev) => prev.filter((_, idx) => idx !== i))}
              >
                {tr("entity.remove")}
              </button>
            )}
          </div>
        </div>
      ))}
      <button
        type="button"
        className="ix-link ix-add"
        disabled={rows.length >= 20}
        onClick={() => setRows((prev) => [...prev, {}])}
      >
        {tr("entity.addRow")}
      </button>
    </div>
  );
}

export type { Row as EntityRow };
