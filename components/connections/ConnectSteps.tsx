"use client";

// What stands around a connection's steps (TASKS-MARKETING G-4): what it gives
// and what to have ready, "Show me how" beside the box for the key, what a
// pasted key is, and the step that puts a refused one right. The steps are the
// connection's walk where it has one (guide-data.ts), its written steps
// otherwise.

import { Check } from "lucide-react";
import type { ReactNode } from "react";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { FixPoint, FixStep } from "./fix";
import { stepAt } from "./fix";
import { Guide, sayGuide } from "./guide";
import type { Answer, ConnectGuide } from "./guide";
import { AskFirst } from "./guide/AskFirst";
import { answerWith, pathOf } from "./guide/ask";
import { BoxBeside } from "./guide/box";
import { PLACE_KEY, withPlace } from "./guide/steps";
import { useAnswer } from "./guide/useAnswer";
import type { WalkId } from "./guide-data";
import { guideFor } from "./guide-data";
import type { Verdict } from "./key-kind";
import { checkKey } from "./key-kind";
import type { ConnectId } from "./openings";
import { ShowLex } from "./ShowLex";
import { NEEDS_COMPUTER, SIGNS_IN, SIGN_IN_STEPS, openingKey, stepCount } from "./openings";
import { bold, useCn } from "./useCn";
import { joinSentences, sentence } from "./words";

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

/** Whether a connection's steps are open, and at which one. A start opens them there; `shown`, by themselves. */
export function useSteps(start: FixStep | null = null, shown = false): StepsState {
  const [open, setOpen] = useState(shown || start !== null);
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

/** A walk's words, in the reader's language. */
function useSaidGuide(walk: ConnectGuide<string> | null): ConnectGuide | null {
  const { t } = useCn();
  if (walk === null) return null;
  return sayGuide(walk, {
    text: (key) => t(key),
    rich: (key) => t.rich(key, { ...bold, link: stepLink }),
  });
}

/**
 * The step that puts something right, numbered as the walk shows it, and the
 * press that shows it: one only the other answer has takes that answer.
 */
export function useFixStep(
  id: ConnectId | null,
  point: FixPoint | null,
  onStep: (step: FixStep) => void,
): { step: FixStep | null; show: () => void } {
  const walk = id === null ? null : guideFor(id);
  const [answer, say] = useAnswer(walk);
  const step = id === null || point === null ? null : stepAt(id, point, undefined, answer);
  return {
    step,
    show: () => {
      if (step === null) return;
      if (walk !== null) say(answerWith(walk, answer, step.id));
      onStep(step);
    },
  };
}

/** A connection's steps, brought into sight at the one asked for. */
export function StepsView({
  id,
  asked,
  written,
  over = null,
}: {
  id: WalkId;
  asked: StepsState["asked"];
  /** Its written steps, for a connection with no walk. */
  written: ReactNode;
  /** A line over the walk, brought into sight with it. */
  over?: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const walk = guideFor(id);
  const [answer, say] = useAnswer(walk);
  /** Counts the times Lex found the reader's step, so the walk opens there each time. */
  const [found, setFound] = useState(0);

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
    // A walk is brought up whole: its picture stands above the title, and the answer's line above that.
    const top = box.current?.querySelector(".gq-said") ?? step.closest(".gw") ?? step;
    top.scrollIntoView({ block: "start" });
    step.focus({ preventScroll: true });
  }, [asked, walk]);

  const said = useSaidGuide(walk);
  const shown = said === null ? null : pathOf(said, answer);
  return (
    <div ref={box} className="cn-steps-box">
      {over}
      {shown === null ? (
        written
      ) : (
        <Guide
          key={`${asked?.round ?? 0}.${found}.${answer ?? ""}`}
          id={shown.id}
          steps={shown.steps}
          done={shown.done}
        />
      )}
      {said !== null && (
        <ShowLex
          id={id}
          guide={said}
          onStep={(step) => {
            // Lex knows every step, also one this answer left out.
            say(answerWith(said, answer, step));
            keepPlace(said.id, step);
            setFound((n) => n + 1);
          }}
        />
      )}
    </div>
  );
}

