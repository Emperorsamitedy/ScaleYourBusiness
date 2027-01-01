"use client";

// Solving a finding where it stands (TASKS-TEDI 173, from the testers' list of
// 30 December): under its short description, the ready-made ways (several can
// be picked) and a field that is always open for their own idea or why not;
// then one or two questions; then a plan that starts with one press and is
// ticked off here. Under it, closed until pressed, a field for anything they
// remember about it. What was picked, said and answered stays with the
// finding, and the bell and History follow it (lib/solutions).

import { useId, useState } from "react";
import type { ReactNode } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import type { FindingWays, FollowUp, PlanStep, Solution } from "../../lib/solutions/types";
import { PLACES, SOLVE_LIMITS } from "../../lib/solutions/types";
import { Fold } from "../sheet/Fold";
import { NoteForm, NoteList, Refused } from "../notes/Notes";
import type { Refusal } from "../notes/send";
import { usePress } from "../notes/send";
import type { Solving } from "./useSolving";
import "../../app/solve.css";

/** Advice of the report that answers this finding, as one more way to pick. */
export interface Advice {
  /** "r0": its place in the report. */
  id: string;
  title: string;
  /** The first sentence of its reason. */
  how: string;
  /** Its range, cases and "Not for us", opened when pressed. */
  numbers: ReactNode;
  /** Already answered: how it stands, in words. */
  settled: string | null;
}

const useT = () => useTranslations("report.solve");

/* ── pick ── */

function Pick({
  ways,
  thinking,
  advice,
  before,
  onPick,
  onKeep,
}: {
  ways: FindingWays["ways"];
  /** The ready-made ways are still being thought of. */
  thinking: boolean;
  advice: readonly Advice[];
  /** What was picked and said before, when they go back to change it. */
  before: Solution | null;
  onPick: (picked: string[], words: string) => Promise<Refusal | null>;
  /** Back to where it was. */
  onKeep: (() => void) | null;
}) {
  const t = useT();
  const id = useId();
  // A newer report has ways of its own: only what still reads the same stays picked.
  const [picked, setPicked] = useState<string[]>(() =>
    (before?.picked ?? [])
      .filter((p) => [...advice, ...ways].some((w) => w.id === p.id && w.title === p.title))
      .map((p) => p.id),
  );
  const [words, setWords] = useState(before?.own_words ?? "");
  const { busy, why, press } = usePress();
  const toggle = (w: string) =>
    setPicked((cur) => (cur.includes(w) ? cur.filter((x) => x !== w) : [...cur, w]));
  const row = (w: { id: string; title: string; how: string }, more?: ReactNode) => (
    <li key={w.id}>
      <label className="sv-way">
        <input
          type="checkbox"
          checked={picked.includes(w.id)}
          onChange={() => toggle(w.id)}
          disabled={busy}
        />
        <span>
          <b>{w.title}</b>
          <span>{w.how}</span>
        </span>
      </label>
      {more}
    </li>
  );
  const some = ways.length > 0 || advice.length > 0;
  return (
    <>
      {(some || thinking) && <h4 className="sv-h">{t("pick.title")}</h4>}
      {some && (
        <ul className="sv-ways">
          {advice.map((a) =>
            a.settled === null ? (
              row(
                a,
                <Fold label={t("pick.numbers")} className="rq-proof sv-numbers">
                  {a.numbers}
                </Fold>,
              )
            ) : (
              <li key={a.id} className="sv-settled">
                <p>
                  <b>{a.title}</b>
                  <span>{a.settled}</span>
                </p>
                <Fold label={t("pick.numbers")} className="rq-proof sv-numbers">
                  {a.numbers}
                </Fold>
              </li>
            ),
          )}
          {ways.map((w) => row(w))}
        </ul>
      )}
      {thinking && (
        <p className="sv-wait" role="status">
          {t("pick.thinking")}
        </p>
      )}
      <form
        className="sv-form noprint"
        onSubmit={(e) => {
          e.preventDefault();
          void press(() => onPick(picked, words));
        }}
      >
        <label htmlFor={`${id}-w`}>{t("pick.own")}</label>
        <textarea
          id={`${id}-w`}
          className="field"
          rows={2}
          maxLength={SOLVE_LIMITS.words}
          placeholder={t("pick.ownExample")}
          value={words}
          onChange={(e) => setWords(e.target.value)}
          disabled={busy}
        />
        <div className="sv-acts">
          <button
            type="submit"
            className="act solid"
            disabled={busy || (picked.length === 0 && words.trim() === "")}
          >
            {busy ? t("pick.going") : t("pick.go")}
          </button>
          {onKeep && (
            <button type="button" className="sv-link" onClick={onKeep} disabled={busy}>
              {t("pick.keep")}
            </button>
          )}
        </div>
        <Refused why={why} />
      </form>
    </>
  );
}

