// What Lex shows and what its bar says (specs/lex-shows-v1.md, TASKS-TEDI
// 126): which place, which state, which buttons. Pure, so every line of the
// spec's tables is tested without a browser; LexShow.tsx only draws it and
// touches the page. The contract with the server is lib/assistant/show.ts.

import type { ExactPart, PressVerb, ShowExact, ShowingView } from "../../lib/assistant/show";
import { SHOW_PARAM, isActionRunner, pressable } from "../../lib/assistant/show";
import type { Money } from "../../lib/core/money";

/* ── the conversation's list of what is shown ── */

/** What the last message made, and where it was asked: Lex goes there once. */
export interface Arrival {
  ids: string[];
  /** The page the message was sent from. */
  path: string;
  /** Tells one arrival from the next. */
  n: number;
}

/** Pure: whether two rows are about the same place, so the newer one stands for both. */
function samePlace(a: ShowingView, b: ShowingView): boolean {
  return (
    a.subject === b.subject &&
    a.place.target !== null &&
    a.place.target === b.place.target &&
    a.place.path === b.place.path
  );
}

/**
 * Pure: the list after a message or a press. A row is replaced by its newer
 * self; one still waiting for the same place gives way to the new draft, as
 * the server supersedes it.
 */
export function mergeShowing(
  old: readonly ShowingView[],
  fresh: readonly ShowingView[],
): ShowingView[] {
  const kept = old.flatMap((v): ShowingView[] => {
    const now = fresh.find((f) => f.id === v.id);
    if (now) return [now];
    if (v.state === "waiting" && fresh.some((f) => samePlace(f, v))) return [];
    return [v];
  });
  return [...kept, ...fresh.filter((f) => !old.some((v) => v.id === f.id))];
}

/**
 * Pure: what stands under a reply as Lex's own line. A change of the
 * catalogue has its card there already (ChangeCard), so it isn't said twice.
 */
export function shownUnder(
  replyId: string,
  showing: readonly ShowingView[],
  cards: readonly { id: string }[],
): ShowingView[] {
  return showing.filter((v) => v.reply_id === replyId && !cards.some((c) => c.id === v.id));
}

/** Pure: what became of a press: known, refused with a reason, or nobody knows yet. */
export type PressResult =
  | { kind: "answered" }
  | { kind: "refused"; words: string | null }
  /** The server never answered or stumbled: the row says whether it went through. */
  | { kind: "unknown" };

export function pressResult(
  status: number | null,
  body: { showing?: unknown; change?: unknown; error?: unknown },
): PressResult {
  if (status === null || status >= 500) return { kind: "unknown" };
  if (status >= 200 && status < 300) {
    const told = (Array.isArray(body.showing) && body.showing.length > 0) || Boolean(body.change);
    // A yes that doesn't say what was done is read again, never assumed.
    return told ? { kind: "answered" } : { kind: "unknown" };
  }
  const words = typeof body.error === "string" && body.error.trim() !== "" ? body.error : null;
  return { kind: "refused", words };
}

const WAITS_MS = [1_500, 3_000, 6_000, 12_000] as const;
/** About ten minutes; coming back online or to the tab starts it again. */
export const READS_AT_MOST = 40;

/** Pure: how long until the row is read again after a press nobody answered; null once it stops. */
export function readAgainIn(attempt: number): number | null {
  if (attempt >= READS_AT_MOST) return null;
  return WAITS_MS[attempt] ?? 15_000;
}

/* ── going there ── */

/**
 * Pure: whether Lex moves the page by itself. Only when the owner is still
 * where they asked, and nothing was typed on the page: a half-filled form is
 * never lost to Lex. Otherwise the bar offers "Show me".
 */
export function goesThere(input: { asked: string; path: string; typed: boolean }): boolean {
  return input.asked === input.path && !input.typed;
}

/** Pure: an address without the change it was showing; anything else in it stays. */
export function withoutShow(href: string): string {
  const url = new URL(href, "http://local");
  // ?focus= came with ?show= (showHref): left behind it would mark the page again.
  if (url.searchParams.has(SHOW_PARAM)) {
    url.searchParams.delete(SHOW_PARAM);
    url.searchParams.delete("focus");
  }
  const q = url.searchParams.toString();
  return `${url.pathname}${q ? `?${q}` : ""}${url.hash}`;
}

