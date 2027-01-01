"use client";

// Lex on every screen (docs/DASHBOARD-OVERHAUL.md B2; conversation-channel
// §7: the conversation is "a persistent element rather than a screen").
// The frame keeps ONE conversation (components/chat/useChat.ts) and hands
// it to Home's composer, the conversation page and this sheet alike.
// "Ask Lex" opens the sheet on any screen; on Home and on the conversation
// page, where the conversation is already on the page, it puts the cursor
// in that page's own composer instead. A question handed over with the
// call (the palette's "Ask Lex: …") is asked at once.
//
// The sheet holds what the conversation page holds: the thread, the busy
// state, change cards, a request that became a proposal answered in place,
// and the composer in its foot. Nothing here runs anything: a reply only
// ever drafts, and the click on a card is the one thing that writes.
//
// The owner's third round, L4b ("an interactive pop-up, and present in more
// places than one"): on a wide screen Lex is a pop-up in the corner, not a
// sheet over the page. It is not modal: the page beside it stays in reach,
// and it stays open from screen to screen until it is closed, so an answer
// can be read while the screen it is about is opened. A phone has no room
// beside the page and keeps the full-screen sheet. Lex's face floats in the
// same corner of every screen that has no composer of its own
// (components/nav/AppFrame.tsx).
//
// 2026-11-23, the owner: the face floats on the right, and "when clicked on,
// it will just push the rest of the things to the left, and it will pop up
// on the right", with the face "in the middle", the question bar "in the
// middle too", "there shouldn't be much to say here", and the suggested
// questions not "ordered like that, like a ladder" but passing by. So on a
// wide screen Lex is docked down the right edge and the page moves over for
// it (app/chat.css); before anything is asked it holds only the face, the
// bar and the questions gliding past; once something is asked it is the
// thread with the bar at its foot. Home no longer has a composer of its
// own: Lex is the one place to ask.

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import Link from "next/link";
import { Maximize2, X } from "lucide-react";
import { useMessages, useTranslations } from "next-intl";
import { LexFace, lexState } from "../brand/LexFace";
import { ChatBusy, ChatTurn } from "../chat/ChatTurn";
import { Composer } from "../chat/Composer";
import { chipQuestions } from "../chat/ChatScreen";
import { InPlaceDecision } from "../chat/InPlaceDecision";
import { InterviewOffer } from "../chat/InterviewOffer";
import { LexInterview } from "../chat/LexInterview";
import { LexShow } from "../chat/LexShow";
import { Longer } from "../chat/Longer";
import { TryAgain } from "../chat/TryAgain";
import type { Turn } from "../chat/chat-view";
import { asksForInterview } from "../chat/interview-model";
import { shownUnder } from "../chat/lex-show-model";
import { SharedChatProvider, useChatCore } from "../chat/useChat";
import type { Chat } from "../chat/useChat";
import { knowsNothing } from "../home/next-steps";
import { useTr } from "../sheet/useTr";
import { IconButton } from "../ui/IconButton";
import { InPlaceLink } from "../ui/InPlaceLink";
import { Sheet } from "../ui/Sheet";
import {
  LexApiProvider,
  LexBusyProvider,
  LexShowProvider,
  LexWaitingProvider,
  PageAgainProvider,
  ReviewOpenerProvider,
  useLexShow,
} from "./NavContext";
import type { LexApi } from "./NavContext";
import "../../app/chat.css";

/** The composer already on the page, where there is one: the conversation page's. */
export function inlineComposer(path: string): string | null {
  if (path === "/chat" || path.startsWith("/chat/")) return "ak-input";
  return null;
}

/**
 * The width from which Lex is docked beside the page, which moves over for
 * it; under it there is no room for both, and Lex is the full-screen sheet.
 */
export const LEX_POPUP_FROM = 1100;

