// What the bell lists (docs/DASHBOARD-OVERHAUL.md B3): the things that need
// the owner, read off the menu's own counts (/api/nav) and nothing else.
// Pure, so the rule is tested: a zero is never listed, and the order is
// the order of urgency (a decision, a connection that stopped reading, a
// customer waiting, the marketing plan). After them come the questions still open and the
// accounts to connect, which can wait and so never turn the light red.

import type { NavCounts } from "../../app/api/nav/route";

export interface AttentionItem {
  key: "decisions" | "paused" | "support" | "plan";
  count: number;
  href: string;
}

export function attentionItems(
  counts:
    | (Pick<NavCounts, "pending" | "needs_reconnect" | "support_open"> &
        Partial<Pick<NavCounts, "plan_waiting">>)
    | null,
): AttentionItem[] {
  if (!counts) return [];
  const all: AttentionItem[] = [
    { key: "decisions", count: counts.pending ?? 0, href: "/proposals" },
    { key: "paused", count: counts.needs_reconnect ?? 0, href: "/connections" },
    { key: "support", count: counts.support_open ?? 0, href: "/support" },
    { key: "plan", count: counts.plan_waiting ?? 0, href: "/plan" },
  ];
  return all.filter((i) => Number.isInteger(i.count) && i.count > 0);
}

/** How many things need the owner now: Home's number, and the red light's reason. */
export function attentionCount(items: readonly AttentionItem[]): number {
  return items.reduce((sum, i) => sum + i.count, 0);
}

/** What at this address needs the owner, or null: the small red light beside its menu item. */
export function needAt(
  counts: Parameters<typeof attentionItems>[0],
  href: string,
): AttentionItem | null {
  return attentionItems(counts).find((i) => i.href === href) ?? null;
}

export interface BellList {
  /** What waits for the owner's yes or answer, always first. */
  needs: AttentionItem[];
  /** The first few decisions, each by its own sentence: the row "N decisions" when there are none. */
  decisions: NonNullable<NavCounts["pending_first"]>;
  /** The questions still open: how many, and the first few by name. */
  open: number;
  questions: NonNullable<NavCounts["open_first"]>;
  /** What they said they use and has not connected. */
  connect: NonNullable<NavCounts["to_connect"]>;
  /** When the week's summary went out, while that is news. */
  summary: string | null;
  /** The number on the closed bell: everything above, the summary only until the bell was opened. */
  total: number;
  /** Red only while something needs them now; a question or a reminder can wait. */
  urgent: boolean;
}

/**
 * Everything the bell lists. An unknown count of questions (null) lists none.
 * `seen` is the sent summary the person has already been shown.
 */
export function bellList(
  counts:
    | (Parameters<typeof attentionItems>[0] &
        Partial<
          Pick<
            NavCounts,
            "pending_first" | "open_questions" | "open_first" | "to_connect" | "summary_sent"
          >
        >)
    | null,
  seen: string | null = null,
): BellList {
  const needs = attentionItems(counts);
  const open = counts?.open_questions ?? 0;
  const connect = counts?.to_connect ?? [];
  const summary = counts?.summary_sent ?? null;
  const waiting = attentionCount(needs);
  return {
    needs,
    decisions: needs.some((i) => i.key === "decisions") ? (counts?.pending_first ?? []) : [],
    open,
    questions: open > 0 ? (counts?.open_first ?? []) : [],
    connect,
    summary,
    total: waiting + open + connect.length + (summary !== null && summary !== seen ? 1 : 0),
    urgent: waiting > 0,
  };
}