/** Pure: whether the row still wants the owner: a press, or a look at the new draft. */
export function stillWaits(view: ShowingView): boolean {
  return (view.state === "waiting" && view.press !== null) || pressAgain(view);
}

/**
 * Pure: what the bar offers when the page that showed `was` is no longer
 * open. "Not now" (`dismissed`) said it already; what is done needs nothing.
 */
export function offerAfter(
  was: string,
  dismissed: string | null,
  showing: readonly ShowingView[],
): string | null {
  if (was === dismissed) return null;
  const view = showing.find((v) => v.id === was);
  return view && stillWaits(view) ? was : null;
}

/** Pure: the ones still to show after this one, in the order they were made. */
export function restOf(
  queue: readonly string[],
  current: string | null,
  showing: readonly ShowingView[],
): string[] {
  return queue.filter((id) => id !== current && showing.some((v) => v.id === id));
}

/* ── finding the place ── */

/** What hides an element that is there: a fold around it, or a tab not open. */
export type Hidden = "fold" | "tab";
export type Tried = Hidden | "opener";

export interface Candidate {
  visible: boolean;
  /** Only read when it isn't visible. */
  hidden_by: Hidden | null;
}

export type PlaceStep =
  | { do: "mark"; at: number }
  | { do: "open"; at: number; how: Hidden }
  | { do: "press_opener" }
  | { do: "wait" };

/**
 * Pure: what to do next to find the place. `candidates` in the contract's
 * order: the id, then data-focus, then data-lex. Each fold, tab and opener is
 * tried once; nothing else is ever pressed and nothing is marked instead.
 */
export function placeStep(
  candidates: readonly Candidate[],
  opener: boolean,
  tried: ReadonlySet<Tried>,
): PlaceStep {
  const seen = candidates.findIndex((c) => c.visible);
  if (seen >= 0) return { do: "mark", at: seen };
  for (const [at, c] of candidates.entries()) {
    if (c.hidden_by !== null && !tried.has(c.hidden_by))
      return { do: "open", at, how: c.hidden_by };
  }
  if (candidates.length === 0 && opener && !tried.has("opener")) return { do: "press_opener" };
  return { do: "wait" };
}

/**
 * Pure: which marked value inside the place the new one is written beside:
 * the one for this subject, else the one that says what is set now, else the
 * first with no name. null: the place has none, and its first cell is used.
 */
export function pickValue(
  values: readonly { name: string; text: string }[],
  subject: string | null,
  now: string | null,
): number | null {
  const at = (test: (v: { name: string; text: string }) => boolean) => {
    const i = values.findIndex(test);
    return i >= 0 ? i : null;
  };
  const said = (now ?? "").trim();
  return (
    at((v) => subject !== null && v.name === subject) ??
    (said.length > 1 ? at((v) => v.text.includes(said)) : null) ??
    at((v) => v.name === "")
  );
}

/**
 * Pure: whether the new value is written into the page. Only while it waits,
 * only when there is one, and never for the stop or its release.
 */
export function writesIn(view: ShowingView): boolean {
  const stop = view.subject === "stop" || view.subject === "resume";
  return stillWaits(view) && view.next !== null && !stop;
}

/* ── what is about to leave ── */

export type ExactRow =
  | { part: Exclude<ExactPart, "amount">; text: string; terms?: string }
  | { part: "amount"; totals: Money[]; unpriced: number }
  /** Nobody stated a price: said, never shown as zero. */
  | { part: "amount"; totals: null };

/** The day stands last, right above the button. */
const EXACT_ORDER = ["to", "where", "subject", "text", "settings", "amount", "when"] as const;

/** Pure: the exact parts as the bar lists them; one nobody stated has no row. */
export function exactRows(exact: ShowExact | null): ExactRow[] {
  if (exact === null) return [];
  return EXACT_ORDER.flatMap((part): ExactRow[] => {
    if (part === "amount") {
      const a = exact.amount;
      if (a === null) return [];
      return a.kind === "not_stated"
        ? [{ part, totals: null }]
        : [{ part, totals: a.totals, unpriced: a.unpriced }];
    }
    const text = exact[part] ?? "";
    if (text.trim() === "") return [];
    return part === "settings" && exact.terms
      ? [{ part, text, terms: exact.terms }]
      : [{ part, text }];
  });
}

