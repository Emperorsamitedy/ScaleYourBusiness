// What Lex shows and what the press does — specs/lex-shows-v1.md section 7
// (TASKS-TEDI 126; the owner, 2026-12-28). The contract is ./show.
//
// Everything that leaves ScaleX is drafted, kept here in one row of
// assistant_changes (kind "do.<runner>"), and stops. The row holds what is
// on screen and its stamp. Nothing in this file runs on a message: only
// pressShown carries anything out, and only for the stamp it was shown with.
//
//   storeWaiting   keeps a drafted action; a newer one for the same thing
//                  takes its place
//   viewsOf        rows of the thread as the bar draws them, read from the
//                  proposal and the execution, never from the row alone
//   pressShown     role, session, the draft worked out again, one claim, then
//                  the module's own path with every guard inside it
//   undoShown      the engine's own undo, where it kept what it needs
//
// Two presses: the claim is one conditional UPDATE on the row's status and
// stamp, so the second finds it taken and reads what was done. A server that
// stopped between the claim and the yes leaves a row with nothing approved
// behind it; after two minutes it waits for the press again. An execution
// nobody could confirm is never offered a second one.
//
// There is no way in from a customer's words: rows are made by postMessage
// (lib/chat/service) from a signed-in person's own message, and by nothing
// else (LX-O7).

import { createHash } from "node:crypto";
import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { db } from "../../db";
import {
  assistantChanges,
  businessProfiles,
  contacts,
  contentItems,
  dealFollowups,
  deals,
  executions,
  proposals,
  supportReplies,
} from "../../db/schema";
import type { Role, RoleAction } from "../auth/role-actions";
import { refusalFor, roleAllows } from "../auth/role-actions";
import { formatMoney } from "../core/currency-table";
import { logSafeError } from "../core/log-safe";
import type { Money } from "../core/money";
import { sessionDRealWritesOn } from "../env";
import type { Hold } from "../execution/outlook";
import { holdWords } from "../execution/outlook";
import { practisedOf } from "../execution/practice";
import type { AppLocale } from "../i18n/locales";
import { ruleHeldIn } from "../watch/line";
import type { TikTokShown } from "../content/tiktok-card";
import { tiktokSettingsLine } from "../content/tiktok-card";
import { isPublishProposal } from "../content/publish";
import { trFor } from "../i18n/server-tr";
import type { Tr } from "../i18n/tr";
import { approveProposal } from "../proposals/service";
import type { ProposalRow } from "../proposals/service";
import { canonicalJson } from "../purchasing/po";
import { SUPPORT_WORDS, outcomeNoteWords, supportErrorWords } from "../support-desk/words";
import type { ActionRunner } from "./actions";
import { entryFor } from "./catalogue";
import type { AssistantChangeRow } from "./changes";
import { ChangeError, confirmChange, listChanges } from "./changes";
import type { ChangeKind } from "./kinds";
import { rulesToWeigh } from "../proposals/rules-to-weigh";
import { approveOnWord, lexActsOn, mayApproveOnWord, rulesLine } from "./on-word";
import type { Say } from "./run-action";
import type { ExactAmount, ShowExact, ShowSubject, ShowState, ShowingView } from "./show";
import {
  SHOW_RULES,
  actionRowKind,
  isActionRunner,
  leavesScaleX,
  missingExact,
  placeFor,
  sameAsShown,
  subjectOfRow,
  undoable,
} from "./show";

/** A claim older than this with nothing approved behind it waits for the press again. */
export const CLAIM_MS = 2 * 60_000;
/** An execution still running after this is one nobody can answer for. */
const RUN_MS = 15 * 60_000;
/** Where each recipient's own unsubscribe link goes when the email is sent. */
const LINK_SLOT = "{{unsubscribe_url}}";

/* ── the draft: what is on screen, before it is worded for its reader ── */

/** Words as they are, or a chat.lex message said in the reader's language. */
export type Text = string | Say;
export type When = { at: string; zone: string } | { day: string };

export interface DraftExact {
  to: Text | null;
  where: Text | null;
  when: When | null;
  subject: string | null;
  text: string | null;
  amount: ExactAmount | null;
  /** A TikTok post through the posting service: its settings, read from the piece. Only there. */
  tiktok?: TikTokShown;
}

export interface Draft {
  slot: string | null;
  line: Text;
  now: string | null;
  next: string | null;
  exact: DraftExact | null;
  /** What goes out and can't be read in the parts: a post's photo and settings, an email's body hash. */
  pin: string | null;
}

/** What an action's row keeps (assistant_changes.payload). */
export interface ActionPayload {
  utterance_id: string;
  proposal_id?: string;
  review_id?: string;
  /** An answer to a comment or a message (support_replies); its words are read from there. */
  reply_id?: string;
  /** A review reply's words, as they will be posted. */
  words?: string;
  /** An email's subject line. */
  subject?: string;
  leaves: boolean;
  draft: Draft;
}

/**
 * Pure: the hash of exactly what is on screen. It is taken before the words
 * are put in the reader's language, so the same draft has the same stamp for
 * everyone who reads it.
 */
export function stampOf(
  subject: ShowSubject,
  draft: Draft,
  /** The owner's own rules shown with it. */
  rules: readonly string[] = [],
): string {
  return createHash("sha256")
    .update(canonicalJson({ subject, ...draft, ...(rules.length > 0 ? { rules } : {}) }))
    .digest("hex");
}

const actionPayload = (row: AssistantChangeRow): ActionPayload =>
  row.payload as unknown as ActionPayload;

/** Pure: a catalogue row's own draft. Its words are the ones the card quotes. */
export function changeDraft(row: AssistantChangeRow, kind: ChangeKind): Draft {
  const { question, answer, item_id } = row.payload;
  const focus = new URLSearchParams(row.link.split("?")[1] ?? "").get("focus");
  return {
    slot: kind === "content_item" && typeof item_id === "string" ? item_id : focus,
    line: row.summary,
    now: row.current_text,
    next: row.proposed_text,
    exact:
      kind === "knowledge_answer" && typeof answer === "string"
        ? {
            to: null,
            where: { key: "lex.shown.where.assistant" },
            when: null,
            subject: null,
            text: `${String(question ?? "")}\n${answer}`.trim(),
            amount: null,
          }
        : null,
    pin: null,
  };
}

/* ── drafting an action, from what is stored now ── */

interface DraftInput {
  profileId: string;
  accountId: string;
  /** null for a review reply: it has no proposal before the press. */
  proposal: ProposalRow | null;
  review_id?: string;
  reply_id?: string;
  words?: string;
  subject?: string;
}
type Drafter = (input: DraftInput) => Promise<{ draft: Draft; leaves: boolean } | null>;

interface Detail {
  [key: string]: unknown;
}
const detailOf = (p: ProposalRow): Detail =>
  ((p.action as { detail?: Detail } | null)?.detail ?? {}) as Detail;
const summaryOf = (p: ProposalRow): string => {
  const s = (p.action as { summary?: unknown } | null)?.summary;
  return typeof s === "string" ? s : "";
};
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v : null);
const isMoney = (v: unknown): v is Money =>
  typeof v === "object" &&
  v !== null &&
  Number.isSafeInteger((v as Money).amount_minor) &&
  typeof (v as Money).currency === "string";

const EMPTY: DraftExact = {
  to: null,
  where: null,
  when: null,
  subject: null,
  text: null,
  amount: null,
};
const addressed = (name: string | null, email: string) => (name ? `${name} <${email}>` : email);

/** One that changes nothing outside: its own summary, and no exact parts. */
const inside = (p: ProposalRow) => ({
  leaves: false,
  draft: { slot: p.id, line: summaryOf(p), now: null, next: null, exact: null, pin: null },
});

const insideOnly: Drafter = async ({ proposal }) => (proposal ? inside(proposal) : null);

