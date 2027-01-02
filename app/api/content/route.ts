// The content API — Phase 3 Session C (P3-15..17).
//
//   GET  /api/content                    the scheduled queue + producible proposals
//   POST /api/content {action}           "plan" | "first_posts" | "shotlist" → a PROPOSAL
//                                        (drafts nothing; first_posts is G-5's three posts)
//   POST /api/content {action:"produce"} an approved proposal → drafted, disclosed items
//   POST /api/content {action:"withdraw", item_id}  P3-21e: a published post's stored
//                                        undo, through the engine (deletes it on Meta)
//   POST /api/content {action:"run_ad", item_id, audience?, daily_budget_minor?, run_days?}
//                                        P3-54: "Run this as an ad" → ONE proposal that,
//                                        approved, creates the ad on Meta, paused
//   POST /api/content {action:"posting_clock", hour, zone?}  D108: the hour (and zone)
//                                        posts are planned at, on the buyers' clock
//   POST /api/content {action:"go_live", build_id}  P3-54: the separate go-live
//                                        proposal for a created ad (made automatically
//                                        when the build completes; this is the fallback)
//
// Proposing needs only the profile; PRODUCING spends model tokens on
// drafts, so it demands the same signed-in user who could have
// approved the plan — production is the paid half of an approval.

import { CONNECTIONS_WORDS, sayServer } from "../../../components/connections/server-words";
import { logSafeError } from "../../../lib/core/log-safe";
import { matchingSession, resolveAccess } from "../../../lib/auth/access";
import { and, eq, inArray } from "drizzle-orm";
import { type NextRequest, NextResponse } from "next/server";
import { db } from "../../../db";
import { proposals } from "../../../db/schema";
import { sessionDRealWritesOn } from "../../../lib/env";
import { ExecutionRefused } from "../../../lib/execution/engine";
import { holdWords, postHolds } from "../../../lib/execution/outlook";
import { practisedOf } from "../../../lib/execution/practice";
import { PRACTICE_RUN } from "../../../lib/execution/practice-words";
import { ExecutionConnectionError } from "../../../lib/execution/connections";
import { PublishError } from "../../../lib/execution/providers/meta";
import { ContentError, proposeContentPlan, waitingPlan } from "../../../lib/content/plan";
import { postsContext } from "../../../lib/content/context";
import { ownPostsCard } from "../../../lib/content/own-posts";
import { marketSummary } from "../../../lib/research/market";
import { contentQueue, produceFromProposal } from "../../../lib/content/produce";
import {
  CAPTION_MAX,
  MAX_CLIPS_PER_ITEM,
  MAX_CLIP_BYTES,
  MAX_DIRECT_CLIP_BYTES,
  ON_SCREEN_MAX,
  footageView,
  uploadMode,
} from "../../../lib/content/footage";
import { filmSheets } from "../../../lib/content/film";
import { generationView, isGenerationProposal } from "../../../lib/content/generation";
import { mediaTargetRefusal, supersededByFootage } from "../../../lib/content/media-item";
import { isPublishProposal, publishBlocks } from "../../../lib/content/publish";
import { CONTENT_WORDS, blockWords, opensConnections } from "../../../lib/content/publish-words";
import { PLATFORMS } from "../../../lib/connectors/named-tools";
import { evidenceWords } from "../../../lib/content/source-words";
import { loadFactWords } from "../../../lib/bank/words";
import { requestTr } from "../../../lib/i18n/request-tr";
import type { AppLocale } from "../../../lib/i18n/locales";
import { trFor } from "../../../lib/i18n/server-tr";
import { ruleHeldIn } from "../../../lib/watch/line";
import { titleIn } from "../../../lib/proposals/title-words";
import { withdrawItem } from "../../../lib/content/publishing";
import { withdrawable } from "../../../lib/content/posting-service-publish";
import { tiktokItemStates } from "../../../lib/content/tiktok-publish";
import { proposeShotList } from "../../../lib/content/shotlist";
import { contentWatchUntil } from "../../../lib/content/watch";
import { ProposalError } from "../../../lib/proposals/service";
import { adItemStates, proposeAdRun, proposeGoLive } from "../../../lib/ads/adcreate";
import type { AdAudienceInput } from "../../../lib/ads/targeting";
import { postOutcomes } from "../../../lib/trust/post-readback";
import { videoVerdicts } from "../../../lib/content/winners";
import { requireRole } from "../../../lib/auth/roles";
import {
  PostingClockError,
  buyerZone,
  postingClock,
  sellToCountries,
  setPostingClock,
} from "../../../lib/market/buyers";
import { ensureTimezone } from "../../../lib/hours/timezone";
import type { RoleAction } from "../../../lib/auth/roles";

