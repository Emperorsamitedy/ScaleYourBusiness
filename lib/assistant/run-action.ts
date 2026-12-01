// Starting an action from the chat — TASKS-LEX.md LX-3, LX-6..8.
//
// Each runner calls the module's OWN functions, the ones its screen's
// buttons call. So a proposal Lex starts is the same row the screen would
// make: the same dedupe, the same hard-limit check (rule 14), the same
// arithmetic, the same module and kind, and so the same route through the
// due runner and the engine once a person approves it, or the ladder at
// station 4 (D21).
//
// A runner reads what it needs from the owner's sentence (sentence-parse.ts)
// and asks back for anything missing, never guessing. It may hand back an
// `after` step: what the screen's second button does once the proposal is
// approved (send the exact email, apply the site change, send the order).
// The chat runs `after` only for proposals approved on the owner's own
// word (LX-O1); otherwise the screen's buttons stay where they were.

import type { Role } from "../auth/role-actions";
import type { AppLocale } from "../i18n/locales";
import type { ProposalRow } from "../proposals/service";
import type { LimitLlm } from "../proposals/hard-limits";
import type { ActionRunner } from "./actions";
import { SENTENCE_RUNNERS } from "./sentence-actions";
import { subjectFromBody, subjectIn } from "./sentence-parse";

/** A sentence for the reply, as a chat.lex message key and its values. */
export interface Say {
  key: string;
  values?: Record<string, string | number>;
}

/** What the owner's sentence and session give a runner. */
export interface RunContext {
  profileId: string;
  accountId: string;
  /** The owner's own words. */
  text: string;
  role: Role;
  userId: string | null;
  /** Whether the owner's words are the approval (LX-O1). */
  onWord: boolean;
  locale: AppLocale;
  now: Date;
  limitLlm?: LimitLlm;
}

export interface AfterApproval {
  notes: Say[];
  /** Exact text shown back (an email, a change), never translated. */
  show: string[];
}

export interface ActionRunOutcome {
  created: ProposalRow[];
  blocked: ProposalRow[];
  /** A question back: something the sentence didn't say, or more than one thing matched. */
  ask?: Say;
  /** Sentences for the reply that aren't a question. */
  notes?: Say[];
  /** Exact text shown back before or as it runs. */
  show?: string[];
  /** The screen's second step, for proposals approved on the owner's word. */
  after?: (approvedIds: readonly string[]) => Promise<AfterApproval>;
}

export type RunAction = (ctx: RunContext) => Promise<ActionRunOutcome>;
export type ActionRunners = Record<ActionRunner, RunAction>;

const none = (): ActionRunOutcome => ({ created: [], blocked: [] });
const lim = (ctx: RunContext) => (ctx.limitLlm ? { limitLlm: ctx.limitLlm } : {});
export const failedSay = (error: unknown): Say => ({
  key: "lex.do.failed",
  values: { why: error instanceof Error ? error.message : "something went wrong" },
});

/**
 * A pipeline follow-up, approved on the word: its email drafted, approved
 * under a subject (the one the owner named, else the body's first
 * sentence), sent through the engine, and shown back exactly.
 */
async function followUpEmails(ctx: RunContext, ids: readonly string[]): Promise<AfterApproval> {
  const out: AfterApproval = { notes: [], show: [] };
  const { draftFollowUp, followUpsFor } = await import("../pipeline/followups");
  const { approveFollowUpEmail, sendFollowUpNow } = await import("../pipeline/followup-send");
  for (const id of ids) {
    try {
      await draftFollowUp(id, { expectedProfileId: ctx.profileId, ...lim(ctx) });
      const state = (await followUpsFor(ctx.profileId)).find((f) => f.proposal_id === id);
      if (!state?.draft || !state.body_sha256) continue;
      const subject = subjectIn(ctx.text) ?? subjectFromBody(state.draft.body);
      await approveFollowUpEmail({
        profileId: ctx.profileId,
        proposalId: id,
        userId: ctx.userId as string,
        subject,
        bodySha256: state.body_sha256,
      });
      out.show.push(`${subject}\n${state.draft.body}`);
      const sent = await sendFollowUpNow({ profileId: ctx.profileId, proposalId: id });
      out.notes.push(
        sent.result === "sent"
          ? { key: "lex.do.sent" }
          : { key: "lex.do.held", values: { why: sent.message } },
      );
    } catch (error) {
      out.notes.push(failedSay(error));
    }
  }
  return out;
}

