// The due runner — P3-20e (Session D, layer D0).
//
// An owner can approve a proposal to run no earlier than a stated time
// (P3-05), and until now nothing ever came back for it: guard 3 in the
// engine refused an early call, and no caller returned later. This is
// the caller. On a clock it selects approved proposals whose
// execute_not_before has passed and that have NO execution row yet, and
// runs each through executeProposal — the seven guards untouched, the
// halt honoured per item, every attempt journaled. It never re-runs a
// proposal that already has an execution row: a failed run stays
// visible for a human to resolve rather than being retried every day
// until something gives (D5 makes "paused, not retrying" explicit).
//
// Unscheduled approvals (execute_not_before null) are NOT picked up.
// Approving a site change today does not apply it; the owner clicks
// Apply. The runner is for the ones the owner scheduled.
//
// How a proposal says what to run:
//   - a pre-bound plan on the proposal itself: action.detail.execution
//     = { provider, op, params }, admitted ONLY when PREBOUND_ALLOWED names
//     that module, provider and op — today the in-repo fixture alone
//     (review 2026-10-23, Session D #7). No real provider is ever run from
//     a plan carried in the detail
//   - a per-item publish proposal (P3-21b): lib/content/publishing's
//     publishPlan builds { meta_publish, op, {item_id, platform, target} }
//     from the approved proposal and its own item — the op follows the
//     item's media, never a caller. While the Session D real-write gate
//     is off the engine refuses it unclaimed: counted as refused, the
//     proposal left approved, the item untouched
//   - an ad proposal (P3-22b): lib/ads/executing's adsPlan builds
//     { meta_ads, op, params } from the approved row — pause, resume, a
//     budget change by the approved share, or a paused create. The op
//     follows the change the owner approved, never a caller; the real-write
//     gate covers it exactly as it covers publishing. P3-54 adds "Run this
//     ad" (create_ad_paused, the whole build) and its separate go-live
//     (resume_campaign naming the build's ad set and ad); a build held
//     "remaining" resumes from its journal (ad_builds), never twice
//   - a campaign (P4-15): lib/crm/campaign-send's campaignPlanFor routes
//     a crm customer_email proposal to { email_campaign, send_campaign,
//     {proposal_id} }. Its schedule floor is set when the owner approves
//     the email itself, so an approved campaign whose email nobody
//     approved is never selected. A run held "remaining" (its per-run cap,
//     or the email service asking it to slow down) is selected again and
//     sends only the recipients still pending; a run that died mid-send is
//     closed as held first (reclaimStaleCampaignRuns)
//   - a purchase order (P6-04, rule 27 amended): lib/purchasing/send's
//     purchaseOrderPlanFor routes a stock purchase_order proposal to
//     { purchase_order, send_purchase_order, {proposal_id} }. Approving it
//     schedules it for now (execute_on_approval), so the next pass sends it;
//     the provider decides at that moment whether it really goes out or runs
//     against the fake sender, and says which
//   - a sent order's cancellation (LX-O3, the owner 2026-11-29): lib/
//     purchasing/cancel's poCancellationPlanFor routes a stock
//     purchase_order_cancel proposal to { purchase_order,
//     send_purchase_order_cancellation, {proposal_id} }. Approving it
//     schedules it for now (execute_on_approval); while sending is off the
//     provider defers it, unclaimed, and it stays approved
//   - a deal follow-up (P5-16b, rule 29 amended 2026-11-16): lib/pipeline/
//     followup-send's followUpPlanFor routes a pipeline deal_followup
//     proposal to { followup_email, send_followup, {proposal_id} }. Its
//     schedule floor is set when the owner approves the exact email, so a
//     follow-up whose email nobody approved is never selected; while real
//     sending is off the provider defers it, unclaimed, and it stays approved
//   - a Google review reply (I-45a lifted 2026-11-16): lib/review-desk/post's
//     googleReplyPlanFor routes a reviews review_reply proposal to
//     { google_business_reviews, reply_to_review, {the approved words} },
//     built from the approved row. Approving it schedules it for now
//   - an answer to a comment or a message, or hiding a comment (TASKS-TEDI
//     190): lib/support-desk/social-send's socialReplyPlanFor routes a
//     replies social_reply / social_hide proposal to { service_inbox,
//     reply_to_comment | send_message | hide_comment, ScaleX's own row ids }.
//     It is sent on the yes itself; what comes here is one that waited (the
//     stop, sending off, the service busy), and only while there is still
//     time to answer. One that may have gone is never taken up again
//   - an hours trial on a Google listing (I-45a lifted 2026-11-16):
//     lib/hours/trials' hoursPlanFor routes an hours proposal that carries a
//     google_change (made while the Google connection could write) to
//     { google_business_reviews, set_regular_hours, that change }; the trial's
//     end is a separate revert proposal, never a silent change. A trial
//     without a google_change is the owner's to carry out, as before
//   - a shop change on Shopify (D6, owner 2026-11-16): lib/shop/writes'
//     shopPlanFor routes a pair (bundles, or a slow item's pair) to
//     { shopify_write, create_bundle } and a slow-stock markdown to
//     { shopify_write, set_variant_price, CLEARANCE's share }, built from
//     the approved row's own ref and the Shopify ids its generator stored
//     while the store was connected. One made without them is unroutable,
//     named, and the owner sets it up in Shopify
//   - a business's first website (TASKS-PRESENCE.md P-4a, the owner 2026-11-23):
//     lib/presence/publish's presencePlanFor routes an approved
//     presence:website proposal to { presence_site, publish_site,
//     {proposal_id} }. Approving it schedules it for now (execute_on_approval);
//     the page that goes up is the one stored on the approved row
//   - module "site": applySiteChange, which does its own drift check,
//     health check and auto-rollback through the engine (on a Shopify
//     store with store changes connected, through shopify_write)
//   - anything else is UNROUTABLE: counted, logged, left approved. The
//     runner never guesses what an approval meant.
//
// It also sweeps expiry first (P3-06 was lazy, at queue-read time), then
// reconciles any item a dead or failed run left `publishing` by READING
// BACK (P3-21d) — never by posting it again. A proposal with an execution
// row is never selected here, so the read-back is the only way back.
//
// D5 (P3-24b/c): a run journaled `failed` with a HOLD is the one exception
// to "never re-run". held_for "reconnect" (its connection failed sign-in and
// paused itself) and "stop" (the emergency stop came on mid-run, before
// anything was sent) are selected again, and once the cause has cleared
// they go back through executeProposal — every guard re-evaluated, the
// real-write gate, the pre-flight and the schedule included. Before that,
// the sweep resumes any work a reconnect has freed (resumeAfterReconnect),
// and anything routed to a PAUSED connection is skipped as `paused` —
// nothing is sent, and an item approved since the pause is held the same
// way as the rest.
//
// Scheduling precision is the hosting decision recorded in
// TASKS-PHASE3.md: Vercel Hobby takes each entry once a day with ±59 minutes
// of slack, so vercel.json has one for every hour of the day; Pro could run
// it every minute. The runner is the same either way.

