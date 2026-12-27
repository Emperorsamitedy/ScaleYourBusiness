"use client";

// The field under a question's tiles for an answer none of them says
// (TASKS-TEDI 100), and what was read from it: which tile it was taken for,
// with a way to keep the words as they stand instead.

import type { OwnRead } from "../understand";
import { useIntakeWords } from "../words";

export function OwnAnswer({
  value,
  onChange,
  onEnter,
  labelledBy,
  disabled,
  read,
  saves,
  onKeepWords,
}: {
  value: string;
  onChange: (text: string) => void;
  onEnter: () => void;
  labelledBy: string;
  disabled: boolean;
  /** What the words were read as, until they change. */
  read: OwnRead | null;
  /** An answer opened to change: its button says Save, not Next. */
  saves: boolean;
  /** Record the words themselves; null where only an option can be the answer. */
  onKeepWords: (() => void) | null;
}) {
  const { tr } = useIntakeWords();
  return (
    <div className="ix-own">
      <input
        className="ix-input"
        type="text"
        autoComplete="off"
        aria-label={tr("own.placeholder")}
        aria-describedby={labelledBy}
        placeholder={tr("own.placeholder")}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          // Enter also picks a word in a Chinese keyboard: that one isn't for us.
          if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
          e.preventDefault();
          onEnter();
        }}
      />
      {read && (
        <p className="ix-note" role="status">
          {read.whole
            ? tr(saves ? "typed.readBackSave" : "typed.readBack", {
                said: read.words,
                value: read.value,
              })
            : tr("own.readPart", { value: read.value })}
          {onKeepWords && (
            <button type="button" className="ix-link" disabled={disabled} onClick={onKeepWords}>
              {tr("own.keep")}
            </button>
          )}
        </p>
      )}
    </div>
  );
}
