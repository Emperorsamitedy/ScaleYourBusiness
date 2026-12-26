"use client";

// A date, typed the way the person writes it (TASKS-TEDI 43): "today",
// "dec 23", "2026.12.23", "2026 december". Plain code reads it
// (lib/intake/typed-date) and the box says what it read, with the other
// reading beside it when the figures could mean two dates. What goes on
// the wire is as precise as what was typed: a month is "2021-03", never
// the first of it. A question whose bank input says `precision: "day"`
// (1.5c, the day it opened to customers) asks for the day when only a
// month was typed.

import { useEffect, useRef, useState } from "react";
import { partialDate } from "@/lib/i18n/format";
import { localToday, readTypedDate } from "@/lib/intake/typed-date";
import { useIntakeWords } from "../words";
import { ReadBack } from "./ReadBack";
import type { ControlChange, ControlProps } from "./shared";

/** The dates shown as examples: an ordinary month, and an ordinary day. */
const EXAMPLE = { month: "2019-03", day: "2019-03-14" } as const;

export function DateControl({ question, onChange, onCommit, filled }: ControlProps) {
  const ref = useRef<HTMLInputElement>(null);
  const { tr, locale } = useIntakeWords();
  const [text, setText] = useState(filled?.text ?? "");
  const precision = question.date_precision ?? "month";
  const example = partialDate(EXAMPLE[precision], locale);
  const readingOf = (raw: string) => readTypedDate(raw, { today: localToday(), locale, precision });

  const changeOf = (raw: string): ControlChange => {
    const read = readingOf(raw);
    if (read.kind === "value") {
      const estimate = filled?.estimate === true && raw === filled.text;
      return { wire: read.date, ...(estimate ? { estimate } : {}) };
    }
    return read.kind === "unreadable" ? { wire: null, raw } : { wire: null };
  };
  const set = (raw: string): void => {
    setText(raw);
    onChange(changeOf(raw));
  };

  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
    if (filled) onChange(changeOf(filled.text));
    // Once, on mount: a reading put back is a starting point, not a value to keep re-applying.
  }, []);

  const read = readingOf(text);
  const readBack = filled?.text === text;
  return (
    <div>
      <input
        ref={ref}
        aria-labelledby={`q-${question.id}`}
        aria-describedby={`date-${question.id}`}
        className="ix-input ix-date"
        type="text"
        autoComplete="off"
        placeholder={example}
        value={text}
        onChange={(e) => set(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            onCommit(changeOf(e.currentTarget.value));
          }
        }}
      />
      <div id={`date-${question.id}`} className="ix-estimate" aria-live="polite">
        {read.kind === "value" && !readBack && (
          <span className="ix-note">
            {tr("typed.readAs", { value: partialDate(read.date, locale) })}
          </span>
        )}
        {read.kind === "value" &&
          read.others.map((date) => (
            <button
              key={date}
              type="button"
              className="ix-link"
              onClick={() => set(partialDate(date, locale))}
            >
              {tr("typed.meant", { value: partialDate(date, locale) })}
            </button>
          ))}
        {read.kind === "needs_day" && (
          <span className="ix-note">{tr("typed.needsDay", { example })}</span>
        )}
      </div>
      <ReadBack filled={filled} text={text} />
    </div>
  );
}
