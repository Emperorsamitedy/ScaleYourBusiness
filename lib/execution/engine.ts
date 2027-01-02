// The execution engine — Phase 3 Session B (P3-09..13).
//
// ONE entry point, and every guard lives inside it, in order, so no
// future call site can skip one:
//
//   1. the emergency stop (rule 15) — checked here AND before every
//      attempt inside the retry loop, so a halt lands mid-flight
//   2. the proposal's status — only "approved" executes; pending,
//      rejected, blocked, expired and executed each refuse distinctly
//   2a. a rule typed since (TASKS-TEDI 187) — the owner's own rules are read
//      again: one that rules this out blocks it, one only they can weigh
//      puts it back for their yes
//   3. the schedule floor — execute_not_before is honoured (P3-05)
//   3a. staleness (review 2026-10-23, Session D #1) — a provider that can
//      tell (Meta's two) refuses an approval gone stale: a post more than
//      30 hours past its time, an ad change approved more than 14 days ago.
//      The proposal becomes expired with the owner's sentence; nothing sent
//   4. the watching block (P3-09, step 67) — a profile in watching
//      mode, or with NO mode decision at all, cannot be written for.
//      "This test protects a real business from you." One exception
//      (TASKS-LEX LX-O6, owner 2026-11-29): an action the owner asked
//      Lex for and approved in their own words (prompt_approvals).
//   5. the operation registry — an op the scope registry doesn't
//      declare does not run, whatever the caller says
//   6. reversibility honesty (P3-11) — an op with no undo must have
//      been labelled irreversible ("hard") before approval; a promised
//      undo that cannot be captured aborts BEFORE anything executes
//   7. idempotency (P3-10, rule 16) — one executions row per proposal,
//      held by a unique index; the losing racer reads, never runs
//   8. (Phase 7, run just before 7) architecture v2's call order —
//      TrustLadder.authorize, then ComplianceGate.check, then
//      ProofLedger.open_measurement; station 1 refuses, station 2 records
//      its counterfactual and stops (specs/architecture-v2.md)
//
// Between 6 and 7, two Session D checks (P3-21b/d) that must refuse
// WITHOUT claiming, so the proposal stays approved and nothing burns:
//
//   6a. the real-write gate — a provider that writes to a real platform
//       (provider.external) runs only when SESSION_D_REAL_WRITES=on. Off
//       by default until Phase 2's two-week unattended clock completes
//       (TASKS-PHASE3.md, Session D gate). Nothing is sent, not even a
//       read. The emergency stop (guard 1) still comes first.
//   6b. the provider's own pre-flight (reads only): a rate limit defers,
//       an item that changed since approval refuses.
//
// Then: undo captured BEFORE attempt one and kept forever; a capped
// retry loop with per-attempt journal rows (P3-13); on success the
// proposal flips to executed through the Session A service, which
// writes the decision-log entry in the same transaction.
//
// Session D, layer D5 (P3-24b/c/d):
//
//   - a run that must WAIT rather than end is journaled `failed` with a
//     hold (executions.held_for): "reconnect" when the provider's
//     connection failed authentication and paused itself, "stop" when the
//     emergency stop came on mid-run — at the top of an attempt, or between
//     a provider's own steps (ctx.halted). The due runner picks a held run
//     up again once the cause clears, and the reclaim below re-runs it
//     through EVERY guard above; nothing is skipped because it ran before.
//   - each attempt row carries the rate-limit usage the platform reported
//     on that attempt's own requests (execution_attempts.usage).
//
// Phase 4 Session F (P4-15): campaign email is a provider like Meta's, and
// adds one hold, "remaining" — a campaign run that reached its per-run
// recipient cap, or that the email service asked to slow down, with
// recipients still unsent. Journaled and re-run exactly like the others.

import { logSafeError } from "../core/log-safe";
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { and, asc, eq, sql } from "drizzle-orm";
import { db } from "../../db";
import type { DbOrTx } from "../../db";
import {
  businessProfiles,
  decisionLog,
  executionAttempts,
  executionHalts,
  executions,
  proposals,
  watchActivity,
} from "../../db/schema";
import { postingServiceEnv, sessionDRealWritesOn } from "../env";
import { businessCountryIso, check as complianceCheck } from "../compliance/gate";
import { releaseUnpublishedMedia } from "../content/media";
import { holdsLifted } from "../ladder/answer-holds";
import { authorize, resumeAll, stopAll } from "../ladder/ladder";
import { approvedOnWord, waitsForPress } from "../assistant/on-word";
import { planFromProposal } from "../ledger/from-proposal";
import { MeasurementRequiredError, openPlan, requireOpenPlan } from "../ledger/plans";
import { modeInForce } from "../mode/service";
import { approveWithinLimits, cancelPendingProposals, recordExecution } from "../proposals/service";
import type { LimitLlm } from "../proposals/hard-limits";
import { heldByNewRule, ruleAgainst } from "../proposals/new-rule";
import { recordLimitAction, withinLimits } from "../ladder/limits";
import type { ExecutionProviderId } from "./scopes";
import { EXECUTION_SCOPE_REGISTRY } from "./scopes";
import type { AttemptUsage } from "./attempt-usage";
import { emptyUsage, withUsage } from "./attempt-usage";
import type { ExecutionContext, ExecutionProvider, HeldFor } from "./providers/fixture";
import { heldFor, holdRetryAfterMs } from "./providers/fixture";
import { PRACTICE_RUN } from "./practice-words";
import { practisedOf } from "./practice";
import { executionProvider } from "./providers/index";
import { STALE_NOTE } from "./stale";

