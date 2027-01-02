// Lex shows the change where it belongs (specs/lex-shows-v1.md, TASKS-TEDI
// 126; the owner, 2026-12-28): the contract the API and the screen share.
//
// Client-safe: only types, the change catalogue and the action map's names
// come in, never the database or a module that writes (tested). Nothing here
// runs anything. It says, for every kind of change and every action one
// sentence can start:
//   - where it is shown: the page, and the element on it,
//   - whether it leaves ScaleX, and so waits for the press,
//   - what must be on screen before the press may be offered,
//   - which words the press carries.
//
// Adding a change kind, a runner or a proposal kind without its row here is a
// type error, and a test failure.

import type { Money } from "../core/money";
import type { ProposalKind } from "../proposals/hard-limits";
import type { ActionRunner } from "./actions";
import { ACTION_RUNNERS } from "./actions";
import { entryFor, sectionId } from "./catalogue";
import type { ChangeKind } from "./kinds";
import { isChangeKind } from "./kinds";

/** What can be shown: a change of the catalogue, or an action a sentence starts. */
export type ShowSubject = ChangeKind | ActionRunner;

/* ── the setting ── */

/** The account_modules row "Show me before anything is sent" is kept in. */
export const LEX_SHOWS_MODULE = "lex_shows";
export const LEX_SHOWS_DEFAULT_ON = true;

/** Pure: the switch from an account's module rows. No row means on. */
export function lexShowsOnFrom(rows: readonly { module: string; enabled: boolean }[]): boolean {
  return rows.find((r) => r.module === LEX_SHOWS_MODULE)?.enabled ?? LEX_SHOWS_DEFAULT_ON;
}

/* ── what leaves ScaleX ── */

/**
 * "always"       someone outside sees it, or it changes something outside.
 * "never"        it changes only what ScaleX keeps for the owner.
 * "when_routed"  it depends on this one proposal: it leaves when the due
 *                runner (lib/execution/due.ts) finds a plan for it.
 */
export type Leaves = "always" | "never" | "when_routed";

/** The press's words (messages: lexShow.press.<verb>). */
export type PressVerb =
  "change" | "stop" | "resume" | "send" | "post" | "order" | "publish" | "prepare";

/** One part of what is about to leave, shown before the press. */
export type ExactPart = "to" | "where" | "when" | "subject" | "text" | "settings" | "amount";

export interface ShowRule {
  leaves: Leaves;
  /** null: nothing to press here, only the page to open (the catalogue's "link" rows). */
  press: PressVerb | null;
  /** What must be on screen before the press is offered, when it leaves. */
  exact: readonly ExactPart[];
  /**
   * What words that plainly mean everything do (lib/assistant/intent
   * meansEverything; TASKS-TEDI 150). "enough": anybody's, whatever "Lex acts
   * on my word" says, because the typed words were the question's answer.
   * "needed": without them it waits, because "resume the campaign" isn't
   * everything.
   */
  plain?: "enough" | "needed";
}

const inside = (press: PressVerb | null = "change"): ShowRule => ({
  leaves: "never",
  press,
  exact: [],
});
const EMAIL: ShowRule = { leaves: "always", press: "send", exact: ["to", "subject", "text"] };

export const SHOW_RULES: Record<ShowSubject, ShowRule> = {
  /* changes (lib/assistant/catalogue.ts) */
  stop: { ...inside("stop"), plain: "enough" },
  resume: { ...inside("resume"), plain: "needed" },
  reply_time: inside(),
  support_notify: inside(),
  opening_hours: inside(),
  size_band: inside(),
  standing_rule_remove: inside(),
  standing_rule: inside(),
  goal: inside(),
  // Customers read it: publishing an answer is publishing.
  knowledge_answer: { leaves: "always", press: "publish", exact: ["where", "text"] },
  // A draft's title or day. The post itself has its own yes.
  content_item: inside(),
  connection: inside(null),
  fact_value: inside(),

  /* actions (lib/assistant/actions.ts) */
  review_reply: { leaves: "always", press: "post", exact: ["to", "where", "text"] },
  // No name here: the row outlives the screen, and the person can be erased.
  social_reply: { leaves: "always", press: "send", exact: ["where", "text"] },
  publish_post: { leaves: "always", press: "post", exact: ["where", "when", "text"] },
  site_change: { leaves: "always", press: "change", exact: ["where", "text"] },
  purchase_order: { leaves: "always", press: "order", exact: ["to", "text", "amount"] },
  cancel_order: EMAIL,
  prepared_payment: { leaves: "always", press: "prepare", exact: ["to", "amount"] },
  promote_station: inside(),
  ad_changes: { leaves: "always", press: "change", exact: ["where", "text"] },
  deal_followups: EMAIL,
  reorders: inside(),
  clearance: { leaves: "when_routed", press: "change", exact: ["where", "text"] },
  hours_trials: { leaves: "when_routed", press: "change", exact: ["where", "text"] },
  customer_emails: EMAIL,
  abandoned_carts: EMAIL,
  margin_review: inside(),
};

