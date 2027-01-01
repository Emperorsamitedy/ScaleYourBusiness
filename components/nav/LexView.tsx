"use client";

// What Lex holds once it is open: the thread, the composer, the questions
// passing by, as a pop-up beside the page or a phone's sheet. LexPanel.tsx
// keeps the conversation and decides when this is drawn; it is drawn once its
// words are there, which come after the page (components/locale/Words.tsx), so
// every page is not made to carry them.

import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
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
import { Longer } from "../chat/Longer";
import { TryAgain } from "../chat/TryAgain";
import type { Turn } from "../chat/chat-view";
import { asksForInterview } from "../chat/interview-model";
import { shownUnder } from "../chat/lex-show-model";
import type { Chat } from "../chat/useChat";
import { knowsNothing } from "../home/next-steps";
import { useTr } from "../sheet/useTr";
import { IconButton } from "../ui/IconButton";
import { InPlaceLink } from "../ui/InPlaceLink";
import { Sheet } from "../ui/Sheet";
import { useLexShow } from "./NavContext";

/**
 * Pure: whether Lex opens on its quiet first view (the face, the bar, the
 * questions passing by): nothing asked yet, no interview running, and
 * something known to answer from (with nothing known, the interview is offered).
 */
export function quietStart(turns: number, interview: boolean, facts: number | null): boolean {
  return turns === 0 && !interview && !knowsNothing(facts);
}

export interface LexViewProps {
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
export function LexSheet({
  chat,
  open,
  onClose,
  business,
  facts,
  interview,
  onInterview,
}: LexViewProps) {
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
export function LexPop({
  chat,
  open,
  onClose,
  business,
  facts,
  interview,
  onInterview,
}: LexViewProps) {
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
