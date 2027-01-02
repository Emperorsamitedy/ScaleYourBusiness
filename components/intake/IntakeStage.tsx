"use client";

// The intake — the signature screen (specs/ux-spec-v1.md §4), laid out as
// the owner's design intake-v2: masthead; the channel bank (one tile per
// area, one bar per question); the question panel on the left; three paper
// cards on the right (live reading, report readiness, the area's record);
// the tape along the bottom. Every figure on screen is the server's
// (lib/intake/service.ts): area bars and status, the record, readiness,
// the derived figure, the business name. The client orchestrates and
// re-words; it decides nothing about a question's content (rule 4).
//
// The motion reports state (P0-60, §2):
//   answering → (submit) → leaving (the sheet departs on --d-record; the
//   PUT rides inside it) → the new row lands in the record with the
//   marker (--d-record) → the next question rises (--d-move).
// The JS depart wait reads the same --d-record token the CSS runs on, so
// the two agree; under prefers-reduced-motion both are zero.
//
// First paint is skeleton-free: the shell renders immediately and the
// first question rises when state arrives from a single POST on mount.
//
// Decluttered 2026-11-09 on the owner's instruction: captions that restate
// a heading are gone, and explanations (the pause and done ledes, the boot
// error's reason, the question's purpose, how a figure was worked out) sit
// behind one closed "How this works" / "Why?" per card (.ix-how).

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import type {
  AnswerAction,
  AnswerResponse,
  ChangeCard,
  IntakeState,
  RecordFact,
  ReconcileResponse,
} from "@/lib/intake/types";
import type { NearestShown } from "@/lib/intake/nearest-view";
import "@/app/intake.css";
import { AreaTiles } from "./AreaTiles";
import { DoneCard } from "./DoneCard";
import { FactCard } from "./FactCard";
import { FoundAnswer, decideFoundAnswer } from "./FoundAnswer";
import { KeepAccess } from "./KeepAccess";
import { ClosingLeftover } from "./LeftoverPanel";
import { LiveReading, Readiness } from "./LiveReading";
import { Masthead } from "./Masthead";
import { departMs } from "./motion";
import { QuestionCard } from "./QuestionCard";
import type { PickedProducts } from "./SiteProducts";
import { NearestLine } from "./Nearest";
import { ReconcilePanel } from "./ReconcilePanel";
import { RecordSheet } from "./RecordSheet";
import { Tape } from "./Tape";
import {
  areaName,
  bankId,
  channelNo,
  connectorLegend,
  factLabel,
  factValue,
  justNear,
  leftInArea,
  previousQuestion,
  showFromStart,
} from "./record";
import { INTAKE_ERROR_CODES, useIntakeWords } from "./words";

/** Clear space between the question and the bars above and below it, in px. */
const STAY_GAP = 20;

/**
 * Beside the cards the question stays while they scroll (TASKS-TEDI 52). Its
 * `top` is under the masthead, with clear space; a question taller than the
 * window gets a higher one, so it scrolls until its last button is in view
 * and stays from there. A new question that would begin above the window is
 * shown from its start. One column (phones) has none of this, except that a
 * question asked from the record below it (`asked` counts those) is brought
 * into view: it would open out of sight.
 */
function useStayingQuestion(shown: string | null, asked: number) {
  const left = useRef<HTMLDivElement | null>(null);
  const lastAsked = useRef(asked);
  useEffect(() => {
    const el = left.current;
    const stage = el?.closest<HTMLElement>(".ix");
    if (!el || !stage) return;
    const bar = (name: string) => stage.querySelector<HTMLElement>(name)?.offsetHeight ?? 0;
    const place = () => {
      const top = bar(".ix-mast") + STAY_GAP;
      const fits = window.innerHeight - bar(".ix-tape") - STAY_GAP - el.offsetHeight;
      el.style.setProperty("--ix-stay", `${Math.min(top, fits)}px`);
    };
    place();
    const main = el.parentElement;
    const above = el.getBoundingClientRect().top < bar(".ix-mast");
    const stays = getComputedStyle(el).position === "sticky";
    const fromRecord = lastAsked.current !== asked;
    lastAsked.current = asked;
    if (main && showFromStart({ above, stays, asked: fromRecord })) {
      window.scrollBy({ top: main.getBoundingClientRect().top - bar(".ix-mast") });
    }
    const watch = new ResizeObserver(place);
    watch.observe(el);
    watch.observe(stage);
    window.addEventListener("resize", place);
    return () => {
      watch.disconnect();
      window.removeEventListener("resize", place);
    };
  }, [shown, asked]);
  return left;
}

