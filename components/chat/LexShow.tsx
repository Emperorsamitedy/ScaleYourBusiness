"use client";

// Lex goes to the page a change belongs to, points at the exact place, writes
// the new value in beside the one set now, and asks (specs/lex-shows-v1.md;
// the owner, 2026-12-28). One bar stays with it: what will change in one
// line, what would leave word for word, one press and "Not now".
//
// Nothing here decides anything. What is shown is the drafted row as the
// server gave it, the press sends back the stamp of exactly what was on
// screen, and the server checks it all again. Where the place is, which state
// it is in and what the bar says is lex-show-model.ts; this only finds the
// element, draws and moves.
//
// The page is the real page. The new value is drawn into a span of its own at
// the end of the value it stands beside, so nothing of the page is changed.
// If the place isn't there, the bar says so and nothing else is marked.

import { useCallback, useEffect, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { MessageCircle } from "lucide-react";
import {
  LEX_OPENS_ATTR,
  LEX_TARGET_ATTR,
  LEX_VALUE_ATTR,
  SHOW_PARAM,
  SHOW_WAIT_MS,
  showHref,
} from "../../lib/assistant/show";
import type { ShowingView } from "../../lib/assistant/show";
import { TIKTOK_MUSIC_TERMS } from "../../lib/content/tiktok-card";
import { signInPath } from "../../lib/auth/return-to";
import type { AppLocale } from "../../lib/i18n/locales";
import type { Tr } from "../../lib/i18n/tr";
import { useRole } from "../auth/RoleContext";
import { LexFace } from "../brand/LexFace";
import { useNavRefresh } from "../nav/NavContext";
import { NAVIGATE } from "../nav/RouteProgress";
import { moneyText } from "../sheet/num";
import { useTr } from "../sheet/useTr";
import { IconButton } from "../ui/IconButton";
import { InPlaceLink } from "../ui/InPlaceLink";
import {
  barOf,
  exactRows,
  goesThere,
  offerAfter,
  pickValue,
  placeStep,
  restOf,
  settledFor,
  withoutShow,
  writesIn,
} from "./lex-show-model";
import type { Arrival, Bar, Candidate, Doing, ExactRow, Spot, Tried } from "./lex-show-model";
import type { Chat } from "./useChat";
import "../../app/lex-show.css";

/** The mark on the place, while it waits. An attribute: the page's own redraws keep it. */
const MARK_ATTR = "data-lex-mark";
/** How long the mark stays once it is done, as DeepLinkMark's. */
const DONE_MARK_MS = 2_400;
/** A page that never opens gives the owner back the bar. */
const GOING_AT_MOST_MS = 15_000;

const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const visible = (el: Element) => el.getClientRects().length > 0;

/* ── the page: finding, opening, marking ── */

/** Every element that answers to the target, in the contract's order. */
function named(target: string): HTMLElement[] {
  const safe = CSS.escape(target);
  const byId = document.getElementById(target);
  const tagged = document.querySelectorAll(`[data-focus="${safe}"]`);
  const lex = document.querySelectorAll(`[${LEX_TARGET_ATTR}="${safe}"]`);
  return [byId, ...Array.from(tagged), ...Array.from(lex)].filter(
    (el): el is HTMLElement => el instanceof HTMLElement,
  );
}

function candidateOf(el: HTMLElement): Candidate {
  const shut = el.closest("details:not([open])") !== null;
  return {
    visible: visible(el),
    hidden_by: shut ? "fold" : el.closest('[role="tabpanel"][hidden]') ? "tab" : null,
  };
}

function openFolds(el: HTMLElement): void {
  for (let d = el.closest("details"); d; d = d.parentElement?.closest("details") ?? null) {
    d.open = true;
  }
}

function openTab(el: HTMLElement): void {
  const panel = el.closest('[role="tabpanel"][hidden]');
  if (!panel?.id) return;
  document
    .querySelector<HTMLElement>(`[role="tab"][aria-controls="${CSS.escape(panel.id)}"]`)
    ?.click();
}

/** The element the new value is written beside. */
function valueIn(place: HTMLElement, subject: string | null, now: string | null): HTMLElement {
  const own = place.hasAttribute(LEX_VALUE_ATTR) ? [place] : [];
  const all = [...own, ...place.querySelectorAll<HTMLElement>(`[${LEX_VALUE_ATTR}]`)];
  const at = pickValue(
    all.map((el) => ({ name: el.getAttribute(LEX_VALUE_ATTR) ?? "", text: el.textContent ?? "" })),
    subject,
    now,
  );
  const picked = at === null ? undefined : all[at];
  if (picked) return picked;
  return (place.tagName === "TR" ? place.querySelector<HTMLElement>("td") : null) ?? place;
}

/** Brings the place into view, unless it stands there already, clear of the bar. */
function bringIntoView(place: HTMLElement, value: HTMLElement): void {
  const bar = document.querySelector(".ls-bar")?.getBoundingClientRect();
  const foot = bar ? bar.top : window.innerHeight;
  const box = place.getBoundingClientRect();
  if (box.top >= 72 && box.bottom <= foot - 8) return;
  // A place taller than the page is read from its top, or from the value itself.
  const tall = box.height > foot - 120;
  const at = tall && value !== place ? value : place;
  at.scrollIntoView({
    behavior: calm() ? "auto" : "smooth",
    block: tall && value === place ? "start" : "center",
  });
}

interface Found {
  spot: Spot;
  /** Where the new value is drawn; null when there is none to write. */
  slot: HTMLElement | null;
}

const LOOKING: Found = { spot: "looking", slot: null };

/**
 * Finds the place and keeps it marked for as long as `view` is shown. A page
 * loads its data after it opens and may draw itself again meanwhile, so it is
 * watched, not looked at once; the search itself ends after eight seconds.
 */
function usePlace(view: ShowingView | null, again: number, path: string): Found {
  const [found, setFound] = useState<Found>(LOOKING);
  const latest = useRef(view);
  latest.current = view;
  const id = view?.id ?? null;
  const target = view?.place.target ?? null;
  const state = view?.state ?? null;
  const stamp = view?.stamp ?? null;

  useEffect(() => {
    const now = latest.current;
    if (id === null || now === null) return;
    if (target === null) {
      setFound({ spot: "missing", slot: null });
      return;
    }
    setFound(LOOKING);
    const writes = writesIn(now);
    let place: HTMLElement | null = null;
    let value: HTMLElement | null = null;
    let slot: HTMLElement | null = null;
    let tried = new Set<Tried>();
    let giveUp: ReturnType<typeof setTimeout> | undefined;
    let fade: ReturnType<typeof setTimeout> | undefined;

    const mark = (el: HTMLElement) => {
      clearTimeout(giveUp);
      const first = place === null;
      place = el;
      el.setAttribute(MARK_ATTR, "");
      value = valueIn(el, now.subject, now.now);
      if (writes) {
        slot ??= document.createElement("span");
        slot.className = "ls-slot";
        value.appendChild(slot);
      }
      setFound({ spot: "found", slot });
      if (first) bringIntoView(el, value);
      if (now.state === "done") {
        fade = setTimeout(() => {
          watch.disconnect();
          el.removeAttribute(MARK_ATTR);
        }, DONE_MARK_MS);
      }
    };
    const look = () => {
      if (place?.isConnected) {
        // The page wrote its value again over ours: ours goes back beside it.
        if (slot && value && !slot.isConnected && value.isConnected) value.appendChild(slot);
        return;
      }
      const all = named(target);
      const opener = document.querySelector<HTMLElement>(
        `[${LEX_OPENS_ATTR}="${CSS.escape(target)}"]`,
      );
      const step = placeStep(all.map(candidateOf), opener !== null, tried);
      if (step.do === "mark") {
        const el = all[step.at];
        if (el) mark(el);
      } else if (step.do === "open") {
        tried.add(step.how);
        const el = all[step.at];
        if (el && step.how === "fold") openFolds(el);
        if (el && step.how === "tab") openTab(el);
      } else if (step.do === "press_opener") {
        tried.add("opener");
        opener?.click();
      } else if (place) {
        // It was there and the page drew itself anew: looked for once more.
        place = null;
        tried = new Set();
        arm();
      }
    };
    const watch = new MutationObserver(look);
    const arm = () => {
      clearTimeout(giveUp);
      giveUp = setTimeout(() => {
        watch.disconnect();
        setFound({ spot: "missing", slot: null });
      }, SHOW_WAIT_MS);
    };
    arm();
    watch.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["hidden", "open", "class"],
    });
    look();
    return () => {
      watch.disconnect();
      clearTimeout(giveUp);
      clearTimeout(fade);
      place?.removeAttribute(MARK_ATTR);
      slot?.remove();
    };
  }, [id, target, state, stamp, again, path]);

  return id === null ? LOOKING : found;
}

