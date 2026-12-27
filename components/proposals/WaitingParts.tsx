"use client";

// Under the decisions, everything else that waits on the owner (TASKS-TEDI
// 88): the first questions still open, what they use and has not connected,
// and at the foot what Lex already knows. The questions and facts are the
// fact sheet's own read; the platforms are the list the frame holds for the
// bell and the fact sheet. A part with nothing in it is not drawn.

import "../../app/factsheet.css";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useRole } from "../auth/RoleContext";
import { useConnectReminders } from "../nav/NavContext";
import { ToConnect } from "../profile/ToConnect";
import type { FactSheet, FsWords } from "../profile/model";
import { useTr } from "../sheet/useTr";
import { ALL_OPEN, FIRST_QUESTIONS, knownFacts, openFor } from "./waiting-model";

export type SheetRead = FactSheet | "reading" | "failed";

/** The fact sheet, and whether anything besides a decision waits. */
export function useWaiting(): { sheet: SheetRead; waits: boolean } {
  const [sheet, setSheet] = useState<SheetRead>("reading");
  const mayAnswer = useRole().can("profile.edit");
  const { shown } = useConnectReminders();
  useEffect(() => {
    let live = true;
    void fetch("/api/profile")
      .then(async (res) => (res.ok ? ((await res.json()) as FactSheet) : "failed"))
      .catch(() => "failed" as const)
      .then((read) => {
        if (live) setSheet(read);
      });
    return () => {
      live = false;
    };
  }, []);
  const asks = typeof sheet !== "string" && openFor(sheet, mayAnswer).length > 0;
  return { sheet, waits: asks || shown.length > 0 };
}

export function WaitingParts({ sheet }: { sheet: SheetRead }) {
  const t = useTranslations("proposals.waiting");
  const fs = useTr("factsheet");
  const st = useTr("sheet").tr;
  const bell = useTranslations("nav.bell");
  const mayAnswer = useRole().can("profile.edit");
  const read = typeof sheet === "string" ? null : sheet;
  const facts = useMemo(() => {
    const w: FsWords = { tr: fs.tr, st, locale: fs.locale };
    return read ? knownFacts(read, w) : [];
  }, [read, fs.tr, fs.locale, st]);
  const open = read ? openFor(read, mayAnswer) : [];
  return (
    <div className="q-waiting-parts">
      {sheet === "failed" && (
        <p className="q-notice" role="alert">
          {fs.tr("failed")}
        </p>
      )}
      {open.length > 0 && (
        <section className="fs-card fs-open" aria-labelledby="q-open-h">
          <h2 id="q-open-h">{fs.tr("plain.open.heading")}</h2>
          <ul className="fs-gaps">
            {open.slice(0, FIRST_QUESTIONS).map((g) => (
              <li key={g.question_id}>
                <p className="fs-gap-q" id={`q-ask-${g.question_id}`}>
                  {g.prompt}
                </p>
                <Link
                  className="fs-btn"
                  href={`/intake?ask=${encodeURIComponent(g.question_id)}`}
                  aria-describedby={`q-ask-${g.question_id}`}
                >
                  {fs.tr("plain.open.answer")}
                </Link>
              </li>
            ))}
          </ul>
          {open.length > FIRST_QUESTIONS && (
            <p className="q-waiting-all">
              <Link href={ALL_OPEN}>{bell("all", { count: open.length })}</Link>
            </p>
          )}
        </section>
      )}
      <ToConnect />
      {facts.length > 0 && (
        <section className="fs-card fs-open" aria-labelledby="q-knows-h">
          <h2 id="q-knows-h">{t("knows")}</h2>
          <dl className="q-knows">
            {facts.map((f) => (
              <div key={f.key}>
                <dt>{f.label}</dt>
                <dd>
                  {f.value}
                  <span className="q-knows-where">{f.where}</span>
                </dd>
              </div>
            ))}
          </dl>
          <p className="q-waiting-all">
            <Link href="/profile">{t("factSheet")}</Link>
          </p>
        </section>
      )}
    </div>
  );
}
