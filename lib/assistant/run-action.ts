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
//
// Since 2026-12-28 what leaves ScaleX waits for the owner's press (TASKS-TEDI
// 126, specs/lex-shows-v1.md): `after` isn't run for it, an email is only
// written (`draft`), a review reply is only handed back (`reply`), and
// lib/assistant/showing.ts carries it out on the press with the same steps.

import type { Role } from "../auth/role-actions";
import type { AppLocale } from "../i18n/locales";
import type { ProposalRow } from "../proposals/service";
import type { LimitLlm } from "../proposals/hard-limits";
import type { ActionRunner } from "./actions";
import { SENTENCE_RUNNERS } from "./sentence-actions";
import { lessAds, subjectFromBody, subjectIn, wantsLessAds } from "./sentence-parse";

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
  /**
   * What leaves ScaleX is shown first and waits for the press. Omitted, it
   * waits: a caller has to say that the owner turned the showing off.
   */
  showFirst?: boolean;
  locale: AppLocale;
  now: Date;
  limitLlm?: LimitLlm;
}

export interface AfterApproval {
  notes: Say[];
  /** Exact text shown back (an email, a change), never translated. */
  show: string[];
}

/** Emails written, and nothing more: not approved, not sent. */
export interface Drafted {
  emails: { proposal_id: string; subject: string }[];
  notes: Say[];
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
  /** The first half of `after` alone, for emails: written, and stopped there. */
  draft?: (approvedIds: readonly string[]) => Promise<Drafted>;
  /** A review reply written and not posted. It has no proposal before the press. */
  reply?: { review_id: string; words: string } | { reply_id: string };
  /** A setting already changed on the words, so the page can show it. */
  made?: { slot: string; line: Say };
}

export type RunAction = (ctx: RunContext) => Promise<ActionRunOutcome>;
export type ActionRunners = Record<ActionRunner, RunAction>;

const none = (): ActionRunOutcome => ({ created: [], blocked: [] });
const lim = (ctx: RunContext) => (ctx.limitLlm ? { limitLlm: ctx.limitLlm } : {});
export const failedSay = (error: unknown): Say => ({
  key: "lex.do.failed",
  values: { why: error instanceof Error ? error.message : "something went wrong" },
});

interface WrittenEmail {
  subject: string;
  body: string;
  body_sha256: string;
}
/** The exact email the owner read: its subject, and the body by its hash. */
export interface ExactEmail {
  profileId: string;
  proposalId: string;
  userId: string;
  subject: string;
  bodySha256: string;
}
interface EmailPath {
  write: (ctx: RunContext, id: string) => Promise<WrittenEmail | null>;
  /** The owner's yes to exactly this email; it throws when the body isn't that one any more. */
  approve: (email: ExactEmail) => Promise<unknown>;
  send: (email: ExactEmail) => Promise<{ result: string; message: string }>;
}

/**
 * A pipeline follow-up. Written: its email, under a subject (the one the
 * owner named, else the body's first sentence). Sent: approved as exactly
 * that email, then through the engine.
 */
export const FOLLOW_UP_EMAIL: EmailPath = {
  write: async (ctx, id) => {
    const { draftFollowUp, followUpsFor } = await import("../pipeline/followups");
    await draftFollowUp(id, { expectedProfileId: ctx.profileId, ...lim(ctx) });
    const state = (await followUpsFor(ctx.profileId)).find((f) => f.proposal_id === id);
    if (!state?.draft || !state.body_sha256) return null;
    const { body } = state.draft;
    return {
      subject: subjectIn(ctx.text) ?? subjectFromBody(body),
      body,
      body_sha256: state.body_sha256,
    };
  },
  approve: async (email) => (await import("../pipeline/followup-send")).approveFollowUpEmail(email),
  send: async ({ profileId, proposalId }) =>
    (await import("../pipeline/followup-send")).sendFollowUpNow({ profileId, proposalId }),
};

/** A customer email campaign: the same, through the campaign sender. */
export const CAMPAIGN_EMAIL: EmailPath = {
  write: async (ctx, id) => {
    const { draftCampaign, campaignDraftFor } = await import("../crm/campaign-draft");
    const { campaignSendView } = await import("../crm/campaign-send");
    const { eq } = await import("drizzle-orm");
    const { db } = await import("../../db");
    const { proposals } = await import("../../db/schema");
    await draftCampaign(id, { expectedProfileId: ctx.profileId, ...lim(ctx) });
    const draft = await campaignDraftFor(id);
    const [row] = await db.select().from(proposals).where(eq(proposals.id, id));
    if (!draft || !row) return null;
    const view = await campaignSendView(row, ctx.accountId);
    if (!view.body_sha256) return null;
    return {
      subject: subjectIn(ctx.text) ?? subjectFromBody(draft.body),
      body: draft.body,
      body_sha256: view.body_sha256,
    };
  },
  approve: async (email) => (await import("../crm/campaign-send")).approveCampaignEmail(email),
  send: async ({ profileId, proposalId }) =>
    (await import("../crm/campaign-send")).sendCampaignNow({ profileId, proposalId }),
};