const followUp: Drafter = async ({ profileId, accountId, proposal, subject }) => {
  if (!proposal) return null;
  const { followUpsFor } = await import("../pipeline/followups");
  const state = (await followUpsFor(profileId)).find((f) => f.proposal_id === proposal.id);
  if (!state?.draft || !state.deal_id) return null;
  // The deal's contact as the send reads it: whoever it is now.
  const [person] = await db
    .select({ name: contacts.name, email: contacts.email })
    .from(deals)
    .innerJoin(contacts, eq(contacts.id, deals.contact_id))
    .where(
      and(
        eq(deals.id, state.deal_id),
        eq(deals.account_id, accountId),
        eq(contacts.account_id, accountId),
      ),
    );
  if (!person?.email) return null;
  const { composeFollowUp } = await import("../execution/providers/followup-email");
  const { POSTAL_ADDRESS_KEY } = await import("../crm/campaign-draft");
  const { readCurrentField } = await import("../profile/field-store");
  const { isOwnersAnswer } = await import("../core/source-ref");
  const address = await readCurrentField<string>(profileId, POSTAL_ADDRESS_KEY);
  return {
    leaves: true,
    draft: {
      slot: state.deal_id,
      line: { key: "lex.shown.line.followUp", values: { who: person.name ?? person.email } },
      now: null,
      next: null,
      exact: {
        ...EMPTY,
        to: addressed(person.name, person.email),
        subject: subject ?? null,
        // As it goes out: the name filled in, the address and the link added.
        text: composeFollowUp({
          body: state.draft.body,
          name: person.name,
          postal_address: isOwnersAnswer(address) ? (str(address.value)?.trim() ?? null) : null,
          unsubscribe_url: LINK_SLOT,
        }),
      },
      pin: state.body_sha256,
    },
  };
};

const campaign: Drafter = async ({ proposal, subject }) => {
  if (!proposal) return null;
  const { campaignDraftFor } = await import("../crm/campaign-draft");
  const { approvedRecipients } = await import("../crm/campaign-send");
  const email = await campaignDraftFor(proposal.id);
  if (!email) return null;
  const count = approvedRecipients(proposal.action).length;
  const group = str(detailOf(proposal).label);
  if (count === 0 || group === null) return null;
  return {
    leaves: true,
    draft: {
      slot: proposal.id,
      line: { key: "lex.shown.line.campaign", values: { count, group } },
      now: null,
      next: null,
      exact: {
        ...EMPTY,
        to: { key: "lex.shown.to.people", values: { count, group } },
        subject: subject ?? null,
        text: email.body,
      },
      pin: createHash("sha256").update(email.body).digest("hex"),
    },
  };
};

const reviewReply: Drafter = async ({ profileId, review_id, words }) => {
  if (!review_id || !words) return null;
  const { reviews } = await import("../../db/schema");
  const { postedWords } = await import("../review-desk/post");
  const [r] = await db
    .select({ reviewer: reviews.reviewer, stars: reviews.stars, at: reviews.reviewed_at })
    .from(reviews)
    .where(and(eq(reviews.id, review_id), eq(reviews.profile_id, profileId)));
  if (!r) return null;
  const about = [r.stars === null ? null : `${r.stars}★`, r.at?.slice(0, 10)].filter(Boolean);
  const who = [r.reviewer, about.length > 0 ? `(${about.join(", ")})` : null]
    .filter(Boolean)
    .join(" ");
  const reply = postedWords(words);
  return {
    leaves: true,
    draft: {
      slot: review_id,
      line: { key: "lex.shown.line.review", values: { who } },
      now: null,
      // Written in under the review: the page may hold another draft, or none.
      next: reply,
      exact: { ...EMPTY, to: who, where: "Google", text: reply },
      pin: null,
    },
  };
};

const socialReply: Drafter = async ({ profileId, reply_id }) => {
  if (!reply_id) return null;
  const { exactAnswer } = await import("../support-desk/social-answer");
  const a = await exactAnswer(profileId, reply_id);
  if (!a) return null;
  return {
    leaves: true,
    draft: {
      slot: a.ticket_id,
      line: {
        key: a.kind === "comment" ? "lex.shown.line.comment" : "lex.shown.line.message",
        values: { platform: a.platform },
      },
      now: null,
      next: null,
      exact: { ...EMPTY, where: a.platform, text: a.text },
      // Their newest line: once they write again, this is shown again.
      pin: a.last_in_id,
    },
  };
};

const post: Drafter = async ({ profileId, proposal }) => {
  if (!proposal) return null;
  const d = detailOf(proposal);
  const id = str(d.item_id);
  if (id === null) return null;
  const [item] = await db
    .select()
    .from(contentItems)
    .where(and(eq(contentItems.id, id), eq(contentItems.profile_id, profileId)));
  if (!item) return null;
  const { PUBLISH_PLATFORMS } = await import("../content/publish");
  const { approvedPublishHash, publishCaption } = await import("../execution/providers/meta");
  const { approvedTikTokHash } = await import("../execution/providers/tiktok");
  const platform = str(d.platform);
  const where =
    platform !== null && Object.hasOwn(PUBLISH_PLATFORMS, platform)
      ? PUBLISH_PLATFORMS[platform as keyof typeof PUBLISH_PLATFORMS].label
      : null;
  const at = str(d.publish_at);
  const { tiktokSeen } = await import("../content/tiktok-publish");
  const tiktok = (await tiktokSeen(profileId, [proposal]))[proposal.id]?.settings;
  return {
    leaves: true,
    draft: {
      slot: id,
      line: { key: "lex.shown.line.post", values: { title: item.title } },
      now: null,
      next: null,
      exact: {
        ...EMPTY,
        where,
        when: at === null ? null : { at, zone: str(d.zone) ?? "UTC" },
        text: publishCaption(item),
        ...(tiktok ? { tiktok } : {}),
      },
      // The photo and TikTok's settings go out too, and aren't in the words.
      pin: platform === "tiktok" ? approvedTikTokHash(item) : approvedPublishHash(item),
    },
  };
};

const siteChange: Drafter = async ({ proposal }) => {
  if (!proposal) return null;
  const d = detailOf(proposal);
  return {
    leaves: true,
    draft: {
      slot: proposal.id,
      line: { key: "lex.shown.line.site" },
      now: str(d.find),
      next: typeof d.replace === "string" ? d.replace : null,
      exact: { ...EMPTY, where: str(d.url), text: str(d.replace) },
      pin: null,
    },
  };
};

const order: Drafter = async ({ profileId, proposal }) => {
  if (!proposal) return null;
  const { PO_WORDS, storedOrder } = await import("../purchasing/send");
  const { poEmail, poTotals } = await import("../purchasing/po");
  const { businessCustomerLocale } = await import("../i18n/people");
  const { wordsFor } = await import("../i18n/recipient");
  const stored = storedOrder(proposal.action);
  if (!stored) return null;
  const { po, sha } = stored;
  const email = poEmail(po, await wordsFor(await businessCustomerLocale(profileId), PO_WORDS));
  const { totals, unpriced } = poTotals(po.lines);
  return {
    leaves: true,
    draft: {
      slot: proposal.id,
      line: {
        key: "lex.shown.line.order",
        values: { number: po.number, supplier: po.supplier.name },
      },
      now: null,
      next: null,
      exact: {
        ...EMPTY,
        to: addressed(po.supplier.name, po.supplier.email),
        subject: email.subject,
        text: email.text,
        amount: totals.length > 0 ? { kind: "stated", totals, unpriced } : { kind: "not_stated" },
      },
      pin: sha,
    },
  };
};