type Say = (text: string) => string;

/** A sentence the server wrote about a post, in the reader's language; one it doesn't know stays as it is. */
async function serverSay(): Promise<Say> {
  const { tr, locale } = await requestTr(CONNECTIONS_WORDS);
  return (text) => {
    const held = ruleHeldIn(text, locale);
    return held === text ? sayServer(text, tr, locale) : held;
  };
}

function onError(error: unknown, say: Say = (text) => text): NextResponse {
  if (
    error instanceof ContentError ||
    error instanceof ProposalError ||
    error instanceof ExecutionRefused ||
    error instanceof ExecutionConnectionError
  ) {
    const waiting = error instanceof ContentError ? error.waiting : null;
    return NextResponse.json(
      { error: say(error.message), ...(waiting ? { waiting_proposal_id: waiting } : {}) },
      { status: error.status },
    );
  }
  // The owner's sentence from the publish path (meta-errors / P3-24a), never Meta's raw text.
  if (error instanceof PublishError) {
    return NextResponse.json({ error: say(error.message) }, { status: 409 });
  }
  if (error instanceof PostingClockError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  console.error(JSON.stringify({ event: "content_error", ...logSafeError(error) }));
  return NextResponse.json({ error: "something went wrong on our side" }, { status: 500 });
}

/**
 * TASKS-TEDI 182: per approved post, why it won't go out as things stand, or
 * that it was only a practice run. One extra line: a read that fails is
 * logged, and the post shows what it showed before.
 */
async function postOutlook(
  accountId: string,
  items: Awaited<ReturnType<typeof contentQueue>>,
  locale: AppLocale,
  say: Say,
): Promise<Map<string, { held: string; practised: boolean }>> {
  const out = new Map<string, { held: string; practised: boolean }>();
  const waiting = items.filter(
    (i) => i.publish_proposal_id !== null && (i.status === "queued" || i.status === "failed"),
  );
  if (waiting.length === 0) return out;
  try {
    const ids = waiting.map((i) => i.publish_proposal_id as string);
    const [practised, rows] = await Promise.all([
      practisedOf(ids),
      db.select().from(proposals).where(inArray(proposals.id, ids)),
    ]);
    const holds = await postHolds(
      accountId,
      rows.filter((p) => p.status === "approved" && !practised.has(p.id)),
      "due",
    );
    const tr = trFor(locale, "outlookWords");
    for (const i of waiting) {
      const id = i.publish_proposal_id as string;
      const hold = holds.get(id);
      if (practised.has(id)) out.set(i.id, { held: say(PRACTICE_RUN), practised: true });
      else if (i.status === "queued" && hold) {
        const held = tr("approved", { why: holdWords(hold, tr, locale) });
        out.set(i.id, { held, practised: false });
      }
    }
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "post_outlook_failed",
        account_id: accountId,
        ...logSafeError(error),
      }),
    );
  }
  return out;
}

function isShotListAction(action: unknown): boolean {
  const shots = (action as { detail?: { shots?: unknown } } | null)?.detail?.shots;
  return Array.isArray(shots) && shots.length > 0;
}

