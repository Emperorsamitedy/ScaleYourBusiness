// Starting a "module" action from the chat — TASKS-LEX.md LX-3.
//
// Each runner calls the module's OWN proposer, the one its screen's button
// calls through POST "proposals.generate". So a proposal Lex starts is the
// same row the screen would make: the same dedupe, the same hard-limit check
// (rule 14), the same arithmetic, the same module and kind, and so the same
// route through the due runner and the engine once a person approves it, or
// the ladder at station 4 (D21). Nothing here approves or executes.

import type { ProposalRow } from "../proposals/service";
import type { LimitLlm } from "../proposals/hard-limits";
import type { ActionRunner } from "./actions";

export interface ActionRunOutcome {
  created: ProposalRow[];
  blocked: ProposalRow[];
}

export type ActionRunners = Record<
  ActionRunner,
  (profileId: string, opts: { limitLlm?: LimitLlm }) => Promise<ActionRunOutcome>
>;

const none = (): ActionRunOutcome => ({ created: [], blocked: [] });

/** The live runners, imported lazily so the chat loads no module it doesn't use. */
export const LIVE_ACTION_RUNNERS: ActionRunners = {
  ad_changes: async (profileId, opts) => {
    const { proposeAdChanges } = await import("../ads/proposals");
    const run = await proposeAdChanges(profileId, opts);
    return { created: run.created, blocked: [] };
  },
  deal_followups: async (profileId, opts) => {
    const { proposeFollowUps } = await import("../pipeline/followups");
    const run = await proposeFollowUps(profileId, opts);
    return { created: run.created, blocked: run.blocked };
  },
  reorders: async (profileId, opts) => {
    const { proposeReorders } = await import("../stock/reorder");
    const run = await proposeReorders(profileId, opts);
    return { created: run.created, blocked: run.blocked };
  },
  clearance: async (profileId, opts) => {
    const { proposeClearance } = await import("../stock/propose");
    const run = await proposeClearance(profileId, opts);
    return { created: run.created, blocked: run.blocked };
  },
  hours_trials: async (profileId, opts) => {
    const { proposeHoursTrials } = await import("../hours/trials");
    const run = await proposeHoursTrials(profileId, opts);
    return { created: run.created, blocked: [] };
  },
  customer_emails: async (profileId, opts) => {
    const { proposeFromSegments } = await import("../crm/segment-proposals");
    const run = await proposeFromSegments(profileId, opts);
    return { created: run.created, blocked: run.blocked };
  },
  abandoned_carts: async (profileId, opts) => {
    const { proposeFromSegments } = await import("../crm/segment-proposals");
    const run = await proposeFromSegments(profileId, { ...opts, only: "abandoned_cart" });
    return { created: run.created, blocked: run.blocked };
  },
  margin_review: async (profileId, opts) => {
    const { proposeMarginReview } = await import("../proposals/margin-review");
    const run = await proposeMarginReview(profileId, opts);
    if (run.status === "created") return { created: [run.proposal], blocked: [] };
    if (run.status === "blocked") return { created: [], blocked: [run.proposal] };
    return none();
  },
};