const cancellation: Drafter = async ({ profileId, proposal }) => {
  if (!proposal) return null;
  const { PO_WORDS } = await import("../purchasing/send");
  const { storedCancellation } = await import("../purchasing/cancel");
  const { poCancelEmail } = await import("../purchasing/po");
  const { businessCustomerLocale } = await import("../i18n/people");
  const { wordsFor } = await import("../i18n/recipient");
  const stored = storedCancellation(proposal.action);
  if (!stored) return null;
  const { cancellation: c, sha } = stored;
  const email = poCancelEmail(c, await wordsFor(await businessCustomerLocale(profileId), PO_WORDS));
  return {
    leaves: true,
    draft: {
      slot: c.po_proposal_id,
      line: {
        key: "lex.shown.line.cancel",
        values: { number: c.number, supplier: c.supplier.name },
      },
      now: null,
      next: null,
      exact: {
        ...EMPTY,
        to: addressed(c.supplier.name, c.supplier.email),
        subject: email.subject,
        text: email.text,
      },
      pin: sha,
    },
  };
};

const payment: Drafter = async ({ proposal }) => {
  if (!proposal) return null;
  const d = detailOf(proposal);
  const payee = str(d.payee);
  const iban = str(d.iban_masked);
  const day = str(d.execution_date);
  return {
    leaves: true,
    draft: {
      slot: proposal.id,
      line: { key: "lex.shown.line.payment", values: { payee: payee ?? "" } },
      now: null,
      next: null,
      exact: {
        ...EMPTY,
        // The account number stays masked here too; the whole one is only in the payment itself.
        to: payee === null || iban === null ? null : `${payee}, ${iban}`,
        when: day === null ? null : { day },
        text: str(d.reference),
        amount: isMoney(d.amount) ? { kind: "stated", totals: [d.amount], unpriced: 0 } : null,
      },
      pin: null,
    },
  };
};

const AD_PLATFORM: Record<string, string> = {
  meta: "Meta",
  google: "Google Ads",
  tiktok: "TikTok",
};

const adChange: Drafter = async ({ proposal }) => {
  if (!proposal) return null;
  const d = detailOf(proposal);
  // No platform is Meta: every ad proposal before the other two (lib/ads/executing).
  const platform = AD_PLATFORM[str(d.platform) ?? "meta"] ?? null;
  const name = str(d.campaign_name);
  return {
    leaves: true,
    draft: {
      slot: proposal.id,
      line: summaryOf(proposal),
      now: null,
      next: null,
      exact: {
        ...EMPTY,
        where: platform === null ? null : name === null ? platform : `${platform}, ${name}`,
        text: str(summaryOf(proposal)),
      },
      pin: null,
    },
  };
};

/** Stock and hours: it leaves when the due runner has a plan for this one (or says why not now). */
const whenRouted: Drafter = async ({ proposal }) => {
  if (!proposal) return null;
  const { planFor } = await import("../execution/due");
  const found = await planFor(proposal);
  if (found === null) return inside(proposal);
  const d = detailOf(proposal);
  const provider = "plan" in found ? found.plan.provider : null;
  const where: Text =
    provider === "shopify_write"
      ? "Shopify"
      : provider === "google_business_reviews"
        ? "Google"
        : provider === "email_campaign"
          ? { key: "lex.shown.where.email" }
          : { key: "lex.shown.where.shop" };
  const base = inside(proposal).draft;
  return {
    leaves: true,
    draft: {
      ...base,
      now: isMoney(d.before) ? formatMoney(d.before) : null,
      next: isMoney(d.after) ? formatMoney(d.after) : null,
      exact: {
        ...EMPTY,
        where,
        text: [summaryOf(proposal), str(d.what)].filter(Boolean).join("\n"),
      },
    },
  };
};

const DRAFTERS: Record<ActionRunner, Drafter> = {
  review_reply: reviewReply,
  social_reply: socialReply,
  publish_post: post,
  site_change: siteChange,
  purchase_order: order,
  cancel_order: cancellation,
  prepared_payment: payment,
  promote_station: async () => null, // it is a setting, already moved when it is shown
  ad_changes: adChange,
  deal_followups: followUp,
  reorders: insideOnly,
  clearance: whenRouted,
  hours_trials: whenRouted,
  customer_emails: campaign,
  abandoned_carts: campaign,
  margin_review: insideOnly,
};

export type DraftAction = (runner: ActionRunner, input: DraftInput) => ReturnType<Drafter>;

/** What this action is, from what is stored now. null when there is nothing whole to show. */
export const draftAction: DraftAction = (runner, input) => DRAFTERS[runner](input);

/**
 * Whether approving this proposal would have ScaleX change something outside:
 * the due runner's own answer. null when it couldn't be asked, which waits.
 */
export async function routedNow(proposal: ProposalRow): Promise<boolean | null> {
  try {
    const { isRouted } = await import("../execution/due");
    return await isRouted(proposal);
  } catch {
    return null;
  }
}

/* ── the rows ── */

/** What a row led to, read from where it is kept. */
export interface Facts {
  proposal: ProposalRow | null;
  execution: Pick<
    typeof executions.$inferSelect,
    "id" | "status" | "undo_payload" | "result" | "error" | "held_for" | "undone_by" | "started_at"
  > | null;
  /** Whether the owner approved the exact email. Only read for one. */
  email_approved: boolean;
  /** What keeps an approved post from going out at its time (lib/execution/outlook); nothing when it goes out. */
  hold?: Hold;
  /** Its time came while ScaleX only practised: nothing was sent, and nothing will be. */
  practised?: true;
}
export const NO_FACTS: Facts = { proposal: null, execution: null, email_approved: false };

export interface NewAction {
  profile_id: string;
  owner_utterance_id: string;
  reply_utterance_id: string;
  runner: ActionRunner;
  status: "prepared" | "applied";
  summary: string;
  payload: ActionPayload;
  basis: string;
  result_text?: string;
}

/** Where the rows live. Tests pass one kept in memory. */
export interface ShowStore {
  row(profileId: string, id: string): Promise<AssistantChangeRow | null>;
  rows(profileId: string): Promise<AssistantChangeRow[]>;
  facts(rows: readonly AssistantChangeRow[]): Promise<Map<string, Facts>>;
  /** Kept, and a waiting one for the same proposal or review gives way to it. */
  add(row: NewAction): Promise<AssistantChangeRow>;
  /** The draft as it is now, on a row still waiting with the old stamp. */
  redraft(row: AssistantChangeRow, payload: ActionPayload, basis: string): Promise<void>;
  /** One press takes it: the row still waits and still has this stamp. */
  claim(id: string, basis: string, at: string): Promise<boolean>;
  settle(
    id: string,
    done: { result_text: string | null; result_ref: string | null },
  ): Promise<void>;
  /** Waits for the press again. Only the claim it was read with. */
  release(id: string, claimedAt: string): Promise<void>;
}

const EMAIL_SUBJECTS: readonly (ShowSubject | null)[] = [
  "deal_followups",
  "customer_emails",
  "abandoned_carts",
];

const proposalIdOf = (row: AssistantChangeRow): string | null => {
  const own = row.payload.proposal_id;
  if (typeof own === "string") return own;
  return /^proposal:(.+)$/.exec(row.result_ref ?? "")?.[1] ?? null;
};

/** Of these, the approved posts that won't go out at their time, and why: the engine's own questions. */
async function heldPosts(rows: readonly ProposalRow[]): Promise<Map<string, Hold>> {
  const approved = rows.filter((p) => p.status === "approved");
  if (approved.length === 0) return new Map();
  try {
    const { postHolds } = await import("../execution/outlook");
    const owners = await db
      .select({ id: businessProfiles.id, account_id: businessProfiles.account_id })
      .from(businessProfiles)
      .where(inArray(businessProfiles.id, [...new Set(approved.map((p) => p.profile_id))]));
    const each = await Promise.all(
      owners.map((o) =>
        postHolds(
          o.account_id,
          approved.filter((p) => p.profile_id === o.id),
          "due",
        ),
      ),
    );
    return new Map(each.flatMap((m) => [...m]));
  } catch (error) {
    console.error(JSON.stringify({ event: "lex_show_outlook_failed", ...logSafeError(error) }));
    return new Map();
  }
}

