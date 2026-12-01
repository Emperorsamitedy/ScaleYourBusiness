// The action map — TASKS-LEX.md LX-2 (the owner, 2026-11-28: Lex "should be
// able to run everyhting automatically when asked through prompts").
//
// Every action a prompt may START, as data, beside the change catalogue
// (lib/assistant/catalogue.ts, which holds what a prompt may CHANGE). A
// prompt starts an action in one of three ways:
//
//   "module"  Lex calls the module's own proposer, the one its screen's
//             button calls (lib/assistant/run-action.ts). The proposal is
//             the routable one, with its capability, its hard-limit check
//             and its arithmetic, so the engine can carry it out once it is
//             approved, and the Trust Ladder's station 4 applies to it
//             exactly as it applies to the screen's own (D21).
//   "screen"  the action needs a choice only its screen offers (which post,
//             which review and its words, which supplier). Lex names the
//             screen; nothing is queued from the sentence.
//   "never"   it can't be done yet, or a rule forbids it: moving money
//             (rules 18/26: the owner approved it on 2026-11-29, LX-O2, but
//             no payment connection exists yet) and changing a sent
//             supplier order (LX-O3, approved, not built yet). Lex says so
//             and names the nearest thing it may do. Nothing is made.
//             A verdict on a person was a never row until the owner lifted
//             it (LX-O4): Lex now answers it from the people's figures.
//
// Nothing here runs anything. Recognition is deterministic (cost
// discipline): the first row whose cue matches wins, and the "never" rows
// come first, so "pay my supplier" can't be read as a purchase order.

import type { RoleAction } from "../auth/roles";

export type ActionMode = "module" | "screen" | "never";

/** Which proposer a "module" row calls (lib/assistant/run-action.ts). */
export const ACTION_RUNNERS = [
  "review_reply",
  "publish_post",
  "site_change",
  "purchase_order",
  "prepared_payment",
  "promote_station",
  "cancel_order",
  "ad_changes",
  "deal_followups",
  "reorders",
  "clearance",
  "hours_trials",
  "customer_emails",
  "abandoned_carts",
  "margin_review",
] as const;
export type ActionRunner = (typeof ACTION_RUNNERS)[number];

/** Which rule a "never" row answers with (messages: chat.lex.never.<rule>). */
export const NEVER_RULES = ["money"] as const;
export type NeverRule = (typeof NEVER_RULES)[number];

export interface ActionEntry {
  id: string;
  mode: ActionMode;
  /** The owner screen's route: app<route>/page.tsx exists (tested). */
  route: string;
  /** The menu's message key for the screen's name (nav.item.<nav>). */
  nav: string;
  /** The role the screen's own button checks (lib/auth/roles). */
  role_action: RoleAction | null;
  runner?: ActionRunner;
  rule?: NeverRule;
  /**
   * Who carries an approved proposal out: "engine" when the due runner
   * routes it to a provider (still behind SESSION_D_REAL_WRITES for an
   * outside platform), "owner" for a kind that only records the decision.
   */
  carried_by?: "engine" | "owner" | "mixed";
  /** The exact email still waits for its own yes on the screen (campaigns, follow-ups). */
  email_step?: boolean;
  /** Matched even in a question ("which waiter is the worst?"). */
  answers_questions?: boolean;
  cues: readonly RegExp[];
}