/* ── one or two questions ── */

interface Given {
  answer: string;
  unsure: boolean;
}

function Ask({
  questions,
  onAnswer,
  onBack,
}: {
  questions: readonly FollowUp[];
  onAnswer: (answers: Given[]) => Promise<Refusal | null>;
  /** Null for one of an earlier report: its ways are gone. */
  onBack: (() => void) | null;
}) {
  const t = useT();
  const id = useId();
  const [given, setGiven] = useState<Given[]>(questions.map(() => ({ answer: "", unsure: false })));
  const { busy, why, press } = usePress();
  const set = (i: number, g: Given) => setGiven((cur) => cur.map((x, j) => (j === i ? g : x)));
  return (
    <form
      className="sv-form noprint"
      onSubmit={(e) => {
        e.preventDefault();
        void press(() => onAnswer(given));
      }}
    >
      <h4 className="sv-h">{t("ask.title", { count: questions.length })}</h4>
      {questions.map((q, i) => {
        const g = given[i]!;
        const typed = g.unsure || q.options.includes(g.answer) ? "" : g.answer;
        return (
          <fieldset key={q.ask} className="sv-ask">
            <legend>{q.ask}</legend>
            <div className="rp-chips">
              {q.options.map((o) => (
                <button
                  key={o}
                  type="button"
                  className={!g.unsure && g.answer === o ? "rp-chip on" : "rp-chip"}
                  aria-pressed={!g.unsure && g.answer === o}
                  onClick={() => set(i, { answer: g.answer === o ? "" : o, unsure: false })}
                  disabled={busy}
                >
                  {o}
                </button>
              ))}
              <button
                type="button"
                className={g.unsure ? "rp-chip on" : "rp-chip"}
                aria-pressed={g.unsure}
                onClick={() => set(i, { answer: "", unsure: !g.unsure })}
                disabled={busy}
              >
                {t("ask.unsure")}
              </button>
            </div>
            <input
              id={`${id}-${i}`}
              className="field"
              aria-label={t("ask.ownLabel")}
              placeholder={t("ask.own")}
              maxLength={SOLVE_LIMITS.answer}
              value={typed}
              onChange={(e) => set(i, { answer: e.target.value, unsure: false })}
              disabled={busy}
            />
          </fieldset>
        );
      })}
      <div className="sv-acts">
        <button
          type="submit"
          className="act solid"
          disabled={busy || given.some((g) => !g.unsure && g.answer.trim() === "")}
        >
          {busy ? t("ask.going") : t("ask.go")}
        </button>
        {onBack && (
          <button type="button" className="sv-link" onClick={onBack} disabled={busy}>
            {t("back")}
          </button>
        )}
      </div>
      <Refused why={why} />
    </form>
  );
}

/* ── the plan ── */

function Step({
  step,
  started,
  onTick,
  onRetry,
}: {
  step: PlanStep;
  started: boolean;
  /** Null for somebody who may only read. */
  onTick: ((done: boolean) => void) | null;
  /** Ask ScaleX to begin it once more. */
  onRetry: (() => void) | null;
}) {
  const t = useT();
  const mine = step.who === "scalex";
  // What ScaleX couldn't begin is theirs to do after all, or to try again.
  const stuck = mine && step.problem !== null;
  const text = (
    <span>
      <span className="sv-who">{mine ? t("plan.scalex") : t("plan.you")}</span>
      <span className={step.done && (!mine || stuck) ? "sv-did" : undefined}>{step.text}</span>
    </span>
  );
  return (
    <li>
      {started && (!mine || stuck) && onTick ? (
        <label className="sv-way">
          <input type="checkbox" checked={step.done} onChange={(e) => onTick(e.target.checked)} />
          {text}
        </label>
      ) : (
        <p className="sv-step">{text}</p>
      )}
      {started && mine && step.href && (
        <Link className="sv-open noprint" href={step.href}>
          {t("plan.waits")}
        </Link>
      )}
      {started && stuck && !step.done && (
        <>
          <p className="sv-no">
            {t("plan.cant")} {step.problem}
          </p>
          {onRetry && (
            <button type="button" className="sv-link noprint" onClick={onRetry}>
              {t("plan.retry")}
            </button>
          )}
        </>
      )}
      {started && !mine && !step.done && step.place && (
        <Link className="sv-open noprint" href={PLACES[step.place]}>
          {t("plan.open")}
        </Link>
      )}
    </li>
  );
}

