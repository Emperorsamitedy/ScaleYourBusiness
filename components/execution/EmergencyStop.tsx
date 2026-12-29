"use client";

// The emergency stop — P3-12, rule 15: "one owner-visible control
// halts everything in flight within seconds."
//
// ONE control, rendered on every surface that can cause a write, so
// an owner never has to go looking for it.
//
// It asks once before it stops, and starting again is one press (the owner,
// 29 December 2026, TASKS-TEDI 150). Until then it was the other way round,
// mirroring P1-44's watch override: stopping was one click with no
// confirmation, because the person at the keyboard in an emergency gets to
// stop the machine, and starting again asked, because that is the direction
// that can cost something. So the question costs an emergency as little as it
// can: the button that opened it answers it, in the same place, focused, and
// Escape or a press elsewhere leaves things running. Unchanged: stopping
// needs no sign-in and any role may; starting again needs an owner signed in.
//
// Once stopped, the word takes the whole place of the stop and "start" stands
// beside it, so a press too many in a hurry lands on words; and the start
// button counts no press within a second of the stop.
//
// A press the server didn't answer says that nothing was stopped (stop-model.ts).
// The state is read again when the page is come back to, and now and then while
// stopped: another tab or another person may have pressed since.
//
// Sheet system (ux-spec §2): an ink-bordered control with a verb and an
// arrow, never a colour. What it does is printed beside it, not hidden
// in a tooltip. When halted it is a paper sheet with a worded, underlined
// STOPPED flag and a heavier rule, and it says plainly what is and isn't
// stopped: nothing executes, but reading, planning and proposing continue.
//
// The approval queue's design (2026-10-17) carries the control in its ink
// masthead: variant "masthead" is the same behaviour as an alarm-bordered
// mono button, and — when halted — a STOPPED word and the one press that
// starts again. What it asks or has to say hangs under it, so the bar never
// moves. `onState` tells the host screen
// whether everything is halted, so it can say so beside its own buttons.
//
// A press is told to the page (the STOP_CHANGED window event), so whatever
// else shows the state reads it again and never disagrees: a second stop
// on the same page, or Home's status card (2026-11-17), which says
// "Stopped. Nothing executes." but carries no stop of its own. The stop
// lives in the strip, in the same place on every screen.

import { useCallback, useEffect, useId, useRef, useState } from "react";
import "../../app/queue.css";
import { useTranslations } from "next-intl";
import { useRole } from "../auth/RoleContext";
import { useAppLocale } from "../sheet/useTr";
import type { AppLocale } from "../../lib/i18n/locales";
import { intlTag } from "../../lib/i18n/locales";
import type { Failure, Halt } from "./stop-model";
import {
  STOP_CHANGED,
  afterReading,
  heldKey,
  onPress,
  pressStop,
  readStop,
  readsAgainIn,
  startsAgain,
} from "./stop-model";

/** English keeps en-GB, as the stop always has; another language writes its own. */
const tagOf = (locale: AppLocale): string => (locale === "en" ? "en-GB" : intlTag(locale));

type State =
  // Not answered yet: the masthead keeps the control's place, so nothing beside it moves.
  | { phase: "reading" }
  | { phase: "hidden" }
  | {
      phase: "ready";
      halt: Halt;
      busy: boolean;
      asking: boolean;
      said: Said | null;
      /** How wide the stop was that has just gone: the words take all of its place. */
      wide?: number;
    };

/** What hangs under the control besides the question: a press that failed, or that things run again. */
type Said = Failure | { key: "started" };

const isStarted = (said: Said | null): boolean =>
  said !== null && "key" in said && said.key === "started";

const isUnanswered = (said: Said | null): boolean =>
  said !== null && "key" in said && (said.key === "notStopped" || said.key === "notStarted");

/** Where the focus goes once a press has changed the control under it. */
const FOCUS = { true: "[data-stopped]", false: "[data-stop]" } as const;
/** How long "started again" stays, unless it is pressed away. */
const SAID_MS = 8_000;

