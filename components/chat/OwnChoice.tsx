"use client";

// The field under a choice's buttons in the interview with Lex, for an answer
// none of them says (TASKS-TEDI 100). It works as on the form
// (components/intake/QuestionCard recordOwn): the words are matched or read as
// one of the options, which is lit for the person to check, and the next press
// sends it; what no option says is sent as they wrote it.

import { useEffect, useRef, useState } from "react";
import { MAX_OWN_WORDS, tidyWords } from "../../lib/core/enum-value";
import type { OwnStep } from "../../lib/intake/own-answer";
import { afterReading, ownStep } from "../../lib/intake/own-answer";
import type { OwnRead } from "../intake/understand";
import { ownOutcome, ownReadFrom, understand, unreadWords } from "../intake/understand";
import { useTr } from "../sheet/useTr";
import type { Choice } from "./interview-model";
import { withOwnWords } from "./interview-model";

export function OwnChoice({
  type,
  choices,
  picked,
  ownWords,
  asks,
  label,
  leave,
  busy,
  onPicked,
  onUnknown,
  onLookUp,
  onNothing,
  onAnswer,
}: {
  type: "single_select" | "multi_select" | "boolean";
  choices: readonly Choice[];
  /** The options lit now: several picked by the person, or the one just read. */
  picked: readonly string[];
  /** Whether the words can be the answer when no option says them. */
  ownWords: boolean;
  asks: { questionId: string; field: string | null };
  label: string;
  /** What the way past this question is called, for words that aren't on its list. */
  leave: string;
  busy: boolean;
  onPicked: (ids: readonly string[]) => void;
  /** Null where "not sure" isn't taken. */
  onUnknown: (() => void) | null;
  /** Null where it can't be handed to Lex. */
  onLookUp: (() => void) | null;
  /** Next on nothing, or on words that say nothing: the hint to show, or null. */
  onNothing: () => string | null;
  onAnswer: (wire: unknown, said: string) => void;
}) {
  const { tr: it, locale } = useTr("intake");
  const [text, setText] = useState("");
  const [read, setRead] = useState<OwnRead | null>(null);
  const [reading, setReading] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  /** What a reading was asked for; null once it no longer counts. */
  const now = useRef<string | null>(null);
  const several = type === "multi_select";

  // Lit or put out by hand while the words are being read: they are read again on Next.
  const lit = picked.join("\u0000");
  useEffect(() => {
    now.current = null;
    setReading(false);
    setHint(null);
  }, [lit]);
  useEffect(
    () => () => {
      now.current = null;
    },
    [],
  );

  const send = (ids: readonly string[], words: string | null): void => {
    const sent = withOwnWords(several, choices, ids, words);
    onAnswer(sent.wire, sent.said);
  };

  const change = (next: string): void => {
    now.current = null;
    setReading(false);
    setHint(null);
    setText(next);
    // What a reading lit goes with the words it was read from.
    if (read) onPicked(picked.filter((id) => !read.added.includes(id)));
    setRead(null);
  };

  const submit = async (): Promise<void> => {
    if (busy || reading) return;
    if (text.trim() === "" && several && picked.length > 0) return send(picked, null);
    const offered = choices.map((c) => ({ code: c.id, label: c.label }));
    const state = {
      ...{ type, text, offered, picked, ownWords },
      takesUnknown: onUnknown !== null,
      canLookUp: onLookUp !== null,
    };
    const act = (step: OwnStep): void => {
      if (step.do === "send") send(step.codes, step.words);
      else if (step.do === "unknown") onUnknown?.();
      else if (step.do === "look_up") onLookUp?.();
      else if (step.do === "unread") {
        if (step.keeps) setRead(unreadWords(tidyWords(text)));
        const next = it("question.next");
        setHint(it(step.keeps ? "own.unread" : "own.unreadAgain", { next }));
      } else if (step.do === "empty") setHint(onNothing());
      else if (step.do === "too_long") setHint(it("own.tooLong", { limit: MAX_OWN_WORDS }));
      else if (step.do === "not_yes_or_no") setHint(it("own.yesOrNo"));
      else if (step.do === "not_listed") setHint(it("own.notListed", { leave }));
    };
    const step = ownStep(state, read);
    if (step.do !== "read") return act(step);

    now.current = text;
    setReading(true);
    setHint(null);
    const { words } = step;
    const out = await understand(asks.questionId, asks.field, words, true);
    if (now.current !== text) return;
    now.current = null;
    setReading(false);
    const mine = several ? picked : [];
    const found = ownReadFrom(out, words, offered, mine, locale);
    if (found) {
      setRead(found);
      onPicked([...mine, ...found.added]);
    }
    act(afterReading(state, ownOutcome(out, found)));
  };

  const line = hint ?? (reading ? it("typed.reading") : null);
  return (
    <>
      <form
        className="lxi-typed"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <input
          className="lxi-field"
          type="text"
          autoComplete="off"
          aria-label={`${label}: ${it("own.choose")}`}
          placeholder={it("own.placeholder")}
          value={text}
          disabled={busy}
          onChange={(e) => change(e.target.value)}
        />
        {(several || text.trim() !== "") && (
          <button type="submit" className="act solid" disabled={busy || reading}>
            {it("question.next")}
          </button>
        )}
      </form>
      {line !== null && (
        <p
          className={hint !== null ? "lxi-hint" : "lxi-meta"}
          role={hint !== null ? "alert" : "status"}
        >
          {line}
        </p>
      )}
      {read && read.codes.length > 0 && (
        <div className="lxi-row" role="status">
          <p className="lxi-meta">
            {read.whole
              ? it("typed.readBack", { said: read.words, value: read.value })
              : it("own.readPart", { value: read.value })}
          </p>
          {ownWords && read.whole && (
            <button
              type="button"
              className="lxi-link"
              disabled={busy}
              onClick={() =>
                send(several ? picked.filter((id) => !read.added.includes(id)) : [], read.words)
              }
            >
              {it("own.keep")}
            </button>
          )}
        </div>
      )}
    </>
  );
}
