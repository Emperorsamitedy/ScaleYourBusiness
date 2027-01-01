// Approval on the owner's word — TASKS-LEX LX-O1 (the owner, 2026-11-29:
// "no approve all of those Lex should be really powerful mate").
//
// Rule 12 as amended here: a signed-in person who may decide proposals
// (proposals.decide) can approve one by asking Lex for it in their own
// words. Lex makes the module's own proposal, approves it through the SAME
// approveProposal the queue's Approve button calls (so each module's
// approval side effects run exactly as on a click), records the approval
// with the person and the message that carried it (prompt_approvals,
// append-only), and shows back exactly what it approved. Everything after
// the approval is unchanged: the emergency stop, the real-write gate
// (SESSION_D_REAL_WRITES), the Trust Ladder, ComplianceGate and the Proof
// Ledger, in the engine.
//
// What it is NOT: a customer's words never approve anything (rule 24 kept;
// LX-O7 lets Lex read and propose from them, and the yes stays the owner's),
// and the switch is the owner's: "Lex acts on my word", on by default by the
// owner's words, off on /watch's Modules card.
//
// Amended by the owner on 2026-12-28 ("Start 126-130", TASKS-TEDI 126): what
// leaves ScaleX is shown first and waits for the press, whatever this switch
// says, while "Show me before anything is sent" (`lex_shows`) is on.

import type { Role } from "../auth/role-actions";
import { roleAllows } from "../auth/role-actions";
import type { Tr } from "../i18n/tr";
import { LEX_SHOWS_MODULE, lexShowsOnFrom } from "./show";

/** The account_modules row that switches it (missing row = the default). */
export const LEX_ACTS_MODULE = "lex_acts";
/** On unless the owner switches it off: the owner's own words, 2026-11-29. */
export const LEX_ACTS_DEFAULT_ON = true;

/** Pure: whether the switch is on, from the account's module rows. */
export function lexActsOnFrom(rows: readonly { module: string; enabled: boolean }[]): boolean {
  const row = rows.find((r) => r.module === LEX_ACTS_MODULE);
  return row ? row.enabled : LEX_ACTS_DEFAULT_ON;
}

export async function lexActsOn(accountId: string): Promise<boolean> {
  const { and, eq } = await import("drizzle-orm");
  const { db } = await import("../../db");
  const { accountModules } = await import("../../db/schema");
  const rows = await db
    .select({ module: accountModules.module, enabled: accountModules.enabled })
    .from(accountModules)
    .where(
      and(eq(accountModules.account_id, accountId), eq(accountModules.module, LEX_ACTS_MODULE)),
    );
  return lexActsOnFrom(rows);
}

/** "Show me before anything is sent" for this account. A caller that can't read it waits. */
export async function lexShowsOn(accountId: string): Promise<boolean> {
  const { and, eq } = await import("drizzle-orm");
  const { db } = await import("../../db");
  const { accountModules } = await import("../../db/schema");
  const rows = await db
    .select({ module: accountModules.module, enabled: accountModules.enabled })
    .from(accountModules)
    .where(
      and(eq(accountModules.account_id, accountId), eq(accountModules.module, LEX_SHOWS_MODULE)),
    );
  return lexShowsOnFrom(rows);
}

/**
 * Pure: may this message's words count as the approval? Only with the
 * switch on, a signed-in person (an approval carries a name, rule 12), and
 * a role that may decide proposals at all.
 */
export function mayApproveOnWord(args: {
  on: boolean;
  userId: string | null;
  role: Role;
}): boolean {
  return args.on && args.userId !== null && roleAllows(args.role, "proposals.decide");
}

/** Pure: which proposals this person's word may approve. A payment is the owner's alone (rule 26 amended). */
export function approvableOnWord<T extends { module: string }>(
  rows: readonly T[],
  role: Role,
): T[] {
  return rows.filter((r) => r.module !== "payments" || roleAllows(role, "payments.prepare"));
}

export interface ApprovedOnWord {
  id: string;
  summary: string;
}

