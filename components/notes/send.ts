"use client";

// One press that goes to the server and comes back with what changed, or with
// why not: the code the server answers with, or the line dropped. The screen
// has the words (report.solve.refused). Solving a finding and telling ScaleX
// something share it.

import { useState } from "react";

const KNOWN = [
  "gone",
  "nothing",
  "long",
  "unanswered",
  "busy",
  "no_answer",
  "no_ai",
  "full",
] as const;
export type Refusal = (typeof KNOWN)[number] | "failed" | "unreachable";

export const refusalOf = (code: unknown): Refusal =>
  (KNOWN as readonly unknown[]).includes(code) ? (code as Refusal) : "failed";

/** One request; the body, or why not. */
export async function send<T>(
  url: string,
  body: unknown,
): Promise<{ ok: true; data: T } | { ok: false; why: Refusal }> {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = (await res.json().catch(() => null)) as (T & { code?: unknown }) | null;
    return res.ok && data !== null ? { ok: true, data } : { ok: false, why: refusalOf(data?.code) };
  } catch {
    return { ok: false, why: "unreachable" };
  }
}

/** A press that waits for its answer, with what came of it. */
export function usePress() {
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState<Refusal | null>(null);
  const press = async (run: () => Promise<Refusal | null>): Promise<boolean> => {
    setBusy(true);
    setWhy(null);
    const refused = await run();
    setWhy(refused);
    setBusy(false);
    return refused === null;
  };
  return { busy, why, press };
}