/**
 * The same question for a proposal by its kind, for a door that has a
 * proposal and no runner. A kind that covers both a plan and a write is
 * "when_routed": the due runner's own plan decides, never the kind's name.
 */
export const PROPOSAL_LEAVES: Record<ProposalKind, Leaves> = {
  price_increase: "when_routed",
  price_decrease: "when_routed",
  discount_or_promotion: "when_routed",
  paid_ads_start_or_increase: "always",
  paid_ads_decrease_or_pause: "always",
  // A post, but also a content plan, which only makes drafts.
  content_publishing: "when_routed",
  cold_outreach: "always",
  channel_expansion: "when_routed",
  offer_change: "when_routed",
  // A website change and Google's hours are filed under this one.
  operations_change: "when_routed",
  support_knowledge: "always",
  customer_email: "always",
  deal_followup: "always",
  stock_reorder_note: "never",
  prepared_payment: "always",
  purchase_order: "always",
  purchase_order_cancel: "always",
  review_reply: "always",
};

/**
 * Action map rows that never make anything to show: two are refused, two
 * only open a page (lib/assistant/actions.ts). Every other row has a runner.
 */
export const NOTHING_TO_SHOW: readonly string[] = [
  "money_move",
  "fake_activity",
  "content_plan",
  "find_pages",
];

/**
 * Pure: whether this leaves ScaleX. `routed` answers "when_routed": did the
 * due runner's resolver find a plan for this proposal. Anything but a plain
 * no counts as leaving, so a question nobody could answer waits.
 */
export function leavesScaleX(leaves: Leaves, routed: boolean | null): boolean {
  if (leaves === "when_routed") return routed !== false;
  return leaves === "always";
}

export interface WaitInput {
  /** null: a kind this build doesn't know. */
  subject: ShowSubject | null;
  /** Only read for "when_routed"; null when it couldn't be worked out. */
  routed: boolean | null;
  /** "Lex acts on my word", for this person (lib/assistant/on-word mayApproveOnWord). */
  acts_on_word: boolean;
  /** "Show me before anything is sent"; null when it couldn't be read. */
  show_first: boolean | null;
  /** The words plainly mean everything; only read by a rule that asks. */
  plain?: boolean;
}

/**
 * Pure: whether it must wait for the press, or the words were enough.
 * Waits when Lex doesn't act on the word at all, when there is nothing the
 * word may carry out, when it is unknown, and when it leaves ScaleX unless
 * the owner turned the showing off. The stop and starting again also go by
 * how plain the words are (ShowRule.plain).
 */
export function mustWaitForPress(input: WaitInput): boolean {
  if (input.subject === null) return true;
  const rule = SHOW_RULES[input.subject];
  if (rule.plain === "enough" && input.plain) return false;
  if (!input.acts_on_word || (rule.plain === "needed" && !input.plain)) return true;
  if (rule.press === null) return true;
  return leavesScaleX(rule.leaves, input.routed) && input.show_first !== false;
}

/* ── the row a waiting action is kept in ── */

/**
 * An action's row in assistant_changes: kind "do.<runner>" (the column is
 * text). A change keeps its own kind. One row per proposal.
 */
const ACTION_ROW = "do.";

export function isActionRunner(v: unknown): v is ActionRunner {
  return typeof v === "string" && (ACTION_RUNNERS as readonly string[]).includes(v);
}

export function actionRowKind(runner: ActionRunner): string {
  return `${ACTION_ROW}${runner}`;
}