export async function GET(): Promise<NextResponse> {
  const access = await resolveAccess();
  const profileId = access?.profile_id ?? null;
  if (!access || !profileId)
    return NextResponse.json({ error: "no intake session" }, { status: 401 });
  try {
    // L-4c: the server's own sentences in the reader's language.
    const { tr, locale } = await requestTr(CONTENT_WORDS);
    const say = await serverSay();
    const [items, producible] = await Promise.all([
      contentQueue(profileId),
      db
        .select({ id: proposals.id, action: proposals.action })
        .from(proposals)
        .where(
          and(
            eq(proposals.profile_id, profileId),
            eq(proposals.module, "content"),
            inArray(proposals.status, ["approved"]),
          ),
        ),
    ]);
    // P3-52/53: footage and the AI fallback, for every item that can take media.
    const targets = items.filter((i) => mediaTargetRefusal(i) === null).map((i) => i.id);
    const mode = uploadMode();
    const superseded: string[] = [];
    for (const i of items) {
      if (i.status === "queued" && (await supersededByFootage(i))) superseded.push(i.id);
    }
    const canWithdraw = await withdrawable(profileId);
    const ads = await adItemStates(profileId, items);
    const outlook = await postOutlook(access.account_id, items, locale, say);
    return NextResponse.json({
      // Why a post failed or waits is stored in English and said in the reader's language here.
      items: items.map((i) => ({
        ...i,
        last_error: i.last_error === null ? null : say(i.last_error),
        // False = its run kept no undo, so Withdraw isn't offered (a published post only).
        can_withdraw: canWithdraw.has(i.id),
        // TASKS-TEDI 182: what really happens at its time, when that isn't "it goes out".
        ...outlook.get(i.id),
      })),
      // D110: per drafted shot list, what to film and what the cutting room starts with.
      film: await filmSheets(profileId, items),
      // 2026-11-30: before any post exists, what Lex would plan them around (lib/content/context).
      context: items.length === 0 ? await postsContext(access.account_id, profileId) : null,
      // TASKS-TEDI 160: how many video ideas are rising, from this week's read; null says nothing.
      // One optional line: a read that fails must not take the posts with it.
      moving: await marketSummary(profileId).catch((error: unknown) => {
        console.error(
          JSON.stringify({
            event: "market_summary_failed",
            account_id: access.account_id,
            ...logSafeError(error),
          }),
        );
        return null;
      }),
      // TASKS-TEDI 189: the posts the owner made by hand. A read that fails must not take the rest with it.
      own_posts: await ownPostsCard(profileId).catch((error: unknown) => {
        console.error(
          JSON.stringify({
            event: "own_posts_card_failed",
            account_id: access.account_id,
            ...logSafeError(error),
          }),
        );
        return [];
      }),
      media: {
        upload_mode: mode,
        limits: {
          clip_bytes: mode === "direct" ? MAX_DIRECT_CLIP_BYTES : MAX_CLIP_BYTES,
          clips_per_item: MAX_CLIPS_PER_ITEM,
          on_screen: ON_SCREEN_MAX,
          caption: CAPTION_MAX,
        },
        footage: await footageView(profileId, targets),
        generation: await generationView(profileId, items),
        // Approved generated items whose footage arrived: they won't be published (real footage wins).
        superseded,
      },
      // P3-21a: why each draft isn't headed for publishing, in the owner's words —
      // L-4c: in the reader's language, with a flag (not a word match) for the
      // ones Connections fixes.
      ...(await (async () => {
        const blocks = Object.entries(await publishBlocks(profileId, items));
        return {
          publish_notes: Object.fromEntries(
            blocks.map(([id, b]) => [id, blockWords(b, tr, locale)]),
          ),
          publish_connect: blocks.filter(([, b]) => opensConnections(b)).map(([id]) => id),
        };
      })()),
      // Each platform's own card on Connections: a post that waits for one leads to it.
      connect_at: {
        instagram: PLATFORMS.instagram.href(),
        facebook: PLATFORMS.facebook.href(),
        tiktok: PLATFORMS.tiktok.href(),
      },
      // What each item was written from, named in the reader's language.
      evidence_words: evidenceWords(items, await loadFactWords(locale), trFor(locale, "studio")),
      // The Session D real-write gate (lib/env.ts): off until the two-week test completes.
      real_writes: sessionDRealWritesOn(),
      // D108: where the buyers are (ads aim there) and the clock posts are planned on.
      market: await (async () => {
        const [sellTo, clock] = await Promise.all([
          sellToCountries(profileId),
          postingClock(profileId),
        ]);
        const zones = [
          ...new Set(
            [
              clock.zone,
              ...sellTo.codes.map((c) => buyerZone(c)?.zone ?? null),
              await ensureTimezone(profileId).then((t) => t.zone),
            ].filter((z): z is string => z !== null),
          ),
        ];
        return { sell_to: sellTo, clock, zones };
      })(),
      // Rule 15: while the watch runs, nothing is proposed — the screen says so up front.
      watching_until: await contentWatchUntil(profileId),
      // TASKS-TEDI 198: the plan waiting for a yes, so the page leads to it.
      plan_waiting: await waitingPlan(profileId),
      // P3-23b: each published item's own measured figures and verdict.
      // TikTok's figures aren't read, so a live TikTok video says nothing rather than "not published".
      performance: Object.fromEntries(
        Object.entries(await postOutcomes(profileId)).filter(
          ([id]) => items.find((i) => i.id === id)?.platform !== "tiktok",
        ),
      ),
      // HW-5 (D101): each published video's call under the winner rule, once it has been measured.
      video_calls: Object.fromEntries(
        (await videoVerdicts(profileId))
          .filter((v) => v.age_days !== null)
          .map((v) => [
            v.item_id,
            {
              call: v.call,
              age_days: v.age_days,
              arithmetic: v.arithmetic,
              hook: v.made_from?.hook || null,
            },
          ]),
      ),
      // P3-54: per item, whether it can run as an ad and where its ad stands.
      ads: Object.fromEntries(
        Object.entries(ads).map(([id, ad]) => [
          id,
          ad.build?.last_error
            ? { ...ad, build: { ...ad.build, last_error: say(ad.build.last_error) } }
            : ad,
        ]),
      ),
      // 2026-11-08: items headed for TikTok — the settings chosen, and whether they may change.
      tiktok: await tiktokItemStates(profileId, items),
      // A publish proposal publishes one finished item; it never produces.
      producible: producible
        .filter((p) => !isPublishProposal(p.action) && !isGenerationProposal(p.action))
        .map((p) => ({
          id: p.id,
          summary:
            titleIn(p.action as { summary?: unknown }, locale) ??
            trFor(locale, "chartsWords")("proposal.aProposal"),
          // D110: a shot list opens as the filming sheet; anything else gets drafted.
          film: isShotListAction(p.action),
        })),
    });
  } catch (error) {
    return onError(error);
  }
}

