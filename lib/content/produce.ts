// Producing — Phase 3 Session C. An APPROVED content proposal becomes
// items in the scheduled queue: calendar slots get drafted in the
// owner's voice (P3-16), shot lists get rendered as checklists
// (P3-17), and every item lands with its goal, its disclosure and its
// provenance. Video items are not drafted here — a short_video slot
// produces the shot list for the owner to film; the cutting room
// (edit.ts) turns their footage into the video item, explicitly.
//
// This is internal production, not an external write: nothing leaves
// the system, so it does not pass the Session B engine. The proposal
// still flips to executed through the Session A service, which writes
// the decision-log entry — an approved plan that produced drafts is a
// thing that HAPPENED, and the log says so.
//
// P3-21a: the drafts it produces are then offered for publishing, one
// proposal per item headed for a connected Meta asset (./publish) — the
// owner approves the finished item, not just the plan.

import { logSafeError } from "../core/log-safe";
import { eq, sql } from "drizzle-orm";
import { db } from "../../db";
import { businessProfiles, contentItems, proposals } from "../../db/schema";
import type { LimitLlm } from "../proposals/hard-limits";
import { recordExecution } from "../proposals/service";
import type { DraftLlm } from "./draft";
import { draftItem, openingLine } from "./draft";
import { withDisclosure } from "./disclosure";
import type { DraftLessons } from "./lessons";
import { lessonsForChannel } from "./lessons-load";
import { businessLanguage } from "../llm/language-of";
import { emailRules, postRules } from "../marketing/knowledge-load";
import { waysOfWorking } from "../notes/store";
import { readMarketingAnswers } from "./marketing-answers";
import type { PublishRun } from "./publish";
import { isPublishProposal, proposePublishing } from "./publish";
import type { PlannedItem } from "./plan";
import { readChannels } from "./channel-kind";
import { ContentError } from "./plan";
import type { Shot } from "./shotlist";
import { renderShotList } from "./shotlist";
import { slotIsOpen } from "./slot";
import { buildVoiceCard } from "./voice";
import { ownerStyle } from "../style/store";

export type ContentItemRow = typeof contentItems.$inferSelect;

export interface ProduceOutcome {
  items: ContentItemRow[];
  /** P3-21a: the publish proposals the drafts got, and why the rest didn't. */
  publishing: PublishRun;
}

/**
 * Produce the items an approved content proposal promised. Idempotent:
 * a proposal that already produced its items refuses to produce twice
 * (its status is executed, and only approved produces).
 */
