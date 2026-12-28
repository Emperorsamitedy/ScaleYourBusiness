"use client";

// What stands around a connection's steps (TASKS-MARKETING G-4): what it gives
// and what to have ready, "Show me how" beside the box for the key, what a
// pasted key is, and the step that puts a refused one right. The steps are the
// connection's walk where it has one (guide-data.ts), its written steps
// otherwise.

import type { ReactNode } from "react";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { FixPoint, FixStep } from "./fix";
import { stepAt } from "./fix";
import { Guide, sayGuide } from "./guide";
import { PLACE_KEY, withPlace } from "./guide/steps";
import type { WalkId } from "./guide-data";
import { guideFor } from "./guide-data";
import type { Verdict } from "./key-kind";
import { checkKey } from "./key-kind";
import type { ConnectId } from "./openings";
import { NEEDS_COMPUTER, SIGN_IN_STEPS, openingKey, stepCount } from "./openings";
import { bold, useCn } from "./useCn";

/** An address a step names, opened beside this screen so the form stays. */
export const stepLink = (chunks: ReactNode) => (
  <a href={`https://${String(chunks)}`} target="_blank" rel="noopener noreferrer">
    {chunks}
  </a>
);

export interface StepsState {
  open: boolean;
  /** The step last asked for; the round makes the same one asked for twice open twice. */
  asked: { step: FixStep; round: number } | null;
  toggle: () => void;
  show: (step: FixStep) => void;
}

/** Whether a connection's steps are open, and at which one. A start opens them there. */
export function useSteps(start: FixStep | null = null): StepsState {
  const [open, setOpen] = useState(start !== null);
  const [asked, setAsked] = useState<StepsState["asked"]>(
    start === null ? null : { step: start, round: 1 },
  );
  return {
    open,
    asked,
    toggle: () => {
      setOpen(!open);
      setAsked(null);
    },
    show: (step) => {
      setOpen(true);
      setAsked((was) => ({ step, round: (was?.round ?? 0) + 1 }));
    },
  };
}

/** The walk opens where the browser last kept its place: the step asked for is put there first. */
function keepPlace(id: string, step: string): void {
  try {
    const { localStorage } = window;
    localStorage.setItem(
      PLACE_KEY,
      withPlace(localStorage.getItem(PLACE_KEY), id, step, Date.now()),
    );
  } catch {
    // Storage blocked: the walk opens at its beginning.
  }
}

/** A connection's steps, brought into sight at the one asked for. */
export function StepsView({
  id,
  asked,
  written,
}: {
  id: WalkId;
  asked: StepsState["asked"];
  /** Its written steps, for a connection with no walk. */
  written: ReactNode;
}) {
  const { t } = useCn();
  const box = useRef<HTMLDivElement>(null);
  const walk = guideFor(id);

  // Before the walk reads its place, which it does once it is on the page.
  useLayoutEffect(() => {
    if (asked !== null && walk !== null) keepPlace(walk.id, asked.step.id);
  }, [asked, walk]);
  useEffect(() => {
    if (asked === null) return;
    const step = box.current?.querySelector<HTMLElement>(
      walk === null ? `.gd-steps > li:nth-child(${asked.step.n})` : ".gw-title",
    );
    if (!step) return;
    step.tabIndex = -1;
    step.scrollIntoView({ block: "start" });
    step.focus({ preventScroll: true });
  }, [asked, walk]);

  const said =
    walk === null
      ? null
      : sayGuide(walk, {
          text: (key) => t(key),
          rich: (key) => t.rich(key, { ...bold, link: stepLink }),
        });
  return (
    <div ref={box} className="cn-steps-box">
      {said === null ? (
        written
      ) : (
        <Guide key={asked?.round ?? 0} id={said.id} steps={said.steps} done={said.done} />
      )}
    </div>
  );
}

/**
 * How a connection opens: one line on what it gives, what to have ready, and
 * its steps on the left; the box for the key or the sign-in on the right. On a
 * phone the box comes after them.
 */
export function WithSteps({
  id,
  steps,
  written = null,
  writtenCount = null,
  note = null,
  gain = true,
  children,
}: {
  id: ConnectId;
  steps: StepsState;
  written?: ReactNode;
  /** How many steps the server wrote, for the owner's own app. */
  writtenCount?: number | null;
  /** Something to know before starting. */
  note?: ReactNode;
  /** False where what it gives was just said above. */
  gain?: boolean;
  children: ReactNode;
}) {
  const { t } = useCn();
  const stepsId = useId();
  const key = openingKey(id);
  const count = stepCount(id, writtenCount);
  const hasSteps = written !== null || guideFor(id) !== null;
  return (
    <div className="cn-with" data-steps={steps.open && hasSteps ? "open" : "shut"}>
      <div className="cn-with-in">
        <div className="cn-with-steps">
          {gain && <p className="cn-gain">{t(`${key}.gives`)}</p>}
          <ul className="cn-ready">
            {count !== null && <li>{t("opening.steps", { count })}</li>}
            <li>{t("opening.ready", { what: t(`${key}.ready`) })}</li>
            {NEEDS_COMPUTER[id] && <li>{t("opening.computer")}</li>}
          </ul>
          {note}
          {hasSteps && (
            <button
              type="button"
              className="ghost cn-how"
              aria-expanded={steps.open}
              aria-controls={stepsId}
              onClick={steps.toggle}
            >
              {steps.open ? t("opening.hide") : t("opening.show")}
            </button>
          )}
          {hasSteps && (
            <div id={stepsId} hidden={!steps.open}>
              {steps.open && <StepsView id={id} asked={steps.asked} written={written} />}
            </div>
          )}
        </div>
        <div className="cn-with-box">{children}</div>
      </div>
    </div>
  );
}

