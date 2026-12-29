"use client";

import { useEffect, useRef } from "react";
import { MicButton } from "../../voice/MicButton";
import { useIntakeWords } from "../words";
import type { ControlProps } from "./shared";

export function LongTextControl({
  question,
  onChange,
  onCommit,
  initial,
  readOnly = false,
  placeholder,
}: ControlProps & {
  /** An example of an answer, while the box is empty. */
  placeholder?: string;
  /** While a suggestion is on its way: it would write over what is typed meanwhile. */
  readOnly?: boolean;
}) {
  const { tr } = useIntakeWords();
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
  }, []);
  // Words already in the box count as typed, so Next works on them as they stand.
  useEffect(() => {
    if (initial) onChange({ wire: initial });
  }, []);

  const wireOf = (raw: string): unknown => (raw.trim() === "" ? null : raw.trim());

  // Idea 50: spoken words land in the box as a draft, exactly as if typed.
  const setSpoken = (next: string): void => {
    if (ref.current) ref.current.value = next;
    onChange({ wire: wireOf(next) });
  };

  return (
    <div>
      <textarea
        ref={ref}
        aria-labelledby={`q-${question.id}`}
        className="ix-input ix-textarea"
        rows={3}
        placeholder={placeholder}
        readOnly={readOnly}
        defaultValue={initial ?? undefined}
        onChange={(e) => onChange({ wire: wireOf(e.target.value) })}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            onCommit({ wire: wireOf(e.currentTarget.value) });
          }
        }}
      />
      <MicButton
        label={tr("question.speak")}
        getText={() => ref.current?.value ?? ""}
        setText={setSpoken}
        after={tr("question.spokenAfter")}
      />
    </div>
  );
}