export const MAX_ATTEMPTS = 3;

/**
 * The real-write gate's refusal, in the owner's words (guard 6a). A provider
 * whose approvals can go stale says what really happens once the gate is on
 * (review 2026-10-23, Session D #1): it goes out only while still timely.
 */
export function realWritesOffSentence(label: string, staleNote?: string): string {
  return `${label} is switched off for now. Nothing was sent; this stays approved. ${staleNote ?? "It goes out on the first run after it is switched on."}`;
}

/** Guard 6a on an undo that would raise spend (review 2026-10-23, Session D #4). */
export function undoRaisesSpendOffSentence(label: string): string {
  return `${label} is switched off for now, and this undo would raise spend again, so I won't make it. Nothing was changed. An undo that lowers spend still works.`;
}

/** The approval was rewritten for another way out between the plan and the claim. */
const CHANGED_MEANWHILE =
  "The way this goes out changed a moment ago. Nothing was sent; it goes out on the next run.";

/**
 * A provider marks an error `retryable: false` when another attempt could
 * only repeat it or, worse, repeat a post Meta may already hold (P3-21d).
 * The loop stops there instead of spending the rest of its cap.
 */
function isFinal(error: unknown): boolean {
  return (
    error !== null &&
    typeof error === "object" &&
    (error as { retryable?: unknown }).retryable === false
  );
}

export class ExecutionRefused extends Error {
  readonly code:
    | "halted"
    | "not_approved"
    | "scheduled_later"
    | "watching"
    | "no_mode_decision"
    | "unregistered_op"
    | "reversibility_lie"
    | "in_flight"
    | "not_undoable"
    | "not_found"
    | "stale"
    | "real_writes_off"
    | "deferred"
    | "preflight_refused"
    // Architecture v2 (guard 8):
    | "ladder_blocked"
    | "compliance"
    | "no_measurement"
    | "shadow"
    | "limits";
  readonly status: number;
  constructor(code: ExecutionRefused["code"], message: string, status = 409) {
    super(message);
    this.name = "ExecutionRefused";
    this.code = code;
    this.status = status;
  }
}

export type ExecutionRow = typeof executions.$inferSelect;

async function isHalted(accountId: string): Promise<boolean> {
  const [row] = await db
    .select({ account_id: executionHalts.account_id })
    .from(executionHalts)
    .where(eq(executionHalts.account_id, accountId));
  return row !== undefined;
}

/** The emergency stop — one control, halts everything in flight (rule 15). */
/**
 * I-52d: the stop and its release on the append-only decision log, with the
 * person who pressed it (null for a browser with no sign-in, which may
 * always stop). The halt row is deleted on release, so the log is what
 * keeps who stopped, who started things again, and when. Ids and a hash only.
 */
/** A stop's reference: the account's halt row is keyed by account, so the press is the account and its time. */
const haltRef = (accountId: string, haltedAt: string) =>
  `${accountId}@${new Date(haltedAt).toISOString()}`;

async function logStop(
  executor: DbOrTx,
  accountId: string,
  kind: "stop" | "stop_release",
  ref: string,
  userId: string | null,
  reason: string | null,
): Promise<void> {
  const [profile] = await executor
    .select({ id: businessProfiles.id })
    .from(businessProfiles)
    .where(eq(businessProfiles.account_id, accountId))
    .orderBy(asc(businessProfiles.created_at))
    .limit(1);
  if (!profile) return;
  await executor.insert(decisionLog).values({
    profile_id: profile.id,
    actor: userId ? "owner" : "system",
    kind,
    ref_id: ref,
    user_id: userId,
    payload_hash: createHash("sha256")
      .update(JSON.stringify({ kind, account_id: accountId, ref, user_id: userId, reason }))
      .digest("hex"),
  });
}

async function accountProfileIds(executor: DbOrTx, accountId: string): Promise<string[]> {
  const rows = await executor
    .select({ id: businessProfiles.id })
    .from(businessProfiles)
    .where(eq(businessProfiles.account_id, accountId));
  return rows.map((r) => r.id);
}

export async function haltExecutions(args: {
  accountId: string;
  userId?: string | null;
  reason?: string;
  /** Join the caller's transaction (the chat's confirm). */
  tx?: DbOrTx;
}): Promise<void> {
  const halt = async (executor: DbOrTx): Promise<string[]> => {
    const [row] = await executor
      .insert(executionHalts)
      .values({
        account_id: args.accountId,
        halted_by: args.userId ?? null,
        reason: args.reason ?? null,
      })
      .onConflictDoNothing()
      .returning({ halted_at: executionHalts.halted_at });
    // A second press while already stopped changes nothing, so it logs nothing.
    if (row) {
      await logStop(
        executor,
        args.accountId,
        "stop",
        haltRef(args.accountId, row.halted_at),
        args.userId ?? null,
        args.reason ?? null,
      );
    }
    // Architecture-v2 I6, in the halt's own transaction: every capability to
    // station 1, and every approval still waiting cancelled. Repeated on a
    // second press, which harms nothing and catches anything queued since.
    const profileIds = await accountProfileIds(executor, args.accountId);
    await stopAll(executor, {
      profileIds,
      by: args.userId ?? null,
      reason: args.reason ?? null,
    });
    return cancelPendingProposals(executor, profileIds);
  };
  if (args.tx) {
    // The caller owns the transaction; renders are released only once a
    // commit is certain, so a joined stop leaves them for the expiry sweep.
    await halt(args.tx);
    return;
  }
  const releasable = await db.transaction(halt);
  // The stop has committed; tidying public renders must never make it look failed.
  try {
    await releaseUnpublishedMedia(releasable);
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "stop_media_release_failed",
        account_id: args.accountId,
        ...logSafeError(error),
      }),
    );
  }
  await takeBackFromService(args.accountId);
}