function Plan({
  solution,
  may,
  act,
  onBack,
}: {
  solution: Solution;
  may: boolean;
  act: Solving["act"];
  onBack: (() => void) | null;
}) {
  const t = useT();
  const { busy, why, press } = usePress();
  const plan = solution.plan!;
  const { id, status } = solution;
  const started = status === "started" || status === "done";
  return (
    <div className="sv-plan">
      <p className="sv-state">
        {status === "done" ? t("plan.done") : started ? t("plan.started") : t("plan.ready")}
      </p>
      <h4 className="sv-h">{plan.title}</h4>
      <ol className="sv-steps">
        {plan.steps.map((s, i) => (
          <Step
            key={s.text}
            step={s}
            started={started}
            onTick={
              may && !busy
                ? (done) => void press(() => act({ action: "tick", id, step: i, done }))
                : null
            }
            onRetry={may && !busy ? () => void press(() => act({ action: "start", id })) : null}
          />
        ))}
      </ol>
      {may && status !== "done" && (
        <div className="sv-acts noprint">
          {!started && (
            <button
              type="button"
              className="act solid"
              onClick={() => void press(() => act({ action: "start", id }))}
              disabled={busy}
            >
              {busy ? t("plan.starting") : t("plan.start")}
            </button>
          )}
          {!started && onBack && (
            <button type="button" className="sv-link" onClick={onBack} disabled={busy}>
              {t("back")}
            </button>
          )}
          {started && (
            <button
              type="button"
              className="sv-link"
              onClick={() => void press(() => act({ action: "drop", id }))}
              disabled={busy}
            >
              {t("plan.drop")}
            </button>
          )}
        </div>
      )}
      {!started && <p className="sv-small">{t("plan.safe")}</p>}
      <Refused why={why} />
    </div>
  );
}

/* ── what they remember about it ── */

function Remember({ about, solving }: { about: string; solving: Solving }) {
  const t = useTranslations("notes");
  const told = solving.notes.filter((n) => n.about === about);
  return (
    <Fold
      label={told.length > 0 ? t("told", { count: told.length }) : t("remembered")}
      className="sv-fact noprint"
    >
      <NoteList notes={told} tell={solving.tell} />
      <NoteForm kind="note" about={about} tell={solving.tell} />
    </Fold>
  );
}

/* ── one finding ── */

export function Solve({
  title,
  at,
  reportId,
  advice,
  solution,
  solving,
}: {
  /** The finding's own title: what is remembered is kept under it. */
  title: string;
  /** Its place in this report; null for one of an earlier report, which keeps its plan only. */
  at: number | null;
  reportId: string;
  advice: readonly Advice[];
  solution: Solution | null;
  solving: Solving;
}) {
  const t = useT();
  /** They went back to what they picked. */
  const [again, setAgain] = useState(false);
  const ways = (at === null ? null : solving.ways?.find((w) => w.finding === at)?.ways) ?? [];
  const thinking = at !== null && solving.may && solving.ways === null && !solving.waysFailed;
  const picking = at !== null && (solution === null || again);
  const back = at === null ? null : () => setAgain(true);
  // Somebody who may only read, where nothing has been picked yet.
  if (!solving.may && solution === null) return null;
  return (
    <div className="sv">
      {picking && solving.may && (
        <Pick
          key={solution?.id ?? "new"}
          ways={ways}
          thinking={thinking}
          advice={advice}
          before={solution}
          onPick={async (picked, words) => {
            const why = await solving.act({
              action: "pick",
              report_id: reportId,
              finding: at,
              picked,
              words,
            });
            if (why === null) setAgain(false);
            return why;
          }}
          onKeep={solution === null ? null : () => setAgain(false)}
        />
      )}
      {!picking && solution !== null && (
        <>
          {(solution.picked.length > 0 || solution.own_words !== null) && (
            <p className="sv-picked">
              <b>{t("picked")}</b>{" "}
              {[...solution.picked.map((p) => p.title), solution.own_words]
                .filter((x) => x !== null)
                .join(" · ")}
            </p>
          )}
          {solution.status === "asking"
            ? solving.may && (
                <Ask
                  key={solution.id}
                  questions={solution.questions}
                  onAnswer={(answers) =>
                    solving.act({ action: "answer", id: solution.id, answers })
                  }
                  onBack={back}
                />
              )
            : solution.plan !== null && (
                <Plan solution={solution} may={solving.may} act={solving.act} onBack={back} />
              )}
          {solution.status === "done" && solving.may && back && (
            <button type="button" className="sv-link noprint" onClick={back}>
              {t("another")}
            </button>
          )}
        </>
      )}
      {solving.may && <Remember about={title} solving={solving} />}
    </div>
  );
}
