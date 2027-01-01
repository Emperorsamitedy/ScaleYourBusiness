"use client";

// The record card (owner design intake-v2): what is on file for the area
// being asked, newest first — each row its value right-aligned in mono and
// its basis, a named class from what produced the fact
// (components/report/basis.ts), never a percentage. The rows are the
// server's (lib/intake/record-view.ts areaRecord); this component re-words
// them and prints figures through components/sheet/num.ts.
//
// The newest row carries the marker when it was just laid down. A row
// that came from a question can be changed (P0-75): a reason is asked and
// the question returns to the left; the old value stays in history. A list
// whose rows stay (RecordFact.kept_list) can't be, only its fields.
//
// Below, WHAT THIS ANSWER UNLOCKS lists the bank's own `unlocks` for the
// question being asked, each OPEN when it already applies to this
// business and LOCKED when its condition does not hold yet.
//
// The design's CONFIRM button is not drawn: nothing in the record has an
// "imported, awaiting confirmation" status for it to act on.
//
// Decluttered 2026-11-09 on the owner's instruction: no "The record ·
// newest first" caption, and the empty line is one sentence.

import { useState } from "react";
import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import type { AreaRecord, IntakeUnlock, RecordFact } from "@/lib/intake/types";
import { basisOf } from "../report/basis";
import { areaName, basisWord, changeable, factLabel, factValue, sourceWord } from "./record";
import { InPlaceLink } from "../ui/InPlaceLink";
import { NearestLine } from "./Nearest";
import { useIntakeWords } from "./words";

function ChangeRow({
  fact,
  onReopen,
  onAsk,
  onClose,
}: {
  fact: RecordFact;
  onReopen: (questionId: string, reason: string) => void;
  onAsk: (questionId: string) => void;
  onClose: () => void;
}) {
  const [reason, setReason] = useState("");
  const t = useTranslations("intake.record");
  // A field left out of a saved row is asked for by its own key, reason or not.
  const qid = fact.question_id ?? fact.ask;
  if (!qid) return null;
  const inputId = `ix-reason-${qid}`;
  if (fact.status === "skipped" || fact.ask) {
    return (
      <li className="ix-change">
        <span className="ix-note">
          {fact.status === "skipped" ? t("skippedEarlier") : t("notSureEarlier")}
        </span>
        <InPlaceLink
          className="act"
          href={`/intake?ask=${encodeURIComponent(qid)}`}
          onOpen={() => onAsk(qid)}
        >
          {t("answerNow")}
        </InPlaceLink>
        <button type="button" className="ix-link" onClick={onClose}>
          {fact.status === "skipped" ? t("keepSkipped") : t("leave")}
        </button>
      </li>
    );
  }
  return (
    <li className="ix-change">
      <form
        className="ix-change-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (reason.trim() === "") return;
          onReopen(qid, reason.trim());
        }}
      >
        <label className="ix-cap" htmlFor={inputId}>
          {t("whatChanged")}
        </label>
        <input
          id={inputId}
          className="ix-input"
          type="text"
          autoComplete="off"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder={t("whatChangedExample")}
        />
        <button type="submit" className="act" disabled={reason.trim() === ""}>
          {t("change")}
        </button>
        <button type="button" className="ix-link" onClick={onClose}>
          {t("leave")}
        </button>
      </form>
    </li>
  );
}