/** The first box of a form still empty, or null when each has something in it. */
function firstEmpty(form: HTMLElement): HTMLElement | null {
  const fields = form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
    "input:not([type=hidden], [type=checkbox], [type=radio], [type=file]), textarea",
  );
  return [...fields].find((f) => f.value === "" && !f.disabled && f.offsetParent !== null) ?? null;
}

/**
 * How a connection opens: one line on what it gives, what to have ready, and
 * its steps on the left; the box for the key or the sign-in on the right. On a
 * phone the box comes after them. A walk that comes to the box (guide/box.ts)
 * brings it up in the picture's place, at the first field still empty. A walk
 * with a question of its own asks it first, where "Show me how" stands: the
 * answer opens the steps there are for it.
 *
 * In one `column` there is one thing to do at a time, top to bottom: the
 * question by itself, then the sign-in, and "Show me how" under it. Who still
 * has to switch their account is shown those steps first, and the sign-in when
 * they come to it.
 */
export function WithSteps({
  id,
  steps,
  written = null,
  writtenCount = null,
  note = null,
  gain = true,
  column = false,
  ask = true,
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
  column?: boolean;
  /** False where the walk's question isn't asked by itself: somebody back from a sign-in has the form again. */
  ask?: boolean;
  children: ReactNode;
}) {
  const { t } = useCn();
  const stepsId = useId();
  const key = openingKey(id);
  const walk = guideFor(id);
  // Said here only for its question.
  const said = useSaidGuide(walk?.ask === undefined ? null : walk);
  const [answer, say] = useAnswer(walk);
  const [askedAgain, setAskedAgain] = useState(false);
  /** Not answered yet, and nobody was sent to a step. */
  const asking =
    said?.ask !== undefined &&
    answer === null &&
    steps.asked === null &&
    (ask || askedAgain);
  /** In one column: the steps before the sign-in are being done, so it waits. */
  const [before, setBefore] = useState(false);
  const count = asking ? null : stepCount(id, writtenCount, undefined, answer);
  const hasSteps = written !== null || walk !== null;
  const shows = steps.open && hasSteps && !asking;
  const showFirst = (to: Answer | null) => {
    const first = walk === null ? undefined : pathOf(walk, to).steps[0];
    if (first !== undefined) steps.show({ id: first.id, n: 1 });
  };
  const answered = (to: Answer) => {
    say(to);
    setAskedAgain(false);
    const waits = to === "no";
    setBefore(waits);
    // With nothing to do before it, the sign-in itself is next.
    if (column && !waits) setBrought((n) => n + 1);
    else showFirst(to);
  };
  const askAgain = () => {
    say(null);
    setAskedAgain(true);
    // Shut, it forgets the step it was sent to.
    if (steps.open) steps.toggle();
  };
  const toggle = () => {
    // Sent to a step before answering, whoever shuts the steps is asked: this button goes.
    if (answer === null) setAskedAgain(true);
    steps.toggle();
    setBefore(false);
    // In one column the button goes with the steps: the keyboard goes on from the sign-in.
    if (column) setBrought((n) => n + 1);
  };
  /** What the answer means for the steps under it, and the way to change it. */
  const saidOver = (line: ReactNode) => (
    <p className="gq-said">
      {line}{" "}
      <button type="button" className="ghost quiet" onClick={askAgain}>
        {t("walk.ask.change")}
      </button>
    </p>
  );
  // Without a key there is nothing to put in the box: the steps are what to press first.
  const first = gain && !SIGNS_IN[id];
  const box = useRef<HTMLDivElement>(null);
  const [atBox, setAtBox] = useState(false);
  /** Counts the times the reader was brought to the box, so each one moves the keyboard there. */
  const [brought, setBrought] = useState(0);
  const toBox = useCallback((at: boolean, moved: boolean) => {
    setAtBox(at);
    if (at) setBefore(false);
    if (at && moved) setBrought((n) => n + 1);
  }, []);
  useEffect(() => {
    if (brought > 0 && box.current) firstEmpty(box.current)?.focus();
  }, [brought]);
  const answerLine =
    answer !== null && said?.ask !== undefined ? saidOver(said.ask.answers[answer].note) : null;
  return (
    <div
      className={column ? "cn-with cn-one" : "cn-with"}
      data-steps={shows ? "open" : "shut"}
      data-at-box={atBox ? "yes" : undefined}
    >
      <div className="cn-with-in">
        <div className="cn-with-steps">
          {gain && <p className="cn-gain">{t(`${key}.gives`)}</p>}
          {!(column && asking) && (
            <ul className="cn-ready">
              {count !== null && !column && <li>{t("opening.steps", { count })}</li>}
              <li>{t("opening.ready", { what: t(`${key}.ready`) })}</li>
              {NEEDS_COMPUTER[id] && <li>{t("opening.computer")}</li>}
            </ul>
          )}
          {note}
          {asking && said !== null && (
            <AskFirst guide={said} onAnswer={answered} take={askedAgain} />
          )}
          {column && !shows && answerLine}
          {hasSteps && !asking && (!column || steps.open) && (
            <button
              type="button"
              className={steps.open ? "ghost quiet cn-how" : first ? "next cn-how" : "ghost cn-how"}
              aria-expanded={steps.open}
              aria-controls={stepsId}
              onClick={toggle}
            >
              {steps.open ? t("opening.hide") : t("opening.show")}
            </button>
          )}
          {hasSteps && (
            <div id={stepsId} hidden={!shows}>
              {shows && (
                <BoxBeside.Provider value={toBox}>
                  <StepsView
                    id={id}
                    asked={steps.asked}
                    written={written}
                    over={answerLine}
                  />
                </BoxBeside.Provider>
              )}
            </div>
          )}
        </div>
        {!(column && (asking || (before && shows))) && (
          <div ref={box} className="cn-with-box">
            {children}
          </div>
        )}
        {column && hasSteps && !asking && !steps.open && (
          <button type="button" className="ghost quiet cn-how" onClick={() => showFirst(answer)}>
            {t("opening.show")}
          </button>
        )}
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
        className={steps.open ? "ghost quiet cn-how" : "ghost cn-how"}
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
      <p
        className={verdict.state === "wrong" ? "cn-key-note wrong" : `cn-key-note ${verdict.state}`}
      >
        {verdict.state === "right" && <Check size={16} aria-hidden="true" />}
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
  const { step, show } = useFixStep(id, point, onStep);
  if (step === null) return null;
  return (
    <p className="cn-fix">
      <button type="button" className="prop-btn" onClick={show}>
        {t("fix.show", { step: step.n })}
      </button>
    </p>
  );
}

/** The written steps of a sign-in that has no walk: the same few on every platform. */
export function SignInSteps({ id, platform }: { id: ConnectId; platform: string }) {
  const { t } = useCn();
  return (
    <Guide
      steps={(SIGN_IN_STEPS[id] ?? []).map((step) => ({
        words: t(`opening.signIn.${step}`, { platform }),
      }))}
    />
  );
}

/** A platform this server has nothing set up for: one line, and nothing to press. */
export function NotAvailable({
  titleId,
  label,
  meanwhile,
}: {
  titleId: string;
  label: string;
  /** What to do until it is there. */
  meanwhile?: string;
}) {
  const { t, locale } = useCn();
  const line = t("unavailable", { label });
  return (
    <section className="cn-change" aria-labelledby={titleId}>
      <header className="cn-write-head">
        <div>
          <h3 className="cs-title" id={titleId}>
            {label}
          </h3>
          <p className="cn-wp-state">
            {meanwhile === undefined
              ? line
              : joinSentences([line, sentence(meanwhile, locale)], locale)}
          </p>
        </div>
      </header>
    </section>
  );
}