/** Of these, the approved posts whose time came while ScaleX only practised: they never go out. */
async function practisedPosts(rows: readonly ProposalRow[]): Promise<Set<string>> {
  const ids = rows
    .filter((p) => p.status === "approved" && isPublishProposal(p.action))
    .map((p) => p.id);
  try {
    return await practisedOf(ids);
  } catch (error) {
    console.error(JSON.stringify({ event: "lex_show_practised_failed", ...logSafeError(error) }));
    return new Set();
  }
}

const dbStore: ShowStore = {
  async row(profileId, id) {
    if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return null;
    const [row] = await db
      .select()
      .from(assistantChanges)
      .where(and(eq(assistantChanges.id, id), eq(assistantChanges.profile_id, profileId)));
    return row ?? null;
  },
  rows: listChanges,
  async facts(rows) {
    const out = new Map<string, Facts>();
    const ids = new Map<string, string>();
    for (const row of rows) {
      const id = proposalIdOf(row);
      if (id !== null) ids.set(row.id, id);
      // A review reply's proposal is made by the press, or by the Reviews page since.
      else if (typeof row.payload.review_id === "string") {
        const [made] = await db
          .select({ id: proposals.id })
          .from(proposals)
          .where(
            and(
              eq(proposals.profile_id, row.profile_id),
              eq(proposals.originating_finding, `review:reply:${row.payload.review_id}`),
              gte(proposals.created_at, row.created_at),
            ),
          )
          .orderBy(desc(proposals.created_at))
          .limit(1);
        if (made) ids.set(row.id, made.id);
      } else if (typeof row.payload.reply_id === "string") {
        // So is an answer's, or by the Messages page.
        const [made] = await db
          .select({ id: supportReplies.proposal_id })
          .from(supportReplies)
          .where(
            and(
              eq(supportReplies.profile_id, row.profile_id),
              sql`${supportReplies.id}::text = ${row.payload.reply_id}`,
            ),
          );
        if (made?.id) ids.set(row.id, made.id);
      }
    }
    const wanted = [...new Set(ids.values())];
    if (wanted.length === 0) return out;
    const [found, runs, followUps, campaigns] = await Promise.all([
      db.select().from(proposals).where(inArray(proposals.id, wanted)),
      db.select().from(executions).where(inArray(executions.proposal_id, wanted)),
      db
        .select({ id: dealFollowups.proposal_id, at: dealFollowups.approved_at })
        .from(dealFollowups)
        .where(inArray(dealFollowups.proposal_id, wanted)),
      db
        .select({ id: contentItems.proposal_id, at: contentItems.approved_at })
        .from(contentItems)
        .where(and(inArray(contentItems.proposal_id, wanted), eq(contentItems.kind, "email"))),
    ]);
    const emailed = new Set(
      [...followUps, ...campaigns].filter((e) => e.at !== null).map((e) => e.id),
    );
    const holds = await heldPosts(found as ProposalRow[]);
    const practised = await practisedPosts(found as ProposalRow[]);
    for (const row of rows) {
      const id = ids.get(row.id);
      const proposal = found.find((p) => p.id === id && p.profile_id === row.profile_id);
      if (!proposal) continue;
      out.set(row.id, {
        proposal: proposal as ProposalRow,
        execution: runs.find((e) => e.proposal_id === id) ?? null,
        email_approved: emailed.has(proposal.id),
        ...(holds.has(proposal.id) ? { hold: holds.get(proposal.id)! } : {}),
        ...(practised.has(proposal.id) ? { practised: true as const } : {}),
      });
    }
    return out;
  },
  async add(row) {
    return db.transaction(async (tx) => {
      const { proposal_id, review_id, reply_id } = row.payload;
      await tx
        .update(assistantChanges)
        .set({ status: "superseded", decided_at: new Date().toISOString() })
        .where(
          and(
            eq(assistantChanges.profile_id, row.profile_id),
            eq(assistantChanges.kind, actionRowKind(row.runner)),
            eq(assistantChanges.status, "prepared"),
            proposal_id !== undefined
              ? sql`${assistantChanges.payload}->>'proposal_id' = ${proposal_id}`
              : reply_id !== undefined
                ? sql`${assistantChanges.payload}->>'reply_id' = ${reply_id}`
                : sql`${assistantChanges.payload}->>'review_id' = ${review_id ?? ""}`,
          ),
        );
      const place = placeFor(row.runner, row.payload.draft.slot);
      const [made] = await tx
        .insert(assistantChanges)
        .values({
          profile_id: row.profile_id,
          owner_utterance_id: row.owner_utterance_id,
          reply_utterance_id: row.reply_utterance_id,
          kind: actionRowKind(row.runner),
          status: row.status,
          summary: row.summary,
          current_text: row.payload.draft.now,
          proposed_text: row.payload.draft.next,
          link:
            place.target === null
              ? place.path
              : `${place.path}?focus=${encodeURIComponent(place.target)}`,
          payload: row.payload as unknown as Record<string, unknown>,
          basis: row.basis,
          result_text: row.result_text ?? null,
          decided_at: row.status === "applied" ? new Date().toISOString() : null,
        })
        .returning();
      return made as AssistantChangeRow;
    });
  },
  async redraft(row, payload, basis) {
    await db
      .update(assistantChanges)
      .set({
        payload: payload as unknown as Record<string, unknown>,
        basis,
        current_text: payload.draft.now,
        proposed_text: payload.draft.next,
      })
      .where(
        and(
          eq(assistantChanges.id, row.id),
          eq(assistantChanges.status, "prepared"),
          eq(assistantChanges.basis, row.basis ?? ""),
        ),
      );
  },
  async claim(id, basis, at) {
    const taken = await db
      .update(assistantChanges)
      .set({ status: "queued", decided_at: at })
      .where(
        and(
          eq(assistantChanges.id, id),
          eq(assistantChanges.status, "prepared"),
          eq(assistantChanges.basis, basis),
        ),
      )
      .returning({ id: assistantChanges.id });
    return taken.length === 1;
  },
  async settle(id, done) {
    await db.update(assistantChanges).set(done).where(eq(assistantChanges.id, id));
  },
  async release(id, claimedAt) {
    await db
      .update(assistantChanges)
      .set({ status: "prepared", decided_at: null })
      .where(
        and(
          eq(assistantChanges.id, id),
          eq(assistantChanges.status, "queued"),
          eq(assistantChanges.decided_at, claimedAt),
        ),
      );
  },
};

/* ── what happened, from the proposal and the execution ── */

interface Reading {
  tr: Tr;
  locale: AppLocale;
  now: Date;
  /** Whether changes outside ScaleX really go out (SESSION_D_REAL_WRITES). */
  real_writes: boolean;
}

function whenWords(when: When, locale: AppLocale): string {
  const day = { weekday: "long", day: "numeric", month: "long" } as const;
  if ("day" in when) {
    return new Intl.DateTimeFormat(locale, { ...day, year: "numeric", timeZone: "UTC" }).format(
      new Date(`${when.day}T12:00:00Z`),
    );
  }
  return new Intl.DateTimeFormat(locale, {
    ...day,
    hour: "2-digit",
    minute: "2-digit",
    timeZone: when.zone,
  }).format(new Date(when.at));
}

/** Why an answer waits or didn't go is said in English (lib/support-desk/words); anything else as it came. */
function inTheirWords(
  subject: ShowSubject | null,
  why: string,
  reader: { locale: AppLocale },
): string {
  const held = ruleHeldIn(why, reader.locale);
  if (subject !== "social_reply" || held !== why) return held;
  const tr = trFor(reader.locale, SUPPORT_WORDS);
  return supportErrorWords(outcomeNoteWords(why, tr, reader.locale) ?? why, tr, reader.locale);
}

const says = (tr: Tr, text: Text): string =>
  typeof text === "string" ? text : tr(text.key, text.values);