/* ── what is drawn ── */

/** The new value beside the one set now. Both stay readable; the page keeps its own. */
function Values({ view, tr }: { view: Pick<ShowingView, "now" | "next">; tr: Tr }) {
  return (
    <>
      {view.now !== null && (
        <span className="ls-now">
          <span className="ls-k">{tr("now")}</span> {view.now}
        </span>
      )}{" "}
      {view.next !== null && (
        <span className="ls-new">
          <span className="ls-k">{tr("new")}</span> <span className="marked">{view.next}</span>
        </span>
      )}
    </>
  );
}

function ExactValue({ row, tr, locale }: { row: ExactRow; tr: Tr; locale: AppLocale }) {
  if (row.part !== "amount") {
    return (
      <>
        {row.text}
        {row.terms && (
          <>
            {" "}
            <a href={TIKTOK_MUSIC_TERMS} target="_blank" rel="noopener noreferrer">
              {row.terms}
            </a>
          </>
        )}
      </>
    );
  }
  if (row.totals === null) return <>{tr("amount.none")}</>;
  const said = row.totals.map((m) => moneyText(m.amount_minor, m.currency, locale)).join(" + ");
  return (
    <>
      {said}
      {row.unpriced > 0 && (
        <span className="ls-quiet"> {tr("amount.unpriced", { count: row.unpriced })}</span>
      )}
    </>
  );
}