import { logSafeError } from "../core/log-safe";
import { and, eq, isNotNull, isNull, lte, or } from "drizzle-orm";
import { db } from "../../db";
import { businessProfiles, executions, proposals } from "../../db/schema";
import type { MediaStore } from "../content/media";
import type { LimitLlm } from "../proposals/hard-limits";
import { lookAtRules } from "../proposals/new-rule";
import type { ProposalRow } from "../proposals/service";
import { expireAllDueProposals } from "../proposals/service";
import type { ReconcileSummary } from "../content/publishing";
import { publishPlan, reconcilePublishing } from "../content/publishing";
import { isPublishProposal } from "../content/publish";
import { adsPlan, isAdProposal } from "../ads/executing";
import { reclaimStaleAdBuilds } from "../ads/adcreate";
import { campaignPlanFor, reclaimStaleCampaignRuns } from "../crm/campaign-send";
import { purchaseOrderPlanFor } from "../purchasing/send";
import { poCancellationPlanFor } from "../purchasing/cancel";
import { followUpPlanFor } from "../pipeline/followup-send";
import { googleReplyPlanFor } from "../review-desk/post";
import { socialReplyPlanFor } from "../support-desk/social-send";
import { hoursPlanFor } from "../hours/trials";
import { shopPlanFor } from "../shop/writes";
import { presencePlanFor } from "../presence/publish";
import { applySiteChange } from "../site/apply";
import { SiteChangeError } from "../site/changes";
import { activeExecutionConnection } from "./connections";
import { ExecutionRefused, executeProposal, isHalted } from "./engine";
import type { ResumeOutcome } from "./pause";
import { holdQueuedForPausedConnection, isPausableProvider, resumeAfterReconnect } from "./pause";
import type { ExecutionProvider } from "./providers/fixture";
import { executionProvider } from "./providers/index";
import type { MetaPublishProvider } from "./providers/meta";
import type { PostingServicePublishProvider } from "./providers/posting-service";
import type { TikTokPublishProvider } from "./providers/tiktok";
import type { ExecutionProviderId } from "./scopes";
import { isExecutionProviderId } from "./scopes";