/** What was done, once the engine says it went through. */
const DONE_WORDS: Partial<Record<ShowSubject, string>> = {
  deal_followups: "lex.do.sent",
  customer_emails: "lex.do.sent",
  abandoned_carts: "lex.do.sent",
  purchase_order: "lex.do.sent",
  cancel_order: "lex.do.sent",
  review_reply: "lex.do.posted",
  social_reply: "lex.do.sent",
  publish_post: "lex.shown.said.posted",
  site_change: "lex.do.siteApplied",
  knowledge_answer: "lex.shown.said.published",
};

export interface Outcome {
  state: ShowState;
  said: string | null;
  can_undo: boolean;
}

/** Pure: nothing was approved for this row, and nothing ran. */
export function nothingApproved(subject: ShowSubject | null, facts: Facts): boolean {
  if (facts.execution !== null) return false;
  if (facts.proposal === null || facts.proposal.status === "pending") return true;
  return (
    facts.proposal.status === "approved" &&
    EMAIL_SUBJECTS.includes(subject) &&
    !facts.email_approved
  );
}

/** Pure: approved and not carried out yet, in words that claim no more than that. */
function approvedWords(
  row: AssistantChangeRow,
  subject: ShowSubject | null,
  p: ProposalRow,
  facts: Facts,
  r: Reading,
): string {
  const { tr } = r;
  const { email_approved, hold, practised } = facts;
  if (p.module === "payments") return tr("lex.shown.said.paymentReady");
  const why = isActionRunner(subject) ? row.result_text : null;
  if (why) return tr("lex.do.held", { why: inTheirWords(subject, why, r) });
  // Approved, an email to customers is only written: it has a yes of its own.
  if (p.module === "crm" && !email_approved) return tr("lex.shown.said.approvedEmail");
  if (practised) return trFor(r.locale, "proposals")("practised");
  // A post that won't go out is never given a time.
  if (hold) {
    const say = trFor(r.locale, "outlookWords");
    return say("approved", { why: holdWords(hold, say, r.locale) });
  }
  if (p.execute_not_before === null) return tr("lex.shown.said.approvedOwner");
  if (!r.real_writes) return tr("lex.shown.said.realWritesOff");
  if (Date.parse(p.execute_not_before) > r.now.getTime()) {
    const zone = str(detailOf(p).zone) ?? "UTC";
    return tr("lex.shown.said.approvedAt", {
      when: whenWords({ at: p.execute_not_before, zone }, r.locale),
    });
  }
  return tr("lex.shown.said.approvedNext");
}

/** Pure: where a row stands. Read from what it led to; the row alone is never believed. */
export function outcomeOf(
  row: AssistantChangeRow,
  subject: ShowSubject | null,
  facts: Facts,
  r: Reading,
): Outcome {
  const { tr } = r;
  const { proposal: p, execution: e } = facts;
  const is = (state: ShowState, said: string | null, can_undo = false): Outcome => ({
    state,
    said,
    can_undo,
  });

  // A newer draft of the same thing took its place: this one can't be pressed.
  if (row.status === "superseded") return is("refused", tr("lex.shown.said.closed"));
  if (row.status === "stale") {
    // Refused at the press (the watch), or moved since it was drafted.
    return is(row.result_ref === "refused" ? "refused" : "moved", row.result_text);
  }
  if (e !== null) {
    if (e.status === "undone") {
      return is(
        "done",
        subject === "site_change" && e.undone_by === null
          ? tr("lex.do.siteRolledBack")
          : tr("lex.shown.said.undone"),
      );
    }
    if (e.status === "succeeded") {
      if ((e.result as { sent?: unknown } | null)?.sent === false) {
        return is("refused", tr("lex.shown.said.realWritesOff"));
      }
      const words = (subject !== null && DONE_WORDS[subject]) || "lex.shown.said.changed";
      return is("done", tr(words), undoable(e));
    }
    if (e.status === "running") {
      return r.now.getTime() - Date.parse(e.started_at) > RUN_MS
        ? is("refused", tr("lex.shown.said.unknown"))
        : is("done", tr("lex.shown.said.running"));
    }
    // Held: it goes on by itself once what held it clears. Anything else says so in its own words,
    // which are the engine's: they alone know whether it may have gone out.
    return e.held_for !== null
      ? is("done", tr("lex.do.held", { why: inTheirWords(subject, e.error ?? "", r) }))
      : is(
          "refused",
          e.error === null ? tr("lex.shown.said.unknown") : inTheirWords(subject, e.error, r),
        );
  }
  if (row.status === "applied" && p === null) return is("done", row.result_text);
  if (nothingApproved(subject, facts)) {
    // A catalogue change queued by an older screen still wants the yes.
    if (row.status !== "queued" || !isActionRunner(subject)) return is("waiting", null);
    return is("done", tr("lex.shown.said.running"));
  }
  switch (p?.status) {
    case "approved":
      return is("done", approvedWords(row, subject, p, facts, r));
    case "executed":
      return is("done", tr((subject !== null && DONE_WORDS[subject]) || "lex.shown.said.changed"));
    case "rejected":
      return is("refused", tr("lex.shown.said.declined"));
    default:
      return is(
        "refused",
        row.result_text === null
          ? tr("lex.shown.said.closed")
          : inTheirWords(subject, row.result_text, r),
      );
  }
}

/* ── the view ── */

export interface Reader {
  role: Role | null;
  /** null: nobody is signed in, so nothing that needs a name can be pressed. */
  userId: string | null;
  locale: AppLocale;
  /** What this business calls Lex. */
  assistant?: string;
}

/** Pure: every role a press asks for, its own screen's first. */
export function pressRoles(subject: ShowSubject): RoleAction[] {
  if (subject === "review_reply") return ["reviews.answer", "proposals.decide"];
  if (subject === "social_reply") return ["support.answer", "proposals.decide"];
  if (subject === "prepared_payment") return ["payments.prepare", "proposals.decide"];
  if (isActionRunner(subject)) return ["proposals.decide"];
  const entry = entryFor(subject);
  // One press confirms and approves these two.
  return entry.prepare === "proposal"
    ? [entry.role_action, "proposals.decide"]
    : [entry.role_action];
}

const needsName = (subject: ShowSubject): boolean =>
  isActionRunner(subject) ||
  entryFor(subject).signed_in ||
  entryFor(subject).prepare === "proposal";

export function mayPress(subject: ShowSubject, who: Pick<Reader, "role" | "userId">): boolean {
  const { role } = who;
  if (role === null || (needsName(subject) && who.userId === null)) return false;
  return pressRoles(subject).every((a) => roleAllows(role, a));
}

function worded(exact: DraftExact, r: Reading): ShowExact {
  const own = r.tr("lex.shown.ownLink");
  return {
    to: exact.to === null ? null : says(r.tr, exact.to),
    where: exact.where === null ? null : says(r.tr, exact.where),
    when: exact.when === null ? null : whenWords(exact.when, r.locale),
    subject: exact.subject,
    text: exact.text === null ? null : exact.text.split(LINK_SLOT).join(own),
    amount: exact.amount,
    ...(exact.tiktok
      ? {
          settings: tiktokSettingsLine(exact.tiktok, trFor(r.locale, "proposals")),
          terms: trFor(r.locale, "content")("tiktok.declaration"),
        }
      : {}),
  };
}

const readingFor = (who: Reader, now: Date): Reading => ({
  tr: trFor(who.locale, "chat", who.assistant),
  locale: who.locale,
  now,
  real_writes: sessionDRealWritesOn(),
});

