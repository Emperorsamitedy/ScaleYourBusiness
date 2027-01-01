"use client";

// A fact opened from the tape that has no answer to change here
// (TASKS-TEDI 104): one that was measured, looked up or worked out, or whose
// question no longer comes up. It says what is on record, who gave it and
// when, and leads to where it is kept, so no box of the tape does nothing.
// It never offers a change it can't save.

import Link from "next/link";
import { useTranslations } from "next-intl";
import type { RecordFact } from "@/lib/intake/types";
import { partialDate } from "@/lib/i18n/format";
import { factHome, factLabel, factValue, sourceWord } from "./record";
import { NearestLine } from "./Nearest";
import { useIntakeWords } from "./words";

export function FactCard({ fact, onClose }: { fact: RecordFact; onClose: () => void }) {
  const t = useTranslations("intake.factCard");
  const { tr, locale } = useIntakeWords();
  const value = factValue(fact, tr, locale);
  const home = factHome(fact);
  return (
    <article className="ix-q sheet" aria-labelledby="ix-fact-h">
      <div className="ix-q-body">
        <h1 className="ix-prompt" id="ix-fact-h">
          {factLabel(fact)}
        </h1>
        <p className={value.figure ? "ix-fact-val fig" : "ix-fact-val"}>{value.full}</p>
        {fact.said !== undefined && (
          <p className="ix-note">{tr("own.nearestYours", { words: fact.said })}</p>
        )}
        {fact.nearest && <NearestLine nearest={fact.nearest} readOnly />}
        <dl className="ix-fact-from">
          <div>
            <dt>{t("from")}</dt>
            <dd>{sourceWord(fact, tr)}</dd>
          </div>
          <div>
            <dt>{t("on")}</dt>
            <dd className="fig">{partialDate(fact.observed_at.slice(0, 10), locale, true)}</dd>
          </div>
        </dl>
        <footer className="ix-q-foot">
          <div className="ix-q-nav">
            <Link className="ix-navlink" href={home.href}>
              {t(home.word)}
            </Link>
            <button type="button" className="ix-navlink strong" onClick={onClose}>
              {t("close")}
            </button>
          </div>
        </footer>
      </div>
    </article>
  );
}