export interface DispatchPlan {
  provider: ExecutionProviderId;
  op: string;
  params: Record<string, unknown>;
}

/**
 * The only pre-bound plans the runner will run (review 2026-10-23, Session
 * D #7): module → the one provider and the ops it may name. A proposal's
 * action.detail can be shaped by more than one caller (the assistant spreads
 * its extras into it), so a plan carried there must never reach a real
 * provider: Meta, campaign email and site changes are each routed from the
 * approved row by their own module's planner (publishPlan, adsPlan,
 * campaignPlanFor, applySiteChange), never from the detail. What remains is
 * the in-repo fixture, the engine's proving ground — no network, no account.
 * Widening this is a deliberate, reviewed edit; due.test.ts pins it.
 */
export const PREBOUND_ALLOWED: Readonly<
  Record<string, { provider: ExecutionProviderId; ops: readonly string[] }>
> = {
  diagnosis: { provider: "fixture", ops: ["set_value", "append_note"] },
};

/** What the proposal itself says should run, if it says anything the allow-list admits. */
export function preboundPlan(
  proposal: Pick<ProposalRow, "module" | "action">,
): DispatchPlan | null {
  const detail = (proposal.action as { detail?: { execution?: unknown } } | null)?.detail;
  const execution = detail?.execution;
  if (!execution || typeof execution !== "object") return null;
  const { provider, op, params } = execution as {
    provider?: unknown;
    op?: unknown;
    params?: unknown;
  };
  if (typeof provider !== "string" || !isExecutionProviderId(provider)) return null;
  if (typeof op !== "string" || op === "") return null;
  const allowed = Object.hasOwn(PREBOUND_ALLOWED, proposal.module)
    ? PREBOUND_ALLOWED[proposal.module]
    : undefined;
  // Not on the list: no plan — the runner logs it unroutable, with the account, and runs nothing.
  if (allowed === undefined || allowed.provider !== provider || !allowed.ops.includes(op)) {
    return null;
  }
  if (params !== undefined && (typeof params !== "object" || params === null)) return null;
  return { provider, op, params: (params as Record<string, unknown> | undefined) ?? {} };
}

export type DueResult = "executed" | "failed" | "refused" | "halted" | "paused" | "unroutable";

export interface DueOutcome {
  proposal_id: string;
  profile_id: string;
  account_id: string;
  module: string;
  result: DueResult;
  /** The refusal code, the error, or the route taken. */
  detail: string;
}

