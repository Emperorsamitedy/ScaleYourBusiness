"use client";

// A plain figure. L-2: a text box that takes it as the person writes it
// ("12,5", "1 234", "none yet"), since a native number box follows the
// browser's language, not the person's, and refuses words. It is read
// through lib/intake/amount-input, and a figure that reads two ways is
// asked about, never guessed. What plain code can't read goes to Next as
// it was typed (TASKS-TEDI 45).

import { useEffect, useRef, useState } from "react";
import { readFormFigure } from "@/lib/intake/amount-input";
import { useIntakeWords } from "../words";
import { AmountChoice, settledDecimal } from "./AmountChoice";
import { ReadBack } from "./ReadBack";
import type { ControlChange, ControlProps } from "./shared";

export function NumberControl({ question, onChange, onCommit, filled }: ControlProps) {
  const ref = useRef<HTMLInputElement>(null);
  const { locale } = useIntakeWords();
  const [raw, setRaw] = useState(filled?.text ?? "");
  const [picked, setPicked] = useState<string | null>(null);

  const changeOf = (value: string, choice: string | null = picked): ControlChange => {
    const read = readFormFigure(value, null, locale);
    if (read.kind === "unreadable") return { wire: null, raw: value };
    const decimal = settledDecimal(read, choice);
    if (decimal === null) return { wire: null };
    const estimate = filled?.estimate === true && value === filled.text;
    return { wire: globalThis.Number(decimal), ...(estimate ? { estimate } : {}) };
  };

  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
    if (filled) onChange(changeOf(filled.text, null));
    // Once, on mount: a reading put back is a starting point, not a value to keep re-applying.
  }, []);

  return (
    <div>
      <input
        ref={ref}
        aria-labelledby={`q-${question.id}`}
        className="ix-input ix-num"
        type="text"
        inputMode="decimal"
        autoComplete="off"
        value={raw}
        onChange={(e) => {
          setRaw(e.target.value);
          setPicked(null);
          onChange(changeOf(e.target.value, null));
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            onCommit(changeOf(e.currentTarget.value));
          }
        }}
      />
      <AmountChoice
        reading={readFormFigure(raw, null, locale)}
        picked={picked}
        onPick={(d) => {
          setPicked(d);
          onChange(changeOf(raw, d));
        }}
        locale={locale}
      />
      <ReadBack filled={filled} text={raw} />
    </div>
  );
}