/** Pure: what a row is about, or null for a kind this build doesn't know. */
export function subjectOfRow(kind: string): ShowSubject | null {
  if (isChangeKind(kind)) return kind;
  if (!kind.startsWith(ACTION_ROW)) return null;
  const runner = kind.slice(ACTION_ROW.length);
  return isActionRunner(runner) ? runner : null;
}

/* ── where it is shown ── */

/** A page and the element on it. "{slot}" is filled with the id the place names. */
export interface PlaceRule {
  route: string;
  /** An element's id, its data-focus, or its data-lex. */
  target: string;
  /** What the slot holds, for the reader of the table. */
  slot: "proposal" | "order_proposal" | "review" | "item" | "deal" | "capability" | "ticket";
}

/** Where each action is shown. The catalogue already says it for each change. */
export const ACTION_PLACES: Record<ActionRunner, PlaceRule> = {
  review_reply: { route: "/reviews", target: "review-{slot}", slot: "review" },
  social_reply: { route: "/support", target: "ticket-{slot}", slot: "ticket" },
  publish_post: { route: "/content", target: "item-{slot}", slot: "item" },
  site_change: { route: "/site", target: "proposal-{slot}", slot: "proposal" },
  purchase_order: { route: "/stock", target: "proposal-{slot}", slot: "proposal" },
  // The order's own row: the cancellation has none.
  cancel_order: { route: "/stock", target: "proposal-{slot}", slot: "order_proposal" },
  prepared_payment: { route: "/payments", target: "proposal-{slot}", slot: "proposal" },
  promote_station: { route: "/ladder", target: "ladder-{slot}", slot: "capability" },
  // The suggestion's own page: /studio, /stock and /benchmarks only link to these.
  ad_changes: { route: "/proposals/{slot}", target: "proposal-{slot}", slot: "proposal" },
  reorders: { route: "/proposals/{slot}", target: "proposal-{slot}", slot: "proposal" },
  clearance: { route: "/proposals/{slot}", target: "proposal-{slot}", slot: "proposal" },
  margin_review: { route: "/proposals/{slot}", target: "proposal-{slot}", slot: "proposal" },
  deal_followups: { route: "/pipeline", target: "deal-{slot}", slot: "deal" },
  hours_trials: { route: "/hours", target: "proposal-{slot}", slot: "proposal" },
  // The drafted email is on /customers for both; /carts only links to the proposal.
  customer_emails: { route: "/customers", target: "proposal-{slot}", slot: "proposal" },
  abandoned_carts: { route: "/customers", target: "proposal-{slot}", slot: "proposal" },
};

export interface ShowPlace {
  path: string;
  /** The element to mark; null when it isn't known: the page opens and the bar says it. */
  target: string | null;
}

/**
 * Pure: the page and the element. A slot nobody knows (a goal not made yet)
 * gives the page with no target. An action on a page of its own with no id
 * falls back to the queue. A content change goes to its post's own row.
 */
export function placeFor(subject: ShowSubject, slot: string | null): ShowPlace {
  if (isActionRunner(subject)) {
    const rule = ACTION_PLACES[subject];
    if (!slot) {
      return { path: rule.route.replace("/{slot}", ""), target: null };
    }
    return {
      path: rule.route.replace("{slot}", encodeURIComponent(slot)),
      target: rule.target.replace("{slot}", slot),
    };
  }
  const entry = entryFor(subject);
  if (subject === "content_item" && slot) return { path: entry.route, target: `item-${slot}` };
  const target = sectionId(entry, slot);
  return { path: entry.route, target: target === "" ? null : target };
}

/** The query that says which change is being shown; it survives a reload. */
export const SHOW_PARAM = "show";

/**
 * Pure: the address Lex goes to. ?focus= stays beside ?show=, because some
 * pages open the right tab from it (/support, /profile).
 */
export function showHref(place: ShowPlace, changeId: string): string {
  const q = new URLSearchParams();
  if (place.target !== null) q.set("focus", place.target);
  q.set(SHOW_PARAM, changeId);
  return `${place.path}?${q.toString()}`;
}

/* ── what is about to leave, exactly ── */

/** An order may have lines without a price: that is said, never shown as zero. */
export type ExactAmount =
  { kind: "stated"; totals: Money[]; unpriced: number } | { kind: "not_stated" };