/**
 * TASKS-TEDI 144: a post handed to the posting service and not live yet would
 * go out by itself, so the stop asks for it back. Best effort, after the stop
 * is committed: the stop itself never waits on the service being well. A stop
 * pressed in the chat joins that chat's transaction, so its caller asks once
 * that has committed; the due run asks again in any case.
 */
export async function takeBackFromService(accountId: string): Promise<void> {
  if (postingServiceEnv() === null) return;
  try {
    const { takeBackOnStop } = await import("../content/posting-service-publish");
    await takeBackOnStop(accountId);
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "stop_take_back_failed",
        account_id: accountId,
        ...logSafeError(error),
      }),
    );
  }
}

export async function resumeExecutions(
  accountId: string,
  /** I-52d: the signed-in person starting things again. */
  userId: string | null = null,
  /** Join the caller's transaction (the chat's confirm). */
  within: DbOrTx = db,
): Promise<void> {
  await within.transaction(async (tx) => {
    const released = await tx
      .delete(executionHalts)
      .where(eq(executionHalts.account_id, accountId))
      .returning({ halted_at: executionHalts.halted_at });
    for (const r of released) {
      await logStop(tx, accountId, "stop_release", haltRef(accountId, r.halted_at), userId, null);
    }
    // D9: the stations the stop replaced come back. Cancelled proposals don't.
    if (released.length > 0) {
      await resumeAll(tx, { profileIds: await accountProfileIds(tx, accountId), by: userId });
    }
  });
}

export interface HaltState {
  halted: boolean;
  halted_at: string | null;
  halted_by: string | null;
  reason: string | null;
}

/** The stop's own state, for the owner-visible control (rule 15). */
export async function haltState(accountId: string): Promise<HaltState> {
  const [row] = await db
    .select()
    .from(executionHalts)
    .where(eq(executionHalts.account_id, accountId));
  return row
    ? {
        halted: true,
        halted_at: row.halted_at,
        halted_by: row.halted_by,
        reason: row.reason,
      }
    : { halted: false, halted_at: null, halted_by: null, reason: null };
}

export { isHalted };

export interface ExecuteArgs {
  proposalId: string;
  provider: ExecutionProvider;
  op: string;
  params: Record<string, unknown>;
  /** Injectable for tests; real backoff by default. */
  sleep?: (ms: number) => Promise<void>;
  now?: () => Date;
  /** Injectable for tests: reads a rule typed since the proposal was made. */
  limitLlm?: LimitLlm;
}

/** Rules not read yet: nothing they may be about goes out. As "watchWords.log" words it. */
export const RULES_UNREAD =
  "I haven't read your new rules yet, so I didn't do this. I read them again within the hour.";

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Execute an approved proposal, exactly once. Returns the executions
 * row (fresh or, when already done, the existing one — calling twice
 * is safe and changes nothing).
 */