/** Pure, but for the clock: one row as the bar draws it. */
export function viewOf(
  row: AssistantChangeRow,
  facts: Facts,
  who: Reader,
  now: Date = new Date(),
): ShowingView {
  const subject = subjectOfRow(row.kind);
  const r = readingFor(who, now);
  const done = outcomeOf(row, subject, facts, r);
  const can_undo =
    done.can_undo &&
    who.role !== null &&
    who.userId !== null &&
    roleAllows(who.role, "proposals.carry_out");
  if (subject === null) {
    return {
      id: row.id,
      reply_id: row.reply_utterance_id,
      subject,
      place: { path: row.link.split("?")[0] ?? "/", target: null },
      line: row.summary,
      now: null,
      next: null,
      exact: null,
      leaves: true,
      press: null,
      may_press: false,
      stamp: "",
      ...done,
      can_undo,
    };
  }
  const action = isActionRunner(subject);
  const draft = action ? actionPayload(row).draft : changeDraft(row, subject);
  // A catalogue change's proposal is made by its press, after the reply: a rule of theirs that
  // code can't check (13.5) is quoted here, and is part of what the press is for.
  const waits = !action && done.state === "waiting" ? facts.proposal?.action : undefined;
  const weigh = rulesLine([waits], r.tr);
  const line = says(r.tr, draft.line);
  const leaves = action
    ? actionPayload(row).leaves
    : leavesScaleX(SHOW_RULES[subject].leaves, null);
  return {
    id: row.id,
    reply_id: row.reply_utterance_id,
    subject,
    place: action || subject === "content_item" ? placeFor(subject, draft.slot) : placeOf(row),
    line: weigh === null ? line : `${line.replace(/\.$/, "")}. ${weigh}`,
    now: draft.now,
    next: draft.next,
    exact: draft.exact === null ? null : worded(draft.exact, r),
    leaves,
    press: row.status === "link_only" ? null : SHOW_RULES[subject].press,
    may_press: mayPress(subject, who),
    stamp: action ? (row.basis ?? "") : stampOf(subject, draft, rulesToWeigh(waits)),
    ...done,
    can_undo,
  };
}

/** A catalogue row's deep link already names its page and its element. */
function placeOf(row: AssistantChangeRow): { path: string; target: string | null } {
  const [path = "/", query = ""] = row.link.split("?");
  return { path, target: new URLSearchParams(query).get("focus") };
}

/* ── keeping what was drafted ── */

export interface ShowSeams {
  store?: ShowStore;
  draft?: DraftAction;
  carryOut?: CarryOut;
  lexActsOn?: (accountId: string) => Promise<boolean>;
  approveOnWord?: typeof approveOnWord;
  approveProposal?: typeof approveProposal;
  confirmChange?: typeof confirmChange;
  publishAnswer?: (proposalId: string, profileId: string) => Promise<void>;
  undo?: (row: AssistantChangeRow, facts: Facts, userId: string) => Promise<void>;
  now?: () => Date;
}

export interface Shown {
  runner: ActionRunner;
  payload: ActionPayload;
}

const NOBODY: Reader = { role: null, userId: null, locale: "en" };

/** An action drafted and ready to be kept, or null when it can't be shown whole. */
export async function readyToShow(
  args: DraftInput & { runner: ActionRunner; utteranceId: string },
  seams: ShowSeams = {},
): Promise<Shown | null> {
  const { runner, utteranceId, ...input } = args;
  try {
    const found = await (seams.draft ?? draftAction)(runner, input);
    if (!found) return null;
    // Whole or not at all: a press is never offered on something with a part missing.
    const { exact } = found.draft;
    const parts = exact === null ? null : worded(exact, readingFor(NOBODY, new Date()));
    if (found.leaves && missingExact(runner, parts).length > 0) return null;
    return {
      runner,
      payload: {
        utterance_id: utteranceId,
        ...(input.proposal ? { proposal_id: input.proposal.id } : {}),
        ...(input.review_id ? { review_id: input.review_id } : {}),
        ...(input.reply_id ? { reply_id: input.reply_id } : {}),
        ...(input.words ? { words: input.words } : {}),
        ...(input.subject ? { subject: input.subject } : {}),
        ...found,
      },
    };
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "lex_show_draft_failed",
        account_id: input.accountId,
        runner,
        ...logSafeError(error),
      }),
    );
    return null;
  }
}

/**
 * Keep one beside the reply that carries it: waiting, or already made on the
 * owner's words (an inside change, which is only shown).
 */
export async function keepShown(
  args: Shown & {
    profileId: string;
    replyId: string;
    made?: { result_text: string };
  },
  seams: ShowSeams = {},
): Promise<AssistantChangeRow> {
  const { runner, payload } = args;
  const line = says(trFor("en", "chat"), payload.draft.line);
  return (seams.store ?? dbStore).add({
    profile_id: args.profileId,
    owner_utterance_id: payload.utterance_id,
    reply_utterance_id: args.replyId,
    runner,
    status: args.made ? "applied" : "prepared",
    summary: line,
    payload,
    basis: stampOf(runner, payload.draft),
    ...(args.made ? { result_text: args.made.result_text } : {}),
  });
}

/* ── reading ── */

async function factsOf(store: ShowStore, row: AssistantChangeRow): Promise<Facts> {
  return (await store.facts([row])).get(row.id) ?? NO_FACTS;
}

/**
 * A claim whose server stopped before the yes: nothing approved, nothing
 * ran, two minutes gone. It waits for the press again.
 */
async function released(
  store: ShowStore,
  row: AssistantChangeRow,
  facts: Facts,
  now: Date,
): Promise<AssistantChangeRow> {
  const subject = subjectOfRow(row.kind);
  if (row.status !== "queued" || row.decided_at === null || !isActionRunner(subject)) return row;
  if (now.getTime() - Date.parse(row.decided_at) < CLAIM_MS) return row;
  if (!nothingApproved(subject, facts)) return row;
  await store.release(row.id, row.decided_at);
  return { ...row, status: "prepared", decided_at: null };
}

/** The rows as the bar draws them, oldest first, for this person. */
export async function viewsOf(
  rows: readonly AssistantChangeRow[],
  who: Reader,
  seams: ShowSeams = {},
): Promise<ShowingView[]> {
  const store = seams.store ?? dbStore;
  const now = (seams.now ?? (() => new Date()))();
  // Least privilege: a payment is the owner's to see. A question asked back shows nothing.
  const theirs = rows.filter(
    (r) =>
      r.status !== "asked" &&
      r.status !== "superseded" &&
      (r.kind !== actionRowKind("prepared_payment") ||
        (who.role !== null && roleAllows(who.role, "payments.read"))),
  );
  const facts = await store.facts(theirs);
  const out: ShowingView[] = [];
  for (const row of theirs) {
    const f = facts.get(row.id) ?? NO_FACTS;
    try {
      out.push(viewOf(await released(store, row, f, now), f, who, now));
    } catch (error) {
      // One row that can't be drawn never takes the conversation with it.
      console.error(
        JSON.stringify({
          event: "lex_show_view_failed",
          change_id: row.id,
          ...logSafeError(error),
        }),
      );
    }
  }
  return out;
}

/* ── carrying it out: only on the press ── */

interface CarryInput {
  profileId: string;
  accountId: string;
  userId: string;
  role: Role;
  runner: ActionRunner;
  payload: ActionPayload;
}
/**
 * "approved"      the owner's yes is recorded. `why` is what a guard said
 *                 since, when it hasn't gone out.
 * "not_approved"  nothing was approved, so nothing can go out.
 */
export type Carried =
  | { kind: "approved"; proposal_id: string; why: string | null }
  | { kind: "not_approved"; why: string };
export type CarryOut = (input: CarryInput, seams: ShowSeams) => Promise<Carried>;

const wordsOf = (error: unknown): string =>
  error instanceof Error ? error.message : "something went wrong";

/**
 * The owner's yes to one proposal: recorded as their word (LX-O1, LX-O6)
 * while "Lex acts on my word" is on for them, otherwise as the queue's button.
 */
