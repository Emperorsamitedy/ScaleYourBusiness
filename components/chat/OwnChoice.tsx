"use client";

// The field under a choice's buttons in the interview with Lex, for an answer
// none of them says (TASKS-TEDI 100). It works as on the form
// (components/intake/QuestionCard recordOwn): the words are matched or read, an
// option that says the same is offered beside them and never lit for the person,
// and the next press sends what they wrote (TASKS-TEDI 152).

import { useEffect, useRef, useState } from "react";
import { MAX_OWN_WORDS, tidyWords } from "../../lib/core/enum-value";
import type { OwnStep } from "../../lib/intake/own-answer";
import { UNSURE, afterReading, ownStep, saidWith, unsureOffer } from "../../lib/intake/own-answer";
import type { OwnRead } from "../intake/understand";
import {
  listedKey,
  offerOf,
  ownOutcome,
  ownReadFrom,
  understand,
  unreadWords,
  withNearest,
} from "../intake/understand";
import { useTr } from "../sheet/useTr";
import type { Choice } from "./interview-model";
import { withOwnWords } from "./interview-model";

export function OwnChoice({
  type,
  choices,
  picked,
  ownWords,
  decidesNext,
  asks,
  label,
  leave,
  busy,
  onPicked,
  onUnknown,
  onLookUp,
  onNothing,
  onAnswer,
  onText,
  boxRef,
}: {
  type: "single_select" | "multi_select" | "boolean";
  choices: readonly Choice[];
  /** The options lit now, where several can be picked. */
  picked: readonly string[];
  /** Whether the words can be the answer when no option says them. */
  ownWords: boolean;
  /** Whether an option of this list decides what is asked next. */
  decidesNext: boolean;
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
  /** `beside`: what was typed beside an option that can't hold it. */
  onAnswer: (wire: unknown, said: string, beside?: string) => void;
  /** What the box holds, for an option pressed above it. */
  onText?: (text: string) => void;
  /** The box itself: pressing "Other" leads here. */
  boxRef?: React.Ref<HTMLInputElement>;
}) {
  const { tr: it, locale } = useTr("intake");
  const [text, setText] = useState("");
  const [read, setRead] = useState<OwnRead | null>(null);
  const [reading, setReading] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  /** What a reading was asked for; null once it no longer counts. */
  const now = useRef<string | null>(null);
  const several = type === "multi_select";
  const options = choices.map((c) => ({ code: c.id, label: c.label }));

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
    const beside = words === null ? saidWith(type, text, options, ownWords) : null;
    onAnswer(
      withNearest(asks.questionId, asks.field, sent.wire),
      sent.said,
      ...(beside === null ? [] : [beside]),
    );
  };

  const change = (next: string): void => {
    now.current = null;
    setReading(false);
    setHint(null);
    setText(next);
    onText?.(next);
    setRead(null);
  };

  /** The offer taken: the same as pressing its option. */
  const take = (offer: OwnRead, closest?: string): void => {
    if (offer.codes[0] === UNSURE) return onUnknown?.();
    // Words that say more than the options stay beside them.
    setRead(offer.whole ? null : { ...offer, codes: [] });
    if (offer.whole) setText("");
    const codes = closest === undefined ? offer.codes : [closest];
    if (several) onPicked([...new Set([...picked, ...codes])]);
    else send(codes, null);
  };

  const submit = async (): Promise<void> => {
    if (busy || reading) return;
    if (text.trim() === "" && several && picked.length > 0) return send(picked, null);
    const state = {
      ...{ type, text, offered: options, picked, ownWords, decidesNext },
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
      else if (step.do === "take_or_choose") {
        setHint(it("own.takeOrChoose", { take: it("own.take") }));
      } else if (step.do === "take_or_keep") {
        setHint(it("own.takeOrKeep", { take: it("own.take"), keep: it("own.keep") }));
      } else if (step.do === "not_yes_or_no") setHint(it("own.yesOrNo"));
      else if (step.do === "not_listed") {
        setHint(it(listedKey("notListed", decidesNext), { leave }));
      }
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
    const unsure = unsureOffer(state, it("question.unknown"));
    const found = ownReadFrom(
      ...([out, words, options, several ? picked : [], locale, unsure] as const),
      !ownWords && type !== "boolean",
    );
    if (found) setRead(found);
    act(afterReading(state, ownOutcome(out, found)));
  };

  const offer = offerOf(read, several ? picked : []);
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
          ref={boxRef}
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
      {offer?.closest && (
        <div className="lxi-row" role="status">
          <p className="lxi-meta">{it(listedKey("closest", decidesNext))}</p>
          {offer.closest.map((o) => (
            <button
              key={o.code}
              type="button"
              className="lxi-link"
              disabled={busy}
              onClick={() => take(offer, o.code)}
            >
              {o.label}
            </button>
          ))}
        </div>
      )}
      {offer && !offer.closest && (
        <div className="lxi-row" role="status">
          <p className="lxi-meta">
            {it(offer.whole ? "own.offer" : "own.offerPart", { value: offer.value })}
          </p>
          <button type="button" className="lxi-link" disabled={busy} onClick={() => take(offer)}>
            {it("own.take")}
          </button>
          {ownWords && (
            <button
              type="button"
              className="lxi-link"
              disabled={busy}
              onClick={() => send(several ? picked : [], offer.words)}
            >
              {it("own.keep")}
            </button>
          )}
        </div>
      )}
    </>
  );
}
