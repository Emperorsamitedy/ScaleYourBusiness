"use client";

// The closing card: what the interview holds, then the way onward. While a
// question has no answer (skipped, "not sure", or never asked) the first
// button goes through those, each once, and says how many there are; Home is
// the second (TASKS-TEDI 54, 55). With none left, or only a file nobody had to
// add, the first is the diagnosis when that is the next step, else Home. What comes first and what the card
// says about the diagnosis is ./record closingOf, from the same journey as
// Getting started.
//
// The "leave an email for a link back" form is for a visitor with no
// account, who has no other way back in; a signed-in owner was asked for an
// address to no purpose (the owner, 2026-11-20: "remove the get my link
// thing from here if unnecessary").

import Link from "next/link";
import { useTranslations } from "next-intl";
import type { IntakeState } from "@/lib/intake/types";
import { QUESTIONS_LEFT } from "@/lib/journey/stage";
import { num } from "../sheet/num";
import { InPlaceLink } from "../ui/InPlaceLink";
import { KeepAccess } from "./KeepAccess";
import { CLOSING_HREF, closingOf, completenessWord } from "./record";
import { useIntakeWords } from "./words";

export function DoneCard({
  readout,
  signedIn,
  onAnswer,
}: {
  readout: NonNullable<IntakeState["readout"]>;
  signedIn: boolean;
  /** Goes back through every question without an answer. */
  onAnswer: () => void;
}) {
  const t = useTranslations("intake.done");
  const tHow = useTranslations("intake");
  const tKeep = useTranslations("intake.keep");
  const tNav = useTranslations("nav");
  const tJourney = useTranslations("journey");
  const { locale } = useIntakeWords();
  const closing = closingOf(readout);
  const details = readout.details.skipped + readout.details.unknown;
  // A visitor has no Home yet: only the questions, and the link back below.
  const acts = signedIn ? closing.acts : closing.acts.filter((a) => a === "questions");
  const showNext = signedIn && readout.next !== null && readout.next !== "interview";
  return (
    <article className="ix-q sheet ix-done" aria-labelledby="ix-done-h">
      <h1 className="ix-prompt" id="ix-done-h">
        {t(closing.enough ? "title" : "titleOpen")}
      </h1>
      <dl className="ix-readout">
        <dt className="ix-cap">{t("answers")}</dt>
        <dd className="fig">{num(readout.answered, 0, locale)}</dd>
        <dt className="ix-cap">{t("skipped")}</dt>
        <dd className="fig">{num(readout.skipped, 0, locale)}</dd>
        <dt className="ix-cap">{t("unknown")}</dt>
        <dd className="fig">{num(readout.unknown, 0, locale)}</dd>
        {readout.not_asked > 0 && (
          <>
            <dt className="ix-cap">{t("notAsked")}</dt>
            <dd className="fig">{num(readout.not_asked, 0, locale)}</dd>
          </>
        )}
        {details > 0 && (
          <>
            <dt className="ix-cap">{t("details")}</dt>
            <dd className="fig">{num(details, 0, locale)}</dd>
          </>
        )}
        <dt className="ix-cap">{t("completeness")}</dt>
        <dd>{t(completenessWord(readout.completeness))}</dd>
        {showNext && (
          <>
            <dt className="ix-cap">{t("next")}</dt>
            <dd>{tJourney(`step.${readout.next!}.title`)}</dd>
          </>
        )}
      </dl>
      {signedIn && (
        <p className="ix-done-kept">
          {closing.coreOpen !== null
            ? t("coreOpen", { count: closing.coreOpen })
            : closing.toDiagnosis === null
              ? t("kept")
              : tJourney("step.interview.left", {
                  count: closing.toDiagnosis,
                  limit: QUESTIONS_LEFT,
                })}
        </p>
      )}
      {acts.length > 0 && (
        <div className="ix-done-acts">
          {acts.map((act, i) => {
            const look = i === 0 ? "act solid" : "act";
            return act === "questions" ? (
              <InPlaceLink
                key={act}
                className={look}
                href="/intake?again=start"
                onOpen={onAnswer}
                title={t("answer", { count: closing.count, kind: closing.kind })}
              >
                {t("nextOne")}
              </InPlaceLink>
            ) : (
              <Link key={act} className={look} href={CLOSING_HREF[act]}>
                {act === "home"
                  ? t("home")
                  : act === "diagnosis"
                    ? tJourney("step.diagnosis.open")
                    : tNav("item.factsheet")}
              </Link>
            );
          })}
        </div>
      )}
      {!signedIn && (
        <section className="ix-keep-block" aria-labelledby="ix-keep-h">
          <h3 className="ix-keep-title" id="ix-keep-h">
            {tKeep("title")}
          </h3>
          <p className="ix-keep-why">{t("keep")}</p>
          <KeepAccess />
        </section>
      )}
      {closing.enough && (
        <details className="ix-how">
          <summary>{tHow("how")}</summary>
          <p>{t("lede")}</p>
        </details>
      )}
    </article>
  );
}