async function sayYes(
  args: Pick<CarryInput, "profileId" | "accountId" | "userId" | "role"> & {
    proposal: { id: string; module: string; action: unknown };
    utteranceId: string;
  },
  seams: ShowSeams,
): Promise<string | null> {
  const { profileId, userId, role, proposal } = args;
  let on = false;
  try {
    on = await (seams.lexActsOn ?? lexActsOn)(args.accountId);
  } catch {
    // Unreadable is off: the press still counts, as a click on the queue does.
  }
  if (!mayApproveOnWord({ on, userId, role })) {
    try {
      await (seams.approveProposal ?? approveProposal)({
        proposalId: proposal.id,
        userId,
        profileId,
      });
      return null;
    } catch (error) {
      return wordsOf(error);
    }
  }
  let why = refusalFor("proposals.decide");
  const approved = await (seams.approveOnWord ?? approveOnWord)({
    profileId,
    userId,
    role,
    utteranceId: args.utteranceId,
    proposals: [proposal],
    shown: true,
    onRefused: (_id, error) => {
      why = wordsOf(error);
    },
  });
  return approved.length > 0 ? null : why;
}

/** What each action's own screen does after the approval. Most have nothing: the due runner does it. */
const SECOND_STEP: Partial<
  Record<ActionRunner, (input: CarryInput, proposalId: string) => Promise<string | null>>
> = {
  site_change: async ({ profileId }, proposalId) => {
    const { applySiteChange } = await import("../site/apply");
    await applySiteChange({ proposalId, expectedProfileId: profileId });
    return null; // applied or put back: the execution says which
  },
  purchase_order: async ({ profileId, userId }, proposalId) => {
    const { sendPurchaseOrderNow } = await import("../purchasing/send");
    const sent = await sendPurchaseOrderNow({ profileId, proposalId, userId });
    return sent.result === "sent" ? null : (sent.message ?? null);
  },
  cancel_order: async ({ profileId, userId }, proposalId) => {
    const { sendPoCancellationNow } = await import("../purchasing/cancel");
    const sent = await sendPoCancellationNow({ profileId, proposalId, userId });
    return sent.result === "sent" ? null : (sent.message ?? null);
  },
  publish_post: async ({ profileId, payload }) => {
    // The approval hashes the post as it is at that moment. If it isn't the one
    // on screen, its approval is taken off it, and the provider refuses it.
    const { slot, pin } = payload.draft;
    if (slot === null || pin === null) return null;
    const { NOT_AS_APPROVED } = await import("../execution/providers/meta");
    const changed = await db
      .update(contentItems)
      .set({ publish_approved_sha256: null })
      .where(
        and(
          eq(contentItems.id, slot),
          eq(contentItems.profile_id, profileId),
          eq(contentItems.status, "queued"),
          sql`${contentItems.publish_approved_sha256} is distinct from ${pin}`,
        ),
      )
      .returning({ id: contentItems.id });
    return changed.length > 0 ? NOT_AS_APPROVED : null;
  },
};

const EMAIL_PATH = async (runner: ActionRunner) => {
  const { CAMPAIGN_EMAIL, FOLLOW_UP_EMAIL } = await import("./run-action");
  return runner === "deal_followups" ? FOLLOW_UP_EMAIL : CAMPAIGN_EMAIL;
};

/** The module's own path, every guard inside it. Called once, by the press that holds the claim. */
export const carryOut: CarryOut = async (input, seams) => {
  const { profileId, userId, runner, payload } = input;
  if (runner === "review_reply") {
    const { approveGoogleReply } = await import("../review-desk/post");
    const posted = await approveGoogleReply({
      profileId,
      userId,
      reviewId: payload.review_id ?? "",
      text: payload.words ?? "",
    });
    return {
      kind: "approved",
      proposal_id: posted.proposal_id,
      why: posted.result === "posted" ? null : posted.message,
    };
  }
  if (runner === "social_reply") {
    const { answerOnYes } = await import("../support-desk/social-answer");
    const sent = await answerOnYes({
      profileId,
      userId,
      replyId: payload.reply_id ?? "",
      text: payload.draft.exact?.text ?? "",
      seen: payload.draft.pin,
    });
    if (sent.proposal_id === null) {
      return { kind: "not_approved", why: sent.note ?? "that one isn't there any more" };
    }
    return {
      kind: "approved",
      proposal_id: sent.proposal_id,
      why: sent.status === "sent" ? null : sent.note,
    };
  }
  const id = payload.proposal_id;
  if (!id) return { kind: "not_approved", why: "there's nothing to approve on that one" };

  if (EMAIL_SUBJECTS.includes(runner)) {
    const path = await EMAIL_PATH(runner);
    const email = {
      profileId,
      proposalId: id,
      userId,
      subject: payload.subject ?? "",
      // The body on screen, by its hash: a changed one is refused, not sent.
      bodySha256: payload.draft.pin ?? "",
    };
    await path.approve(email);
    const sent = await path.send(email);
    return { kind: "approved", proposal_id: id, why: sent.result === "sent" ? null : sent.message };
  }

  const [proposal] = await db.select().from(proposals).where(eq(proposals.id, id));
  if (!proposal || proposal.profile_id !== profileId) {
    return { kind: "not_approved", why: "that one isn't there any more" };
  }
  const why = await sayYes({ ...input, proposal, utteranceId: payload.utterance_id }, seams);
  if (why !== null) return { kind: "not_approved", why };
  try {
    return {
      kind: "approved",
      proposal_id: id,
      why: (await SECOND_STEP[runner]?.(input, id)) ?? null,
    };
  } catch (error) {
    return { kind: "approved", proposal_id: id, why: wordsOf(error) };
  }
};

/* ── the press ── */

export interface PressArgs {
  profileId: string;
  accountId: string;
  changeId: string;
  /** The stamp of what was on screen. An old page sends none. */
  seen: unknown;
  who: Reader;
}

/** What a press answers: the row as it is now, and the card's row for a catalogue change. */
export interface Pressed {
  view: ShowingView;
  change: AssistantChangeRow | null;
}

function allowPress(subject: ShowSubject, who: Reader): { role: Role; userId: string | null } {
  const { role, userId, locale } = who;
  if (role === null) throw new ChangeError(refusalFor(pressRoles(subject)[0]!), 401);
  const missing = pressRoles(subject).find((a) => !roleAllows(role, a));
  if (missing) throw new ChangeError(refusalFor(missing, trFor(locale, "roleWords")), 403);
  if (needsName(subject) && userId === null) {
    throw new ChangeError(trFor(locale, "chat")("lex.shown.signIn"), 401);
  }
  return { role, userId };
}

/**
 * The owner's press (section 7). It carries out exactly what `seen` stands
 * for, once, or nothing: a draft that changed is shown again.
 */