export async function produceFromProposal(
  proposalId: string,
  opts: { draftLlm?: DraftLlm; limitLlm?: LimitLlm; expectedProfileId?: string } = {},
): Promise<ProduceOutcome> {
  const [proposal] = await db.select().from(proposals).where(eq(proposals.id, proposalId));
  if (!proposal) throw new ContentError("no such proposal", 404);
  // Ownership clause (2026-09-26 review): foreign = missing, 404.
  if (opts.expectedProfileId && proposal.profile_id !== opts.expectedProfileId) {
    throw new ContentError("no such proposal", 404);
  }
  if (proposal.status !== "approved") {
    throw new ContentError(
      `only an approved proposal produces content: this one is ${proposal.status}`,
      409,
    );
  }
  const action = proposal.action as {
    kind?: string;
    summary?: string;
    detail?: {
      items?: PlannedItem[];
      shots?: Shot[];
      offer_id?: string;
      channel_label?: string;
      /** The channel the list's video is made for, when the profile has one. */
      channel_id?: string | null;
      /** P3-51: a shot list made from a creative brief's hook carries its script. */
      script?: string;
      brief_id?: string;
      hook_index?: number;
      /** D110: the calendar's video slot this list was written for. */
      slot_item_id?: string;
    };
  };
  if (action.kind !== "content_publishing") {
    throw new ContentError("this proposal is not a content proposal", 422);
  }
  if (isPublishProposal(proposal.action)) {
    throw new ContentError(
      "this is a publish proposal for one finished item: it publishes, it doesn't produce",
      422,
    );
  }

  const [acct] = await db
    .select({ account_id: businessProfiles.account_id })
    .from(businessProfiles)
    .where(eq(businessProfiles.id, proposal.profile_id));
  const accountId = acct?.account_id ?? proposal.profile_id;

  const card = await buildVoiceCard(proposal.profile_id, opts.limitLlm);
  // L-5: posts and emails are read by the business's customers — its language.
  const language = await businessLanguage(proposal.profile_id);
  const rows: (typeof contentItems.$inferInsert)[] = [];

  // Posts that learn (2026-11-20): a post is drafted with the business's own
  // posts on that platform that measured better or worse than usual in view.
  // Read once per channel. A failure to read them never costs the owner the
  // draft: it is written as it always was, and the failure is logged.
  const lessonsByChannel = new Map<string, DraftLessons | null>();
  const lessonsOf = async (channelId: string): Promise<DraftLessons | null> => {
    if (!lessonsByChannel.has(channelId)) {
      let lessons: DraftLessons | null = null;
      try {
        lessons = await lessonsForChannel(proposal.profile_id, channelId);
      } catch (error) {
        console.error(
          JSON.stringify({
            event: "draft_lessons_failed",
            account_id: accountId,
            profile_id: proposal.profile_id,
            ...logSafeError(error),
          }),
        );
      }
      lessonsByChannel.set(channelId, lessons);
    }
    return lessonsByChannel.get(channelId) ?? null;
  };

  // D110: each draft sees how the plan's earlier posts, or emails, open.
  const openings: Record<"post" | "email", string[]> = { post: [], email: [] };
  // How they said they do things, and (M-4) about their marketing: read once for the whole plan.
  const ways = await waysOfWorking(proposal.profile_id);
  const answers = (action.detail?.items ?? []).some((i) => i.format !== "short_video")
    ? await readMarketingAnswers(proposal.profile_id)
    : [];
  const style = await ownerStyle(proposal.profile_id);
  const postedOn = (action.detail?.items ?? [])
    .filter((i) => i.format === "post")
    .map((i) => i.channel_id);
  const platforms = new Map(
    (await readChannels(proposal.profile_id, [...new Set(postedOn)])).map((c) => [
      c.channel_id,
      c.platform,
    ]),
  );
  for (const item of action.detail?.items ?? []) {
    if (item.format === "short_video") {
      // The slot exists; the footage does not. What the queue holds is
      // the ask — film this — not a fabricated video.
      rows.push({
        profile_id: proposal.profile_id,
        proposal_id: proposal.id,
        goal_id: item.goal_id,
        kind: "shot_list",
        channel_label: item.channel_label,
        scheduled_for: item.date,
        title: `Film for ${item.channel_label}: ${item.focus}`,
        body: withDisclosure(
          "shot_list",
          `${item.brief}\n\nFilm on a phone; the cutting room trims, captions and crops it for ${item.channel_label}.`,
        ),
        disclosure: "Shot list prepared with AI assistance.",
        provenance: { item, voice_card: card, evidence: item.evidence },
      });
      continue;
    }
    const kind = item.format === "email" ? ("email" as const) : ("post" as const);
    const lessons = kind === "post" ? await lessonsOf(item.channel_id) : null;
    const draft = await draftItem({
      card,
      item,
      kind,
      accountId,
      language,
      ...(lessons ? { lessons } : {}),
      openings: openings[kind],
      answers,
      ways,
      style,
      rules:
        kind === "email"
          ? await emailRules(proposal.profile_id, item.job)
          : await postRules(proposal.profile_id, platforms.get(item.channel_id) ?? null, item.job),
      ...(opts.draftLlm ? { llm: opts.draftLlm } : {}),
    });
    openings[kind].push(openingLine(draft.body));
    rows.push({
      profile_id: proposal.profile_id,
      proposal_id: proposal.id,
      goal_id: item.goal_id,
      kind,
      channel_label: item.channel_label,
      scheduled_for: item.date,
      title: `${item.focus} · ${item.channel_label}, ${item.date}`,
      body: draft.body,
      disclosure: kind === "email" ? "Written with AI assistance." : "Written with AI assistance.",
      provenance: { ...draft.provenance, item, evidence: item.evidence },
    });
  }

  if (action.detail?.shots && action.detail.shots.length > 0) {
    const offerName =
      action.summary?.replace(/^A shot list for /, "").split(/ — |: (?=\d+ shots)/)[0] ??
      "the offer";
    rows.push({
      profile_id: proposal.profile_id,
      proposal_id: proposal.id,
      goal_id: null,
      kind: "shot_list",
      channel_label: action.detail.channel_label ?? "video",
      scheduled_for: null,
      title: `Shot list: ${offerName}`,
      body: withDisclosure(
        "shot_list",
        renderShotList(action.detail.shots, offerName) +
          (action.detail.script
            ? `\n\nWhat to say (in your own way):\n${action.detail.script}`
            : ""),
      ),
      disclosure: "Shot list prepared with AI assistance.",
      provenance: {
        shots: action.detail.shots,
        offer_id: action.detail.offer_id ?? null,
        voice_card: card,
        // publishReadiness reads the platform from `item.channel_id`: without it
        // the video made from this list could never be offered for publishing.
        ...(typeof action.detail.channel_id === "string"
          ? { item: { channel_id: action.detail.channel_id } }
          : {}),
        ...(action.detail.brief_id
          ? { brief_id: action.detail.brief_id, hook_index: action.detail.hook_index ?? null }
          : {}),
      },
    });
  }

  if (rows.length === 0) {
    throw new ContentError("the proposal carried nothing to produce", 422);
  }

  // D110: a list written for a calendar slot fills it, once; otherwise it is a new item.
  const slotId = action.detail?.slot_item_id;
  const filled = slotId && rows.length === 1 ? await fillSlot(slotId, rows[0]!, new Date()) : null;
  const inserted = filled ? [filled] : await db.insert(contentItems).values(rows).returning();
  await recordExecution({
    proposalId: proposal.id,
    result: { produced: inserted.length, kinds: inserted.map((r) => r.kind) },
  });

  // The drafts exist and the plan is executed whatever happens next; a
  // failure to propose publishing is logged, never an undone production.
  let publishing: PublishRun = { created: [], skipped: [] };
  try {
    publishing = await proposePublishing(
      proposal.profile_id,
      inserted.map((r) => r.id),
      opts.limitLlm ? { limitLlm: opts.limitLlm } : {},
    );
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "publish_proposals_failed",
        account_id: accountId,
        profile_id: proposal.profile_id,
        ...logSafeError(error),
      }),
    );
  }
  return { items: inserted, publishing };
}

/**
 * Put a shot list into the calendar slot it was written for, in one
 * conditional update while that slot is still open (./slot.ts). The slot keeps
 * its date, goal and channel. Null when it can't be filled (any more).
 */
async function fillSlot(
  slotId: string,
  row: typeof contentItems.$inferInsert,
  now: Date,
): Promise<ContentItemRow | null> {
  const provenance = { ...(row.provenance as Record<string, unknown>) };
  delete provenance.item;
  const [filled] = await db
    .update(contentItems)
    .set({
      proposal_id: row.proposal_id,
      title: row.title,
      body: row.body,
      disclosure: row.disclosure,
      provenance: sql`coalesce(${contentItems.provenance}, '{}'::jsonb) || ${JSON.stringify(provenance)}::jsonb`,
    })
    .where(slotIsOpen(row.profile_id, slotId, now))
    .returning();
  return filled ?? null;
}

/** The queue, soonest first — the /content screen's one read. */
export async function contentQueue(profileId: string): Promise<ContentItemRow[]> {
  return db
    .select()
    .from(contentItems)
    .where(eq(contentItems.profile_id, profileId))
    .orderBy(contentItems.scheduled_for, contentItems.created_at);
}