/** The bar itself, from what the model says and nothing else. */
export function LexBar({
  bar,
  view,
  rest,
  locale,
  tr,
  signIn,
  acts,
  onOpen,
}: {
  bar: Bar;
  view: ShowingView;
  /** How many wait after this one. */
  rest: number;
  locale: AppLocale;
  /** The "lexShow" catalogue. */
  tr: Tr;
  signIn: string;
  acts: { press: () => void; undo: () => void; show: () => void; leave: () => void };
  /** Opens the conversation again, on a phone, where the bar took its place. */
  onOpen: (() => void) | null;
}): ReactNode {
  const rows = bar.exact ? exactRows(view.exact) : [];
  return (
    <>
      <div className="ls-head">
        <LexFace size={26} state={bar.busy ? "working" : "idle"} />
        <div className="ls-say">
          {bar.note !== null && <p className="ls-note">{tr(bar.note)}</p>}
          <p className="ls-line">{bar.line}</p>
        </div>
        {onOpen && (
          <IconButton label={tr("open")} className="ls-open" onClick={onOpen}>
            <MessageCircle size={20} strokeWidth={1.75} aria-hidden="true" />
          </IconButton>
        )}
      </div>
      {bar.values && (view.now !== null || view.next !== null) && (
        <p className="ls-values">
          <Values view={view} tr={tr} />
        </p>
      )}
      {rows.length > 0 && (
        // Scrolls inside when it is long: reached with the keyboard too.
        <dl className="ls-exact" tabIndex={0} aria-label={tr("exact")}>
          {rows.map((row) => (
            <div key={row.part} className={`ls-${row.part}`}>
              <dt>{tr(`part.${row.part}`)}</dt>
              <dd>
                <ExactValue row={row} tr={tr} locale={locale} />
              </dd>
            </div>
          ))}
        </dl>
      )}
      {bar.error !== null && (
        <p className="ls-error" role="alert">
          {bar.error}
        </p>
      )}
      <div className="ls-acts">
        {bar.press !== null && (
          <button type="button" className="act solid" disabled={bar.busy} onClick={acts.press}>
            {tr(`press.${bar.press}`)}
          </button>
        )}
        {bar.sign_in && (
          <Link className="act solid" href={signIn}>
            {tr("signIn")}
          </Link>
        )}
        {bar.show_me && (
          <InPlaceLink
            className="act solid"
            href={showHref(view.place, view.id)}
            onOpen={acts.show}
          >
            {tr("showMe")}
          </InPlaceLink>
        )}
        {bar.undo && (
          <button type="button" className="act" onClick={acts.undo}>
            {tr("undo")}
          </button>
        )}
        {bar.leave !== null && (
          <button type="button" className="act" onClick={acts.leave}>
            {tr(bar.leave)}
          </button>
        )}
        {rest > 0 && <span className="ls-quiet">{tr("rest", { count: rest })}</span>}
      </div>
    </>
  );
}

