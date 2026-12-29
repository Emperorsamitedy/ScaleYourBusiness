"use client";

// A walk's own question, asked before its first step (TASKS-TEDI 147): two
// answers, and for whoever isn't sure, the one thing to press on the
// platform's own page and what it tells. The answer opens the steps there are
// for it (ask.ts); nothing here looks at the account itself.

import { ExternalLink } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import "../../../app/connect-guide.css";
import { deviceHere } from "../ShowLex";
import { useCn } from "../useCn";
import { ANSWERS } from "./ask";
import { versionOf } from "./steps";
import type { Answer, ConnectGuide, Device } from "./types";

export function AskFirst({
  guide,
  onAnswer,
  take = false,
}: {
  guide: ConnectGuide;
  onAnswer: (answer: Answer) => void;
  /** Asked again: the button that did it is gone, so the keyboard goes on from the question. */
  take?: boolean;
}) {
  const { t } = useCn("connections.walk");
  const id = useId();
  const question = useRef<HTMLParagraphElement>(null);
  /** Null until somebody isn't sure; the device is asked for only then. */
  const [unsure, setUnsure] = useState<{ device: Device | null } | null>(null);
  useEffect(() => {
    if (take) question.current?.focus();
  }, [take]);

  const { ask } = guide;
  if (ask === undefined) return null;
  return (
    <div className="gq" role="group" aria-labelledby={`${id}-q`} aria-describedby={`${id}-m`}>
      <p className="gq-q" id={`${id}-q`} ref={question} tabIndex={-1}>
        {ask.question}
      </p>
      <p className="gq-means" id={`${id}-m`}>
        {ask.means}
      </p>
      <div className="gq-acts">
        {ANSWERS.map((a) => (
          <button key={a} type="button" className="ghost" onClick={() => onAnswer(a)}>
            {t(`ask.${a}`)}
          </button>
        ))}
        <button
          type="button"
          className="ghost quiet"
          aria-expanded={unsure !== null}
          aria-controls={`${id}-f`}
          onClick={() => setUnsure(unsure === null ? { device: deviceHere() } : null)}
        >
          {t("ask.unsure")}
        </button>
      </div>
      <div id={`${id}-f`} role="status">
        {unsure !== null && <FindOut guide={guide} device={unsure.device} />}
      </div>
    </div>
  );
}

/** One thing to press on the platform's page, in the words of the step that passes it, and what it tells. */
export function FindOut({ guide, device }: { guide: ConnectGuide; device: Device | null }) {
  const { t } = useCn("connections.walk");
  const { ask } = guide;
  const step = guide.steps.find((s) => s.id === ask?.find.step);
  if (ask === undefined || step === undefined) return null;
  const at = versionOf(step, device);
  const open = at.open ?? null;
  return (
    <div className="gq-find">
      <p>
        {at.expect} {at.do}
      </p>
      <p>{ask.find.tells}</p>
      {open !== null && (
        <a href={`https://${open.address}`} target="_blank" rel="noopener noreferrer">
          {t("open", { name: open.name })}
          <ExternalLink size={15} aria-hidden="true" />
        </a>
      )}
    </div>
  );
}
