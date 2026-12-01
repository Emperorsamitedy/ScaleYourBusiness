// Cancelling a sent purchase order — LX-O3 (TASKS-LEX.md), rule 27 lifted for it.
//
// The owner's override of 2026-11-29 ("no approve all of those Lex should be
// really powerful mate", then on 2026-12-01 "make it do all those"): an order
// ScaleX already emailed to a supplier may be called off by a second email to
// the same supplier, at the same address, asking them to cancel it. A change
// to an order is a cancellation and a new order (proposePurchaseOrder again,
// with `replaced` saying so in the cancellation): never an edit in place.
// Paying an order stays out (money, LX-O2), and nothing here signs in to a
// supplier's system.
//
//   the proposal   proposePoCancellation: its own kind (purchase_order_cancel,
//                  module "stock"), through the same path as every proposal —
//                  the owner's standing rules first (rule 14), then
//                  createProposal with its decision-log entry. Refused, with
//                  the owner's sentence, when the order isn't this business's,
//                  wasn't emailed by ScaleX, or already has a cancellation
//                  waiting, approved or sent. Irreversible, labelled "hard"
//                  before approval (an email can't be recalled).
//   the route      poCancellationPlanFor: the due runner's plan for an
//                  approved cancellation — { purchase_order,
//                  send_purchase_order_cancellation, {proposal_id} }, built
//                  from the approved row. Approving schedules it for now.
//   the send       sendPoCancellationNow: the owner's "Send now", THROUGH
//                  executeProposal, so the stop, the approval, the watch, the
//                  registry, the real-write gate, the ladder (capped at
//                  station 3 for purchase orders, D21), the gate, the ledger,
//                  the claim and the journal all run.
//   the backend    dbPoCancellationBackend: what the provider reads (reads
//                  only) — the approval on the decision log, the cancellation
//                  as approved (its fingerprint), the order it cancels still
//                  sent and unchanged, no other cancellation of it already
//                  sent, and the approver's address for replies.

import { and, eq, inArray, like, sql } from "drizzle-orm";
import { db } from "../../db";
import { businessProfiles, decisionLog, executions, proposals, users } from "../../db/schema";
import type { ScenarioBlock } from "../diagnosis/recommendations";
import type { DispatchPlan } from "../execution/due";
import { ExecutionRefused, executeProposal } from "../execution/engine";
import type { ExecutionContext, ExecutionProvider } from "../execution/providers/fixture";
import { executionProvider } from "../execution/providers/index";
import type {
  PoCancellationBackend,
  PoCancellationPlan,
  PurchaseOrderResult,
} from "../execution/providers/purchase-order";
import { PO_HELD, PO_UNCONFIRMED } from "../execution/providers/purchase-order";
import { PO_APPROVAL_MAX_AGE_DAYS, dayWord } from "../execution/stale";
import { businessCustomerLocale } from "../i18n/people";
import { wordsFor } from "../i18n/recipient";
import type { LimitLlm } from "../proposals/hard-limits";
import {
  checkHardLimits,
  ensureHardLimits,
  limitCaption,
  liveLimitLlm,
} from "../proposals/hard-limits";
import type { NewProposal, ProposalRow } from "../proposals/service";
import { STOCK_MODULE, createOnce } from "../stock/propose";
import type { NotSentReason, PoCancellation, PurchaseOrder } from "./po";
import {
  PO_CANCEL_KIND,
  PO_CANCEL_MAX_REASON,
  PO_CANCEL_OP,
  PO_OP,
  PO_PROVIDER,
  cleanText,
  normaliseEmail,
  poCancelEmail,
  poCancelSha256,
  poSha256,
} from "./po";
import {
  PO_WORDS,
  currentSending,
  isPurchaseOrderProposal,
  reconfirmHash,
  storedOrder,
  yesEntries,
  yesOf,
} from "./send";

/**
 * The ref a cancellation is deduped by, under the stock index (0055):
 * stock:po-cancel:<order's proposal id>:<n>. Never "stock:po:", so it is
 * neither counted in the order numbers nor listed as an order.
 */