/** The two steps a runner hands back for emails: only write them, or write and send them. */
function emailSteps(
  ctx: RunContext,
  path: EmailPath,
): Required<Pick<ActionRunOutcome, "after" | "draft">> {
  return {
    draft: async (ids) => {
      const out: Drafted = { emails: [], notes: [] };
      for (const id of ids) {
        try {
          const email = await path.write(ctx, id);
          if (email) out.emails.push({ proposal_id: id, subject: email.subject });
        } catch (error) {
          out.notes.push(failedSay(error));
        }
      }
      return out;
    },
    after: async (ids) => {
      const out: AfterApproval = { notes: [], show: [] };
      for (const id of ids) {
        try {
          const email = await path.write(ctx, id);
          if (!email) continue;
          const exact: ExactEmail = {
            profileId: ctx.profileId,
            proposalId: id,
            userId: ctx.userId as string,
            subject: email.subject,
            bodySha256: email.body_sha256,
          };
          await path.approve(exact);
          out.show.push(`${email.subject}\n${email.body}`);
          const sent = await path.send(exact);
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
    },
  };
}

const campaignOf = (p: ProposalRow): string => {
  const detail = (p.action as { detail?: { campaign_name?: unknown } } | null)?.detail;
  return typeof detail?.campaign_name === "string" ? detail.campaign_name : "";
};

/**
 * Pure: of the ad changes just drafted, the ones the sentence asked for. "Pause
 * the losing ad" never takes a raise with it on the owner's word: the others
 * stay in the queue, and the reply says so.
 */
export function adChangesAsked(
  text: string,
  drafted: readonly ProposalRow[],
  /** Every ad change still waiting, the ones just drafted among them or not. */
  pending: readonly ProposalRow[] = [],
): ActionRunOutcome {
  const all = [...drafted, ...pending.filter((p) => !drafted.some((d) => d.id === p.id))];
  const cuts = all.filter(
    (p) => (p.action as { kind?: unknown } | null)?.kind === "paid_ads_decrease_or_pause",
  );
  const asked = lessAds(text, cuts, campaignOf);
  if (asked === null) return { created: [...drafted], blocked: [] };
  const created = asked === "which" ? [] : [...asked];
  const aside = drafted.filter((p) => !created.some((c) => c.id === p.id)).length;
  return {
    created,
    blocked: [],
    notes: [
      ...(asked === "which"
        ? [
            {
              key: "lex.do.which",
              values: { options: cuts.slice(0, 6).map(campaignOf).join("; ") },
            },
          ]
        : created.length === 0
          ? [{ key: "lex.nothing" }]
          : []),
      ...(aside > 0 ? [{ key: "lex.queued", values: { count: aside } }] : []),
    ],
  };
}

/** The live runners, imported lazily so the chat loads no module it doesn't use. */
export const LIVE_ACTION_RUNNERS: ActionRunners = {
  ...SENTENCE_RUNNERS,
  ad_changes: async (ctx) => {
    const { proposeAdChanges } = await import("../ads/proposals");
    const run = await proposeAdChanges(ctx.profileId, lim(ctx));
    // With the word off everything drafted goes to the queue, as it always did.
    if (!ctx.onWord || !wantsLessAds(ctx.text)) return { created: run.created, blocked: [] };
    // One drafted on an earlier day is not drafted twice: it is taken from the queue.
    const { and, eq } = await import("drizzle-orm");
    const { db } = await import("../../db");
    const { proposals } = await import("../../db/schema");
    const { ADS_MODULE } = await import("../ads/proposals");
    const pending = await db
      .select()
      .from(proposals)
      .where(
        and(
          eq(proposals.profile_id, ctx.profileId),
          eq(proposals.module, ADS_MODULE),
          eq(proposals.status, "pending"),
        ),
      );
    return adChangesAsked(ctx.text, run.created, pending);
  },
  deal_followups: async (ctx) => {
    const { proposeFollowUps } = await import("../pipeline/followups");
    const run = await proposeFollowUps(ctx.profileId, lim(ctx));
    return {
      created: run.created,
      blocked: run.blocked,
      ...emailSteps(ctx, FOLLOW_UP_EMAIL),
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
      ...emailSteps(ctx, CAMPAIGN_EMAIL),
    };
  },
  abandoned_carts: async (ctx) => {
    const { proposeFromSegments } = await import("../crm/segment-proposals");
    const run = await proposeFromSegments(ctx.profileId, { ...lim(ctx), only: "abandoned_cart" });
    return {
      created: run.created,
      blocked: run.blocked,
      ...emailSteps(ctx, CAMPAIGN_EMAIL),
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
