"use client";

// Steps from one amount to another, each starting where the last one ended:
// a week to the next, or a price down to what is kept of it. Bars from zero.

import type { ReactNode } from "react";

export interface Step {
  key: string;
  name: ReactNode;
  /** Where the bar starts and ends on the amounts' own scale. */
  from: number;
  to: number;
  tone: "pale" | "ink" | "good" | "bad" | "outline";
  fig: ReactNode;
  /** A first or last amount, not a change. */
  total?: boolean;
}

export function Steps({
  steps,
  usual,
}: {
  steps: readonly Step[];
  /** A shaded range behind every row. */
  usual?: { low: number; high: number } | null;
}) {
  const ends = steps.flatMap((s) => [s.from, s.to]);
  const lo = Math.min(0, ...ends);
  const hi = Math.max(1, usual?.high ?? 0, ...ends);
  const at = (v: number) => `${(((v - lo) / (hi - lo)) * 100).toFixed(2)}%`;
  const wide = (v: number) => `${((v / (hi - lo)) * 100).toFixed(2)}%`;
  return (
    <ul className="tw">
      {steps.map((s) => (
        <li key={s.key} className={s.total ? "is-total" : undefined}>
          <span className="tw-name">{s.name}</span>
          <span className="tw-track" aria-hidden="true">
            {usual && (
              <span
                className="tw-usual"
                style={{ left: at(usual.low), width: wide(usual.high - usual.low) }}
              />
            )}
            <span
              className={`told-bar ${s.tone}`}
              style={{
                left: at(Math.min(s.from, s.to)),
                width: wide(Math.abs(s.to - s.from)),
                minWidth: s.from === s.to ? 0 : 2,
              }}
            />
          </span>
          <span
            className={`tw-fig${s.tone === "good" ? " is-earned" : s.tone === "bad" ? " is-lost" : ""}`}
          >
            {s.fig}
          </span>
        </li>
      ))}
    </ul>
  );
}