/** A customer email campaign, approved on the word: the same, through the campaign sender. */
async function campaignEmails(ctx: RunContext, ids: readonly string[]): Promise<AfterApproval> {
  const out: AfterApproval = { notes: [], show: [] };
  const { draftCampaign, campaignDraftFor } = await import("../crm/campaign-draft");
  const { approveCampaignEmail, campaignSendView, sendCampaignNow } =
    await import("../crm/campaign-send");
  const { eq } = await import("drizzle-orm");
  const { db } = await import("../../db");
  const { proposals } = await import("../../db/schema");
  for (const id of ids) {
    try {
      await draftCampaign(id, { expectedProfileId: ctx.profileId, ...lim(ctx) });
      const draft = await campaignDraftFor(id);
      const [row] = await db.select().from(proposals).where(eq(proposals.id, id));
      if (!draft || !row) continue;
      const view = await campaignSendView(row, ctx.accountId);
      if (!view.body_sha256) continue;
      const subject = subjectIn(ctx.text) ?? subjectFromBody(draft.body);
      await approveCampaignEmail({
        profileId: ctx.profileId,
        proposalId: id,
        userId: ctx.userId as string,
        subject,
        bodySha256: view.body_sha256,
      });
      out.show.push(`${subject}\n${draft.body}`);
      const sent = await sendCampaignNow({ profileId: ctx.profileId, proposalId: id });
      out.notes.push(
        sent.result === "sent"
          ? { key: "lex.do.sent" }
          : { key: "lex.do.held", values: { why: sent.message } },
      );
    } catch (error) {
      out.notes.push(failedSay(error));
    }
  }
  return out;
}

/** The live runners, imported lazily so the chat loads no module it doesn't use. */
export const LIVE_ACTION_RUNNERS: ActionRunners = {
  ...SENTENCE_RUNNERS,
  ad_changes: async (ctx) => {
    const { proposeAdChanges } = await import("../ads/proposals");
    const run = await proposeAdChanges(ctx.profileId, lim(ctx));
    return { created: run.created, blocked: [] };
  },
  deal_followups: async (ctx) => {
    const { proposeFollowUps } = await import("../pipeline/followups");
    const run = await proposeFollowUps(ctx.profileId, lim(ctx));
    return {
      created: run.created,
      blocked: run.blocked,
      after: (ids) => followUpEmails(ctx, ids),
    };
  },
  reorders: async (ctx) => {
    const { proposeReorders } = await import("../stock/reorder");
    const run = await proposeReorders(ctx.profileId, lim(ctx));
    return { created: run.created, blocked: run.blocked };
  },
  clearance: async (ctx) => {
    const { proposeClearance } = await import("../stock/propose");
    const run = await proposeClearance(ctx.profileId, lim(ctx));
    return { created: run.created, blocked: run.blocked };
  },
  hours_trials: async (ctx) => {
    const { proposeHoursTrials } = await import("../hours/trials");
    const run = await proposeHoursTrials(ctx.profileId, lim(ctx));
    return { created: run.created, blocked: [] };
  },
  customer_emails: async (ctx) => {
    const { proposeFromSegments } = await import("../crm/segment-proposals");
    const run = await proposeFromSegments(ctx.profileId, lim(ctx));
    return {
      created: run.created,
      blocked: run.blocked,
      after: (ids) => campaignEmails(ctx, ids),
    };
  },
  abandoned_carts: async (ctx) => {
    const { proposeFromSegments } = await import("../crm/segment-proposals");
    const run = await proposeFromSegments(ctx.profileId, { ...lim(ctx), only: "abandoned_cart" });
    return {
      created: run.created,
      blocked: run.blocked,
      after: (ids) => campaignEmails(ctx, ids),
    };
  },
  margin_review: async (ctx) => {
    const { proposeMarginReview } = await import("../proposals/margin-review");
    const run = await proposeMarginReview(ctx.profileId, lim(ctx));
    if (run.status === "created") return { created: [run.proposal], blocked: [] };
    if (run.status === "blocked") return { created: [], blocked: [run.proposal] };
    return none();
  },
};