/** "Show me how" by itself, for what opens with words of its own: Facebook's sign-in, the bank's file. */
export function ShowMeHow({ id }: { id: WalkId }) {
  const { t } = useCn();
  const stepsId = useId();
  const steps = useSteps();
  return (
    <div>
      <button
        type="button"
        className="ghost cn-how"
        aria-expanded={steps.open}
        aria-controls={stepsId}
        onClick={steps.toggle}
      >
        {steps.open ? t("opening.hide") : t("opening.show")}
      </button>
      <div id={stepsId} hidden={!steps.open}>
        {steps.open && <StepsView id={id} asked={steps.asked} written={null} />}
      </div>
    </div>
  );
}

/**
 * What is in each box of a form, once it is whole: pasted, chosen or left. A
 * key being typed isn't called wrong letter by letter.
 */
export function useKeyCheck(id: ConnectId | null, values: Readonly<Record<string, string>>) {
  const [looked, setLooked] = useState<ReadonlySet<string>>(new Set());
  const verdict = (name: string): Verdict | null =>
    id === null || !looked.has(name) ? null : checkKey(id, name, values[name] ?? "", values);
  return {
    verdict,
    look: (name: string) => setLooked((was) => new Set(was).add(name)),
    /** Emptied, a box starts over. */
    forget: (name: string) => setLooked((was) => new Set([...was].filter((n) => n !== name))),
    /** One of them is sure to be refused: there is nothing to send yet. */
    wrong: [...looked].some((name) => verdict(name)?.state === "wrong"),
  };
}

/** What the text just pasted is, under its box. It never repeats the text. */
export function KeyNote({
  id,
  verdict,
  onStep,
}: {
  id: ConnectId;
  verdict: Verdict | null;
  onStep: (step: FixStep) => void;
}) {
  const { t } = useCn();
  let line: ReactNode = null;
  if (verdict !== null) {
    const step = verdict.state === "right" ? null : stepAt(id, verdict.point);
    line = (
      <p className={verdict.state === "wrong" ? "cn-key-note wrong" : "cn-key-note"}>
        {verdict.state === "wrong"
          ? t(`keyKind.is.${verdict.kind}`)
          : t(verdict.state === "test" ? "keyKind.test" : "keyKind.right")}{" "}
        {step !== null && (
          <button type="button" className="ghost quiet" onClick={() => onStep(step)}>
            {t("keyKind.back", { step: step.n })}
          </button>
        )}
      </p>
    );
  }
  // Always on the page, so a screen reader hears it change.
  return (
    <div className="cn-key-said" role="status">
      {line}
    </div>
  );
}

/** Under a refusal: the step that puts it right, and a way to it. Nothing when no step does. */
export function FixNote({
  id,
  point,
  onStep,
}: {
  id: ConnectId;
  point: FixPoint | null;
  onStep: (step: FixStep) => void;
}) {
  const { t } = useCn();
  const step = point === null ? null : stepAt(id, point);
  if (step === null) return null;
  return (
    <p className="cn-fix">
      {t("fix.step", { step: step.n })}{" "}
      <button type="button" className="ghost quiet" onClick={() => onStep(step)}>
        {t("fix.show", { step: step.n })}
      </button>
    </p>
  );
}

/** The same for a connection that stands but was refused since: its steps open under the line. */
export function FixSteps({
  id,
  point,
  written = null,
}: {
  id: ConnectId;
  point: FixPoint | null;
  written?: ReactNode;
}) {
  const steps = useSteps();
  return (
    <>
      <FixNote id={id} point={point} onStep={steps.show} />
      {steps.open && <StepsView id={id} asked={steps.asked} written={written} />}
    </>
  );
}

/** The written steps of a sign-in that has no walk: the same few on every platform. */
export function SignInSteps({ id, platform }: { id: ConnectId; platform: string }) {
  const { t } = useCn();
  return (
    <Guide
      steps={(SIGN_IN_STEPS[id] ?? []).map((step) => ({
        words: t(`opening.signIn.${step}`, { platform }),
        scene: null,
      }))}
    />
  );
}

/** A platform this server has nothing set up for: one line, and nothing to press. */
export function NotAvailable({ titleId, label }: { titleId: string; label: string }) {
  const { t } = useCn();
  return (
    <section className="cs cn-write-card" aria-labelledby={titleId}>
      <header className="cs-head cn-write-head">
        <div>
          <h2 className="cs-title" id={titleId}>
            {label}
          </h2>
          <p className="cn-wp-state">{t("unavailable", { label })}</p>
        </div>
      </header>
    </section>
  );
}