/** Text exactly as it will leave. Never translated, never shortened by the server. */
export interface ShowExact {
  /** Who gets it: a name and address, or "38 people in Quiet customers". */
  to: string | null;
  /** The platform, page, account or shop. */
  where: string | null;
  when: string | null;
  subject: string | null;
  text: string | null;
  /** How a TikTok post goes out: who sees it, and what people may do with it. */
  settings?: string;
  /** TikTok's music terms, which posting agrees to; its words link to them. */
  terms?: string;
  amount: ExactAmount | null;
}

function amountKnown(a: ExactAmount | null): boolean {
  if (a === null) return false;
  if (a.kind === "not_stated") return true;
  return (
    a.totals.length > 0 &&
    a.totals.every((m) => Number.isSafeInteger(m.amount_minor) && /^[A-Z]{3}$/.test(m.currency))
  );
}

/** Pure: what is still missing before the press may be offered or taken. */
export function missingExact(subject: ShowSubject, exact: ShowExact | null): ExactPart[] {
  return SHOW_RULES[subject].exact.filter((part) => {
    if (exact === null) return true;
    if (part === "amount") return !amountKnown(exact.amount);
    return (exact[part] ?? "").trim() === "";
  });
}

/* ── the view the API returns ── */

/**
 * "waiting"  drafted, nothing done: the press or "Not now".
 * "done"     carried out, or approved and on its way; `said` says which.
 * "moved"    not done: what is set now has changed since. Ask again.
 * "refused"  not done, and `said` says why (the stop, the watch, a role).
 */
export type ShowState = "waiting" | "done" | "moved" | "refused";

export interface ShowingView {
  /** The assistant_changes row. The press sends this id and the stamp. */
  id: string;
  /** The reply it belongs under in the conversation; several can share one. */
  reply_id: string | null;
  /** null when this build doesn't know the row's kind: the bar says it, with no press. */
  subject: ShowSubject | null;
  state: ShowState;
  place: ShowPlace;
  /** What will change, in one line, in the reader's language. */
  line: string;
  /** What is set now and what it becomes, as the page writes them. */
  now: string | null;
  next: string | null;
  /** Set when it leaves ScaleX. */
  exact: ShowExact | null;
  leaves: boolean;
  press: PressVerb | null;
  /** This person's role and sign-in allow the press. Checked again on the press. */
  may_press: boolean;
  /** Hash of exactly what is on screen. The press sends it back. */
  stamp: string;
  /** What happened, in one line; null while it waits. */
  said: string | null;
  /** True only when its execution succeeded and kept what it needs to undo. */
  can_undo: boolean;
}

/** GET /api/chat adds every one in the thread, oldest first; POST adds what that message made. */
export interface ShowingReply {
  showing: ShowingView[];
}

/** POST /api/chat for the press and for Undo. "Not now" sends nothing. */
export type ShowPress =
  { action: "confirm"; change_id: string; seen: string } | { action: "undo"; change_id: string };

/** Pure: whether the bar may offer the press. */
export function pressable(view: ShowingView): boolean {
  if (view.state !== "waiting" || !view.may_press) return false;
  if (view.press === null || view.subject === null || view.stamp === "") return false;
  return !view.leaves || missingExact(view.subject, view.exact).length === 0;
}

/**
 * Pure: whether the press confirms what is drafted now. No stamp is never a
 * match, so an old page that sends none is shown the draft again.
 */
export function sameAsShown(seen: unknown, now: string): boolean {
  return typeof seen === "string" && seen !== "" && seen === now;
}

/** Pure: Undo is offered only for an execution the engine would undo. */
export function undoable(
  execution: { status: string; undo_payload: unknown } | null | undefined,
): boolean {
  return (
    execution?.status === "succeeded" &&
    execution.undo_payload !== null &&
    execution.undo_payload !== undefined
  );
}

/* ── finding the element ── */

/** On the element a change belongs to, where it has no id of its own. */
export const LEX_TARGET_ATTR = "data-lex";
/** On the element inside it that holds the value set now: empty, or the subject it is for. */
export const LEX_VALUE_ATTR = "data-lex-value";
/** On a tab, row or button that only reveals the target of the same name. */
export const LEX_OPENS_ATTR = "data-lex-opens";
/** How long the element may take to appear, as DeepLinkMark waits. */
export const SHOW_WAIT_MS = 8_000;