/**
 * Pure: the owner's own rules this proposal carries that code can't check
 * (13.5, lib/proposals/hard-limits), in their words. They have to be read
 * before the yes.
 */
export function rulesToWeigh(action: unknown): string[] {
  const rules = (action as { detail?: { manual_limits?: unknown } } | null)?.detail?.manual_limits;
  return Array.isArray(rules)
    ? rules.filter((r): r is string => typeof r === "string" && r.trim() !== "")
    : [];
}

/** Pure: those rules of all these actions, quoted once each; null when there are none. */
export function rulesLine(actions: readonly unknown[], tr: Tr): string | null {
  const rules = [...new Set(actions.flatMap(rulesToWeigh))];
  return rules.length === 0
    ? null
    : tr("lex.yourRules", {
        count: rules.length,
        rules: rules.map((r) => `“${r.replace(/[“”]/g, "")}”`).join(", "),
      });
}

/**
 * Approve each proposal on the owner's word, then record that it was. A
 * proposal that can't be approved (already decided, expired, blocked by a
 * standing rule) is left as it is and not listed; so is one with a rule of
 * theirs that only they can weigh, unless they have been shown it.
 */
export async function approveOnWord(args: {
  profileId: string;
  userId: string;
  utteranceId: string;
  role: Role;
  proposals: readonly { id: string; module: string; action: unknown }[];
  /** They pressed the button under it, or what they approve here still waits for that press. */
  shown?: boolean;
  /** Told why one couldn't be approved, for a press that has to say so. */
  onRefused?: (proposalId: string, error: unknown) => void;
}): Promise<ApprovedOnWord[]> {
  const { approveProposal } = await import("../proposals/service");
  const { db } = await import("../../db");
  const { promptApprovals } = await import("../../db/schema");
  const out: ApprovedOnWord[] = [];
  for (const p of approvableOnWord(args.proposals, args.role)) {
    if (!args.shown && rulesToWeigh(p.action).length > 0) continue;
    try {
      await approveProposal({ proposalId: p.id, userId: args.userId, profileId: args.profileId });
    } catch (error) {
      args.onRefused?.(p.id, error);
      continue;
    }
    await db
      .insert(promptApprovals)
      .values({
        proposal_id: p.id,
        profile_id: args.profileId,
        user_id: args.userId,
        utterance_id: args.utteranceId,
      })
      .onConflictDoNothing();
    const summary = (p.action as { summary?: unknown } | null)?.summary;
    out.push({ id: p.id, summary: typeof summary === "string" ? summary : "" });
  }
  return out;
}

/**
 * Whether this proposal was approved on the owner's word (the engine's watch
 * exemption, LX-O6). It fails closed: if the record can't be read, the
 * answer is no, and the watch holds.
 */
export async function approvedOnWord(proposalId: string): Promise<boolean> {
  try {
    const { eq } = await import("drizzle-orm");
    const { db } = await import("../../db");
    const { promptApprovals } = await import("../../db/schema");
    const [row] = await db
      .select({ id: promptApprovals.proposal_id })
      .from(promptApprovals)
      .where(eq(promptApprovals.proposal_id, proposalId));
    return row !== undefined;
  } catch {
    return false;
  }
}

/**
 * Whether Lex drafted this proposal and it still waits for the owner's press
 * (specs/lex-shows-v1.md section 7). The engine asks before the Trust Ladder
 * approves a pending one by itself. It fails closed: a row that can't be read
 * counts as waiting.
 */
export async function waitsForPress(proposalId: string): Promise<boolean> {
  try {
    const { and, eq, like, sql } = await import("drizzle-orm");
    const { db } = await import("../../db");
    const { assistantChanges } = await import("../../db/schema");
    const [row] = await db
      .select({ id: assistantChanges.id })
      .from(assistantChanges)
      .where(
        and(
          eq(assistantChanges.status, "prepared"),
          like(assistantChanges.kind, "do.%"),
          sql`${assistantChanges.payload}->>'proposal_id' = ${proposalId}`,
        ),
      )
      .limit(1);
    return row !== undefined;
  } catch {
    return true;
  }
}
