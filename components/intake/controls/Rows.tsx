"use client";

// Option tiles (owner design intake-v2): a row of ink-ruled tiles, two to
// four across and wrapping, each with its label and, on a question of nine
// tiles or fewer, a small boxed key number at the bottom right. The number
// keys press the matching tile. A longer question shows no keys and takes
// none, so a key never works on some tiles and not on others (TEDI 48);
// QuestionCard owns the key listener so the digits never fire while the
// owner is typing in a field.
//
// "Not sure" is the same control in a dashed tile, set
// apart from the choices: it records an explicit unknown (rule 5).
//
// A word is never cut in two: where the longest one would not fit, a row
// holds fewer tiles (--tile-word, app/intake.css).
//
// The design prints help lines under each label ("post, letterbox"). The
// bank's vocabularies are bare codes with no help text, so none is drawn;
// `help` renders only when a caller has a real one.

import { forwardRef } from "react";
import { longestWordEm, optionColumns } from "../record";
import { FindChoice } from "./Find";

export interface RowSpec {
  id: string;
  label: string;
  /** A real help line for this choice, when the data has one. */
  help?: string | null;
  pressed: boolean;
  onPress: () => void;
  /** "Not sure" — the dashed tile. */
  unknown?: boolean;
}

export const OptionRow = forwardRef<
  HTMLButtonElement,
  { row: RowSpec; index: number; keyed: boolean; disabled: boolean }
>(function OptionRow({ row, index, keyed, disabled }, ref) {
  return (
    <button
      ref={ref}
      type="button"
      className={["ix-opt", row.unknown && "ix-opt-unknown", !keyed && "keyless"]
        .filter(Boolean)
        .join(" ")}
      aria-pressed={row.pressed}
      aria-keyshortcuts={keyed ? String(index + 1) : undefined}
      disabled={disabled}
      onClick={row.onPress}
    >
      <span className="ix-opt-label">{row.label}</span>
      {row.help && <span className="ix-opt-help">{row.help}</span>}
      {keyed && (
        <span className="ix-key" aria-hidden="true">
          {index + 1}
        </span>
      )}
    </button>
  );
});

export function OptionRows({
  rows,
  keyed,
  labelledBy,
  disabled,
  firstRef,
}: {
  rows: readonly RowSpec[];
  /** Whether the question's tiles have number keys (record.ts keysShown). */
  keyed: boolean;
  labelledBy: string;
  disabled: boolean;
  firstRef?: React.Ref<HTMLButtonElement>;
}) {
  return (
    <FindChoice choices={rows}>
      {(shown) => (
        <div
          className={keyed ? "ix-opts" : "ix-opts keyless"}
          role="group"
          aria-labelledby={labelledBy}
          style={
            {
              "--cols": optionColumns(rows.length),
              "--tile-word": `${longestWordEm(rows.map((r) => r.label))}em`,
            } as React.CSSProperties
          }
        >
          {shown.map((row, i) => (
            <OptionRow
              key={row.id}
              ref={row.id === rows[0]?.id ? firstRef : undefined}
              row={row}
              index={i}
              keyed={keyed}
              disabled={disabled}
            />
          ))}
        </div>
      )}
    </FindChoice>
  );
}