export interface DueRunSummary {
  expired: number;
  due: number;
  executed: number;
  failed: number;
  refused: number;
  halted: number;
  /** P3-24b: routed to an execute connection that paused itself — skipped, nothing sent. */
  paused: number;
  unroutable: number;
  /** P3-21d: items a dead or failed run left `publishing`, read back. */
  reconciled: ReconcileSummary;
  /** P3-24b: work a reconnect freed, put back in motion before anything ran. */
  resumed: ResumeOutcome[];
  /** P4-15: campaign runs that died mid-send, closed as held for this pass. */
  reclaimed_campaigns: number;
  /** P3-54: ad builds that died between two creates, closed as held to resume from their journal. */
  reclaimed_ad_builds: number;
  outcomes: DueOutcome[];
}

export interface DueRunOptions {
  now?: () => Date;
  /** Injectable for tests; real backoff by default. */
  sleep?: (ms: number) => Promise<void>;
  /** Scope the run to one profile (tests, a manual trigger). */
  profileId?: string;
  /** Tests: the media store the expiry sweep releases renders from (Blob by default). */
  store?: MediaStore;
  /** Tests: reads a rule typed since a proposal was made. */
  limitLlm?: LimitLlm;
  /** Tests: a provider object in place of the registered one (a fake Graph behind Meta). */
  providers?: {
    meta_publish?: MetaPublishProvider;
    tiktok_publish?: TikTokPublishProvider;
    instagram_publish?: MetaPublishProvider;
    instagram_service?: PostingServicePublishProvider;
    facebook_service?: PostingServicePublishProvider;
    tiktok_service?: PostingServicePublishProvider;
  } & Partial<Record<ExecutionProviderId, ExecutionProvider>>;
}

/** The posting service's three, where a test hands its own in. */
function servicesOf(given: DueRunOptions["providers"]) {
  return {
    ...(given?.instagram_service ? { instagram_service: given.instagram_service } : {}),
    ...(given?.facebook_service ? { facebook_service: given.facebook_service } : {}),
    ...(given?.tiktok_service ? { tiktok_service: given.tiktok_service } : {}),
  };
}

function errorText(error: unknown): string {
  return logSafeError(error).error_message;
}

/** What makes an approval due. Asked for the list, and again right before each one runs. */
function dueNow(at: string) {
  return and(
    eq(proposals.status, "approved"),
    isNotNull(proposals.execute_not_before),
    lte(proposals.execute_not_before, at),
    // Never run before — or failed only because it was held (P3-24b/c).
    or(
      isNull(executions.id),
      and(
        eq(executions.status, "failed"),
        isNotNull(executions.held_for),
        // A hold that named a wait is left alone until then (review 2026-10-23, #16).
        or(isNull(executions.held_until), lte(executions.held_until, at)),
      ),
    ),
  );
}

/**
 * Is it still due? The list is read once and a long campaign can take a while,
 * so another run may have taken this one meanwhile. One that it left failed
 * must not be tried again from our older list: it may have gone through.
 */
async function stillDue(proposalId: string, at: string): Promise<boolean> {
  const rows = await db
    .select({ id: proposals.id })
    .from(proposals)
    .leftJoin(executions, eq(executions.proposal_id, proposals.id))
    .where(and(eq(proposals.id, proposalId), dueNow(at)));
  return rows.length > 0;
}

