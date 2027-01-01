"use client";

// A page can be used before it works: on a slow phone somebody picks a
// currency, or the browser fills in their email, before React has started.
// The field shows it and no change is ever heard, so the page goes on as if
// nothing had been chosen ("Continue" stayed pale, 2027-01-01). Once the
// page works, this hands over what its fields already show. Once, and never
// again: from then on every change is heard as it is made.

import { useEffect, useRef } from "react";
import type { RefObject } from "react";

/** What each marked field shows, by its `data-take` name. */
export type Shown = Readonly<Record<string, string>>;

/** The parts of a field that are read; a real one or a stand-in. */
export interface Field {
  dataset: { take?: string | undefined };
  value: string;
  type: string;
  checked?: boolean;
}

/**
 * Pure: what these fields show. Of a group of radio buttons, the one picked;
 * a tick box is "yes" or "".
 */
export function shownIn(fields: Iterable<Field>): Shown {
  const shown: Record<string, string> = {};
  for (const f of fields) {
    const name = f.dataset.take;
    if (!name) continue;
    if (f.type === "radio") {
      if (f.checked) shown[name] = f.value;
    } else if (f.type === "checkbox") shown[name] = f.checked ? "yes" : "";
    else shown[name] = f.value;
  }
  return shown;
}

/**
 * Put the ref on the form and `data-take="name"` on its fields: `take` gets
 * what they show when the page starts working.
 */
export function useTakeUp<T extends HTMLElement>(
  take: (shown: Shown) => void,
): RefObject<T | null> {
  const root = useRef<T>(null);
  const first = useRef(take);
  useEffect(() => {
    const fields = root.current?.querySelectorAll<HTMLInputElement>("[data-take]");
    if (fields) first.current(shownIn(fields));
  }, []);
  return root;
}
