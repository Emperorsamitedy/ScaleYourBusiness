"use client";

// What was read from the person's own words ("two and a half grand"), said
// beside the box it was put back into, until they change it (TASKS-TEDI 45).

import type { Filled } from "../understand";
import { useIntakeWords } from "../words";

export function ReadBack({
  filled,
  text,
  row = false,
}: {
  filled: Filled | null | undefined;
  /** What the box holds now. */
  text: string;
  /** A row's box: its list is sent whole, so nothing is said about Next. */
  row?: boolean;
}) {
  const { tr } = useIntakeWords();
  // An answer on file opened again was read from no words.
  if (!filled || filled.said === "" || filled.text !== text) return null;
  return (
    <p className="ix-note" role="status">
      {tr(row ? "typed.readBackRow" : "typed.readBack", {
        said: filled.said,
        value: filled.value,
      })}
    </p>
  );
}