export const PO_CANCEL_REF_PREFIX = "stock:po-cancel:";

/** A cancellation is about an order on its way: it lapses, undecided, after this many days. */
export const PO_CANCEL_EXPIRY_DAYS = 7;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Why a cancellation can't be proposed or sent now, in the owner's words. */
export class PoCancellationError extends Error {
  readonly status: number;
  /** What held it: the order, its state, or a cancellation already under way. */
  readonly code: "no_such_order" | "not_sent" | "already_cancelling" | "changed" | "busy";
  constructor(message: string, code: PoCancellationError["code"], status = 409) {
    super(message);
    this.name = "PoCancellationError";
    this.code = code;
    this.status = status;
  }
}

export function isPoCancellationProposal(p: Pick<ProposalRow, "module" | "action">): boolean {
  return (
    p.module === STOCK_MODULE && (p.action as { kind?: unknown } | null)?.kind === PO_CANCEL_KIND
  );
}

/** The due runner's route for an approved cancellation: one op, the proposal's own id. */
export function poCancellationPlanFor(
  proposal: Pick<ProposalRow, "id" | "module" | "action">,
): DispatchPlan | null {
  if (!isPoCancellationProposal(proposal)) return null;
  return { provider: PO_PROVIDER, op: PO_CANCEL_OP, params: { proposal_id: proposal.id } };
}

/** Pure: the cancellation and its fingerprint as the proposal stores them, or null. */
export function storedCancellation(
  action: unknown,
): { cancellation: PoCancellation; sha: string } | null {
  const detail = (
    action as { detail?: { cancellation?: unknown; cancellation_sha256?: unknown } } | null
  )?.detail;
  const c = detail?.cancellation as PoCancellation | undefined;
  if (!c || typeof c !== "object" || typeof detail?.cancellation_sha256 !== "string") return null;
  if (typeof c.po_proposal_id !== "string" || typeof c.supplier?.email !== "string") return null;
  return { cancellation: c, sha: detail.cancellation_sha256 };
}

/* ── the order it cancels ── */

interface SentOrder {
  proposal: ProposalRow;
  po: PurchaseOrder;
  /** YYYY-MM-DD: the day ScaleX emailed it. */
  sent_on: string;
}

/**
 * The order behind a proposal id, if ScaleX emailed it: executed, with a
 * succeeded send whose result says it really went, and unchanged since (its
 * fingerprint). Otherwise the owner's sentence and why.
 */
async function sentOrder(
  profileId: string,
  poProposalId: string,
): Promise<SentOrder | PoCancellationError> {
  const none = new PoCancellationError("There is no such purchase order.", "no_such_order", 404);
  if (!UUID_RE.test(poProposalId)) return none;
  const [proposal] = await db.select().from(proposals).where(eq(proposals.id, poProposalId));
  if (!proposal || proposal.profile_id !== profileId || !isPurchaseOrderProposal(proposal)) {
    return none;
  }
  const stored = storedOrder(proposal.action);
  if (!stored) return none;
  const { po } = stored;
  if (poSha256(po) !== stored.sha) {
    return new PoCancellationError(
      `${po.number}'s record has changed since it was made, so I won't write to ${po.supplier.name} about it. Tell them yourself.`,
      "changed",
    );
  }
  const [run] = await db.select().from(executions).where(eq(executions.proposal_id, proposal.id));
  const result = run?.status === "succeeded" ? (run.result as PurchaseOrderResult | null) : null;
  const sent =
    proposal.status === "executed" &&
    run?.op === PO_OP &&
    result?.sent === true &&
    !("cancellation" in result);
  if (!sent) {
    const byHand =
      proposal.status === "executed" &&
      (proposal.execution_result as { kind?: unknown } | null)?.kind === "sent_by_hand";
    return new PoCancellationError(
      byHand
        ? `You sent ${po.number} to ${po.supplier.name} yourself, so I can't cancel it by email: tell them yourself.`
        : proposal.status === "pending" || proposal.status === "approved"
          ? `${po.number} hasn't been emailed to ${po.supplier.name}, so there is nothing to cancel. Decline it instead, and it never goes out.`
          : `${po.number} wasn't emailed to ${po.supplier.name}, so there is nothing to cancel by email.`,
      "not_sent",
    );
  }
  return {
    proposal,
    po,
    sent_on: (run!.finished_at ?? run!.started_at ?? proposal.created_at).slice(0, 10),
  };
}