export async function pressShown(args: PressArgs, seams: ShowSeams = {}): Promise<Pressed> {
  const store = seams.store ?? dbStore;
  const now = seams.now ?? (() => new Date());
  const { profileId, accountId, who } = args;
  const row = await store.row(profileId, args.changeId);
  if (!row) throw new ChangeError("no such change", 404);
  const subject = subjectOfRow(row.kind);
  if (subject === null) throw new ChangeError("not a change I know", 409);
  if (!isActionRunner(subject)) return pressChange(args, row, subject, seams);

  const { role, userId } = allowPress(subject, who);
  const facts = await factsOf(store, row);
  const current = await released(store, row, facts, now());
  const asIs = (r: AssistantChangeRow, f: Facts): Pressed => ({
    view: viewOf(r, f, who, now()),
    change: null,
  });
  const view = asIs(current, facts);
  if (current.status !== "prepared" || view.view.state !== "waiting") return view;

  // What it is now, from what is stored now: never from what the row remembers.
  const payload = actionPayload(current);
  const again = await readyToShow(
    {
      runner: subject,
      utteranceId: payload.utterance_id,
      profileId,
      accountId,
      proposal: facts.proposal,
      ...(payload.review_id ? { review_id: payload.review_id } : {}),
      ...(payload.reply_id ? { reply_id: payload.reply_id } : {}),
      ...(payload.words ? { words: payload.words } : {}),
      ...(payload.subject ? { subject: payload.subject } : {}),
    },
    seams,
  );
  const tr = trFor(who.locale, "chat", who.assistant);
  const moved = (r: AssistantChangeRow): Pressed => ({
    view: { ...viewOf(r, facts, who, now()), state: "moved", said: tr("lex.shown.said.moved") },
    change: null,
  });
  const cantRead = (): Pressed => ({
    view: { ...view.view, state: "refused", said: tr("lex.shown.said.cantRead") },
    change: null,
  });
  if (again === null) return cantRead();
  const stamp = stampOf(subject, again.payload.draft);
  if (!sameAsShown(args.seen, stamp) || current.basis !== stamp) {
    if (current.basis !== stamp) await store.redraft(current, again.payload, stamp);
    return moved({
      ...current,
      payload: again.payload as unknown as Record<string, unknown>,
      basis: stamp,
    });
  }

  const claimedAt = now().toISOString();
  const read = async (): Promise<Pressed> => {
    const latest = (await store.row(profileId, row.id)) ?? current;
    return asIs(latest, await factsOf(store, latest));
  };
  if (!(await store.claim(row.id, stamp, claimedAt))) return read();

  let done: Carried;
  try {
    done = await (seams.carryOut ?? carryOut)(
      { profileId, accountId, userId: userId as string, role, runner: subject, payload },
      seams,
    );
  } catch (error) {
    done = { kind: "not_approved", why: wordsOf(error) };
    console.error(
      JSON.stringify({
        event: "lex_press_failed",
        account_id: accountId,
        change_id: row.id,
        ...logSafeError(error),
      }),
    );
  }
  if (done.kind === "not_approved") {
    // A step can fail after the yes was recorded: only what is stored is believed.
    const after = await factsOf(store, { ...current, status: "queued" });
    if (nothingApproved(subject, after)) {
      await store.release(row.id, claimedAt);
      return {
        view: {
          ...viewOf(current, after, who, now()),
          state: "refused",
          said: inTheirWords(subject, done.why, who),
        },
        change: null,
      };
    }
    await store.settle(row.id, { result_text: done.why, result_ref: null });
    return read();
  }
  await store.settle(row.id, {
    result_text: done.why,
    result_ref: `proposal:${done.proposal_id}`,
  });
  return read();
}

const publishAnswer = async (proposalId: string, profileId: string): Promise<void> => {
  const { publishKnowledgeFromProposal } = await import("../crm/knowledge");
  await publishKnowledgeFromProposal(proposalId, { expectedProfileId: profileId });
};

/**
 * A change of the catalogue. Without `seen` (a page from before this) it is
 * today's click: it writes, or it queues a proposal, and publishes nothing.
 * With it, an answer for customers or a calendar change is confirmed,
 * approved and carried out in the one press.
 */
async function pressChange(
  args: PressArgs,
  row: AssistantChangeRow,
  kind: ChangeKind,
  seams: ShowSeams,
): Promise<Pressed> {
  const store = seams.store ?? dbStore;
  const now = (seams.now ?? (() => new Date()))();
  const { profileId, accountId, who, seen } = args;
  const click = () =>
    (seams.confirmChange ?? confirmChange)({
      profileId,
      accountId,
      changeId: row.id,
      signedIn: who.userId !== null,
      role: who.role,
      userId: who.userId,
    });
  const pressed = async (r: AssistantChangeRow): Promise<Pressed> => ({
    view: viewOf(r, await factsOf(store, r), who, now),
    change: r,
  });
  if (seen === undefined) return pressed(await click());

  const { role, userId } = allowPress(kind, who);
  const before = await pressed(row);
  if (before.view.state !== "waiting") return before;
  const tr = trFor(who.locale, "chat", who.assistant);
  if (!sameAsShown(seen, before.view.stamp)) {
    return {
      view: { ...before.view, state: "moved", said: tr("lex.shown.said.moved") },
      change: row,
    };
  }
  const done = row.status === "prepared" ? await click() : row;
  const id = proposalIdOf(done);
  if (entryFor(kind).prepare !== "proposal" || done.status !== "queued" || id === null) {
    return pressed(done);
  }
  const { proposal } = await factsOf(store, done);
  if (proposal?.status !== "pending" || userId === null) return pressed(done);
  // Their own rule is read before the yes: until the card has quoted it, this press only shows it.
  const weigh = rulesLine([proposal.action], tr);
  if (weigh !== null && done.result_text !== weigh) {
    await store.settle(done.id, { result_text: weigh, result_ref: done.result_ref });
    return pressed({ ...done, result_text: weigh });
  }
  const why = await sayYes(
    { profileId, accountId, userId, role, proposal, utteranceId: row.owner_utterance_id },
    seams,
  );
  if (why === null && kind === "knowledge_answer") {
    // Only the press whose yes was taken publishes, so two can't.
    try {
      await (seams.publishAnswer ?? publishAnswer)(proposal.id, profileId);
    } catch (error) {
      // Approved and not published: the view below says exactly that, and Support can publish it.
      console.error(
        JSON.stringify({
          event: "lex_press_publish_failed",
          account_id: accountId,
          change_id: row.id,
          ...logSafeError(error),
        }),
      );
    }
  }
  const facts = await factsOf(store, done);
  if (why !== null && facts.proposal?.status === "pending") {
    return {
      view: { ...before.view, state: "refused", said: ruleHeldIn(why, who.locale) },
      change: done,
    };
  }
  const view = viewOf(done, facts, who, now);
  // The card quotes what was done, not the queue it passed through.
  if (view.state === "done" && view.said !== null) {
    await store.settle(done.id, { result_text: view.said, result_ref: done.result_ref });
    return { view, change: { ...done, result_text: view.said } };
  }
  return { view, change: done };
}

/* ── undo ── */

const undoRow = async (row: AssistantChangeRow, facts: Facts, userId: string): Promise<void> => {
  const { slot } = actionPayload(row).draft;
  if (subjectOfRow(row.kind) === "publish_post" && slot !== null) {
    const { withdrawItem } = await import("../content/publishing");
    await withdrawItem({ itemId: slot, profileId: row.profile_id, userId });
    return;
  }
  const { undoExecution } = await import("../execution/engine");
  await undoExecution({
    executionId: facts.execution?.id ?? "",
    userId,
    expectedProfileId: row.profile_id,
  });
};

/** Undo, only for one the engine kept what it needs for. Its refusals are its own words. */
export async function undoShown(
  args: Omit<PressArgs, "seen">,
  seams: ShowSeams = {},
): Promise<Pressed> {
  const store = seams.store ?? dbStore;
  const { role, userId, locale } = args.who;
  if (role === null || !roleAllows(role, "proposals.carry_out")) {
    throw new ChangeError(
      refusalFor("proposals.carry_out", trFor(locale, "roleWords")),
      role === null ? 401 : 403,
    );
  }
  if (userId === null) throw new ChangeError(trFor(locale, "chat")("lex.shown.signIn"), 401);
  const row = await store.row(args.profileId, args.changeId);
  // A payment is out of sight for anyone who may not read it, here too.
  if (!row) throw new ChangeError("no such change", 404);
  const facts = await factsOf(store, row);
  if (!isActionRunner(subjectOfRow(row.kind)) || !undoable(facts.execution)) {
    throw new ChangeError(trFor(locale, "chat")("lex.shown.noUndo"), 409);
  }
  try {
    await (seams.undo ?? undoRow)(row, facts, userId);
  } catch (error) {
    const status = (error as { status?: unknown }).status;
    if (typeof status !== "number") throw error;
    throw new ChangeError(ruleHeldIn(wordsOf(error), locale), status);
  }
  const now = (seams.now ?? (() => new Date()))();
  return { view: viewOf(row, await factsOf(store, row), args.who, now), change: null };
}
