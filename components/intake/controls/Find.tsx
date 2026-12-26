"use client";

// A long list of choices (the products of a big shop, on question 3.2): a box
// that narrows it, and the choices in a place that scrolls inside itself, so
// what stands below them stays within reach. The same on the form and with Lex.

import { useState } from "react";
import type { ReactNode } from "react";
import { FIND_OVER, matching } from "../record";
import { useIntakeWords } from "../words";
import "@/app/find-choice.css";

export function FindChoice<T extends { label: string }>({
  choices,
  children,
}: {
  choices: readonly T[];
  /** The choices to show, drawn as they always are. */
  children: (shown: readonly T[]) => ReactNode;
}) {
  const { tr } = useIntakeWords();
  const [typed, setTyped] = useState("");
  if (choices.length <= FIND_OVER) return children(choices);
  const shown = matching(choices, typed);
  return (
    <div className="fc">
      <input
        className="fc-box"
        type="search"
        aria-label={tr("find.label")}
        placeholder={tr("find.label")}
        autoComplete="off"
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
      />
      <div className="fc-list">{children(shown)}</div>
      <p className="fc-none" role="status">
        {shown.length === 0 ? tr("find.none") : null}
      </p>
    </div>
  );
}
