"use client";

// The tape (owner design intake-v2): a paper strip along the bottom, holding
// the record's newest facts, each in a small box:
// "HH:MM label value · source", newest first, from each fact's real
// recorded_at (today as a clock time on the browser's clock, an earlier
// day as its date). It scrolls sideways inside itself; nothing moves on
// its own, so it is safe under prefers-reduced-motion.
//
// Every box is a button (TASKS-TEDI 104). A fact the owner gave opens its
// question, or its row, with that answer in it (TASKS-TEDI 73). One that was
// measured, looked up or worked out opens to read: what it says, where it
// comes from and where it is kept.

import { useEffect, useState } from "react";
import type { RecordFact } from "@/lib/intake/types";
import { InPlaceLink } from "../ui/InPlaceLink";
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
        {entries.map((e) => (
          <li key={e.id}>
            <InPlaceLink
              className="ix-tape-fact"
              data-fact={e.key}
              href={`/intake?change=${encodeURIComponent(e.key)}`}
              aria-current={open === e.key ? "true" : undefined}
              aria-disabled={busy || undefined}
              onOpen={() => {
                if (!busy) onOpen(e.key);
              }}
            >
              <span className="fig">{e.stamp}</span> {e.label} <b>{e.value}</b> · {e.source}
              <span className="sr-only">, {tr(e.opens ? "record.srChange" : "record.srOpen")}</span>
            </InPlaceLink>
          </li>
        ))}
      </ol>
    </section>
  );
}
