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
import type { ReactNode } from "react";
import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import { LexFace, lexState } from "../brand/LexFace";
import { LexShow } from "../chat/LexShow";
import { SharedChatProvider, useChatCore } from "../chat/useChat";
import { useTr } from "../sheet/useTr";
import { IconButton } from "../ui/IconButton";
import { Sheet } from "../ui/Sheet";
import { LateWords } from "../locale/Words";
import { WordsNotRead, useWantedWords } from "./LaterSheet";
import { LexPop, LexSheet } from "./LexView";
import {
  LexApiProvider,
  LexBusyProvider,
  LexShowProvider,
  LexWaitingProvider,
  PageAgainProvider,
  ReviewOpenerProvider,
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

/** Lex opened before its words are here: its face in its place, and the way out. */
function LexComing({ wide, onClose }: { wide: boolean; onClose: () => void }) {
  const t = useTranslations("nav");
  const common = useTranslations("common");
  if (!wide) {
    return (
      <Sheet open onClose={onClose} title={t("ask")} width={560}>
        <WordsNotRead />
      </Sheet>
    );
  }
  return (
    <aside
      className="lx-pop lx-dock lx-quiet"
      role="dialog"
      aria-modal="false"
      aria-label={t("ask")}
    >
      <div className="lx-quiet-tools">
        <IconButton label={common("close")} onClick={onClose}>
          <X size={18} strokeWidth={1.75} aria-hidden="true" />
        </IconButton>
      </div>
      <div className="lx-quiet-mid">
        <LexFace size={96} state={lexState({ working: true })} float title={t("ask")} />
        <WordsNotRead />
      </div>
    </aside>
  );
}

/** A tab that comes back reads the rows again, but not more often than this. */
const REREAD_GAP_MS = 10_000;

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
  const { ready: worded } = useWantedWords(open);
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
            {!worded ? (
              open && <LexComing wide={wide} onClose={() => setOpen(false)} />
            ) : wide ? (
              <LateWords>
                <LexPop
                  chat={shared.chat}
                  open={open}
                  onClose={() => setOpen(false)}
                  business={business}
                  facts={facts}
                  interview={interview}
                  onInterview={onInterview}
                />
              </LateWords>
            ) : (
              // The sheet covers the page already: a decision in it keeps its own page.
              <ReviewOpenerProvider value={null}>
                <LateWords>
                  <LexSheet
                    chat={shared.chat}
                    open={open}
                    onClose={() => setOpen(false)}
                    business={business}
                    facts={facts}
                    interview={interview}
                    onInterview={onInterview}
                  />
                </LateWords>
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