/* ── the whole of it ── */

/** What a press on one row is doing; another row's bar never shows it. */
type DoingFor = Doing & { id: string | null };
const IDLE: DoingFor = { is: "idle", id: null };

export function LexShow({
  chat,
  ensure,
  path,
  wide,
  covered,
  toShow,
  again,
  onAgain,
  onFold,
  onBeside,
  onOpen,
}: {
  chat: Chat;
  /** Starts reading the conversation: an address may name a change before anything was asked. */
  ensure: () => void;
  path: string;
  /** Lex stands beside the page; under that width it covers it. */
  wide: boolean;
  /** The conversation covers the page now, and the bar with it. */
  covered: boolean;
  /** "Show me" pressed in the conversation; a new object for each press. */
  toShow: { id: string } | null;
  /** How often the page has been drawn again. */
  again: number;
  onAgain: () => void;
  /** The conversation folds away: a phone. */
  onFold: () => void;
  /** Lex leaves for another page: from the conversation's own, it opens beside the next one. */
  onBeside: () => void;
  onOpen: () => void;
}): ReactNode {
  const { tr, locale } = useTr("lexShow");
  const { tr: chatTr } = useTr("chat");
  const router = useRouter();
  const refresh = useNavRefresh();
  const { access } = useRole();
  const showId = useSearchParams().get(SHOW_PARAM);

  const s = chat.state;
  const showing = s.phase === "ready" ? s.showing : null;
  const arrived = s.phase === "ready" ? s.arrived : null;
  const checking = s.phase === "ready" ? s.checking : null;

  /** On its way to its page. */
  const [going, setGoing] = useState<string | null>(null);
  /** Waiting, but not on its page: the bar offers the way there. */
  const [offer, setOffer] = useState<string | null>(null);
  const [queue, setQueue] = useState<string[]>([]);
  const [doing, setDoing] = useState<DoingFor>(IDLE);
  /** Done, and the page left as it was because something was typed in it. */
  const [heldBack, setHeldBack] = useState<string | null>(null);

  const id = going ?? showId ?? offer;
  const onPage = going === null && showId !== null && showId === id;
  const view = (id !== null && showing?.find((v) => v.id === id)) || null;

  const typed = useRef(false);
  const dismissed = useRef<string | null>(null);
  const redrawThere = useRef(false);
  const bar = useRef<HTMLElement | null>(null);

  // Something typed in the page, outside Lex: Lex leaves that page alone.
  useEffect(() => {
    typed.current = false;
  }, [path, again]);
  useEffect(() => {
    const onInput = (e: Event) => {
      const el = e.target instanceof Element ? e.target : null;
      // Lex's own box, on the conversation page, keeps its words by itself.
      if (el?.closest(".app-main") && !el.closest(".ak-composer")) typed.current = true;
    };
    document.addEventListener("input", onInput, true);
    return () => document.removeEventListener("input", onInput, true);
  }, []);

  const go = useCallback(
    (to: ShowingView, asked: boolean) => {
      const same = to.place.path === window.location.pathname;
      dismissed.current = null;
      setOffer(null);
      setHeldBack(null);
      setDoing(IDLE);
      if (!wide) onFold();
      else if (!same) onBeside();
      // The page may have been read before the draft was made, so it is read
      // again; not when something typed in it would be lost for nothing.
      const redraw = same && (!typed.current || (asked && to.state === "done"));
      const now = new URLSearchParams(window.location.search).get(SHOW_PARAM);
      if (same && now === to.id) {
        if (redraw) onAgain();
        return;
      }
      redrawThere.current = redraw;
      setGoing(to.id);
      if (!same) window.dispatchEvent(new Event(NAVIGATE));
      router.push(showHref(to.place, to.id), { scroll: !same });
    },
    [wide, onFold, onBeside, onAgain, router],
  );

  // The last message made something: Lex goes to the first, once.
  const seenArrival = useRef<Arrival | null>(null);
  useEffect(() => {
    if (arrived === null || showing === null || seenArrival.current === arrived) return;
    seenArrival.current = arrived;
    const first = showing.find((v) => v.id === arrived.ids[0]);
    setQueue(arrived.ids);
    if (!first) return;
    if (goesThere({ asked: arrived.path, path, typed: typed.current })) go(first, false);
    else {
      dismissed.current = null;
      setOffer(first.id);
    }
  }, [arrived, showing, path, go]);

  // "Show me", from the conversation.
  const seenAsk = useRef(toShow);
  useEffect(() => {
    if (toShow === null || seenAsk.current === toShow) return;
    seenAsk.current = toShow;
    const to = showing?.find((v) => v.id === toShow.id);
    if (to) go(to, true);
  }, [toShow, showing, go]);

  // Arrived. On the page that was open already, the page is read again with its new address.
  useEffect(() => {
    if (going === null) return;
    if (showId === going) {
      setGoing(null);
      if (redrawThere.current) onAgain();
      redrawThere.current = false;
      return;
    }
    const timer = setTimeout(() => {
      setGoing(null);
      setOffer(going);
    }, GOING_AT_MOST_MS);
    return () => clearTimeout(timer);
  }, [going, showId, onAgain]);

  // Back, or another page by hand: what waits is offered, not lost.
  const wasShown = useRef<string | null>(null);
  useEffect(() => {
    const was = wasShown.current;
    if (was === showId) return;
    wasShown.current = showId;
    if (was === null || showing === null || going !== null) return;
    const left = offerAfter(was, dismissed.current, showing);
    if (left !== null) setOffer(left);
  }, [showId, showing, going]);

  // An address that names a change (a reload) is enough to read the conversation;
  // one that names nothing of this business is taken out of it.
  useEffect(() => {
    if (showId !== null) ensure();
  }, [showId, ensure]);
  useEffect(() => {
    if (showId === null || showing === null || going !== null) return;
    if (showing.some((v) => v.id === showId)) return;
    const { pathname, search, hash } = window.location;
    window.history.replaceState(null, "", withoutShow(`${pathname}${search}${hash}`));
  }, [showId, showing, going]);

  // Carried out, or undone: the page is drawn again from the server.
  const was = useRef<{ id: string; state: string; said: string | null } | null>(null);
  useEffect(() => {
    const before = was.current;
    was.current = view ? { id: view.id, state: view.state, said: view.said } : null;
    if (!view || before?.id !== view.id || view.state !== "done") return;
    if (before.state === "done" && before.said === view.said) return;
    refresh();
    if (!onPage) return;
    if (typed.current) setHeldBack(view.id);
    else onAgain();
  }, [view, onPage, refresh, onAgain]);

  const place = usePlace(
    onPage && view !== null && heldBack !== view.id ? view : null,
    again,
    path,
  );

  // What is on screen has just changed: a click meant for the last draft doesn't count.
  const shownAt = useRef(0);
  const face = view ? `${view.id} ${view.stamp} ${view.state}` : null;
  useEffect(() => {
    shownAt.current = Date.now();
  }, [face]);

  const act = async (what: "press" | "undo") => {
    if (!view || doing.is === "working" || !settledFor(shownAt.current, Date.now())) return;
    const of = view.id;
    // The button goes still: the cursor keeps its place in the bar.
    bar.current?.focus({ preventScroll: true });
    setDoing({ is: "working", id: of });
    const result = await (what === "press" ? chat.press(of, view.stamp) : chat.undo(of));
    if (result.kind === "refused") {
      setDoing({ is: "failed", id: of, words: result.words ?? chatTr("change.failed") });
      // Why it was refused may be that something happened meanwhile.
      void chat.reread();
    } else setDoing(IDLE);
  };

  const leave = () => {
    dismissed.current = id;
    setDoing(IDLE);
    const after = restOf(queue, id, showing ?? []);
    setQueue(after);
    setOffer((cur) => after[0] ?? (cur !== id ? cur : null));
    if (showId !== null && showId === id) {
      const { pathname, search, hash } = window.location;
      window.history.replaceState(null, "", withoutShow(`${pathname}${search}${hash}`));
    }
  };

  const drawn = view !== null && !covered;

  // On a phone the bar takes the conversation's place, and the cursor with it.
  // On a computer the cursor stays in the composer.
  const barFor = drawn ? view.id : null;
  useEffect(() => {
    if (barFor === null || wide) return;
    // After the sheet has handed the cursor back to what opened it.
    const timer = setTimeout(() => bar.current?.focus({ preventScroll: true }), 0);
    return () => clearTimeout(timer);
  }, [barFor, wide]);

  // The page keeps as much room at its end as the bar takes (app/lex-show.css).
  useEffect(() => {
    const el = bar.current;
    if (!drawn || !el) return;
    const root = document.documentElement;
    const read = () => root.style.setProperty("--ls-h", `${el.offsetHeight}px`);
    read();
    const size = new ResizeObserver(read);
    size.observe(el);
    return () => {
      size.disconnect();
      root.style.removeProperty("--ls-h");
    };
  }, [drawn]);

  const said: Bar | null = view
    ? barOf({
        view,
        going: going !== null,
        on_page: onPage,
        spot: place.spot,
        doing:
          checking === view.id ? { is: "checking" } : doing.id === view.id ? doing : { is: "idle" },
        held_back: heldBack === view.id,
        signed_in: access ? access.signed_in : null,
      })
    : null;

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || !said?.leave) return;
    e.stopPropagation();
    leave();
  };

  return (
    <>
      {view && place.slot && writesIn(view)
        ? createPortal(
            <span className="ls-written">
              <Values view={view} tr={tr} />
            </span>,
            place.slot,
          )
        : null}
      {/* Always here, so the first line is spoken as well. */}
      <p className="sr-only" role="status" aria-live="polite">
        {drawn && said ? [said.note && tr(said.note), said.line].filter(Boolean).join(" ") : ""}
      </p>
      {drawn && said && (
        <div className="ls-wrap">
          <section
            ref={bar}
            className="ls-bar sheet"
            aria-label={tr("aria")}
            tabIndex={-1}
            onKeyDown={onKeyDown}
          >
            <LexBar
              bar={said}
              view={view}
              rest={restOf(queue, view.id, showing ?? []).length}
              locale={locale}
              tr={tr}
              signIn={signInPath(path)}
              acts={{
                press: () => void act("press"),
                undo: () => void act("undo"),
                show: () => go(view, true),
                leave,
              }}
              onOpen={wide ? null : onOpen}
            />
          </section>
        </div>
      )}
    </>
  );
}