/** Map order is recognition priority: the first entry whose cue matches wins. */
export const ACTION_MAP: readonly ActionEntry[] = [
  // ── never (rules 18/26, 27, 28) ──
  // Preparing a payment is the owner's own bank file (rule 26 amended), read
  // before the money rows so "prepare a bank transfer" isn't refused.
  {
    id: "prepared_payment",
    mode: "module",
    runner: "prepared_payment",
    carried_by: "owner",
    route: "/payments",
    nav: "payments",
    role_action: "payments.prepare",
    cues: [
      /\b(prepare|draft|set up|get ready)\b[^.?!]{0,20}\b(a |the )?(payment|bank transfer)s?\b/i,
    ],
  },
  {
    id: "money_move",
    mode: "never",
    route: "/payments",
    nav: "payments",
    role_action: null,
    rule: "money",
    cues: [
      // Paying a supplier or an order is money (LX-O2), not a change to the order.
      /\b(pay|pay for|settle)\b[^.?!]{0,30}\b(purchase orders?|supplier orders?|POs?|(the |my |our )?suppliers?)\b/i,
      /\b(transfer|wire|send|move|pay out|withdraw)\b[^.?!]{0,30}\b(money|funds|cash|payments?|€|\$|£|euros?|dollars?|pounds?|forints?|huf|eur|usd)\b/i,
      /\b(pay|settle)\b[^.?!]{0,20}\b(the |my |our |this |that )?(invoices?|bills?|rent|salar(y|ies)|wages|tax(es)?|vat)\b/i,
      /\b(refund|reimburse)\b/i,
      /\bmake (a |the )?payments?\b/i,
    ],
  },
  // LX-O3 (the owner, 2026-11-29; built 2026-12-01): a SENT order is
  // cancelled by email to the supplier, through the engine like the order.
  // "Change" is cancel-and-reorder: the email says a new order follows.
  {
    id: "supplier_order_change",
    mode: "module",
    runner: "cancel_order",
    carried_by: "engine",
    route: "/stock",
    nav: "stock",
    role_action: "proposals.generate",
    cues: [
      /\b(cancel|edit|change|amend|modify|withdraw|call off)\b[^.?!]{0,30}\b(purchase orders?|supplier orders?|orders? (to|with|from) (the |my |our )?suppliers?|POs?)\b/i,
    ],
  },
  // ── screen: a choice only the screen offers ──
  {
    id: "purchase_order",
    mode: "module",
    runner: "purchase_order",
    carried_by: "engine",
    route: "/stock",
    nav: "stock",
    role_action: "proposals.generate",
    cues: [
      /\b(purchase order|PO)\b/i,
      /\b(order|buy)\b[^.?!]{0,20}\bfrom\b[^.?!]{0,20}\bsuppliers?\b/i,
    ],
  },
  {
    id: "review_reply",
    mode: "module",
    runner: "review_reply",
    carried_by: "engine",
    route: "/reviews",
    nav: "reviews",
    role_action: "reviews.answer",
    cues: [
      /^\s*(please\s+)?((can|could|would|will) you\s+)?(reply|respond|answer)\b[^.?!]{0,30}\breviews?\b/i,
    ],
  },
  {
    id: "publish_post",
    mode: "module",
    runner: "publish_post",
    carried_by: "engine",
    route: "/content",
    nav: "content",
    role_action: "proposals.generate",
    cues: [
      /\b(publish|post|put up|share)\b[^.?!]{0,30}\b(posts?|reels?|videos?|drafts?|photos?)\b/i,
    ],
  },
  {
    id: "content_plan",
    mode: "screen",
    route: "/content",
    nav: "content",
    role_action: "proposals.generate",
    cues: [/\b(plan|make|write|draft|create)\b[^.?!]{0,20}\b(posts?|content|reels?|captions?)\b/i],
  },
  {
    id: "site_change",
    mode: "module",
    runner: "site_change",
    carried_by: "engine",
    route: "/site",
    nav: "site",
    role_action: "proposals.generate",
    cues: [
      // Room for two quoted phrases: change "Open daily" to "Open Tue–Sun" on my website.
      /\b(change|edit|update|fix|rewrite|correct|replace)\b[^?!]{0,160}\b(on|in) (my |our |the )?(website|site|web page|home ?page)\b/i,
      /\b(my |our |the )(website|site)('s)? (text|wording|copy|page)\b/i,
    ],
  },
  // ── module: the module's own proposer ──
  {
    id: "abandoned_carts",
    mode: "module",
    route: "/carts",
    nav: "carts",
    role_action: "proposals.generate",
    runner: "abandoned_carts",
    carried_by: "engine",
    email_step: true,
    cues: [/\babandoned (carts?|baskets?|checkouts?)\b/i],
  },
  {
    id: "customer_emails",
    mode: "module",
    route: "/customers",
    nav: "customers",
    role_action: "proposals.generate",
    runner: "customer_emails",
    carried_by: "engine",
    email_step: true,
    cues: [
      /\b(email|e-mail|write to|reach out to|win back|bring back|re-?engage)\b[^.?!]{0,30}\b(lapsed |lost |vip |best |regular |loyal |old |past |former )?customers?\b/i,
    ],
  },
  {
    id: "deal_followups",
    mode: "module",
    route: "/pipeline",
    nav: "pipeline",
    role_action: "proposals.generate",
    runner: "deal_followups",
    carried_by: "engine",
    email_step: true,
    cues: [
      /\b(follow[- ]?ups?|follow up|chase|nudge)\b[^.?!]{0,40}\b(deals?|leads?|pipeline|prospects?|quotes?)\b/i,
      /\b(deals?|leads?|prospects?)\b[^.?!]{0,30}\b(follow[- ]?ups?|follow up|chase|nudge)\b/i,
    ],
  },
  {
    id: "reorders",
    mode: "module",
    route: "/stock",
    nav: "stock",
    role_action: "proposals.generate",
    runner: "reorders",
    carried_by: "owner",
    cues: [
      /\b(reorder|re-order|restock|re-stock|top up)\b/i,
      /\b(what|which)\b[^.?!]{0,20}\b(should|do) (i|we) (order|buy)\b/i,
      /\border more\b/i,
    ],
  },
  {
    id: "clearance",
    mode: "module",
    route: "/stock",
    nav: "stock",
    role_action: "proposals.generate",
    runner: "clearance",
    carried_by: "mixed",
    cues: [
      /\b(clear|shift|move|sell off|get rid of|mark ?down)\b[^.?!]{0,30}\b(slow|old|dead|excess|surplus|aged|slow-moving)\b[^.?!]{0,20}\b(stock|items?|products?|inventory|lines?)\b/i,
      /\bslow[- ]moving (stock|items?|products?)\b/i,
    ],
  },
  {
    id: "hours_trials",
    mode: "module",
    route: "/hours",
    nav: "hours",
    role_action: "proposals.generate",
    runner: "hours_trials",
    carried_by: "mixed",
    cues: [
      /\b(try|trial|test)\b[^.?!]{0,30}\b(hours|opening later|opening earlier|closing later|closing earlier|open later|open earlier|close later|close earlier)\b/i,
    ],
  },
  {
    id: "ad_changes",
    mode: "module",
    route: "/studio",
    nav: "studio",
    role_action: "proposals.generate",
    runner: "ad_changes",
    carried_by: "engine",
    cues: [
      /\b(propose|suggest|recommend|review|check|optimi[sz]e|look at|go through|fix|tune|improve|adjust)\b[^.?!]{0,30}\b(ads|adverts?|ad campaigns?|ad spend|ad budgets?|advertising)\b/i,
    ],
  },
  {
    id: "margin_review",
    mode: "module",
    route: "/benchmarks",
    nav: "benchmarks",
    role_action: "proposals.generate",
    runner: "margin_review",
    carried_by: "owner",
    cues: [/\b(review|check|look at|improve|raise|fix)\b[^.?!]{0,20}\b(my |our |the )?margins?\b/i],
  },
  // ── last: a wish for Lex to act alone is the ladder's (D21) ──
  {
    id: "promote_station",
    mode: "module",
    runner: "promote_station",
    carried_by: "owner",
    route: "/ladder",
    nav: "ladder",
    role_action: "ladder.manage",
    cues: [
      /\b(on (its|your) own|automatically|without (asking|my (ok|approval|yes)))\b/i,
      /\b(promote|station ?4|autopilot|autonomous)\b/i,
    ],
  },
];

/** A question for information ("what are my ads doing?") starts nothing. */
const INFO_QUESTION =
  /^\s*(what|why|how|when|where|which|who|is|are|was|were|(do|does|did|has|have)\s+(i|we|you|my|our|the|they|it|any)\b)/i;

/**
 * Pure: the action a prompt starts, or null. It needs a request, which
 * "can you…", "please…", "should I…" and the imperative all are; a question
 * for information ("how do refunds work?") starts nothing, except where a
 * row answers questions too ("which waiter is the worst?").
 */
export function recogniseAction(text: string): ActionEntry | null {
  const t = text.trim();
  if (t === "") return null;
  const asks = INFO_QUESTION.test(t);
  for (const entry of ACTION_MAP) {
    if (asks && entry.answers_questions !== true) continue;
    if (entry.cues.some((re) => re.test(t))) return entry;
  }
  return null;
}

export function actionById(id: string): ActionEntry {
  const entry = ACTION_MAP.find((e) => e.id === id);
  if (!entry) throw new Error(`no action map entry for ${id}`);
  return entry;
}