interface CancellationRow {
  id: string;
  status: string;
  run_status: string | null;
}

/** Every cancellation proposed for one order, with its run's status. */
async function cancellationsOf(
  profileId: string,
  poProposalId: string,
): Promise<CancellationRow[]> {
  const rows = await db
    .select({ id: proposals.id, status: proposals.status })
    .from(proposals)
    .where(
      and(
        eq(proposals.profile_id, profileId),
        like(proposals.originating_finding, `${PO_CANCEL_REF_PREFIX}${poProposalId}:%`),
      ),
    );
  if (rows.length === 0) return [];
  const runs = await db
    .select({ proposal_id: executions.proposal_id, status: executions.status })
    .from(executions)
    .where(
      inArray(
        executions.proposal_id,
        rows.map((r) => r.id),
      ),
    );
  const runOf = new Map(runs.map((r) => [r.proposal_id, r.status]));
  return rows.map((r) => ({ ...r, run_status: runOf.get(r.id) ?? null }));
}

/** Pure: the cancellation already under way for an order, if there is one. */
export function openCancellation<T extends { status: string }>(rows: readonly T[]): T | null {
  return rows.find((r) => ["pending", "approved", "executed"].includes(r.status)) ?? null;
}

/* ── making the proposal ── */

export interface ProposePoCancellationInput {
  profileId: string;
  /** The proposal the order was sent from. */
  poProposalId: string;
  /** The owner's reason, told to the supplier. */
  reason?: string | null;
  /** True when a new order replaces it: the email says one follows. */
  replaced?: boolean;
  now?: Date;
  limitLlm?: LimitLlm;
}

/**
 * Put a sent order's cancellation in the queue. Throws PoCancellationError
 * with the owner's sentence when it can't: no such order (or another
 * business's), an order ScaleX didn't email, or a cancellation of it already
 * waiting, approved or sent.
 */