export async function executeProposal(args: ExecuteArgs): Promise<ExecutionRow> {
  const sleep = args.sleep ?? defaultSleep;
  const now = args.now ?? (() => new Date());

  const [found] = await db.select().from(proposals).where(eq(proposals.id, args.proposalId));
  if (!found) throw new ExecutionRefused("not_found", "no such proposal", 404);
  let proposal = found;

  const ctx: ExecutionContext = await contextFor(proposal.profile_id);

  // Guard 1 — the emergency stop, before anything else moves.
  if (await isHalted(ctx.account_id)) {
    throw new ExecutionRefused(
      "halted",
      "the emergency stop is on: nothing executes until you resume",
    );
  }

  // Guard 2 — only an approval executes, and each refusal explains itself.
  if (proposal.status === "executed") {
    const [existing] = await db
      .select()
      .from(executions)
      .where(eq(executions.proposal_id, proposal.id));
    if (existing) return existing;
    throw new ExecutionRefused("not_approved", "already executed, before this engine existed", 409);
  }
  // Guard 2a (TASKS-TEDI 187) — a rule the owner typed since this was last
  // checked against them: the yes, or the limits below, never saw it. It blocks
  // this, or puts it back for them with the rule on the card. A rule that can't
  // be read yet sends nothing. Another run may have done that a moment ago, so
  // everything below goes by the proposal as it is stored now.
  if (proposal.status === "approved" || proposal.status === "pending") {
    const held = await heldByNewRule(proposal, now(), args.limitLlm).catch((error: unknown) => {
      console.error(
        JSON.stringify({
          event: "new_rule_unread",
          account_id: ctx.account_id,
          proposal_id: proposal.id,
          ...logSafeError(error),
        }),
      );
      throw new ExecutionRefused("deferred", RULES_UNREAD);
    });
    if (held !== null) throw new ExecutionRefused("limits", held);
    const [stored] = await db.select().from(proposals).where(eq(proposals.id, proposal.id));
    if (!stored) throw new ExecutionRefused("not_found", "no such proposal", 404);
    // Done by another run meanwhile: its result is the answer, as above.
    if (stored.status === "executed") return executeProposal(args);
    proposal = stored;
  }
  // The v1 spec §4.1, D21/D36: at station 4 a pending proposal acts without
  // a per-action approval — only within the owner's stored caps and
  // standing rules, and never for a capability capped below 4. Anything
  // else waits for the owner's yes, as at station 3. So does one Lex drafted
  // and is showing the owner first (specs/lex-shows-v1.md section 7): the
  // limits never stand in for a press the owner asked for. And so does a TikTok
  // post through the posting service, which is told that a person saw it. And
  // so does one that carries a rule of theirs to weigh (rulesToWeigh).
  if (
    proposal.status === "pending" &&
    args.provider.id !== "tiktok_service" &&
    !(await waitsForPress(proposal.id))
  ) {
    const within = await withinLimits({
      profileId: proposal.profile_id,
      capability: args.provider.id,
      facts: args.provider.capFacts?.(args.op, args.params) ?? null,
      action: proposal.action,
      now: now(),
    });
    if (within.verdict === "within") {
      proposal = await approveWithinLimits({
        proposalId: proposal.id,
        profileId: proposal.profile_id,
      });
      await recordLimitAction({
        profileId: proposal.profile_id,
        capability: args.provider.id,
        proposalId: proposal.id,
        facts: args.provider.capFacts?.(args.op, args.params) ?? null,
      });
    } else if (within.verdict === "refused") {
      throw new ExecutionRefused(
        "limits",
        `this is outside the limits you set: ${within.reasons.join("; ")}. Nothing was sent; it waits for you.`,
      );
    }
  }
  if (proposal.status !== "approved") {
    throw new ExecutionRefused(
      "not_approved",
      `only an approved proposal can execute: this one is ${proposal.status}`,
    );
  }

  // Guard 3 — the schedule the owner set is a floor, not a suggestion.
  // Compared as instants, not strings: Postgres answers "2026-10-23 09:00:00+00",
  // which sorts below any ISO "2026-10-23T…" of the same day (review 2026-10-23).
  if (proposal.execute_not_before && Date.parse(proposal.execute_not_before) > now().getTime()) {
    throw new ExecutionRefused(
      "scheduled_later",
      `approved to run no earlier than ${proposal.execute_not_before.slice(0, 10)}`,
    );
  }

  // Guard 3a — a schedule long past is not a schedule (review 2026-10-23,
  // Session D #1). An approved post far past its time, or an ad change
  // approved on numbers that have since gone stale, is not acted on late:
  // the proposal becomes `expired`, the owner is told in words, and nothing
  // is sent — not even a read. Before the real-write gate, so approvals that
  // waited out the gate, a long stop or a reconnect lapse the same way.
  if (args.provider.staleApproval) {
    const late = await args.provider.staleApproval(args.op, args.params, ctx, {
      decided_at: proposal.decided_at,
      execute_not_before: proposal.execute_not_before,
      action: proposal.action,
      now: now(),
    });
    if (late !== null) {
      // One that was only practised was never going to be sent: it says that, not that it ran late.
      const sentence = (await practisedOf([proposal.id])).size > 0 ? PRACTICE_RUN : late;
      if (await lapseApproval(proposal, sentence, ctx.account_id, now())) {
        await args.provider.lapsed?.(args.op, args.params, ctx, sentence);
      }
      throw new ExecutionRefused("stale", sentence);
    }
  }

  // Guard 4 — the watching block (step 67). No decision is also a block:
  // a profile the mode rule has never cleared does not get written for.
  const decision = await modeInForce(proposal.profile_id);
  // TASKS-TEDI 190: an answer to somebody is held here like a post, unless the
  // owner decided otherwise (lib/ladder/answer-holds). Everything else always is.
  const answersPass = holdsLifted(args.provider.id);
  if (!decision && !answersPass) {
    throw new ExecutionRefused(
      "no_mode_decision",
      "no mode decision on record: nothing executes before one",
    );
  }
  // TASKS-LEX LX-O6 (the owner, 2026-11-29): the one way through the watch
  // is an action the owner asked Lex for and approved in their own words
  // (prompt_approvals). Everything the system proposed on its own, and
  // anything approved any other way, stays blocked until the watch ends.
  if (decision?.mode === "watching" && !answersPass && !(await approvedOnWord(proposal.id))) {
    throw new ExecutionRefused(
      "watching",
      "this business is being watched, not changed: the watch blocks every write until it ends",
    );
  }

  // Guard 5 — the op must be in the scope registry's closed set.
  const spec = EXECUTION_SCOPE_REGISTRY[args.provider.id as ExecutionProviderId];
  const opSpec = spec?.operations.find((o) => o.op === args.op);
  if (!opSpec) {
    throw new ExecutionRefused(
      "unregistered_op",
      `"${args.op}" is not a registered operation for ${args.provider.id}`,
    );
  }

  // Guard 6 — reversibility honesty, before anything runs.
  const claimed = (proposal.reversibility as { level?: string } | null)?.level;
  if (!opSpec.reversible && claimed !== "hard") {
    throw new ExecutionRefused(
      "reversibility_lie",
      `"${args.op}" cannot be undone, but the proposal was labelled "${claimed ?? "unknown"}": irreversible actions are labelled before approval, not discovered after`,
    );
  }

  // Guard 6a — the real-write gate. Before the claim: no row, nothing sent.
  if (args.provider.external === true && !sessionDRealWritesOn()) {
    console.log(
      JSON.stringify({
        event: "execution_refused",
        account_id: ctx.account_id,
        proposal_id: proposal.id,
        provider: args.provider.id,
        op: args.op,
        code: "real_writes_off",
      }),
    );
    throw new ExecutionRefused(
      "real_writes_off",
      realWritesOffSentence(
        spec?.label ?? args.provider.id,
        args.provider.staleApproval
          ? STALE_NOTE[args.provider.id as keyof typeof STALE_NOTE]
          : undefined,
      ),
    );
  }

  // Guard 6b — the provider's own pre-flight. Reads only; refuses unclaimed.
  if (args.provider.preflight) {
    const refusal = await args.provider.preflight(args.op, args.params, ctx);
    if (refusal) {
      throw new ExecutionRefused(
        refusal.code === "deferred" ? "deferred" : "preflight_refused",
        refusal.message,
      );
    }
  }

  // Guard 8 — architecture v2's call order (hard rule 1, I1, I3), every
  // step before the claim, so a refusal claims nothing and sends nothing.
  //   8a. TrustLadder.authorize: station 1 refuses; station 2 is SHADOW.
  //       Stations 3 and 4 both still need the approval guard 2 checked —
  //       rule 12 is unchanged at every station (architecture-v2 D2).
  //   8b. ComplianceGate.check: a failure overrides whatever the ladder said.
  //   8c. ProofLedger.open_measurement (the v1 spec §3.1): the plan exists
  //       before anything runs (one per proposal, so a retry reads the same
  //       plan); a SHADOW plan records what would have run and stops there.
  const ladder = await authorize(proposal.profile_id, args.provider.id);
  if (ladder.state === "BLOCKED") {
    // A stop pressed since guard 1 (mid pre-flight) set every station to 1
    // (I6). It is still the stop, and the due runner counts it as one.
    if (await isHalted(ctx.account_id)) {
      throw new ExecutionRefused(
        "halted",
        "the emergency stop is on: nothing executes until you resume",
      );
    }
    throw new ExecutionRefused(
      "ladder_blocked",
      `${spec?.label ?? args.provider.id} is at station 1 on the trust ladder: it can't act until it's raised. Nothing was sent; this stays approved.`,
    );
  }
  const verdict = await complianceCheck({
    profileId: proposal.profile_id,
    accountId: ctx.account_id,
    capability: args.provider.id,
    consent_capability: args.provider.consentFrom?.(args.op, args.params),
    country: await businessCountryIso(proposal.profile_id),
    payload: { op: args.op, params: args.params },
    external: args.provider.external === true,
  });
  if (!verdict.clear) {
    throw new ExecutionRefused(
      "compliance",
      `${verdict.reasons.join("; ")}. Nothing was sent; this stays approved.`,
    );
  }
  // §3.1 (P7-36): the plan — the proposal's own forecast, as a range over a
  // fixed window — is written before anything runs. SHADOW is decided here,
  // at open, and kept on the plan: what would have been done, and nothing was.
  const { plan } = await openPlan(
    planFromProposal(proposal, {
      accountId: ctx.account_id,
      provider: args.provider.id,
      op: args.op,
      reversible: opSpec.reversible,
      station: ladder.station,
      shadow: ladder.state === "SHADOW",
      now: now(),
    }),
  );
  try {
    await requireOpenPlan(plan.id);
  } catch (error) {
    if (!(error instanceof MeasurementRequiredError)) throw error;
    throw new ExecutionRefused(
      "no_measurement",
      "this action's measurement plan is already closed, and nothing runs without an open one",
    );
  }
  if (ladder.state === "SHADOW" || plan.shadow) {
    throw new ExecutionRefused(
      "shadow",
      `${spec?.label ?? args.provider.id} is in shadow on the trust ladder: I recorded what I would have done, and sent nothing. This stays approved.`,
    );
  }

  // Guard 7 — the idempotency claim. The unique index arbitrates.
  const [claimedRow] = await db
    .insert(executions)
    .values({
      proposal_id: proposal.id,
      profile_id: proposal.profile_id,
      account_id: ctx.account_id,
      provider: args.provider.id,
      op: args.op,
    })
    .onConflictDoNothing()
    .returning();

  let execution: ExecutionRow;
  if (claimedRow) {
    execution = claimedRow;
  } else {
    const [existing] = await db
      .select()
      .from(executions)
      .where(eq(executions.proposal_id, proposal.id));
    if (!existing) throw new ExecutionRefused("in_flight", "the execution vanished mid-claim", 500);
    if (existing.status === "succeeded" || existing.status === "undone") return existing;
    if (existing.status === "running") {
      throw new ExecutionRefused("in_flight", "this proposal is already executing");
    }
    // A hold that named a wait (review 2026-10-23, #16) is honoured here too,
    // so no caller (the due runner or a click) resumes it early. Unclaimed.
    if (existing.held_until && Date.parse(existing.held_until) > now().getTime()) {
      throw new ExecutionRefused(
        "deferred",
        `${existing.error ?? "This is waiting before it tries again."} The next try is no earlier than ${new Date(existing.held_until).toISOString().slice(11, 16)} UTC.`,
      );
    }
    // failed → resume: reclaim by flipping failed → running, conditionally.
    // The attempt counter resets — the cap bounds one run, and a
    // deliberate re-run is a new run, not a continuation of the old cap.
    // started_at resets too (review 2026-10-23, #1): it is the run's own
    // start, so the stale-run reclaim measures THIS run, never the first
    // one, and it is the token the terminal updates below match on.
    const [reclaimed] = await db
      .update(executions)
      .set({
        status: "running",
        error: null,
        attempts: 0,
        held_for: null,
        held_until: null,
        started_at: now().toISOString(),
        finished_at: null,
        // Its post goes out another way than when it was held (TASKS-TEDI 191): the
        // run is that way's now, and so is whatever undo it can capture.
        ...(existing.provider === args.provider.id
          ? {}
          : { provider: args.provider.id, op: args.op, undo_payload: null }),
      })
      .where(and(eq(executions.id, existing.id), eq(executions.status, "failed")))
      .returning();
    if (!reclaimed) throw new ExecutionRefused("in_flight", "this proposal is already executing");
    execution = reclaimed;
  }

  // TASKS-TEDI 191: changing over to another sign-in locks the approval while it
  // rewrites which way it goes, and the claim above waited for that. This run was
  // planned before it: it sends nothing, and the next one takes the way on record.
  const [onRecord] = await db
    .select({ action: proposals.action })
    .from(proposals)
    .where(eq(proposals.id, proposal.id));
  if (!isDeepStrictEqual(onRecord?.action, proposal.action)) {
    await db
      .update(executions)
      .set({
        status: "failed",
        error: CHANGED_MEANWHILE,
        finished_at: now().toISOString(),
        held_for: "remaining",
      })
      .where(ownRun(execution));
    throw new ExecutionRefused("deferred", CHANGED_MEANWHILE);
  }

  const runCtx: ExecutionContext = { ...ctx, execution_id: execution.id };

  // Undo payload BEFORE attempt one (rule 16), kept forever.
  if (opSpec.reversible && execution.undo_payload === null) {
    let undoPayload: unknown;
    try {
      undoPayload = await args.provider.captureUndo(args.op, args.params, runCtx);
    } catch (error) {
      // Nothing has run, and nothing will without its undo. Close the claimed
      // row as failed (never left `running`, which nothing would ever reclaim).
      // A capture refused because the connection paused itself (P3-24b) waits
      // for the reconnect, as an attempt refused the same way would.
      await db
        .update(executions)
        .set({
          status: "failed",
          error: `the undo could not be captured: ${logSafeError(error).error_message}`,
          finished_at: now().toISOString(),
          held_for: heldFor(error) === "reconnect" ? "reconnect" : null,
        })
        .where(ownRun(execution));
      throw error;
    }
    if (undoPayload === null) {
      await db
        .update(executions)
        .set({ status: "failed", error: "undo promised but not capturable" })
        .where(ownRun(execution));
      throw new ExecutionRefused(
        "reversibility_lie",
        "the undo this op promises could not be captured: refusing to run without it",
      );
    }
    await db
      .update(executions)
      .set({ undo_payload: sql`${JSON.stringify(undoPayload)}::jsonb` })
      .where(eq(executions.id, execution.id));
  }

  // The attempt loop — halt checked before EVERY attempt (rule 15), and
  // offered to the provider between its own steps (P3-24c).
  let lastError: string;
  let hold: HeldFor | null = null;
  let retryAfter: number | null = null;
  const halted = () => isHalted(ctx.account_id);
  for (let attempt = execution.attempts + 1; attempt <= MAX_ATTEMPTS; attempt++) {
    if (await halted()) {
      await holdForStop(execution, attempt - 1, now());
      throw new ExecutionRefused(
        "halted",
        "the emergency stop came on mid-flight: execution halted",
      );
    }
    const started = Date.now();
    // P3-24d: a real platform reports its rate-limit usage on each response;
    // the fixtures have none, so their rows say null rather than "none seen".
    const usage = args.provider.external === true ? emptyUsage() : null;
    const attemptCtx: ExecutionContext = { ...runCtx, attempt, halted };
    const run = () => args.provider.execute(args.op, args.params, attemptCtx);
    let result: unknown;
    try {
      result = await (usage ? withUsage(usage, run) : run());
    } catch (error) {
      lastError = logSafeError(error).error_message;
      await recordAttempt(execution.id, ctx.account_id, attempt, started, false, lastError, usage);
      await db
        .update(executions)
        .set({ attempts: attempt, error: lastError })
        .where(ownRun(execution));
      hold = heldFor(error);
      retryAfter = holdRetryAfterMs(error);
      if (hold === "stop") {
        // The provider saw the stop between its own steps and sent nothing further.
        await holdForStop(execution, attempt, now(), lastError);
        throw new ExecutionRefused(
          "halted",
          "the emergency stop came on mid-flight: execution halted",
        );
      }
      if (hold !== null || isFinal(error)) break;
      if (attempt < MAX_ATTEMPTS) await sleep(200 * attempt);
      continue;
    }
    await recordAttempt(execution.id, ctx.account_id, attempt, started, true, null, usage);
    // The success, and the proposal's flip to executed, in ONE transaction —
    // and only for the run that still owns the row (review 2026-10-23, #1).
    // Outside the try: a failure to record never re-runs a write that happened.
    const done = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(executions)
        .set({
          status: "succeeded",
          attempts: attempt,
          result: sql`${JSON.stringify(result ?? null)}::jsonb`,
          finished_at: now().toISOString(),
          error: null,
        })
        .where(ownRun(execution))
        .returning();
      if (!row) return null;
      await recordExecution({ proposalId: proposal.id, result }, tx);
      return row;
    });
    if (!done) throw lostRun(execution, ctx.account_id);
    return done;
  }

  const [failed] = await db
    .update(executions)
    .set({
      status: "failed",
      finished_at: now().toISOString(),
      held_for: hold,
      held_until:
        hold !== null && retryAfter !== null
          ? new Date(now().getTime() + retryAfter).toISOString()
          : null,
    })
    .where(ownRun(execution))
    .returning();
  if (!failed) throw lostRun(execution, ctx.account_id);
  return failed;
}

