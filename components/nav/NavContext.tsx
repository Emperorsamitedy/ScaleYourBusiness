"use client";

// What the frame offers the screens inside it (docs/DASHBOARD-OVERHAUL.md
// B2, B4): reading the menu's counts again right now (after a decision,
// say), and opening Lex's sheet, optionally with a question to ask. Both
// are no-ops outside the frame, so a component never needs to check.

import { Fragment, createContext, createElement, useContext } from "react";
import type { ReactNode } from "react";
import type { NavCounts } from "../../app/api/nav/route";
import type { ConnectReminder } from "../../lib/connectors/named-tools";

const RefreshCtx = createContext<() => void>(() => undefined);
export const NavRefreshProvider = RefreshCtx.Provider;

/** Re-reads `/api/nav` now; a no-op outside the frame. */
export function useNavRefresh(): () => void {
  return useContext(RefreshCtx);
}

const CountsCtx = createContext<NavCounts | null>(null);
export const NavCountsProvider = CountsCtx.Provider;

/** The menu's counts as the frame last read them; null until then, and outside the frame. */
export function useNavCounts(): NavCounts | null {
  return useContext(CountsCtx);
}

const BusinessCtx = createContext<string | null>(null);
export const BusinessNameProvider = BusinessCtx.Provider;

/** The business's own name as the menu read it; null while unknown, and outside the frame. */
export function useBusinessName(): string | null {
  return useContext(BusinessCtx);
}

/** A page of another place that goes with the open one. */
export interface RelatedLink {
  href: string;
  label: string;
}

const RelatedCtx = createContext<readonly RelatedLink[]>([]);
export const RelatedProvider = RelatedCtx.Provider;

/** The pages that go with the open one, as the menu's rules allow; none outside the frame. */
export function useRelated(): readonly RelatedLink[] {
  return useContext(RelatedCtx);
}

/** The "connect what you use" reminders, one list for the bell and the fact sheet. */
export interface ConnectReminders {
  shown: ConnectReminder[];
  /** Puts one away for good: gone from every place that lists it at once. */
  putAway: (platform: ConnectReminder["platform"]) => Promise<void>;
}

const RemindersCtx = createContext<ConnectReminders>({
  shown: [],
  putAway: async () => undefined,
});
export const ConnectRemindersProvider = RemindersCtx.Provider;

/** What is still to connect, as the menu read it; nothing outside the frame. */
export function useConnectReminders(): ConnectReminders {
  return useContext(RemindersCtx);
}

export interface LexApi {
  /** Opens Lex's sheet; with a question, asks it at once. */
  open: (question?: string) => void;
}

const LexCtx = createContext<LexApi>({ open: () => undefined });
export const LexApiProvider = LexCtx.Provider;

/** Opens the conversation from anywhere; a no-op outside the frame. */
export function useLex(): LexApi {
  return useContext(LexCtx);
}

const ShowCtx = createContext<((changeId: string) => void) | null>(null);
export const LexShowProvider = ShowCtx.Provider;

/** Lex goes to the change's place and shows it there; null outside the frame. */
export function useLexShow(): ((changeId: string) => void) | null {
  return useContext(ShowCtx);
}

const AgainCtx = createContext(0);
export const PageAgainProvider = AgainCtx.Provider;

/**
 * The page, drawn anew (and so read again from the server) each time Lex
 * asks for it: after a change was made, and when the page Lex goes to is the
 * one already open.
 */
export function PageAgain({ children }: { children: ReactNode }): ReactNode {
  return createElement(Fragment, { key: useContext(AgainCtx) }, children);
}

const BusyCtx = createContext(false);
export const LexBusyProvider = BusyCtx.Provider;

/** Whether Lex is answering right now, so a face can show it; false outside the frame. */
export function useLexBusy(): boolean {
  return useContext(BusyCtx);
}

/**
 * Opens a decision in place, over the page it was asked from. `after` is
 * called once an answer has been recorded there, so whatever showed the
 * decision can read it again.
 */
export type ReviewOpener = (id: string, after?: () => void) => void;

const ReviewCtx = createContext<ReviewOpener | null>(null);
export const ReviewOpenerProvider = ReviewCtx.Provider;

/**
 * The frame's way to open a decision in place. Null where there is no frame,
 * and inside a sheet that already covers the page (a phone's Lex): there the
 * decision keeps its link to its own page, since a sheet over a sheet is two
 * things to close.
 */
export function useReviewOpener(): ReviewOpener | null {
  return useContext(ReviewCtx);
}

const WaitingCtx = createContext(false);
export const LexWaitingProvider = WaitingCtx.Provider;

/**
 * Whether a reply has come that the owner has not seen: asked, then Lex
 * closed or the page left before the answer arrived. A face marks it until
 * the conversation is opened. False outside the frame.
 */
export function useLexWaiting(): boolean {
  return useContext(WaitingCtx);
}
