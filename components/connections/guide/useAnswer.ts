"use client";

// The answer to a walk's question (ask.ts), kept for the visit: everything on
// the page that counts steps reads it here, so all of it counts the same ones.

import { useCallback, useSyncExternalStore } from "react";
import { ANSWER_KEY, answerIn, withAnswer } from "./ask";
import type { Answer, ConnectGuide } from "./types";

/** With storage blocked, it lasts until the page is left. */
let here: string | null = null;
const listeners = new Set<() => void>();

function read(): string | null {
  try {
    return window.sessionStorage.getItem(ANSWER_KEY) ?? here;
  } catch {
    return here;
  }
}

function subscribe(changed: () => void): () => void {
  listeners.add(changed);
  return () => {
    listeners.delete(changed);
  };
}

/** The answer to a walk's question, the same everywhere on the page, and the way to give or take it back. */
export function useAnswer(
  guide: ConnectGuide<unknown> | null,
): [Answer | null, (to: Answer | null) => void] {
  const ask = guide?.ask?.id;
  const raw = useSyncExternalStore(subscribe, read, () => null);
  const say = useCallback(
    (to: Answer | null) => {
      if (ask === undefined) return;
      here = withAnswer(read(), ask, to);
      try {
        window.sessionStorage.setItem(ANSWER_KEY, here);
      } catch {
        // Kept above.
      }
      for (const changed of listeners) changed();
    },
    [ask],
  );
  return [ask === undefined ? null : answerIn(raw, ask), say];
}