/**
 * Guard 3a's write: approved → expired, conditionally, carrying the owner's
 * sentence in execution_result (the engine is that column's one writer), and
 * one watch-log line. decided_by and decided_at stay, so every screen can
 * tell "approved, then lapsed" from "ran out of time undecided". No
 * decision-log row, as for any expiry: it is the absence of an execution.
 * False when the row had already moved on (another run, a click).
 */
export async function lapseApproval(
  proposal: { id: string; profile_id: string },
  sentence: string,
  accountId: string,
  at: Date,
): Promise<boolean> {
  const flipped = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(proposals)
      .set({
        status: "expired",
        execution_result: sql`${JSON.stringify({ lapsed: true, at: at.toISOString(), sentence })}::jsonb`,
      })
      .where(and(eq(proposals.id, proposal.id), eq(proposals.status, "approved")))
      .returning({ id: proposals.id });
    if (!row) return false;
    await tx.insert(watchActivity).values({
      profile_id: proposal.profile_id,
      kind: "approval_lapsed",
      detail: sentence,
      meta: { proposal_id: proposal.id },
    });
    return true;
  });
  console.log(
    JSON.stringify({
      event: "approval_lapsed",
      account_id: accountId,
      proposal_id: proposal.id,
      flipped,
    }),
  );
  return flipped;
}