/** The cron's body: sweep expiry, then run everything that is due. Never throws for one proposal. */
export async function runDueExecutions(opts: DueRunOptions = {}): Promise<DueRunSummary> {
  const now = opts.now ?? (() => new Date());
  const summary: DueRunSummary = {
    expired: 0,
    due: 0,
    executed: 0,
    failed: 0,
    refused: 0,
    halted: 0,
    paused: 0,
    unroutable: 0,
    reconciled: { checked: 0, published: 0, not_sent: 0, uncertain: 0 },
    resumed: [],
    reclaimed_campaigns: 0,
    reclaimed_ad_builds: 0,
    outcomes: [],
  };

  summary.expired = await expireAllDueProposals(now(), opts.store);
  // A rule typed since reaches everything that waits, not only what is due now.
  await lookAtRules({
    now: now(),
    ...(opts.profileId ? { profileId: opts.profileId } : {}),
    ...(opts.limitLlm ? { limitLlm: opts.limitLlm } : {}),
    ...(opts.providers ? { through: servicesOf(opts.providers) } : {}),
  });
  summary.resumed = await resumeAfterReconnect(
    opts.profileId ? { accountId: await accountOf(opts.profileId) } : {},
  );
  // P4-15: a campaign run that died mid-send is held, so it is selected below.
  summary.reclaimed_campaigns = await reclaimStaleCampaignRuns(now());
  // P3-54: an ad build that died between two creates resumes from its journal, never twice.
  summary.reclaimed_ad_builds = await reclaimStaleAdBuilds(now());
  summary.reconciled = await reconcilePublishing({
    now,
    ...(opts.profileId ? { profileId: opts.profileId } : {}),
    ...(opts.providers?.meta_publish ? { provider: opts.providers.meta_publish } : {}),
    ...(opts.providers?.tiktok_publish ? { tiktokProvider: opts.providers.tiktok_publish } : {}),
    ...(opts.providers?.instagram_publish
      ? { instagramProvider: opts.providers.instagram_publish }
      : {}),
    serviceProviders: servicesOf(opts.providers),
  });

  const conditions = [dueNow(now().toISOString())];
  if (opts.profileId) conditions.push(eq(proposals.profile_id, opts.profileId));

  const rows = await db
    .select({ proposal: proposals, account_id: businessProfiles.account_id })
    .from(proposals)
    .innerJoin(businessProfiles, eq(businessProfiles.id, proposals.profile_id))
    .leftJoin(executions, eq(executions.proposal_id, proposals.id))
    .where(and(...conditions))
    .orderBy(proposals.execute_not_before, proposals.created_at);
  summary.due = rows.length;

  for (const { proposal, account_id } of rows) {
    if (!(await stillDue(proposal.id, now().toISOString()))) continue;
    const outcome = await runOne(proposal, account_id, opts);
    summary.outcomes.push(outcome);
    summary[outcome.result] += 1;
    console.log(
      JSON.stringify({
        event: "execute_due",
        account_id,
        profile_id: proposal.profile_id,
        proposal_id: proposal.id,
        module: proposal.module,
        result: outcome.result,
        detail: outcome.detail,
      }),
    );
  }

  console.log(
    JSON.stringify({
      event: "execute_due_run",
      expired: summary.expired,
      due: summary.due,
      executed: summary.executed,
      failed: summary.failed,
      refused: summary.refused,
      halted: summary.halted,
      paused: summary.paused,
      unroutable: summary.unroutable,
      reconciled: summary.reconciled,
      resumed: summary.resumed.length,
      reclaimed_campaigns: summary.reclaimed_campaigns,
      reclaimed_ad_builds: summary.reclaimed_ad_builds,
    }),
  );
  return summary;
}

const PAUSED_DETAIL = {
  meta_publish: "The Meta publishing connection is paused",
  meta_ads: "The Meta ad connection is paused",
  tiktok_publish: "The TikTok posting connection is paused",
  instagram_publish: "The Instagram sign-in is paused",
  instagram_service: "Instagram through the posting service is paused",
  facebook_service: "Facebook through the posting service is paused",
  tiktok_service: "TikTok through the posting service is paused",
  shopify_write: "The Shopify store-changes connection is paused",
} as const;

async function accountOf(profileId: string): Promise<string> {
  const [row] = await db
    .select({ account_id: businessProfiles.account_id })
    .from(businessProfiles)
    .where(eq(businessProfiles.id, profileId));
  return row?.account_id ?? "00000000-0000-0000-0000-000000000000";
}

/**
 * What the runner would run for this proposal: its plan, the reason it can't
 * be routed now, or null when no planner knows it. Reads only. Also asked by
 * the assistant before anything is approved (lib/assistant/showing.ts), so
 * "would this leave ScaleX" and "what leaves" have the one answer.
 */