/**
 * Pure: whether Lex opens on its quiet first view (the face, the bar, the
 * questions passing by): nothing asked yet, no interview running, and
 * something known to answer from (with nothing known, the interview is offered).
 */
export function quietStart(turns: number, interview: boolean, facts: number | null): boolean {
  return turns === 0 && !interview && !knowsNothing(facts);
}

/**
 * Pure: whether Lex stays open when the page changes. Beside the page (a
 * pop-up) it does, unless the new page has the conversation on it already;
 * over the page (the sheet) a link inside it has done its job.
 */
export function staysOpen(path: string, wide: boolean): boolean {
  return wide && inlineComposer(path) === null;
}

/**
 * Pure: whether a reply that has just come is one the owner has not seen.
 * A reply (or the line that stands where one did not come) arrives at the
 * moment Lex stops being busy. It is unseen when the conversation is not in
 * view then: Lex closed, on a page that does not hold the conversation.
 */
export function arrivedUnseen(wasBusy: boolean, busy: boolean, inView: boolean): boolean {
  return wasBusy && !busy && !inView;
}

/** Whether the window is wide enough for the pop-up; false until the browser says. */
function useWide(): boolean {
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const q = window.matchMedia(`(min-width: ${LEX_POPUP_FROM}px)`);
    const read = () => setWide(q.matches);
    read();
    q.addEventListener("change", read);
    return () => q.removeEventListener("change", read);
  }, []);
  return wide;
}

interface LexViewProps {
  chat: Chat;
  open: boolean;
  onClose: () => void;
  business: string | null;
  /** Facts on the fact sheet; null while unknown. Zero: Lex offers the interview (L8). */
  facts: number | null;
  /**
   * The interview with Lex while it runs (M4): how many turns the thread held
   * when it began. What is asked of Lex after that is drawn inside the
   * interview, above the question it is about. Null when it is not running.
   */
  interview: { from: number } | null;
  /** Starts the interview in the conversation, or stops it. */
  onInterview: (on: boolean) => void;
}

/** The composer in Lex's foot, the same in the sheet and in the pop-up. */
function LexComposer({
  chat,
  business,
  onInterview,
}: {
  chat: Chat;
  business: string | null;
  onInterview: (on: boolean) => void;
}) {
  const { tr } = useTr("chat");
  const s = chat.state;
  if (s.phase !== "ready") return null;
  return (
    <Composer
      id="lex-ask"
      compact
      autoFocus
      label={tr("composer.label", { noun: business ?? tr("yourBusiness") })}
      draft={s.draft}
      busy={s.busy}
      setDraft={chat.setDraft}
      draftRef={chat.draftRef}
      onSend={() => {
        // Words that plainly ask for the interview start it here, with no model.
        if (asksForInterview(s.draft)) {
          chat.setDraft("");
          onInterview(true);
          return;
        }
        void chat.send(tr("sendFailed"));
      }}
      tr={tr}
    />
  );
}