type Phase = "boot" | "boot_error" | "answering" | "leaving";

/** A refusal from the intake routes: its code worded in the person's language (L-2). */
interface ErrorPayload {
  error?: string;
  code?: string;
  values?: Record<string, string | number>;
}

/** P0-87 telemetry: batched, fire-and-forget, never breaks the intake. */
interface TelemetryEvent {
  kind: string;
  question_id?: string | null;
  ms_since_shown?: number | null;
  meta?: Record<string, unknown> | null;
}

export function IntakeStage({
  signedIn = false,
}: {
  /** Whether the person is signed in: then their business is in their account, and no link back is offered. */
  signedIn?: boolean;
} = {}) {
  const [state, setState] = useState<IntakeState | null>(null);
  const [phase, setPhase] = useState<Phase>("boot");
  const [serverError, setServerError] = useState<string | null>(null);
  const [resumeNotice, setResumeNotice] = useState<string | null>(null);
  // The area the owner chose on the tile row; cleared when it runs dry.
  const [focusSection, setFocusSection] = useState<string | null>(null);
  // The record row just laid down — it carries the marker.
  const [freshKey, setFreshKey] = useState<string | null>(null);
  // What own words in the answer just given are closest to, said once, above what is asked next.
  const [near, setNear] = useState<NearestShown[]>([]);
  // What a screen reader hears after a record.
  const [announce, setAnnounce] = useState("");
  const booted = useRef(false);
  const [asked, setAsked] = useState(0);
  /** An answer opened from the tape to change (TASKS-TEDI 73); the question underneath stays as it is. */
  const [changing, setChanging] = useState<ChangeCard | null>(null);
  /** A fact opened from the tape that has nothing to change here: read in its place (TASKS-TEDI 104). */
  const [viewing, setViewing] = useState<RecordFact | null>(null);
  /** The opened answer holds edits: another box asks for them to be saved or left first. */
  const edited = useRef(false);
  /** The same for the question underneath: a file question takes its place. */
  const questionEdited = useRef(false);
  /** The question on the screen: its half-typed answer outlives a state that asks it again. */
  const asking = useRef<string | null>(null);
  /** The newest press on the tape: an older one's late reply never takes its place. */
  const pressed = useRef(0);
  const left = useStayingQuestion(
    state === null ? null : (changing?.key ?? viewing?.key ?? state.question?.id ?? "done"),
    asked,
  );
  // Requests in flight — the masthead says "Saving…" only while one is.
  const [inFlight, setInFlight] = useState(0);
  const begin = useCallback(() => setInFlight((n) => n + 1), []);
  const end = useCallback(() => setInFlight((n) => Math.max(0, n - 1)), []);
  const [pauseOpen, setPauseOpen] = useState(false);
  const t = useTranslations("intake");
  const { tr, locale } = useIntakeWords();
  // The words are read inside callbacks; a ref keeps them current without re-creating every callback.
  const words = useRef({ tr, locale });
  words.current = { tr, locale };
  /** A server refusal in the person's language: its code when the catalogue has it. */
  const refusal = useCallback((payload: ErrorPayload | null, fallback: string): string => {
    const w = words.current.tr;
    const code = payload?.code;
    if (!code || !INTAKE_ERROR_CODES.has(code)) return w(fallback);
    const values = payload?.values ?? {};
    const problem = w(`error.${code}`, values);
    return typeof values.field === "string"
      ? w("error.field", { field: values.field, problem })
      : problem;
  }, []);

  // P1-57: arriving from a resume link. An expired link still lands here
  // with a usable intake rather than an apology page.
  useEffect(() => {
    const flag = new URLSearchParams(window.location.search).get("resume");
    if (flag === "ok") setResumeNotice(words.current.tr("stage.resumed"));
    if (flag === "expired") setResumeNotice(words.current.tr("stage.expired"));
    if (flag) window.history.replaceState({}, "", window.location.pathname);
  }, []);

  // P0-87: hesitation, confusion, abandonment — all observable.
  const eventQueue = useRef<TelemetryEvent[]>([]);
  const shownAt = useRef<number | null>(null);
  const firstInputSent = useRef(false);

  const flushEvents = useCallback((useBeacon = false): void => {
    const events = eventQueue.current;
    if (events.length === 0) return;
    eventQueue.current = [];
    const body = JSON.stringify({ events });
    try {
      if (useBeacon && navigator.sendBeacon) {
        navigator.sendBeacon("/api/intake/events", body);
      } else {
        void fetch("/api/intake/events", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body,
          keepalive: true,
        }).catch(() => undefined);
      }
    } catch {
      // Telemetry must never break the intake.
    }
  }, []);

  const track = useCallback(
    (event: TelemetryEvent, flush = true): void => {
      eventQueue.current.push(event);
      if (flush) flushEvents();
    },
    [flushEvents],
  );

  useEffect(() => {
    const onHide = (): void => {
      if (document.visibilityState !== "hidden") return;
      eventQueue.current.push({ kind: "page_hidden" });
      flushEvents(true);
    };
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, [flushEvents]);

  // Going back through what is open: when it began. Sent with every request,
  // and kept in the address so a reload carries on instead of starting over.
  const again = useRef<string | null>(null);

  /** Take a new state; an area focus ends once the area has nothing left to ask. */
  const adopt = useCallback((next: IntakeState, focus: string | null): void => {
    pressed.current += 1;
    edited.current = false;
    if ((next.question?.id ?? null) !== asking.current) questionEdited.current = false;
    asking.current = next.question?.id ?? null;
    setState(next);
    setChanging(null);
    setViewing(null);
    again.current = next.again?.since ?? null;
    const url = new URL(window.location.href);
    if (again.current) url.searchParams.set("again", again.current);
    else url.searchParams.delete("again");
    // The question a gap linked to, once passed, is not asked again by a reload.
    if (url.searchParams.get("ask") !== (next.question?.id ?? null)) url.searchParams.delete("ask");
    if (url.href !== window.location.href) window.history.replaceState(null, "", url);
    setFocusSection(focus !== null && next.question?.section === focus ? focus : null);
  }, []);

  const boot = useCallback(async (): Promise<void> => {
    setPhase("boot");
    try {
      const res = await fetch("/api/intake", { method: "POST" });
      if (!res.ok) throw new Error(`intake boot ${res.status}`);
      let next = (await res.json()) as IntakeState;
      // A gap on the fact sheet links here as /intake?ask=<question_id>;
      // re-read with the preference so that question is the one presented.
      // "Answer more first" on the report comes as ?again=start, and a reload
      // while going back through what is open as ?again=<when it began>.
      const from = new URLSearchParams(window.location.search);
      const wanted = new URLSearchParams();
      for (const key of ["ask", "again"]) {
        const value = from.get(key);
        if (value) wanted.set(key, value);
      }
      if (wanted.toString() !== "") {
        const preferred = await fetch(`/api/intake?${wanted}`);
        if (preferred.ok) next = (await preferred.json()) as IntakeState;
      }
      adopt(next, null);
      setPhase("answering");
      if (next.progress.core_done > 0) track({ kind: "session_resumed" });
    } catch {
      setPhase("boot_error");
    }
  }, [adopt, track]);

  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    toChange.current = new URLSearchParams(window.location.search).get("change");
    void boot();
  }, [boot]);

  const submit = useCallback(
    async (method: "PUT" | "PATCH", body: Record<string, unknown>): Promise<void> => {
      setServerError(null);
      setPhase("leaving");
      begin();
      // Network latency hides inside the depart animation (§4.2).
      const departed = new Promise((resolve) => setTimeout(resolve, departMs()));
      try {
        const res = await fetch("/api/intake", {
          method,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...body,
            ...(focusSection ? { section: focusSection } : {}),
            ...(again.current ? { again: again.current } : {}),
          }),
        });
        await departed;
        if (res.ok) {
          const { state: next } = (await res.json()) as AnswerResponse;
          setNear(justNear(state?.record.facts ?? [], next.record.facts));
          const newest = next.record.facts[0] ?? null;
          setFreshKey(newest?.key ?? null);
          const w = words.current;
          setAnnounce(
            newest
              ? w.tr("stage.recorded", {
                  label: factLabel(newest),
                  value: factValue(newest, w.tr, w.locale).full,
                })
              : w.tr("stage.recordedPlain"),
          );
          adopt(next, focusSection);
          setPhase("answering");
        } else {
          const payload = (await res.json().catch(() => null)) as ErrorPayload | null;
          setPhase("answering");
          setServerError(refusal(payload, "error.server"));
        }
      } catch {
        await departed;
        setPhase("answering");
        setServerError(words.current.tr("error.unreachable"));
      } finally {
        end();
      }
    },
    [adopt, begin, end, focusSection, refusal, state?.record.facts],
  );

  /** Read a state with a preference: an area from the tiles, one question, or all that is open. */
  const steer = useCallback(
    async (wanted: Record<string, string>, focus: string | null): Promise<void> => {
      const press = ++pressed.current;
      const late = () => press !== pressed.current;
      const typed = () => edited.current || questionEdited.current;
      const before = typed();
      setServerError(null);
      begin();
      try {
        const query = new URLSearchParams({
          ...(again.current ? { again: again.current } : {}),
          ...wanted,
        });
        const res = await fetch(`/api/intake?${query}`);
        const next = res.ok ? ((await res.json()) as IntakeState) : null;
        if (late()) return;
        if (next === null) {
          setServerError(words.current.tr("error.open"));
          return;
        }
        // Typed in while this was on its way: that stays, and is answered first.
        if (!before && typed()) {
          setServerError(
            words.current.tr(edited.current ? "stage.saveFirst" : "stage.answerFirst"),
          );
          setAsked((n) => n + 1);
          return;
        }
        adopt(next, focus);
        if (wanted.ask) setAsked((n) => n + 1);
        setPhase("answering");
      } catch {
        if (!late()) setServerError(words.current.tr("error.unreachable"));
      } finally {
        end();
      }
    },
    [adopt, begin, end],
  );

  /** An answer the address asked to change, until it has been opened. */
  const toChange = useRef<string | null>(null);
  /** What opened the change; the focus goes back to it, or to its fact in the tape once saved. */
  const opener = useRef<HTMLElement | null>(null);
  const giveBack = useRef<string | null>(null);
  useEffect(() => {
    const key = giveBack.current;
    if (key === null || changing !== null || viewing !== null || phase !== "answering") return;
    giveBack.current = null;
    // A saved fact is a new entry of the tape: the button pressed is no longer there.
    const to =
      document.querySelector<HTMLElement>(`[data-fact="${CSS.escape(key)}"]`) ??
      (opener.current?.isConnected ? opener.current : null) ??
      document.querySelector<HTMLElement>(
        ".ix-q:not([hidden]) :is(input, select, textarea, button)",
      );
    to?.focus({ preventScroll: true });
  }, [changing, viewing, phase]);
  const openFact = useCallback(
    async (key: string): Promise<void> => {
      if (phase !== "answering") return;
      const press = ++pressed.current;
      const late = () => press !== pressed.current;
      const say = (message: string) => {
        setServerError(message);
        setAsked((n) => n + 1);
      };
      const unsaved = (): boolean => {
        if (edited.current) say(words.current.tr("stage.saveFirst"));
        return edited.current;
      };
      if (changing?.key === key || viewing?.key === key) {
        setAsked((n) => n + 1);
        return;
      }
      if (unsaved()) return;
      const fact = state?.record.facts.find((f) => f.key === key);
      if (fact && !fact.can_change) {
        setChanging(null);
        // Files are given on their own question; anything else here is only read.
        if (fact.files && fact.question_id) {
          setViewing(null);
          if (questionEdited.current) say(words.current.tr("stage.answerFirst"));
          else void steer({ ask: fact.question_id }, null);
          return;
        }
        setServerError(null);
        setViewing(fact);
        setAsked((n) => n + 1);
        return;
      }
      opener.current = document.activeElement as HTMLElement | null;
      setServerError(null);
      begin();
      try {
        const res = await fetch(`/api/intake?${new URLSearchParams({ change: key })}`);
        const got = (await res.json().catch(() => null)) as ChangeCard | ErrorPayload | null;
        if (late()) return;
        if (!res.ok || got === null) {
          say(refusal(got as ErrorPayload | null, "error.open"));
          return;
        }
        // The open answer could still be typed in while this one was on its way.
        if (unsaved()) return;
        setViewing(null);
        setChanging(got as ChangeCard);
        setAsked((n) => n + 1);
      } catch {
        if (!late()) say(words.current.tr("error.unreachable"));
      } finally {
        end();
      }
    },
    [begin, changing, end, phase, refusal, state?.record.facts, steer, viewing],
  );
  // "Change" beside a fact of the report comes as /intake?change=<its key>:
  // that answer opens over the interview, as from the record of what is known.
  useEffect(() => {
    const key = toChange.current;
    if (key === null || phase !== "answering") return;
    toChange.current = null;
    const url = new URL(window.location.href);
    url.searchParams.delete("change");
    window.history.replaceState(null, "", url);
    void openFact(key);
  }, [openFact, phase]);
  const leaveChange = useCallback((): void => {
    pressed.current += 1;
    edited.current = false;
    setServerError(null);
    giveBack.current = changing?.key ?? null;
    setChanging(null);
  }, [changing?.key]);
  const leaveFact = useCallback((): void => {
    pressed.current += 1;
    setServerError(null);
    giveBack.current = viewing?.key ?? null;
    setViewing(null);
  }, [viewing?.key]);

  // /intake?change=<fact key> opens that answer to change, as its box does
  // ("Update balance" on /cash): an answered question can't be asked for.
  const linked = useRef(false);
  useEffect(() => {
    if (linked.current || phase !== "answering" || state === null) return;
    linked.current = true;
    const url = new URL(window.location.href);
    const key = url.searchParams.get("change");
    if (key === null) return;
    url.searchParams.delete("change");
    window.history.replaceState(null, "", url);
    void openFact(key);
  }, [openFact, phase, state]);

  /** Save the answer opened from the tape, and go on from the question underneath. */
  const saveChange = useCallback(
    async (
      body:
        { action: AnswerAction } | { rows: Record<string, unknown>[]; words?: string | undefined },
    ): Promise<void> => {
      if (phase !== "answering" || changing === null) return;
      setServerError(null);
      setPhase("leaving");
      begin();
      try {
        const res = await fetch("/api/intake", {
          method: "rows" in body ? "PATCH" : "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...body,
            change: changing.key,
            shown: changing.shown,
            ...(state?.question ? { back: state.question.id } : {}),
            ...(focusSection ? { section: focusSection } : {}),
            ...(again.current ? { again: again.current } : {}),
          }),
        });
        if (!res.ok) {
          const payload = (await res.json().catch(() => null)) as ErrorPayload | null;
          setServerError(refusal(payload, "error.server"));
          return;
        }
        const { state: next } = (await res.json()) as { state: IntakeState };
        setNear(justNear(state?.record.facts ?? [], next.record.facts));
        const w = words.current;
        const saved = next.record.facts.find((f) => f.key === changing.key);
        setFreshKey(null);
        giveBack.current = changing.key;
        setAnnounce(
          saved ? w.tr("stage.changed", { label: factLabel(saved) }) : w.tr("stage.recordedPlain"),
        );
        adopt(next, focusSection);
      } catch {
        setServerError(words.current.tr("error.unreachable"));
      } finally {
        setPhase("answering");
        end();
      }
    },
    [
      adopt,
      begin,
      changing,
      end,
      focusSection,
      phase,
      refusal,
      state?.question,
      state?.record.facts,
    ],
  );

  const chooseArea = useCallback(
    (section: string): void => {
      if (phase !== "answering") return;
      // From the finished card a part is the start of going back through what is open.
      void steer(state?.done ? { section, again: "start" } : { section }, section);
    },
    [phase, state?.done, steer],
  );

  /** What was said about own words can open or close questions: the interview as it stands now. */
  const refresh = useCallback(async (): Promise<void> => {
    const press = pressed.current;
    const at = state?.question && !state.check ? { ask: state.question.id } : {};
    const query = new URLSearchParams({
      ...at,
      ...(again.current ? { again: again.current } : {}),
    });
    const res = await fetch(`/api/intake?${query}`).catch(() => null);
    const next = res?.ok ? ((await res.json()) as IntakeState) : null;
    // Pressed or typed on meanwhile: the next answer brings the record up to date.
    if (next === null || press !== pressed.current || edited.current || changing) return;
    if (questionEdited.current && next.question?.id !== state?.question?.id) return;
    const typed = questionEdited.current;
    adopt(next, focusSection);
    questionEdited.current = typed;
  }, [adopt, changing, focusSection, state?.check, state?.question]);

  const askQuestion = useCallback(
    (questionId: string): void => {
      void steer({ ask: questionId }, null);
    },
    [steer],
  );

  /** What Lex found waits for a yes or a no before anything else is asked. */
  const check = state?.check ?? null;
  const question = check ? null : (state?.question ?? null);

  // Every question arrival starts a hesitation clock (P0-87).
  useEffect(() => {
    if (!question) return;
    shownAt.current = Date.now();
    firstInputSent.current = false;
    track({ kind: "question_shown", question_id: bankId(question) }, false);
  }, [question, track]);

  const handleFirstInput = useCallback((): void => {
    if (firstInputSent.current || !question) return;
    firstInputSent.current = true;
    track({
      kind: "first_input",
      question_id: bankId(question),
      ms_since_shown: shownAt.current ? Date.now() - shownAt.current : null,
    });
  }, [question, track]);

  const handleAnswer = useCallback(
    (action: AnswerAction): void => {
      if (phase !== "answering" || !question) return;
      const kind =
        action.kind === "unknown" || action.kind === "look_up"
          ? "marked_unknown"
          : action.kind === "skip"
            ? "skipped"
            : "answer_recorded";
      track({
        kind,
        question_id: bankId(question),
        ms_since_shown: shownAt.current ? Date.now() - shownAt.current : null,
      });
      void submit("PUT", { question_id: question.id, action });
    },
    [phase, question, submit, track],
  );

  const handleEntityRows = useCallback(
    (rows: Record<string, unknown>[], products?: PickedProducts, words?: string): void => {
      if (phase !== "answering" || !question) return;
      track({
        kind: "answer_recorded",
        question_id: bankId(question),
        ms_since_shown: shownAt.current ? Date.now() - shownAt.current : null,
        meta: { rows: rows.length + (products?.picks.length ?? 0) },
      });
      void submit("PATCH", { question_id: question.id, rows, products, words });
    },
    [phase, question, submit, track],
  );

  // P0-75: a record row's change returns its question to the left; the
  // old value stays in history and the reason is recorded.
  const handleReopen = useCallback(
    async (questionId: string, reason: string): Promise<void> => {
      setServerError(null);
      begin();
      try {
        const res = await fetch("/api/intake", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            question_id: questionId,
            action: { kind: "reopen", reason },
            ...(again.current ? { again: again.current } : {}),
          }),
        });
        if (!res.ok) {
          const payload = (await res.json().catch(() => null)) as ErrorPayload | null;
          setServerError(refusal(payload, "error.reopen"));
          return;
        }
        const { state: next } = (await res.json()) as AnswerResponse;
        track({ kind: "reopened", question_id: questionId });
        setFreshKey(null);
        setAnnounce(words.current.tr("stage.reopened"));
        adopt(next, null);
        setAsked((n) => n + 1);
        setPhase("answering");
      } catch {
        setServerError(words.current.tr("error.unreachable"));
      } finally {
        end();
      }
    },
    [adopt, begin, end, track, refusal],
  );

  const clearServerError = useCallback((): void => {
    setServerError(null);
  }, []);

  // §4.5: the two resolution paths. "fix" returns the involved questions
  // to the left in sequence.
  const [reconcileBusy, setReconcileBusy] = useState(false);
  const handleReconcile = useCallback(
    async (findingId: string, choice: "confirm" | "fix"): Promise<void> => {
      setReconcileBusy(true);
      setServerError(null);
      begin();
      try {
        const res = await fetch("/api/intake/reconcile", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            finding_id: findingId,
            choice,
            ...(again.current ? { again: again.current } : {}),
          }),
        });
        if (!res.ok) {
          const payload = (await res.json().catch(() => null)) as ErrorPayload | null;
          setServerError(refusal(payload, "error.record"));
          return;
        }
        const { reopened, state: next } = (await res.json()) as ReconcileResponse;
        track({ kind: "reconcile_resolved", meta: { choice, reopened: reopened.length } });
        if (reopened.length > 0) setFreshKey(null);
        adopt(next, null);
        setPhase("answering");
      } catch {
        setServerError(words.current.tr("error.unreachable"));
      } finally {
        setReconcileBusy(false);
        end();
      }
    },
    [adopt, begin, end, track, refusal],
  );

  // The panel surfaces contradictions and implausibilities; plain gaps
  // stay gaps in the record. Involved rows are flagged in words.
  const reconcile =
    state?.findings.find((f) => f.kind === "contradiction" || f.kind === "implausible") ?? null;

  const reconcileId = reconcile?.id ?? null;
  const reconcileRule = reconcile?.rule_id ?? null;
  useEffect(() => {
    // Re-fires only when a different finding surfaces.
    if (!reconcileId || !reconcileRule) return;
    track({ kind: "reconcile_shown", meta: { rule_id: reconcileRule } });
  }, [reconcileId, reconcileRule, track]);
  const flagged = new Set(state?.findings.flatMap((f) => f.question_ids) ?? []);

  const areas = state?.areas ?? [];
  const activeSection = state?.done ? null : (question?.section ?? null);
  const activeIndex = areas.findIndex((a) => a.section === activeSection);
  const activeArea = activeIndex >= 0 ? areas[activeIndex] : undefined;
  const previous = state ? previousQuestion(state.record.facts, question?.id ?? null) : null;
  const saving = phase !== "boot_error" && (inFlight > 0 || phase === "leaving");

  return (
    <div className="ix desk">
      <Masthead
        businessName={state?.business_name ?? null}
        saving={saving}
        factCount={state ? state.record.fact_count : null}
        pauseOpen={pauseOpen}
        onPause={() => setPauseOpen((v) => !v)}
      />
      {pauseOpen && (
        <section id="ix-pause-panel" className="ix-pause-panel sheet" aria-labelledby="ix-pause-h">
          <div className={signedIn ? "ix-pause-words" : undefined}>
            <h2 className="ix-cap" id="ix-pause-h">
              {t("pause.title")}
            </h2>
            {signedIn ? (
              <p className="ix-pause-kept">{t("pause.kept")}</p>
            ) : (
              <details className="ix-how">
                <summary>{t("how")}</summary>
                <p>{t("pause.lede")}</p>
              </details>
            )}
          </div>
          {signedIn ? (
            <Link className="act solid" href="/home">
              {t("done.home")}
            </Link>
          ) : (
            <KeepAccess />
          )}
          <button type="button" className="ix-link" onClick={() => setPauseOpen(false)}>
            {t("pause.keepGoing")}
          </button>
        </section>
      )}
      {state && (
        <AreaTiles
          areas={areas}
          active={activeSection}
          busy={phase !== "answering"}
          connector={connectorLegend(state.record.sources, tr)}
          onChoose={chooseArea}
        />
      )}
      {resumeNotice && <p className="ix-notice">{resumeNotice}</p>}
      {focusSection && question && (
        <p className="ix-notice">
          {t("stage.focus", { area: areaName(focusSection, tr) })}{" "}
          <button type="button" className="ix-link" onClick={() => setFocusSection(null)}>
            {t("stage.focusBack")}
          </button>
        </p>
      )}
      <main className="ix-main">
        <div className="ix-left" ref={left} aria-live="polite" aria-label={t("stage.current")}>
          {phase === "boot_error" && (
            <article className="ix-q sheet ix-plain">
              <h1 className="ix-prompt">{t("stage.bootTitle")}</h1>
              <div className="ix-actions">
                <button type="button" className="act solid" onClick={() => void boot()}>
                  {t("stage.retry")}
                </button>
              </div>
              <details className="ix-how">
                <summary>{t("why")}</summary>
                <p>{t("stage.bootLede")}</p>
              </details>
            </article>
          )}
          {!changing &&
            !viewing &&
            near.map((n) => (
              <div className="ix-notice" key={`${n.key}:${n.words}`}>
                <NearestLine nearest={n} showWords onSaid={() => void refresh()} />
              </div>
            ))}
          {changing && (
            <QuestionCard
              key={`change-${changing.key}`}
              question={changing.question}
              channel={(() => {
                const i = areas.findIndex((a) => a.section === changing.question.section);
                return i >= 0 ? channelNo(i) : null;
              })()}
              left={0}
              previous={null}
              leaving={phase === "leaving"}
              serverError={serverError}
              now={changing.now}
              onKeep={leaveChange}
              onAnswer={(action) => void saveChange({ action })}
              onEntityRows={(rows, _products, words) => void saveChange({ rows, words })}
              onBack={() => undefined}
              onClearError={clearServerError}
              onEdited={() => {
                edited.current = true;
              }}
            />
          )}
          {viewing && <FactCard key={viewing.key} fact={viewing} onClose={leaveFact} />}
          {!changing && !viewing && check && (
            <article className="ix-q sheet ix-done" aria-labelledby={`found-${check.id}`}>
              <FoundAnswer
                key={check.id}
                check={check}
                look="interview"
                onDecide={async (choice) => {
                  const out = await decideFoundAnswer(check.id, choice, {
                    section: focusSection,
                    again: again.current,
                  });
                  if ("problem" in out) {
                    // What it rested on changed: the interview as it stands now.
                    if (out.problem === "moved") await steer({}, focusSection);
                    return out.problem;
                  }
                  adopt(out.state, focusSection);
                  return null;
                }}
              />
            </article>
          )}
          {!changing && !viewing && !check && state?.done && state.readout && (
            <DoneCard
              readout={state.readout}
              signedIn={signedIn}
              onAnswer={() => void steer({ again: "start" }, null)}
            />
          )}
          {!check && state?.done && (
            <ClosingLeftover onChanged={() => void steer({}, null)} onAsk={askQuestion} />
          )}
          {!state?.done && question && (
            <QuestionCard
              key={question.id}
              question={question}
              left={state?.again?.left ?? (activeArea ? leftInArea(activeArea) : 0)}
              previous={previous}
              leaving={phase === "leaving"}
              idle={changing !== null || viewing !== null}
              serverError={serverError}
              onAnswer={handleAnswer}
              onEntityRows={handleEntityRows}
              onBack={(id) => void handleReopen(id, `went back to it from question ${question.id}`)}
              onClearError={clearServerError}
              onAnswered={() => void steer({}, focusSection)}
              onEdited={() => {
                questionEdited.current = true;
              }}
              onFirstInput={handleFirstInput}
            />
          )}
          {!changing && (viewing || state?.done || !question) && serverError && (
            <p className="ix-err ix-err-desk" role="alert">
              {serverError}
            </p>
          )}
          {reconcile && (
            <ReconcilePanel
              finding={reconcile}
              busy={reconcileBusy}
              onChoose={(choice) => void handleReconcile(reconcile.id, choice)}
            />
          )}
        </div>
        {state && (
          <aside className="ix-right" aria-label={t("stage.record")}>
            {state.live_reading && <LiveReading reading={state.live_reading} />}
            <Readiness fraction={state.readiness} />
            {state.area_record && (
              <RecordSheet
                area={state.area_record}
                unlocks={question?.unlocks ?? []}
                freshKey={freshKey}
                flagged={flagged}
                onReopen={(id, reason) => void handleReopen(id, reason)}
                onAsk={askQuestion}
                onNearest={() => void refresh()}
              />
            )}
          </aside>
        )}
      </main>
      {state && (
        <Tape
          facts={state.record.facts}
          open={changing?.key ?? viewing?.key ?? null}
          busy={phase !== "answering"}
          onOpen={(key) => void openFact(key)}
        />
      )}
      <p className="sr-only" aria-live="polite">
        {announce}
      </p>
    </div>
  );
}