export function RecordSheet({
  area,
  unlocks,
  freshKey,
  flagged,
  onReopen,
  onAsk,
  onNearest,
}: {
  area: AreaRecord;
  unlocks: readonly IntakeUnlock[];
  /** The key of the row just laid down, for the marker. */
  freshKey: string | null;
  /** Question ids involved in an open finding. */
  flagged: ReadonlySet<string>;
  onReopen: (questionId: string, reason: string) => void;
  onAsk: (questionId: string) => void;
  /** They said what an answer in their own words is closest to. */
  onNearest: () => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const t = useTranslations("intake.record");
  const lookUp = useTranslations("lookUp.state");
  const { tr, locale } = useIntakeWords();
  const fig = (chunks: ReactNode) => <span className="fig">{chunks}</span>;
  const name = areaName(area.section, tr);

  return (
    <section className="ix-card ix-rec" aria-labelledby="ix-rec-h">
      <header className="ix-card-head">
        <div className="ix-card-titlerow">
          <h2 className="ix-card-title" id="ix-rec-h">
            {name}
          </h2>
          <span className="ix-note">{t.rich("facts", { count: area.fact_count, fig })}</span>
        </div>
      </header>

      {area.facts.length === 0 ? (
        <p className="ix-rec-empty">{t("empty")}</p>
      ) : (
        <ul className="ix-rec-list" aria-label={t("listLabel", { area: name })}>
          {area.facts.map((fact) => {
            const value = factValue(fact, tr, locale);
            const label = factLabel(fact);
            const canChange = changeable(fact);
            const rowKey = `${fact.key}@${fact.recorded_at}`;
            const isOpen = open === rowKey;
            const isFlagged = fact.question_id !== null && flagged.has(fact.question_id);
            const gap = fact.status === "unknown" || fact.status === "skipped";
            // Who said it already stands under the name; the class is added only when it is a guess.
            const cls = basisOf(fact);
            const basis = cls === "ESTIMATED" || cls === "ASSUMED" ? basisWord(fact, tr) : null;
            return (
              <li key={rowKey} className="ix-rec-item">
                <div
                  className={["ix-rec-row", fact.key === freshKey ? "fresh" : "", gap ? "gap" : ""]
                    .filter(Boolean)
                    .join(" ")}
                >
                  <span className="ix-rec-name">
                    {canChange ? (
                      <button
                        type="button"
                        className="ix-fact-btn"
                        aria-expanded={isOpen}
                        onClick={() => setOpen(isOpen ? null : rowKey)}
                      >
                        {label}
                        <span className="sr-only">
                          {", "}
                          {fact.status === "skipped" || fact.ask ? t("srAnswer") : t("srChange")}
                        </span>
                      </button>
                    ) : (
                      label
                    )}
                    <span className="ix-rec-src">{sourceWord(fact, tr)}</span>
                  </span>
                  <span className="ix-rec-end">
                    <span
                      className={value.figure ? "ix-rec-val fig" : "ix-rec-val"}
                      title={fact.with_lex ? undefined : value.full}
                    >
                      {fact.with_lex ? lookUp(fact.with_lex) : value.text}
                    </span>
                    {(basis !== null || isFlagged) && (
                      <span className="ix-rec-basis">
                        {basis}
                        {isFlagged && <span className="flag drift">{t("toReconcile")}</span>}
                      </span>
                    )}
                  </span>
                </div>
                {fact.said !== undefined && (
                  <p className="ix-note">{tr("own.nearestYours", { words: fact.said })}</p>
                )}
                {fact.nearest && (
                  <NearestLine
                    key={`${fact.nearest.text}:${fact.nearest.basis}`}
                    nearest={fact.nearest}
                    readOnly={fact.can_change !== true}
                    onSaid={onNearest}
                  />
                )}
                {isOpen && canChange && (
                  <ul className="ix-change-wrap">
                    <ChangeRow
                      fact={fact}
                      onReopen={(id, reason) => {
                        setOpen(null);
                        onReopen(id, reason);
                      }}
                      onAsk={(id) => {
                        setOpen(null);
                        onAsk(id);
                      }}
                      onClose={() => setOpen(null)}
                    />
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {area.fact_count > area.facts.filter((f) => f.text !== null).length && (
        <p className="ix-more">
          {t.rich("rest", { a: (chunks) => <a href="/profile">{chunks}</a> })}
        </p>
      )}

      {unlocks.length > 0 && (
        <details className="ix-unlocks ix-how">
          <summary>{t("unlocks")}</summary>
          <ul>
            {unlocks.map((u) => (
              <li key={u.id} className="ix-unlock">
                <span className="ix-unlock-text">{u.prompt}</span>
                <span className="ix-note">{u.open ? t("open") : t("locked")}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