/* ── the bar ── */

/** Where the marking stands. */
export type Spot = "looking" | "found" | "missing";

/** What a press or an Undo is doing. */
export type Doing =
  { is: "idle" } | { is: "working" } | { is: "checking" } | { is: "failed"; words: string };

/** The line above the change; its key under "lexShow". */
export type NoteKey =
  "waiting" | "notFound" | "changed" | "working" | "checking" | "cantPress" | "incomplete";

export interface Bar {
  note: NoteKey | null;
  line: string;
  /** What went wrong with the last press, in its own words. */
  error: string | null;
  /** "Now" and "New" said in the bar, because the page can't show them. */
  values: boolean;
  exact: boolean;
  press: PressVerb | null;
  /** The press is on its way: its button stands still. */
  busy: boolean;
  sign_in: boolean;
  show_me: boolean;
  undo: boolean;
  /** The way out: "Not now" while it waits, "Close" when there is nothing left to decide. */
  leave: "notNow" | "close" | null;
}

/**
 * Pure: a drafted action that had changed is drafted again on the same row
 * and may be pressed as it now stands. A change inside ScaleX that no longer
 * fits is not: its own words say what to do.
 */
export function pressAgain(view: ShowingView): boolean {
  return view.state === "moved" && isActionRunner(view.subject) && pressable(asWaiting(view));
}

function asWaiting(view: ShowingView): ShowingView {
  return { ...view, state: "waiting" };
}

export interface BarInput {
  view: ShowingView;
  /** Lex is on its way to the page. */
  going: boolean;
  /** The page that is open is the one showing it. */
  on_page: boolean;
  spot: Spot;
  doing: Doing;
  /** It is done, and the page still shows what was typed in it since: not drawn again. */
  held_back: boolean;
  /** null while the menu's read hasn't answered. */
  signed_in: boolean | null;
}

/** Pure: the bar, one row of the spec's table for each state. */
export function barOf(input: BarInput): Bar {
  const { view, spot, doing, on_page } = input;
  const bar: Bar = {
    note: null,
    line: view.line,
    error: doing.is === "failed" ? doing.words : null,
    values: false,
    exact: false,
    press: null,
    busy: false,
    sign_in: false,
    show_me: false,
    undo: false,
    leave: null,
  };
  if (input.going) return bar;

  const again = pressAgain(view);
  const v = again ? asWaiting(view) : view;
  const waiting = v.state === "waiting";
  // What is about to leave stays on screen until it is known what became of it.
  const open = {
    exact: on_page && waiting && v.leaves,
    // Words that leave are under "Text" already: only a change of what is set now is said here too.
    values: on_page && waiting && spot !== "found" && !(v.leaves && v.now === null),
  };
  if (doing.is === "working") {
    const press = on_page && pressable(v) ? v.press : null;
    return { ...bar, ...open, note: "working", press, busy: true };
  }
  if (doing.is === "checking") {
    return { ...bar, ...open, note: "checking", leave: "close" };
  }

  if (!waiting) {
    return {
      ...bar,
      line: view.said ?? view.line,
      note: view.state === "moved" && view.said === null ? "changed" : null,
      undo: view.state === "done" && view.can_undo,
      show_me: !on_page || input.held_back,
      leave: "close",
    };
  }
  if (!on_page) {
    return { ...bar, note: again ? "changed" : "waiting", show_me: true, leave: "notNow" };
  }
  const missing: NoteKey | null = spot === "missing" ? "notFound" : null;
  // Only a page to open: nothing to press here.
  if (v.press === null) return { ...bar, values: open.values, note: missing, leave: "close" };
  if (!v.may_press) {
    const sign_in = input.signed_in === false;
    return { ...bar, ...open, note: sign_in ? missing : "cantPress", sign_in, leave: "close" };
  }
  if (!pressable(v)) return { ...bar, ...open, note: "incomplete", leave: "notNow" };
  return { ...bar, ...open, note: again ? "changed" : missing, press: v.press, leave: "notNow" };
}

/**
 * Pure: whether a click may count yet. What is on screen has just changed: a
 * second click meant for the last draft must not land on this one.
 */
export const SETTLE_MS = 600;
export function settledFor(shownAt: number, now: number): boolean {
  return now - shownAt >= SETTLE_MS;
}