/**
 * The row this run owns: still `running`, and started when this run started.
 * A run the stale reclaim closed (and another run then resumed) no longer
 * matches, so its late terminal update changes nothing — a `succeeded` row,
 * or another run's `running` one, is never overwritten (review 2026-10-23, #1).
 */
function ownRun(execution: Pick<ExecutionRow, "id" | "started_at">) {
  return and(
    eq(executions.id, execution.id),
    eq(executions.status, "running"),
    eq(executions.started_at, execution.started_at),
  );
}

/** This run lost its row (reclaimed, then resumed elsewhere): it says so and writes nothing. */
function lostRun(execution: Pick<ExecutionRow, "id">, accountId: string): ExecutionRefused {
  console.warn(
    JSON.stringify({
      event: "execution_run_lost",
      account_id: accountId,
      execution_id: execution.id,
    }),
  );
  return new ExecutionRefused(
    "in_flight",
    "another run took this over while it was still going; it carries on from there",
  );
}

/** P3-24c: the stop came on mid-run. Failed and held for the resume — never left `running`. */
async function holdForStop(
  execution: Pick<ExecutionRow, "id" | "started_at">,
  attempts: number,
  at: Date,
  error = "halted by the emergency stop",
): Promise<void> {
  await db
    .update(executions)
    .set({ status: "failed", error, attempts, finished_at: at.toISOString(), held_for: "stop" })
    .where(ownRun(execution));
}

