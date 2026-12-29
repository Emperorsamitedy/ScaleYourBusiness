"use client";

// A list told to Lex in the person's own words (TASKS-TEDI 153), before the
// way to give it one by one. The names in it are offered as rows, as on the
// form (../intake/QuestionCard); the words are kept with or without them.

import { useEffect, useRef, useState } from "react";
import type { IntakeQuestion } from "../../lib/intake/types";
import { NamesOffer } from "../intake/NamesOffer";
import { namesIn, namesToOffer, rowNamed, wordsAre } from "../intake/in-words";
import { useTr } from "../sheet/useTr";

export function WrittenList({
  question,
  text,
  onText,
  busy,
  onSend,
  onUnknown,
  onNone,
  onList,
}: {
  question: IntakeQuestion;
  /** What stands in the box: kept by the caller, so the way one by one doesn't lose it. */
  text: string;
  onText: (text: string) => void;
  busy: boolean;
  onSend: (words: string, rows: Record<string, unknown>[]) => void;
  /** "Not sure", typed. Left out where the question doesn't take it. */
  onUnknown?: (() => void) | undefined;
  /** "Nobody", typed: the list's "None", where the question offers it. */
  onNone?: (() => void) | undefined;
  /** Give the list one by one instead. */
  onList: () => void;
}) {
  const { tr: it } = useTr("intake");
  const [reading, setReading] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  /** The names read from the words as they stand, and the ones ticked. */
  const [names, setNames] = useState<{ found: string[]; ticked: string[] } | null>(null);
  /** The words being read; null once they are no longer what the box says. */
  const now = useRef<string | null>(null);
  const fields = question.entity_fields ?? [];
  // Answered otherwise, or gone, while the words are being read: nothing is sent for them.
  useEffect(() => {
    if (busy) {
      now.current = null;
      setReading(false);
    }
    return () => {
      now.current = null;
    };
  }, [busy]);

  const submit = async (): Promise<void> => {
    if (reading) return;
    const words = text.trim();
    const are = wordsAre(words, question);
    if (are === "unknown" && onUnknown) return onUnknown();
    if (are === "none" && onNone) return onNone();
    if (are === "nothing" || are === "unknown") {
      setHint(it(question.allow_unknown ? "question.emptyUnknown" : "question.emptySkip"));
      return;
    }
    if (names === null) {
      now.current = text;
      setReading(true);
      const found = namesToOffer(await namesIn(question.id, words), fields, []);
      if (now.current !== text) return;
      setReading(false);
      if (found.length > 0) return setNames({ found, ticked: [] });
    }
    onSend(
      words,
      (names?.ticked ?? []).map((n) => rowNamed(fields, n)).filter((r) => r !== null),
    );
  };

  return (
    <>
      <p className="lxi-sub-q">{it("inWords.title")}</p>
      <form
        className="lxi-typed"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <textarea
          className="lxi-field"
          aria-label={`${question.prompt} ${it("inWords.title")}`}
          rows={3}
          autoFocus
          placeholder={question.in_words?.example}
          value={text}
          disabled={busy}
          onChange={(e) => {
            now.current = null;
            setReading(false);
            setHint(null);
            setNames(null);
            onText(e.target.value);
          }}
        />
        <button type="submit" className="act solid" disabled={busy || reading}>
          {it("question.next")}
        </button>
      </form>
      {(hint !== null || reading) && (
        <p
          className={hint !== null ? "lxi-hint" : "lxi-meta"}
          role={hint !== null ? "alert" : "status"}
        >
          {hint ?? it("typed.reading")}
        </p>
      )}
      {names !== null && (
        <NamesOffer
          names={names.found}
          ticked={names.ticked}
          disabled={busy}
          onTick={(ticked) => setNames({ ...names, ticked })}
        />
      )}
      <p className="lxi-row lxi-quiet">
        <button type="button" className="lxi-link" disabled={busy} onClick={onList}>
          {it("inWords.list")}
        </button>
      </p>
    </>
  );
}
