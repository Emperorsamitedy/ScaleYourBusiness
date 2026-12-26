"use client";

// Money (owner design intake-v2): a ruled "EXACT  € [ 0.00 ]" box with
// the currency's mark from components/sheet/num.ts (the profile's own
// reporting currency), live thousands separation that never fights the
// caret, and the §8.1 honesty device: a "This is an estimate" toggle.
//
// The design prints a unit after the field ("per order"). The bank's
// money questions carry no unit, so none is printed. Nor are range tiles
// ("Under €6", "€6–€9") drawn: the bank carries no per-question ranges,
// and inventing buckets would put numbers on screen nothing backs. The
// measured reference ruler lives in QuestionCard, from already_read.
//
// L-2: in English the box groups as it always did. In another language it
// takes the figure as the person writes it ("1.234,56", "1 234,56"); a
// figure that reads two ways ("1.200") is asked about, never guessed
// (AmountChoice). Words stay as typed in every language: "free" is 0, and
// what lib/intake/amount-input can't read goes to Next (TASKS-TEDI 44, 45).

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { useTranslations } from "next-intl";
import { readFormFigure } from "@/lib/intake/amount-input";
import { amountWire, rowCurrencyChoices } from "@/lib/intake/row-currency";
import { num } from "../../sheet/num";
import { currencyMark } from "../record";
import { useIntakeWords } from "../words";
import { AmountChoice, settledDecimal } from "./AmountChoice";
import { ReadBack } from "./ReadBack";
import type { ControlChange, ControlProps } from "./shared";

/** "1234567.5" → "1,234,567.5" (integer part grouped, decimals kept). */
function group(intPart: string, decPart: string | undefined): string {
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return decPart === undefined ? grouped : `${grouped}.${decPart}`;
}

/** Normalize typed input: digits and at most one dot with two decimals. */
function parse(raw: string): { intPart: string; decPart: string | undefined } {
  const clean = raw.replace(/[^\d.]/g, "");
  const m = /^(\d*)(?:\.(\d{0,2}))?/.exec(clean);
  return { intPart: m?.[1] ?? "", decPart: m?.[2] };
}

export function MoneyControl({
  question,
  onChange,
  onCommit,
  filled,
  afterRows = false,
}: ControlProps & { afterRows?: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  const caretRef = useRef<number | null>(null);
  const [display, setDisplay] = useState(filled?.text ?? "");
  const [estimate, setEstimate] = useState(filled?.estimate ?? false);
  const [picked, setPicked] = useState<string | null>(null);
  // Rule 1 (audit S5): the amount's own currency, the reporting one first.
  const [currency, setCurrency] = useState(filled?.currency ?? question.currency);
  const { locale } = useIntakeWords();
  const t = useTranslations("intake.amount");
  const local = locale !== "en";

  // With option rows above, focus stays off the field so the number keys
  // can pick a row; alone, the field takes focus.
  useEffect(() => {
    if (!afterRows) ref.current?.focus({ preventScroll: true });
  }, [afterRows]);

  // A reading put back in the box counts as typed, so Next records it as it stands.
  useEffect(() => {
    if (filled) onChange(changeOf(filled.text));
    // Once, on mount: it is a starting point, not a value to keep re-applying.
  }, []);

  // Restore the caret after React re-renders the formatted value.
  useLayoutEffect(() => {
    if (caretRef.current !== null && ref.current) {
      ref.current.setSelectionRange(caretRef.current, caretRef.current);
      caretRef.current = null;
    }
  }, [display]);

  const changeOf = (
    typed: string,
    over: { choice?: string | null; code?: string; estimate?: boolean } = {},
  ): ControlChange => {
    const code = over.code ?? currency;
    const base = { estimate: over.estimate ?? estimate };
    const read = readFormFigure(typed, code, locale);
    if (read.kind === "unreadable") return { ...base, wire: null, raw: typed };
    const decimal = settledDecimal(read, over.choice === undefined ? picked : over.choice);
    return {
      ...base,
      wire: decimal === null ? null : amountWire(decimal, code, question.currency),
    };
  };

  const handleInput = (e: ChangeEvent<HTMLInputElement>): void => {
    const el = e.target;
    if (local || !/^[\d.,\s]*$/.test(el.value)) {
      // As written: no regrouping under the caret, read on every change.
      setPicked(null);
      setDisplay(el.value);
      onChange(changeOf(el.value, { choice: null }));
      return;
    }
    const before = el.value.slice(0, el.selectionStart ?? el.value.length);
    const significantBefore = before.replace(/[^\d.]/g, "").length;
    const { intPart, decPart } = parse(el.value);
    const next = group(intPart, decPart);
    // Place the caret after the same count of significant characters.
    let seen = 0;
    let pos = 0;
    while (pos < next.length && seen < significantBefore) {
      if (/[\d.]/.test(next.charAt(pos))) seen += 1;
      pos += 1;
    }
    caretRef.current = pos;
    setDisplay(next);
    onChange(changeOf(next));
  };

  const toggleEstimate = (): void => {
    const next = !estimate;
    setEstimate(next);
    onChange(changeOf(display, { estimate: next }));
  };

  const pickCurrency = (code: string): void => {
    setCurrency(code);
    onChange(changeOf(display, { code }));
  };

  const pick = (decimal: string): void => {
    setPicked(decimal);
    onChange(changeOf(display, { choice: decimal }));
  };

  const { mark, before } = currencyMark(currency, locale);
  const inputId = `money-${question.id}`;
  const reading = readFormFigure(display, currency, locale);
  return (
    <div className="ix-money">
      <div className="ix-money-box">
        <label className="ix-money-label" htmlFor={inputId}>
          {t.rich("exact", {
            currency,
            sr: (chunks) => <span className="sr-only">{chunks}</span>,
          })}
        </label>
        {before && (
          <span className="ix-money-mark" aria-hidden="true">
            {mark}
          </span>
        )}
        <input
          ref={ref}
          id={inputId}
          aria-describedby={`q-${question.id}`}
          className="ix-money-input"
          type="text"
          inputMode="decimal"
          autoComplete="off"
          placeholder={num(0, 2, locale)}
          value={display}
          onChange={handleInput}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              onCommit(changeOf(e.currentTarget.value));
            }
          }}
        />
        {!before && <span className="ix-money-mark">{mark}</span>}
      </div>
      <AmountChoice reading={reading} picked={picked} onPick={pick} locale={locale} />
      <ReadBack filled={filled} text={display} />
      <div className="ix-estimate">
        <button type="button" className="ix-link" aria-pressed={estimate} onClick={toggleEstimate}>
          {estimate ? t("estimated") : t("estimate")}
        </button>
        <select
          className="ix-note ix-currency"
          aria-label={t("currency")}
          value={currency}
          onChange={(e) => pickCurrency(e.target.value)}
        >
          {rowCurrencyChoices(question.currency).map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}