/**
 * Undo a succeeded execution — through the SAME fence: the halt and the
 * watching block apply to undo like any other write, the transition is
 * a conditional update (idempotent), and the decision log records who.
 */
export async function undoExecution(args: {
  executionId: string;
  /**
   * Resolved from the execution's own provider id when omitted (P3-20a).
   * Passing one is for tests and for callers that already hold it; a
   * mismatch with the row is refused rather than trusted.
   */
  provider?: ExecutionProvider;
  /** null = the SYSTEM undid it (auto-rollback, P3-33) — logged as such. */
  userId: string | null;
  /** Ownership scope: when set, only this profile's executions undo. */
  expectedProfileId?: string;
}): Promise<ExecutionRow> {
  const [execution] = await db.select().from(executions).where(eq(executions.id, args.executionId));
  if (!execution) throw new ExecutionRefused("not_found", "no such execution", 404);
  // Ownership clause (2026-09-26 review): foreign = missing — 404,
  // never confirmation of existence across the boundary.
  if (args.expectedProfileId && execution.profile_id !== args.expectedProfileId) {
    throw new ExecutionRefused("not_found", "no such execution", 404);
  }
  if (args.provider && args.provider.id !== execution.provider) {
    throw new ExecutionRefused(
      "not_undoable",
      `this execution ran on ${execution.provider}, not ${args.provider.id}: undo goes through the provider that did it`,
      422,
    );
  }
  const provider = args.provider ?? executionProvider(execution.provider);

  const ctx: ExecutionContext = {
    profile_id: execution.profile_id,
    account_id: execution.account_id,
    // What this execution actually set: the undo refuses when the live value has moved since.
    result: execution.result,
  };
  if (await isHalted(ctx.account_id)) {
    throw new ExecutionRefused("halted", "the emergency stop is on: resume before undoing");
  }
  const raises =
    provider.undoRaisesSpend?.(execution.op, execution.undo_payload, execution.result) ?? false;
  // An undo that puts an ad back on, or its budget back up, is a new start: a
  // rule typed since the pause says no to it too. One that lowers spend, or
  // takes something down, always may.
  if (raises) {
    const [made] = await db
      .select({ action: proposals.action })
      .from(proposals)
      .where(eq(proposals.id, execution.proposal_id));
    const detail = (made?.action as { detail?: unknown } | undefined)?.detail;
    const rule = await ruleAgainst(ctx.profile_id, {
      kind: "paid_ads_start_or_increase",
      detail,
    }).catch(() => {
      throw new ExecutionRefused("deferred", RULES_UNREAD);
    });
    if (rule !== null) {
      throw new ExecutionRefused(
        "limits",
        `Your rule “${rule.replace(/[.。]$/u, "")}” rules out putting this ad back as it was. Change the rule first, then undo this.`,
      );
    }
  }
  // The Session D real-write gate (guard 6a) applies to an undo only when the
  // undo would INCREASE spend — re-activating a campaign SYB paused, or
  // putting a lowered budget back up (review 2026-10-23, Session D #4). An
  // undo that lowers spend or removes a post is a safety action and stays
  // allowed with the gate off: refusing it would keep up a post or a spend
  // the owner wants gone. The stop above applies to every undo.
  if (provider.external === true && !sessionDRealWritesOn() && raises) {
    const label =
      EXECUTION_SCOPE_REGISTRY[provider.id as ExecutionProviderId]?.label ?? provider.id;
    throw new ExecutionRefused("real_writes_off", undoRaisesSpendOffSentence(label));
  }
  // The watching block applies to undo like any other write (the comment
  // above said so; the code didn't check — security review 2026-10-17).
  const decision = await modeInForce(ctx.profile_id);
  if (decision?.mode === "watching" && !holdsLifted(provider.id)) {
    throw new ExecutionRefused(
      "watching",
      "this business is being watched, not changed: the watch blocks every write, undo included",
    );
  }
  if (execution.undo_payload === null) {
    throw new ExecutionRefused(
      "not_undoable",
      "this action was labelled irreversible before you approved it: there is no undo",
    );
  }
  if (execution.status !== "succeeded") {
    throw new ExecutionRefused(
      "not_undoable",
      execution.status === "undone"
        ? "already undone"
        : `cannot undo a ${execution.status} execution`,
    );
  }

  await provider.undo(execution.op, execution.undo_payload, ctx);

  const [row] = await db
    .update(executions)
    .set({ status: "undone", undone_at: new Date().toISOString(), undone_by: args.userId })
    .where(and(eq(executions.id, execution.id), eq(executions.status, "succeeded")))
    .returning();
  if (!row) throw new ExecutionRefused("not_undoable", "already undone");

  const { hashProposalPayload } = await import("../proposals/service");
  const { decisionLog } = await import("../../db/schema");
  await db.insert(decisionLog).values({
    profile_id: execution.profile_id,
    actor: args.userId ? "owner" : "system",
    kind: "execution",
    ref_id: execution.proposal_id,
    payload_hash: hashProposalPayload("execution", {
      proposal_id: execution.proposal_id,
      profile_id: execution.profile_id,
      status: "undone",
      decided_by: args.userId,
      detail: { undone: true, execution_id: execution.id },
    }),
  });
  return row;
}

async function recordAttempt(
  executionId: string,
  accountId: string,
  attempt: number,
  startedMs: number,
  ok: boolean,
  error: string | null,
  usage: AttemptUsage | null,
): Promise<void> {
  await db.insert(executionAttempts).values({
    execution_id: executionId,
    account_id: accountId,
    attempt,
    duration_ms: Date.now() - startedMs,
    ok,
    error,
    usage: usage === null ? null : sql`${JSON.stringify(usage)}::jsonb`,
  });
  console.log(
    JSON.stringify({
      event: "execution_attempt",
      account_id: accountId,
      execution_id: executionId,
      attempt,
      ok,
      ...(error ? { error } : {}),
      ...(usage ? { usage_pct: usage.max_pct, requests: usage.requests.length } : {}),
    }),
  );
}

async function contextFor(profileId: string): Promise<ExecutionContext> {
  const { businessProfiles } = await import("../../db/schema");
  const [row] = await db
    .select({ account_id: businessProfiles.account_id })
    .from(businessProfiles)
    .where(eq(businessProfiles.id, profileId));
  if (!row) throw new ExecutionRefused("not_found", "no such profile", 404);
  return { profile_id: profileId, account_id: row.account_id };
}