export async function proposePoCancellation(
  input: ProposePoCancellationInput,
): Promise<ProposalRow> {
  const now = input.now ?? new Date();
  const [profile] = await db
    .select({ account_id: businessProfiles.account_id })
    .from(businessProfiles)
    .where(eq(businessProfiles.id, input.profileId));
  if (!profile) throw new PoCancellationError("no such business", "no_such_order", 404);
  const order = await sentOrder(input.profileId, input.poProposalId);
  if (order instanceof PoCancellationError) throw order;
  const { po } = order;
  const existing = await cancellationsOf(input.profileId, order.proposal.id);
  const open = openCancellation(existing);
  if (open) {
    throw new PoCancellationError(
      open.status === "pending"
        ? `A cancellation of ${po.number} is already waiting for your approval. Decide that one.`
        : open.status === "approved"
          ? `A cancellation of ${po.number} is already approved and on its way to ${po.supplier.name}.`
          : `A cancellation of ${po.number} was already sent to ${po.supplier.name}.`,
      "already_cancelling",
    );
  }
  const cancellation: PoCancellation = {
    po_proposal_id: order.proposal.id,
    number: po.number,
    business: po.business,
    supplier: {
      id: po.supplier.id,
      name: po.supplier.name,
      email: normaliseEmail(po.supplier.email) ?? po.supplier.email,
    },
    sent_on: order.sent_on,
    reason: cleanText(input.reason, PO_CANCEL_MAX_REASON),
    replaced: input.replaced === true,
    prepared_on: now.toISOString().slice(0, 10),
  };
  const { limits } = await ensureHardLimits(input.profileId, input.limitLlm ?? liveLimitLlm);
  const verdict = checkHardLimits(limits, PO_CANCEL_KIND);

  // One ref per attempt, raced safely by the stock index: a loser takes the next one.
  const [{ count } = { count: 0 }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(proposals)
    .where(
      and(
        eq(proposals.profile_id, input.profileId),
        like(proposals.originating_finding, `${PO_CANCEL_REF_PREFIX}${order.proposal.id}:%`),
      ),
    );
  for (let n = count + 1; n <= count + 3; n++) {
    const row = await createOnce(
      poCancellationProposal(
        input.profileId,
        `${PO_CANCEL_REF_PREFIX}${order.proposal.id}:${n}`,
        cancellation,
        po,
        now,
        verdict,
      ),
    );
    if (row) {
      console.log(
        JSON.stringify({
          event: "purchase_order_cancellation_proposed",
          account_id: profile.account_id,
          profile_id: input.profileId,
          proposal_id: row.id,
          po_proposal_id: order.proposal.id,
          blocked: row.status === "blocked",
        }),
      );
      return row;
    }
  }
  throw new PoCancellationError(
    "Another cancellation was being made at the same moment. Try again.",
    "busy",
  );
}

/** Pure: the cancellation proposal, in English as stored (rules 4 and 7). */
export function poCancellationProposal(
  profileId: string,
  ref: string,
  c: PoCancellation,
  po: Pick<PurchaseOrder, "supplier">,
  now: Date,
  verdict: ReturnType<typeof checkHardLimits>,
): NewProposal {
  const who = c.supplier.name;
  const assumptions: ScenarioBlock["assumptions"] = [
    {
      statement: `${c.number} was emailed to ${who} at ${c.supplier.email} on ${c.sent_on}`,
      value: null,
      source_field: null,
      sensitivity: "high",
    },
    {
      statement: `${who}'s email address: ${c.supplier.email}, the one the order went to`,
      value: null,
      source_field: po.supplier.email_field,
      sensitivity: "high",
    },
  ];
  if (c.reason) {
    assumptions.push({
      statement: `Your reason, told to ${who}: ${c.reason}`,
      value: null,
      source_field: null,
      sensitivity: "low",
    });
  }
  return {
    profile_id: profileId,
    module: STOCK_MODULE,
    originating_finding: ref,
    action: {
      kind: PO_CANCEL_KIND,
      summary: `Email ${who} to cancel purchase order ${c.number}, sent on ${c.sent_on}${c.replaced ? ", to be replaced by a new order" : ""}`,
      detail: {
        cancellation: c,
        cancellation_sha256: poCancelSha256(c),
        // Who and what it names, as the queue shows them.
        po_proposal_id: c.po_proposal_id,
        number: c.number,
        supplier_name: who,
        supplier_email: c.supplier.email,
        // Approving schedules it for now: the next due run sends it, or the
        // owner's "Send now" does, through the engine either way.
        execute_on_approval: true,
        sending: `Approving emails ${who} at ${c.supplier.email} asking them to cancel ${c.number}, from ScaleX's address with replies going to you. A sent email can't be recalled. Whether it can still be cancelled is ${who}'s to say: if any of it has shipped or been invoiced, that stays between you and them, and paying stays with you.`,
        manual_limits: verdict.manual.map((l) => l.quote),
      },
    },
    scenario: {
      assumptions,
      base_case: {
        case: "base",
        statement: `${who} cancels ${c.number} before it ships, and nothing from it arrives or is owed.`,
        profit_delta_monthly: null,
        formula: null,
      },
      downside_case: {
        case: "downside",
        statement: `If ${who} has already shipped or invoiced it, they may refuse or charge for it; their reply comes to you.`,
        profit_delta_monthly: null,
        formula: null,
      },
      upside_case: {
        case: "upside",
        statement: c.replaced
          ? "The new order that replaces it goes out on its own approval, with the right lines."
          : "The cash that order would have tied up stays free.",
        profit_delta_monthly: null,
        formula: null,
      },
      breakeven_condition:
        "Nothing to break even on: the email costs nothing to send, and what the supplier agrees to is between you and them.",
    },
    reversibility: {
      level: "hard",
      if_you_change_your_mind: `A sent email can't be recalled. If you change your mind after it goes, tell ${who} yourself, or make a new order.`,
    },
    expires_at: new Date(now.getTime() + PO_CANCEL_EXPIRY_DAYS * 86_400_000).toISOString(),
    blocked_by_limit: verdict.verdict === "blocked" ? limitCaption(verdict.limit) : null,
  };
}

/* ── the backend the provider reads ── */

/** The start of the sentence for a cancellation that needs confirming again. */
export const CANCEL_NEEDS_CONFIRMING =
  "This cancellation needs your yes again before it is emailed.";

/** Pure: the owner's sentence for a cancellation whose last yes is too old to send on its own, or null. */
export function staleCancellation(lastYes: string | null, now: Date): string | null {
  const at = lastYes === null ? NaN : Date.parse(lastYes);
  if (!Number.isFinite(at)) return null;
  if (now.getTime() - at <= PO_APPROVAL_MAX_AGE_DAYS * 86_400_000) return null;
  return `${CANCEL_NEEDS_CONFIRMING} You approved it on ${dayWord(at)}, more than ${PO_APPROVAL_MAX_AGE_DAYS} days ago, and the order may have shipped since. Nothing was sent; it stays approved. Press Send now to send it as it is.`;
}

async function readiness(
  proposalId: string,
  ctx: ExecutionContext,
): Promise<
  { refused: string } | { proposal: ProposalRow; cancellation: PoCancellation; sha: string }
> {
  if (!UUID_RE.test(proposalId)) return { refused: "There is no such cancellation." };
  const [proposal] = await db.select().from(proposals).where(eq(proposals.id, proposalId));
  if (!proposal || proposal.profile_id !== ctx.profile_id || !isPoCancellationProposal(proposal)) {
    return { refused: "There is no such cancellation." };
  }
  if (proposal.status !== "approved" || !proposal.decided_by) {
    return { refused: "This cancellation isn't approved, so it doesn't go out." };
  }
  // Rule 12: the approval the queue recorded, by the person the row names.
  const yes = yesOf(proposal, await yesEntries(proposal.profile_id, [proposal.id]));
  if (!yes.approved) {
    return {
      refused:
        "There is no recorded approval for this cancellation on the decision log, so it doesn't go out. Nothing was sent.",
    };
  }
  const stale = staleCancellation(yes.last_yes, new Date());
  if (stale !== null) return { refused: stale };
  const stored = storedCancellation(proposal.action);
  if (!stored || poCancelSha256(stored.cancellation) !== stored.sha) {
    return {
      refused:
        "This cancellation has changed since it was approved, so it doesn't go out. Nothing was sent; ask for it again.",
    };
  }
  const c = stored.cancellation;
  // The order it names: still this business's, still sent, unchanged, to the same address.
  const order = await sentOrder(proposal.profile_id, c.po_proposal_id);
  if (order instanceof PoCancellationError)
    return { refused: `${order.message} Nothing was sent.` };
  if (
    order.po.number !== c.number ||
    normaliseEmail(order.po.supplier.email) !== normaliseEmail(c.supplier.email)
  ) {
    return {
      refused:
        "This cancellation no longer matches the order it names, so it doesn't go out. Nothing was sent.",
    };
  }
  if (normaliseEmail(c.supplier.email) === null) {
    return { refused: "The supplier's email address on this order isn't one. Nothing was sent." };
  }
  // One cancellation per order goes out: another one already sent ends it.
  const others = (await cancellationsOf(proposal.profile_id, c.po_proposal_id)).filter(
    (r) => r.id !== proposal.id && (r.status === "executed" || r.run_status === "succeeded"),
  );
  if (others.length > 0) {
    return {
      refused: `A cancellation of ${c.number} was already sent to ${c.supplier.name}, so this one doesn't go out. Nothing was sent.`,
    };
  }
  // An earlier send nobody could confirm is never repeated.
  const [prior] = await db
    .select({ status: executions.status, error: executions.error })
    .from(executions)
    .where(eq(executions.proposal_id, proposal.id));
  if (prior?.status === "failed" && prior.error?.startsWith(PO_UNCONFIRMED)) {
    return { refused: prior.error };
  }
  return { proposal, cancellation: c, sha: stored.sha };
}

/** The provider's reads for a cancellation (lib/execution/providers/purchase-order.ts). */
export function dbPoCancellationBackend(): PoCancellationBackend {
  return {
    async readiness(proposalId, ctx) {
      const r = await readiness(proposalId, ctx);
      return "refused" in r ? r.refused : null;
    },
    async plan(proposalId, ctx): Promise<PoCancellationPlan | { refused: string }> {
      const r = await readiness(proposalId, ctx);
      if ("refused" in r) return r;
      const [approver] = await db
        .select({ email: users.email })
        .from(users)
        .where(eq(users.id, r.proposal.decided_by!));
      const words = await wordsFor(await businessCustomerLocale(r.proposal.profile_id), PO_WORDS);
      return {
        proposal_id: r.proposal.id,
        cancellation: r.cancellation,
        cancellation_sha256: r.sha,
        to: normaliseEmail(r.cancellation.supplier.email)!,
        reply_to: normaliseEmail(approver?.email) ?? null,
        email: poCancelEmail(r.cancellation, words),
      };
    },
  };
}

/* ── the owner's "Send now" ── */

export interface PoCancellationSendOutcome {
  /**
   * "sent": it went; "held": sending is off, so it stays approved and goes
   * out once sending is on; "refused": a gate held it; "failed": it didn't finish.
   */
  result: "sent" | "held" | "refused" | "failed";
  /** Why it is held, when it is. */
  reasons?: NotSentReason[];
  /** The engine's or the provider's own sentence, when there is one. */
  message?: string;
}

/**
 * Through executeProposal, so every guard runs. Pressed on a cancellation
 * whose last yes is more than 14 days old, while sending is on, it first
 * records the presser's yes again (rule 12, on the decision log, by the
 * person), as the order's Send now does. While sending is off it records
 * nothing and answers "held".
 */
export async function sendPoCancellationNow(args: {
  profileId: string;
  proposalId: string;
  /** Who pressed it: a re-confirmation is recorded in their name. */
  userId?: string | null;
  provider?: ExecutionProvider;
  sleep?: (ms: number) => Promise<void>;
  now?: () => Date;
}): Promise<PoCancellationSendOutcome> {
  const none = () =>
    new PoCancellationError("There is no such cancellation.", "no_such_order", 404);
  if (!UUID_RE.test(args.proposalId)) throw none();
  const [proposal] = await db.select().from(proposals).where(eq(proposals.id, args.proposalId));
  if (!proposal || proposal.profile_id !== args.profileId || !isPoCancellationProposal(proposal)) {
    throw none();
  }
  const provider = args.provider ?? executionProvider(PO_PROVIDER);
  const now = args.now ?? (() => new Date());
  if (
    proposal.status === "approved" &&
    proposal.decided_by &&
    args.userId &&
    provider.external === true
  ) {
    const yes = yesOf(proposal, await yesEntries(proposal.profile_id, [proposal.id]));
    if (yes.approved && staleCancellation(yes.last_yes, now()) !== null) {
      await db.insert(decisionLog).values({
        profile_id: proposal.profile_id,
        actor: "owner",
        kind: "approval",
        user_id: args.userId,
        ref_id: proposal.id,
        payload_hash: reconfirmHash(proposal, args.userId),
      });
    }
  }
  try {
    const run = await executeProposal({
      proposalId: proposal.id,
      provider,
      op: PO_CANCEL_OP,
      params: { proposal_id: proposal.id },
      ...(args.sleep ? { sleep: args.sleep } : {}),
      ...(args.now ? { now: args.now } : {}),
    });
    if (run.status === "succeeded") return { result: "sent" };
    return { result: "failed", message: run.error ?? "The send didn't finish." };
  } catch (error) {
    if (error instanceof ExecutionRefused) {
      if (error.code === "deferred" && error.message.startsWith(PO_HELD)) {
        return { result: "held", reasons: currentSending().reasons, message: error.message };
      }
      return { result: "refused", message: error.message };
    }
    throw error;
  }
}