function whenWord(iso: string | null, locale: AppLocale): string {
  if (!iso) return "";
  return new Date(iso).toLocaleString(tagOf(locale), {
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** "14:02" today, "Fri 16 Oct 14:02" otherwise — short enough for the masthead. */
function shortWhen(iso: string, locale: AppLocale): string {
  const d = new Date(iso);
  const tag = tagOf(locale);
  const time = d.toLocaleTimeString(tag, { hour: "2-digit", minute: "2-digit", hour12: false });
  return d.toDateString() === new Date().toDateString()
    ? time
    : `${d.toLocaleDateString(tag, { weekday: "short", day: "numeric", month: "short" })} ${time}`;
}

export function EmergencyStop({
  variant = "bar",
  onState,
}: {
  variant?: "bar" | "masthead";
  onState?: (halted: boolean) => void;
} = {}) {
  const self = useId();
  const t = useTranslations("stop");
  const locale = useAppLocale();
  const [state, setState] = useState<State>({ phase: "reading" });
  // Idea 52: anyone on the team can stop; starting again is an owner's.
  const resumeWhy = useRole().why("stop.resume");
  const halted = state.phase === "ready" ? state.halt.halted : null;
  useEffect(() => {
    if (halted !== null) onState?.(halted);
  }, [halted, onState]);

  const box = useRef<HTMLDivElement>(null);

  /** The state as last shown; the presses made and answered so far; when a stop last came on. */
  const known = useRef<Halt | null>(null);
  const presses = useRef({ count: 0, open: false });
  const hurried = useRef(-Infinity);
  const refocus = useRef(false);

  const show = useCallback((halt: Halt, said: Said | null, focus: boolean) => {
    if (halt.halted && known.current?.halted === false) hurried.current = performance.now();
    refocus.current = focus && known.current?.halted !== halt.halted;
    known.current = halt;
    const wide = box.current?.querySelector<HTMLElement>("[data-stop]")?.offsetWidth;
    setState({ phase: "ready", halt, busy: false, asking: false, said, ...(wide && { wide }) });
  }, []);

  // Once the other control is on the page, and not before: a frame could come first,
  // and then the focus was lost.
  useEffect(() => {
    if (halted === null || !refocus.current) return;
    refocus.current = false;
    box.current?.querySelector<HTMLElement>(FOCUS[`${halted}`])?.focus();
  }, [halted]);

  const load = useCallback(
    async (tell = false) => {
      const { count } = presses.current;
      const read = await readStop();
      // Pressed meanwhile: the press's own answer is the newer one.
      if (presses.current.open || presses.current.count !== count) return;
      const first = known.current === null;
      const next = afterReading(known.current, read);
      if (next === "keep") return;
      if (next === "hidden") return setState({ phase: "hidden" });
      show(next, null, box.current?.contains(document.activeElement) ?? false);
      if (tell && !first) window.dispatchEvent(new CustomEvent(STOP_CHANGED, { detail: self }));
    },
    [self, show],
  );

  useEffect(() => {
    void load();
    const back = () => {
      if (!document.hidden) void load(true);
    };
    window.addEventListener("focus", back);
    window.addEventListener("online", back);
    document.addEventListener("visibilitychange", back);
    return () => {
      window.removeEventListener("focus", back);
      window.removeEventListener("online", back);
      document.removeEventListener("visibilitychange", back);
    };
  }, [load]);

  const every =
    state.phase === "ready" && !state.busy
      ? readsAgainIn({ halted: state.halt.halted, unanswered: isUnanswered(state.said) })
      : null;
  useEffect(() => {
    if (every === null) return;
    const timer = setInterval(() => {
      if (!document.hidden) void load(true);
    }, every);
    return () => clearInterval(timer);
  }, [every, load]);

  // Another stop on this page was pressed: read the state it left.
  useEffect(() => {
    const on = (e: Event) => {
      if ((e as CustomEvent<string>).detail !== self) void load();
    };
    window.addEventListener(STOP_CHANGED, on);
    return () => window.removeEventListener(STOP_CHANGED, on);
  }, [load, self]);

  // Escape, or a press or a step anywhere else, leaves things as they are.
  const hangs = state.phase === "ready" && !state.busy && (state.asking || state.said !== null);
  const passing = hangs && isStarted(state.said);
  useEffect(() => {
    if (!hangs) return;
    const close = () =>
      setState((cur) =>
        cur.phase === "ready" && !cur.busy ? { ...cur, asking: false, said: null } : cur,
      );
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    const outside = (e: Event) => {
      if (!box.current?.contains(e.target as Node)) close();
    };
    document.addEventListener("keydown", key);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    const timer = passing ? setTimeout(close, SAID_MS) : undefined;
    return () => {
      document.removeEventListener("keydown", key);
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      clearTimeout(timer);
    };
  }, [hangs, passing]);

  if (state.phase === "reading") {
    if (variant !== "masthead") return null;
    // The control's own width, unseen and unpressable, until its state is known.
    return (
      <div className="es-mast es-mast-wait" aria-hidden="true">
        <span className="es-mast-stop">
          <span className="es-long">{t("stop")}</span>
          <span className="es-short">{t("stopShort")}</span>
        </span>
      </div>
    );
  }
  if (state.phase === "hidden") return null;
  const s = state;

  const press = async () => {
    const what = onPress({ halted: s.halt.halted, asking: s.asking });
    if (what === "ask") return setState({ ...s, asking: true, said: null });
    if (what === "start" && !startsAgain(performance.now(), hurried.current)) {
      hurried.current = performance.now();
      return;
    }
    setState({ ...s, busy: true, said: null });
    presses.current = { count: presses.current.count + 1, open: true };
    const out = await pressStop(what);
    presses.current = { count: presses.current.count + 1, open: false };
    // A question that failed stays open: the next press tries again.
    if ("failure" in out) return setState({ ...s, busy: false, said: out.failure });
    const said = what === "start" ? ({ key: "started" } as const) : null;
    show(out.halt, said, true);
    window.dispatchEvent(new CustomEvent(STOP_CHANGED, { detail: self }));
  };

  const failed = s.said !== null && !isStarted(s.said);
  const line = s.busy
    ? t(s.halt.halted ? "starting" : "stopping")
    : s.said
      ? "words" in s.said
        ? s.said.words
        : t(s.said.key)
      : s.asking
        ? t("ask")
        : null;
  // Spoken at once: the question and a failure; the rest waits its turn.
  const role = s.asking || failed ? "alert" : "status";

  /** The stop: the same button asks and answers, and never changes its size. */
  const stopButton = (className: string, says: string) => (
    <button
      type="button"
      data-stop
      className={className}
      data-asking={s.asking || undefined}
      aria-disabled={s.busy || undefined}
      aria-describedby={says}
      onKeyDown={(e) => {
        if (heldKey(e)) e.preventDefault();
      }}
      onClick={(e) => {
        e.currentTarget.focus(); // Safari doesn't focus a pressed button
        if (!s.busy) void press();
      }}
    >
      <span className="es-words">
        <span className="es-rest">
          {/* One word where room is short (the strip on a phone); the full name everywhere else. */}
          <span className="es-long">{t("stop")}</span>
          <span className="es-short">{t("stopShort")}</span>
        </span>
        {s.asking && (
          <span className="es-yes">
            <span className="es-long">{t("yesStop")}</span>
            <span className="es-short">{t("yesShort")}</span>
          </span>
        )}
      </span>
    </button>
  );
  const startButton = (className: string) => (
    <button
      type="button"
      className={className}
      // Not `disabled`: that drops the focus, and a start that failed is pressed again.
      aria-disabled={s.busy || undefined}
      aria-describedby="es-start-what"
      onKeyDown={(e) => {
        if (heldKey(e)) e.preventDefault();
      }}
      onClick={() => {
        if (!s.busy) void press();
      }}
    >
      <span className="es-long">{t("startUp")}</span>
      <span className="es-short">{t("startShort")}</span>
    </button>
  );
  const startWhat = (
    <span className="sr-only" id="es-start-what">
      {t("startNote")}
    </span>
  );

  if (variant === "masthead") {
    const hang = line !== null && (
      <p className="es-hang" role={role}>
        {line}
      </p>
    );
    if (!s.halt.halted) {
      return (
        <div className="es-mast" data-focus="emergency-stop" ref={box}>
          {stopButton("es-mast-stop", "es-mast-what")}
          <span className="sr-only" id="es-mast-what">
            {t("what")}
          </span>
          {hang}
        </div>
      );
    }
    return (
      <div className="es-mast es-mast-halted" data-focus="emergency-stop" ref={box}>
        {!resumeWhy && startButton("es-mast-stop es-mast-go")}
        {!resumeWhy && startWhat}
        {/* Where the stop was: a press too many lands on words. */}
        <p
          className="es-mast-state"
          role="status"
          tabIndex={-1}
          data-stopped
          style={{ minWidth: s.wide }}
        >
          <span className="es-mast-word">
            <span className="es-long">
              {s.halt.halted_at
                ? t("stoppedAt", { when: shortWhen(s.halt.halted_at, locale) })
                : t("stoppedShort")}
            </span>
            <span className="es-short">{t("stoppedWord")}</span>
          </span>
          {resumeWhy && <span className="es-mast-why">{resumeWhy}</span>}
        </p>
        {hang}
      </div>
    );
  }

  if (!s.halt.halted) {
    return (
      <div className="es-bar es-run" data-focus="emergency-stop" ref={box}>
        {stopButton("es-stop es-verb", "es-what")}
        <p className="es-what" id="es-what" role={line === null ? undefined : role}>
          {line ?? t("what")}
        </p>
      </div>
    );
  }

  return (
    <section
      className="card ops-card es-halted es-sheet"
      role="alert"
      data-focus="emergency-stop"
      ref={box}
    >
      <p className="flag es-flag">{t("flag")}</p>
      <h2 className="prop-title small es-title" tabIndex={-1} data-stopped>
        {s.halt.halted_at
          ? t("titleSince", { when: whenWord(s.halt.halted_at, locale) })
          : t("title")}
      </h2>
      <p className="auth-copy es-copy">{t("copy")}</p>
      {s.halt.reason && <p className="conn-note">{t("youSaid", { reason: s.halt.reason })}</p>}
      {line && <p className="conn-note">{line}</p>}
      {resumeWhy ? (
        <p className="conn-note">{resumeWhy}</p>
      ) : (
        <div className="es-actions">
          <p className="conn-note es-confirm" id="es-start-what">
            {t("startNote")}
          </p>
          {startButton("prop-btn es-verb")}
        </div>
      )}
    </section>
  );
}