export async function planFor(
  proposal: ProposalRow,
): Promise<{ plan: DispatchPlan } | { unroutable: string } | null> {
  const prebound = preboundPlan(proposal);
  if (prebound) return { plan: prebound };
  if (isPublishProposal(proposal.action)) return publishPlan(proposal);
  const plan =
    campaignPlanFor(proposal) ??
    purchaseOrderPlanFor(proposal) ??
    poCancellationPlanFor(proposal) ??
    followUpPlanFor(proposal) ??
    googleReplyPlanFor(proposal) ??
    socialReplyPlanFor(proposal) ??
    hoursPlanFor(proposal) ??
    presencePlanFor(proposal);
  if (plan) return { plan };
  const shop = shopPlanFor(proposal);
  if (shop) return shop;
  return isAdProposal(proposal) ? adsPlan(proposal) : null;
}

/** Whether anything outside ScaleX would change once it is approved. A site change has its own path. */
export async function isRouted(proposal: ProposalRow): Promise<boolean> {
  return proposal.module === "site" || (await planFor(proposal)) !== null;
}

async function runOne(
  proposal: ProposalRow,
  accountId: string,
  opts: DueRunOptions,
): Promise<DueOutcome> {
  const base = {
    proposal_id: proposal.id,
    profile_id: proposal.profile_id,
    account_id: accountId,
    module: proposal.module,
  };

  // The stop, before anything is even planned. The engine checks it
  // again; skipping here keeps a halted account's journal quiet.
  if (await isHalted(accountId)) {
    return { ...base, result: "halted", detail: "the emergency stop is on" };
  }

  try {
    const found = await planFor(proposal);
    if (found !== null && "unroutable" in found) {
      return { ...base, result: "unroutable", detail: `${found.unroutable}: left approved` };
    }
    const plan = found?.plan ?? null;
    if (plan && isPausableProvider(plan.provider)) {
      // P3-24b: nothing retries on a paused connection until the reconnect.
      const conn = await activeExecutionConnection(accountId, plan.provider);
      if (conn?.status === "paused") {
        if (plan.provider !== "meta_ads") {
          await holdQueuedForPausedConnection(accountId, conn.id, plan.provider);
        }
        return {
          ...base,
          result: "paused",
          detail: `${PAUSED_DETAIL[plan.provider]}. ${conn.last_error ?? "Reconnect it on Connected platforms."} Nothing was sent.`,
        };
      }
    }
    if (plan) {
      const execution = await executeProposal({
        proposalId: proposal.id,
        provider: opts.providers?.[plan.provider] ?? executionProvider(plan.provider),
        op: plan.op,
        params: plan.params,
        ...(opts.sleep ? { sleep: opts.sleep } : {}),
        ...(opts.now ? { now: opts.now } : {}),
        ...(opts.limitLlm ? { limitLlm: opts.limitLlm } : {}),
      });
      return execution.status === "succeeded"
        ? { ...base, result: "executed", detail: `${plan.provider}.${plan.op}` }
        : { ...base, result: "failed", detail: execution.error ?? execution.status };
    }
    if (proposal.module === "site") {
      const outcome = await applySiteChange({
        proposalId: proposal.id,
        ...(opts.sleep ? { sleep: opts.sleep } : {}),
      });
      if (outcome.rolled_back) {
        return {
          ...base,
          result: "failed",
          detail: `rolled back: ${outcome.health.reasons.join("; ")}`,
        };
      }
      return outcome.execution.status === "succeeded"
        ? { ...base, result: "executed", detail: "site.apply_site_change" }
        : {
            ...base,
            result: "failed",
            detail: outcome.execution.error ?? outcome.execution.status,
          };
    }
    return {
      ...base,
      result: "unroutable",
      detail: `no executor knows how to run a "${proposal.module}" proposal: left approved for a human`,
    };
  } catch (error) {
    if (error instanceof ExecutionRefused) {
      return {
        ...base,
        result: error.code === "halted" ? "halted" : "refused",
        detail: `${error.code}: ${error.message}`,
      };
    }
    if (error instanceof SiteChangeError) {
      return { ...base, result: "refused", detail: error.message };
    }
    return { ...base, result: "failed", detail: errorText(error) };
  }
}