/** What Lex holds, the same in the sheet and in the pop-up: the thread and its states. */
function LexThread({
  chat,
  open,
  facts,
  interview,
  onInterview,
}: Pick<LexViewProps, "chat" | "open" | "facts" | "interview" | "onInterview">) {
  const { tr, locale } = useTr("chat");
  const chips = chipQuestions(useMessages());
  const onShow = useLexShow();
  const end = useRef<HTMLDivElement | null>(null);
  const asideEnd = useRef<HTMLDivElement | null>(null);
  const s = chat.state;
  const count = s.phase === "ready" ? s.turns.length : 0;
  const busy = s.phase === "ready" && s.busy;

  // Follow the thread as it grows, and land on its end when Lex opens.
  useEffect(() => {
    if (!open) return;
    end.current?.scrollIntoView({ block: "end" });
    // During the interview a reply lands above the question: bring it into view.
    asideEnd.current?.scrollIntoView({ block: "center" });
  }, [open, count, busy]);

  // Opened before the thread had loaded, there was only Close to focus:
  // the composer takes the cursor as soon as it exists.
  const ready = s.phase === "ready";
  useEffect(() => {
    if (open && ready) document.getElementById("lex-ask")?.focus({ preventScroll: true });
  }, [open, ready]);

  const now = Date.now();
  /** One turn as Lex's own view draws it; `last` is the thread's last. */
  const drawTurn = (turn: Turn, last: boolean) =>
    s.phase !== "ready" ? null : (
      <ChatTurn
        key={turn.id}
        turn={turn}
        cards={s.cards}
        onChanged={chat.onChanged}
        now={now}
        locale={locale}
        tr={tr}
        shows={{ showing: s.showing, checking: s.checking, onShow, onPress: chat.press }}
        {...(interview ? {} : { onInterview: () => onInterview(true) })}
      >
        {/* One Lex shows on its page is answered there, under its exact words. */}
        {last &&
          turn.role === "system" &&
          s.lastProposal &&
          shownUnder(turn.id, s.showing, s.cards).length === 0 && (
            <InPlaceDecision id={s.lastProposal} />
          )}
        <TryAgain chat={chat} turn={turn} last={last} tr={tr} />
      </ChatTurn>
    );
  // The interview with Lex takes the thread's place while it runs (M4). What is
  // asked of Lex meanwhile (how to answer, say) is drawn above its question.
  if (interview && s.phase === "ready") {
    const during = s.turns.slice(interview.from);
    return (
      <LexInterview
        onStop={() => onInterview(false)}
        aside={
          (during.length > 0 || s.busy) && (
            <>
              {during.map((turn, i) => drawTurn(turn, interview.from + i === s.turns.length - 1))}
              {s.busy && <ChatBusy text={tr("thinking")} />}
              <div ref={asideEnd} />
            </>
          )
        }
      />
    );
  }
  return (
    <>
      {s.phase === "loading" && <p className="lx-note">{tr("loading")}</p>}
      {s.phase === "signedout" && <p className="lx-note">{tr("signedOut.copy")}</p>}
      {s.phase === "error" && (
        <>
          <p className="lx-note">{tr("error.title")}</p>
          <p className="lx-note">
            <button type="button" className="act" onClick={() => void chat.reload()}>
              {tr("retry")}
            </button>
          </p>
        </>
      )}
      {s.phase === "ready" && (
        <div className="lx-thread" aria-live="polite">
          {s.turns.length === 0 && knowsNothing(facts) && (
            <InterviewOffer onWithLex={() => onInterview(true)} />
          )}
          {s.turns.length === 0 && !knowsNothing(facts) && (
            <div className="ak-start">
              <p className="ak-descriptor">{tr("descriptor")}</p>
              {chips.length > 0 && (
                <div className="ak-chips">
                  {chips.map((q) => (
                    <button
                      key={q}
                      type="button"
                      className="ak-chip"
                      disabled={s.busy}
                      onClick={() => void chat.ask(q, tr("sendFailed"))}
                    >
                      {q}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          {s.turns.map((turn, i) => drawTurn(turn, i === s.turns.length - 1))}
          {s.busy && <ChatBusy text={tr("thinking")} />}
          {!knowsNothing(facts) && !s.busy && (
            <p className="lxi-start">
              <InPlaceLink
                className="lxi-link"
                href="/chat?interview=1"
                onOpen={() => onInterview(true)}
              >
                {tr("interview.withLex")}
              </InPlaceLink>
              <Longer chat={chat} />
            </p>
          )}
          <div ref={end} />
        </div>
      )}
    </>
  );
}

/** Lex over the page: a phone's full-screen sheet. */
function LexSheet({ chat, open, onClose, business, facts, interview, onInterview }: LexViewProps) {
  const { tr } = useTr("chat");
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={tr("name")}
      kicker={business ?? undefined}
      width={560}
      foot={
        chat.state.phase === "ready" ? (
          <LexComposer chat={chat} business={business} onInterview={onInterview} />
        ) : undefined
      }
    >
      <LexThread
        chat={chat}
        open={open}
        facts={facts}
        interview={interview}
        onInterview={onInterview}
      />
      <p className="lx-full">
        <Link href="/chat">{tr("openFull")}</Link>
      </p>
    </Sheet>
  );
}

/**
 * The suggested questions on Lex's quiet first view, passing by from right
 * to left instead of standing in a list (2026-11-23). Each is a button that
 * asks it. The row is drawn twice so it runs on without a seam; the copy is
 * hidden from the keyboard and from screen readers. It stops while the
 * pointer or the cursor is on it, and stands still for anyone who asks
 * their system for less motion (app/chat.css).
 */
function PassingQuestions({ chat }: { chat: Chat }) {
  const { tr } = useTr("chat");
  const t = useTranslations("home");
  const chips = chipQuestions(useMessages());
  const s = chat.state;
  if (s.phase !== "ready" || chips.length === 0) return null;
  const row = (copy: boolean) =>
    chips.map((q) => (
      <button
        key={`${copy ? "b" : "a"}-${q}`}
        type="button"
        className="lx-pass-chip"
        tabIndex={copy ? -1 : undefined}
        aria-hidden={copy ? true : undefined}
        aria-disabled={s.busy}
        onClick={() => {
          if (!s.busy) void chat.ask(q, tr("sendFailed"));
        }}
      >
        {q}
      </button>
    ));
  return (
    <div className="lx-pass" role="group" aria-label={t("ask.chips")}>
      <div className="lx-pass-track">
        {row(false)}
        {row(true)}
      </div>
    </div>
  );
}

/** A tab that comes back reads the rows again, but not more often than this. */
const REREAD_GAP_MS = 10_000;

/** How long Lex takes to leave: app/chat.css lx-pop-out. */
const LEAVE_MS = 200;

/** Whether Lex is still drawn: while open, and for as long as it takes to slide away. */
function useLeaving(open: boolean): boolean {
  const [shown, setShown] = useState(open);
  useEffect(() => {
    if (open) {
      setShown(true);
      return;
    }
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = setTimeout(() => setShown(false), still ? 0 : LEAVE_MS);
    return () => clearTimeout(timer);
  }, [open]);
  return open || shown;
}

/**
 * Lex beside the page: docked down the right edge of a wide screen. A dialog
 * that is not modal: nothing behind it is covered or held still, Escape
 * closes it while the cursor is inside, and the cursor goes back to what
 * opened it.
 */
function LexPop({ chat, open, onClose, business, facts, interview, onInterview }: LexViewProps) {
  const { tr } = useTr("chat");
  const common = useTranslations("common");
  const opener = useRef<HTMLElement | null>(null);
  const s = chat.state;
  const busy = s.phase === "ready" && s.busy;

  // Remember what had the cursor when Lex opened, and hand it back on closing.
  useEffect(() => {
    if (!open) return;
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return () => {
      const back = opener.current;
      // Only when the cursor is still inside Lex: a person who has clicked
      // somewhere on the page keeps their place there.
      const inside = document.activeElement?.closest(".lx-pop") !== null;
      if (back && back.isConnected && (inside || document.activeElement === document.body)) {
        back.focus({ preventScroll: true });
      }
    };
  }, [open]);

  const shown = useLeaving(open);
  if (!shown) return null;
  const leaving = open ? "" : " lx-leaving";
  const turns = s.phase === "ready" ? s.turns.length : 0;
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      onClose();
    }
  };
  if (s.phase === "ready" && quietStart(turns, interview !== null, facts)) {
    return (
      <aside
        className={`lx-pop lx-dock lx-quiet${leaving}`}
        inert={!open}
        role="dialog"
        aria-modal="false"
        aria-labelledby="lx-pop-title"
        onKeyDown={onKeyDown}
      >
        <div className="lx-quiet-tools">
          <h2 className="sr-only" id="lx-pop-title">
            {tr("name")}
          </h2>
          <Link
            className="ui-icon-btn"
            href="/chat"
            aria-label={tr("openFull")}
            title={tr("openFull")}
          >
            <Maximize2 size={16} strokeWidth={1.75} aria-hidden="true" />
          </Link>
          <IconButton label={common("close")} onClick={onClose}>
            <X size={18} strokeWidth={1.75} aria-hidden="true" />
          </IconButton>
        </div>
        <div className="lx-quiet-mid">
          <LexFace size={96} state={lexState({ working: busy })} float title={tr("name")} />
          <div className="lx-quiet-ask">
            <LexComposer chat={chat} business={business} onInterview={onInterview} />
          </div>
          <PassingQuestions chat={chat} />
        </div>
      </aside>
    );
  }
  return (
    <aside
      className={`lx-pop lx-dock${leaving}`}
      inert={!open}
      role="dialog"
      aria-modal="false"
      aria-labelledby="lx-pop-title"
      onKeyDown={onKeyDown}
    >
      <header className="lx-pop-head">
        <LexFace size={30} state={lexState({ working: busy })} />
        <div className="lx-pop-who">
          <h2 className="lx-pop-title" id="lx-pop-title">
            {tr("name")}
          </h2>
          {business && <p className="lx-pop-kicker">{business}</p>}
        </div>
        <Link
          className="ui-icon-btn"
          href="/chat"
          aria-label={tr("openFull")}
          title={tr("openFull")}
        >
          <Maximize2 size={16} strokeWidth={1.75} aria-hidden="true" />
        </Link>
        <IconButton label={common("close")} onClick={onClose}>
          <X size={18} strokeWidth={1.75} aria-hidden="true" />
        </IconButton>
      </header>
      <div className="lx-pop-body">
        <LexThread
          chat={chat}
          open={open}
          facts={facts}
          interview={interview}
          onInterview={onInterview}
        />
      </div>
      {s.phase === "ready" && (
        <footer className="lx-pop-foot">
          <LexComposer chat={chat} business={business} onInterview={onInterview} />
        </footer>
      )}
    </aside>
  );
}

/**
 * Holds the frame's one conversation and Lex's sheet, and answers
 * `useLex().open()` for everything inside it.
 */
export function LexHost({
  path,
  business,
  facts = null,
  children,
}: {
  path: string;
  business: string | null;
  /** Facts on the fact sheet, from the menu's read; null while unknown. */
  facts?: number | null;
  children: ReactNode;
}) {
  const shared = useChatCore(true);
  const { tr } = useTr("chat");
  const tn = useTranslations("nav");
  const [open, setOpen] = useState(false);
  const wide = useWide();
  // The latest of each, so `open()` keeps one identity for its callers.
  const live = useRef({ path, shared, failed: tr("sendFailed"), wide });
  live.current = { path, shared, failed: tr("sendFailed"), wide };

  // The page changed. The pop-up stays beside it (L4b); the sheet, which
  // covers the page, has done its job, and so has either on a page that
  // holds the conversation itself.
  // Lex that left the conversation page to show a change opens beside the new one.
  const beside = useRef(false);
  useEffect(() => {
    if (!staysOpen(path, live.current.wide)) setOpen(false);
    else if (beside.current) setOpen(true);
    beside.current = false;
  }, [path]);

  // TASKS-TEDI 126: what Lex is asked to show, and the page drawn again for it.
  const [toShow, setToShow] = useState<{ id: string } | null>(null);
  const show = useCallback((id: string) => setToShow({ id }), []);
  const [again, setAgain] = useState(0);
  const drawAgain = useCallback(() => setAgain((n) => n + 1), []);

  // Another tab may have pressed meanwhile: what waits is read again on coming back.
  const started = shared.chat.state.phase === "ready";
  const { reread } = shared.chat;
  useEffect(() => {
    if (!started) return;
    let last = Date.now();
    const back = () => {
      if (document.visibilityState !== "visible" || Date.now() - last < REREAD_GAP_MS) return;
      last = Date.now();
      void reread();
    };
    window.addEventListener("focus", back);
    document.addEventListener("visibilitychange", back);
    return () => {
      window.removeEventListener("focus", back);
      document.removeEventListener("visibilitychange", back);
    };
  }, [started, reread]);

  const api = useMemo<LexApi>(
    () => ({
      open: (question) => {
        const now = live.current;
        now.shared.ensure();
        if (question && question.trim() !== "") void now.shared.chat.ask(question, now.failed);
        const inline = inlineComposer(now.path);
        const field = inline ? document.getElementById(inline) : null;
        if (field) {
          field.scrollIntoView({ block: "center" });
          field.focus({ preventScroll: true });
          return;
        }
        setOpen(true);
      },
    }),
    [],
  );

  const state = shared.chat.state;
  const busy = state.phase === "ready" && state.busy;

  // The interview with Lex (M4) is held here, not in the view: the composer in
  // the foot can start it from typed words, and closing Lex does not end it.
  const [interview, setInterview] = useState<{ from: number } | null>(null);
  const turnsNow = useRef(0);
  turnsNow.current = state.phase === "ready" ? state.turns.length : 0;
  const onInterview = useCallback((on: boolean) => {
    setInterview((cur) => (on ? (cur ?? { from: turnsNow.current }) : null));
  }, []);

  // An answer that came while nobody was looking waits with a mark on Lex's
  // face (M2): a question asked and Lex closed, or the page left, before the
  // reply arrived. Opening the conversation anywhere takes the mark away.
  const inView = open || inlineComposer(path) !== null;
  const [waiting, setWaiting] = useState(false);
  const wasBusy = useRef(false);
  useEffect(() => {
    if (arrivedUnseen(wasBusy.current, busy, inView)) setWaiting(true);
    wasBusy.current = busy;
  }, [busy, inView]);
  useEffect(() => {
    if (inView) setWaiting(false);
  }, [inView]);

  return (
    <SharedChatProvider value={shared}>
      <LexApiProvider value={api}>
        <LexBusyProvider value={busy}>
          <LexShowProvider value={show}>
            <LexWaitingProvider value={waiting}>
              <PageAgainProvider value={again}>{children}</PageAgainProvider>
            </LexWaitingProvider>
            <p className="sr-only" role="status" aria-live="polite">
              {waiting ? tn("answered") : ""}
            </p>
            {wide ? (
              <LexPop
                chat={shared.chat}
                open={open}
                onClose={() => setOpen(false)}
                business={business}
                facts={facts}
                interview={interview}
                onInterview={onInterview}
              />
            ) : (
              // The sheet covers the page already: a decision in it keeps its own page.
              <ReviewOpenerProvider value={null}>
                <LexSheet
                  chat={shared.chat}
                  open={open}
                  onClose={() => setOpen(false)}
                  business={business}
                  facts={facts}
                  interview={interview}
                  onInterview={onInterview}
                />
              </ReviewOpenerProvider>
            )}
            {/* useSearchParams must not hold a static page back from prerendering. */}
            <Suspense fallback={null}>
              <LexShow
                chat={shared.chat}
                ensure={shared.ensure}
                path={path}
                wide={wide}
                covered={open && !wide}
                toShow={toShow}
                again={again}
                onAgain={drawAgain}
                onFold={() => setOpen(false)}
                onBeside={() => {
                  beside.current = inlineComposer(path) !== null;
                }}
                onOpen={() => setOpen(true)}
              />
            </Suspense>
          </LexShowProvider>
        </LexBusyProvider>
      </LexApiProvider>
    </SharedChatProvider>
  );
}
