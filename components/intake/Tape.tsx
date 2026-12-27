"use client";

// The tape (owner design intake-v2): a paper strip along the bottom with
// perforated edges, holding the record's newest facts, each in a small box:
// "HH:MM label value · source", newest first, from each fact's real
// recorded_at (today as a clock time on the browser's clock, an earlier
// day as its date). It scrolls sideways inside itself; nothing moves on
// its own, so it is safe under prefers-reduced-motion.
//
// A fact the owner gave is a button: it opens its question, or its row, with
// that answer in it (TASKS-TEDI 73). One that was measured, looked up or
// worked out has no answer to change here, so it is only a box, and its
// source says where it comes from.

import { useEffect, useState } from "react";
import type { RecordFact } from "@/lib/intake/types";
import { tapeEntries } from "./record";
import { useIntakeWords } from "./words";

export function Tape({
  facts,
  open,
  busy,
  onOpen,
}: {
  facts: readonly RecordFact[];
  /** The fact whose answer is open now. */
  open: string | null;
  busy: boolean;
  onOpen: (key: string) => void;
}) {
  // The clock is read in the browser only, so server and client render alike.
  const [now, setNow] = useState<Date | null>(null);
  const { tr, locale } = useIntakeWords();
  useEffect(() => {
    setNow(new Date());
  }, [facts]);
  if (facts.length === 0 || now === null) return null;
  const entries = tapeEntries(facts, now, tr, locale);
  return (
    <section className="ix-tape" aria-label={tr("tape.label")}>
      <ol className="ix-tape-line" tabIndex={0}>
        {entries.map((e) => {
          const words = (
            <>
              <span className="fig">{e.stamp}</span> {e.label} <b>{e.value}</b> · {e.source}
            </>
          );
          return (
            <li key={e.id}>
              {e.opens ? (
                <button
                  type="button"
                  className="ix-tape-fact"
                  data-fact={e.key}
                  aria-pressed={open === e.key}
                  disabled={busy}
                  onClick={() => onOpen(e.key)}
                >
                  {words}
                  <span className="sr-only">, {tr("record.srChange")}</span>
                </button>
              ) : (
                <span className="ix-tape-fact">{words}</span>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