/** Idea 52: the role each action needs (lib/auth/roles); an action not listed asks for an owner. */
const CONTENT_ROLE: Record<string, RoleAction> = {
  plan: "proposals.generate",
  first_posts: "proposals.generate",
  shotlist: "proposals.generate",
  run_ad: "proposals.generate",
  go_live: "proposals.generate",
  produce: "content.draft",
  withdraw: "proposals.carry_out",
  posting_clock: "content.draft",
};

export async function POST(request: NextRequest): Promise<NextResponse> {
  const access = await resolveAccess();
  const profileId = access?.profile_id ?? null;
  if (!profileId) return NextResponse.json({ error: "no intake session" }, { status: 401 });
  const { tr } = await requestTr(CONTENT_WORDS);
  const say = await serverSay();
  try {
    const body = (await request.json()) as {
      action?: unknown;
      proposal_id?: unknown;
      item_id?: unknown;
      build_id?: unknown;
      audience?: unknown;
      daily_budget_minor?: unknown;
      run_days?: unknown;
      hour?: unknown;
      zone?: unknown;
    };
    const denied = requireRole(access, CONTENT_ROLE[String(body.action)] ?? "rules.manage");
    if (denied) return denied;

    if (body.action === "plan") {
      const proposal = await proposeContentPlan(profileId);
      return NextResponse.json({ proposal_id: proposal.id, status: proposal.status });
    }
    if (body.action === "first_posts") {
      const proposal = await proposeContentPlan(profileId, { firstPosts: true });
      return NextResponse.json({ proposal_id: proposal.id, status: proposal.status });
    }
    if (body.action === "shotlist") {
      const proposal = await proposeShotList(profileId);
      return NextResponse.json({ proposal_id: proposal.id, status: proposal.status });
    }
    if (body.action === "produce") {
      const session = await matchingSession();
      if (!session) {
        return NextResponse.json({ error: tr("error.produceSignedIn") }, { status: 401 });
      }
      if (typeof body.proposal_id !== "string") {
        return NextResponse.json({ error: tr("error.proposalId") }, { status: 422 });
      }
      const { items, publishing } = await produceFromProposal(body.proposal_id, {
        expectedProfileId: profileId,
      });
      return NextResponse.json({
        produced: items.length,
        item_ids: items.map((i) => i.id),
        publishing: publishing.created.length,
      });
    }
    if (body.action === "withdraw") {
      // A write to Meta: the same signed-in owner who could have approved it.
      const session = await matchingSession();
      if (!session) {
        return NextResponse.json({ error: tr("error.withdrawSignedIn") }, { status: 401 });
      }
      if (typeof body.item_id !== "string") {
        return NextResponse.json({ error: tr("error.itemId") }, { status: 422 });
      }
      const execution = await withdrawItem({
        itemId: body.item_id,
        profileId,
        userId: session.user_id,
      });
      return NextResponse.json({ withdrawn: execution.status === "undone" });
    }
    if (body.action === "run_ad") {
      // P3-54: a proposal only — nothing is sent until it is approved and the runner builds it.
      if (typeof body.item_id !== "string") {
        return NextResponse.json({ error: tr("error.itemId") }, { status: 422 });
      }
      const out = await proposeAdRun(profileId, {
        item_id: body.item_id,
        ...(audienceOf(body.audience) ? { audience: audienceOf(body.audience) } : {}),
        ...(Number.isSafeInteger(body.daily_budget_minor)
          ? { daily_budget_minor: body.daily_budget_minor as number }
          : {}),
        ...(Number.isInteger(body.run_days) ? { run_days: body.run_days as number } : {}),
      });
      if ("skipped" in out) return NextResponse.json({ error: say(out.skipped) }, { status: 409 });
      return NextResponse.json({ proposal_id: out.created.id, status: out.created.status });
    }
    if (body.action === "posting_clock") {
      // D108: new publish proposals use it; ones already made keep their time.
      const clock = await setPostingClock(profileId, { hour: body.hour, zone: body.zone });
      return NextResponse.json({ clock });
    }
    if (body.action === "go_live") {
      if (typeof body.build_id !== "string") {
        return NextResponse.json({ error: tr("error.buildId") }, { status: 422 });
      }
      const out = await proposeGoLive(profileId, body.build_id);
      if ("skipped" in out) return NextResponse.json({ error: out.skipped }, { status: 409 });
      return NextResponse.json({ proposal_id: out.created.id, status: out.created.status });
    }
    return NextResponse.json({ error: tr("error.action") }, { status: 422 });
  } catch (error) {
    return onError(error, say);
  }
}

/** P3-54: an audience from the client, kept to the shape the builder takes; anything else is dropped. */
function audienceOf(raw: unknown): AdAudienceInput | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const a = raw as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
  const text = (v: unknown) =>
    typeof v === "string" && v.trim() !== "" ? v.trim().slice(0, 200) : undefined;
  const loc = (a.location ?? null) as Record<string, unknown> | null;
  const location =
    loc && typeof loc === "object"
      ? Object.fromEntries(
          Object.entries({
            country: text(loc.country),
            latitude: num(loc.latitude),
            longitude: num(loc.longitude),
            radius_km: num(loc.radius_km),
            label: text(loc.label),
          }).filter(([, v]) => v !== undefined),
        )
      : undefined;
  const out: AdAudienceInput = Object.fromEntries(
    Object.entries({
      location,
      age_min: num(a.age_min),
      age_max: num(a.age_max),
      interests: text(a.interests),
    }).filter(([, v]) => v !== undefined),
  );
  return Object.keys(out).length > 0 ? out : null;
}
