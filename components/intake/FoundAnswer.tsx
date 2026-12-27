"use client";

// What Lex found for a question handed over (TASKS-TEDI 101,
// lib/intake/look-up): the question, the answer, where it came from with the
// words or figures one press away, and a yes or a no of equal weight. Nothing
// is recorded before the yes. The interview, the conversation and the fact
// sheet each draw it in their own card.

import "../../app/found-answer.css";
import { useCallback, useState } from "react";
import { useTranslations } from "next-intl";
import type { FoundCheck, IntakeState } from "../../lib/intake/types";
import { useRole } from "../auth/RoleContext";

export type FoundChoice = "yes" | "no";
type Problem = "moved" | "failed";

/** Send a yes or a no. The interview as it stands after it, or what went wrong. */
export async function decideFoundAnswer(
  id: string,
  choice: FoundChoice,
  place: { section?: string | null; again?: string | null } = {},
): Promise<{ state: IntakeState } | { problem: Problem }> {
  try {
    const res = await fetch("/api/intake/look-up", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        id,
        choice,
        ...(place.section ? { section: place.section } : {}),
        ...(place.again ? { again: place.again } : {}),
      }),
    });
    if (res.ok) return (await res.json()) as { state: IntakeState };
    return { problem: res.status === 409 ? "moved" : "failed" };
  } catch {
    return { problem: "failed" };
  }
}

const LOOK = {
  interview: { prompt: "ix-prompt", answer: "fa-answer big", how: "ix-how", act: "act" },
  chat: { prompt: "lxi-prompt", answer: "fa-answer", how: "fa-how", act: "act" },
  sheet: { prompt: "fs-gap-q", answer: "fa-answer", how: "fs-how", act: "fs-btn" },
} as const;

/** The site a page is on, for the line saying where it was read. */
export function siteOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** Only a page's own web address is made into a link. */
const linkable = (url: string): boolean => /^https?:\/\//i.test(url);

export function FoundAnswer({
  check,
  look,
  onDecide,
}: {
  check: FoundCheck;
  look: keyof typeof LOOK;
  /** Resolves with what went wrong, or null: this card is then gone or its question open. */
  onDecide: (choice: FoundChoice) => Promise<Problem | null>;
}) {
  const t = useTranslations("lookUp");
  const say = useTranslations("leftover");
  const c = LOOK[look];
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const { from } = check;
  /** Recording an answer is the owner's: anyone else reads it, and why they can't press. */
  const why = useRole().why("profile.edit");

  const press = useCallback(
    async (choice: FoundChoice) => {
      setBusy(true);
      setProblem(null);
      setProblem(await onDecide(choice));
      setBusy(false);
    },
    [onDecide],
  );

  const Prompt = look === "interview" ? "h1" : "p";
  const more =
    from.kind === "page" ? (
      <>
        <q>{from.quote}</q>{" "}
        {linkable(from.url) && (
          <a href={from.url} target="_blank" rel="noreferrer noopener">
            {t("open")}
          </a>
        )}
      </>
    ) : from.kind === "facts" && from.figures.length > 0 ? (
      from.figures.map((f) => (
        <span className="fa-figure" key={f}>
          {f}
        </span>
      ))
    ) : null;
  return (
    <div className="fa" aria-busy={busy}>
      <Prompt className={c.prompt} id={`found-${check.id}`}>
        {check.prompt}
      </Prompt>
      <p className={c.answer}>{check.answer}</p>
      <div className="fa-from">
        {from.kind === "page" ? t("from.page", { site: siteOf(from.url) }) : from.where}
        {more !== null && (
          <details className={c.how}>
            <summary>{t("see")}</summary>
            <p>{more}</p>
          </details>
        )}
      </div>
      <p className="fa-acts">
        {(["yes", "no"] as const).map((choice) => (
          <button
            key={choice}
            type="button"
            className={c.act}
            disabled={busy || why !== null}
            aria-describedby={
              why === null ? `found-${check.id}` : `found-${check.id} found-${check.id}-why`
            }
            onClick={() => void press(choice)}
          >
            {t(choice)}
          </button>
        ))}
      </p>
      {why !== null && (
        <p className="fa-from" id={`found-${check.id}-why`}>
          {why}
        </p>
      )}
      {problem !== null && (
        <p className="fa-problem" role="alert">
          {say(problem)}
        </p>
      )}
    </div>
  );
}
