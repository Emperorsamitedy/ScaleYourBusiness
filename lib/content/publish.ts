// Publish proposals — P3-21a (Session D, layer D2), rule 12.
//
// The owner approves the finished item, not just the plan: the calendar
// proposal (P3-15) was approved before a word was drafted, so every
// drafted item headed for a connected Meta asset gets its OWN proposal,
// carrying what will go out, where, and when. Approving it is the
// recorded human approval the publish path will execute under.
//
// What this does NOT do: send anything. The proposal names its item,
// platform and target and carries no pre-bound execution plan; since
// P3-21b the due runner routes an approved one to the Meta executor
// through lib/content/publishing's publishPlan, which picks the op from
// the item itself. Nothing here calls Meta.
//
// Which items qualify is data, not code (rule 4): the item's channel has
// a `platform` field from the channel_platform vocabulary, and
// PUBLISH_PLATFORMS says which of those values Meta publishing serves and
// what each needs. Every item that doesn't qualify carries a reason the
// queue shows, in the owner's words.

import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "../../db";
import { businessProfiles, contentItems } from "../../db/schema";
import { postingServiceEnv } from "../env";
import { activeExecutionConnection, executionSecret } from "../execution/connections";
import { POSTING_SERVICE_ROUTE, SERVICE_PROVIDER } from "../execution/posting-service-route";
import { parseMetaExecutionCredential } from "../execution/providers/meta";
import {
  parsePostingServiceCredential,
  serviceTargetId,
} from "../execution/providers/posting-service";
import { parseTikTokCredential, parseTikTokSettings } from "../execution/providers/tiktok";
import { INSTAGRAM_PROVIDER, parseInstagramCredential } from "../execution/providers/instagram";
import { DEFAULT_POSTING_HOUR, postingClock } from "../market/buyers";
import type { HardLimit, LimitLlm } from "../proposals/hard-limits";
import {
  checkHardLimits,
  ensureHardLimits,
  limitCaption,
  liveLimitLlm,
} from "../proposals/hard-limits";
import type { ProposalRow } from "../proposals/service";
import { createProposal } from "../proposals/service";
import { suppressedKinds } from "../trust/suppression";
import { readChannel } from "./channel-kind";
import { mediaOf } from "./media-item";
import { linksIn } from "./links";
import { filledIn, serviceTikTokSettings } from "./tiktok-service-settings";
import type { PublishBlock } from "./publish-words";
import { ZONE_UNKNOWN, blockWords } from "./publish-words";

export const PUBLISH_KIND = "content_publishing";
/**
 * The hour a publish proposal posts at unless the owner picks another
 * (P3-21a). Since D108 (2026-12-13) it is an hour on the buyers' clock
 * (lib/market/buyers postingClock), not the business's own.
 */
export { DEFAULT_POSTING_HOUR };
export const PUBLISH_EXPIRY_DAYS = 14;
export const PUBLISH_UNDO = "ScaleX deletes the post; Meta keeps no copy.";
/**
 * 2026-11-08: TikTok's API has no delete, so a TikTok post is labelled
 * irreversible ("hard") before approval and says how it comes down.
 */
export const TIKTOK_PUBLISH_UNDO =
  "TikTok doesn't let apps delete a post, so ScaleX can't take it down: delete it in the TikTok app.";

/**
 * 2026-12-15: Instagram's own sign-in has no delete, so an Instagram post
 * going out that way is labelled irreversible ("hard") before approval.
 */
export const INSTAGRAM_LOGIN_PUBLISH_UNDO =
  "Instagram doesn't let ScaleX delete a post made through Instagram's own sign-in, so ScaleX can't take it down: delete it in the Instagram app.";

/**
 * TASKS-TEDI 144: what the owner reads before approving a post that goes out
 * through the posting service. Instagram has no delete that way ("hard"). A
 * Page post can be asked down, and Facebook answers, so it is "moderate".
 */
export const SERVICE_PUBLISH_UNDO: Readonly<Record<"instagram" | "facebook" | "tiktok", string>> = {
  tiktok: TIKTOK_PUBLISH_UNDO,
  instagram:
    "Instagram doesn't let a posting service delete a post, so ScaleX can't take it down: delete it in the Instagram app.",
  facebook:
    "ScaleX asks Facebook to take the post down and tells you whether it did. If it didn't, delete it on the Page.",
};

/** Said on the proposal: TikTok takes only public videos through the posting service. */
export const TIKTOK_PUBLIC = "Everyone can see it on TikTok";

/** The downside case of a post, by how it can come down again. */
const DOWNSIDE = {
  tiktok:
    "It does nothing you can measure, and ScaleX can't take it down: you'd delete it in the TikTok app.",
  instagram:
    "It does nothing you can measure, and ScaleX can't take it down: you'd delete it in the Instagram app.",
  page: "It does nothing you can measure. You can ask to take it down while Facebook stays connected here; Facebook may refuse.",
  easy: "It does nothing you can measure, and you can withdraw it at any time.",
} as const;

/**
 * Pure: what an approval says of taking the post down once it goes out through
 * the posting service. One that changes over to it is told the same (TASKS-TEDI 191).
 */
export function serviceTerms(platform: "instagram" | "facebook" | "tiktok"): {
  irreversible: boolean;
  downside: string;
  reversibility: { level: "hard" | "moderate"; if_you_change_your_mind: string };
} {
  const irreversible = platform !== "facebook";
  return {
    irreversible,
    downside: DOWNSIDE[platform === "facebook" ? "page" : platform],
    reversibility: {
      level: irreversible ? "hard" : "moderate",
      if_you_change_your_mind: SERVICE_PUBLISH_UNDO[platform],
    },
  };
}

/** The route an Instagram publish proposal takes: Facebook Login (Meta) or Instagram's own sign-in. */
export const INSTAGRAM_LOGIN_ROUTE = "instagram_login" as const;

export type PublishPlatform = "facebook" | "instagram" | "tiktok";

/** channel_platform vocabulary value → what publishing needs for it (Meta, and TikTok since 2026-11-08). */
export const PUBLISH_PLATFORMS: Readonly<
  Record<
    PublishPlatform,
    { label: string; target: "page_id" | "ig_user_id" | "open_id"; needs_media: boolean }
  >
> = {
  facebook: { label: "Facebook", target: "page_id", needs_media: false },
  instagram: { label: "Instagram", target: "ig_user_id", needs_media: true },
  tiktok: { label: "TikTok", target: "open_id", needs_media: true },
};

/** The connected TikTok account's id (2026-11-08). */
export interface TikTokAssets {
  open_id: string;
}

/** The Instagram account signed in through Instagram's own sign-in (2026-12-15). */
export interface InstagramLoginAssets {
  ig_user_id: string;
}

/** The account and the Page signed in through the posting service, ids only (TASKS-TEDI 144). */
export interface PostingServiceAssets {
  instagram: string | null;
  facebook: string | null;
  tiktok: string | null;
}

/** Item kinds that are published as posts. Shot lists are filmed; emails are sent elsewhere. */
const PUBLISHABLE_KINDS: ReadonlySet<string> = new Set(["post", "video"]);

export interface MetaAssets {
  page_id: string;
  ig_user_id: string | null;
}

export interface PublishTarget {
  page_id?: string;
  ig_user_id?: string;
  open_id?: string;
}

export interface ReadinessItem {
  kind: string;
  status: string;
  channel_label: string;
  scheduled_for: string | null;
  media_path: string | null;
  publish_proposal_id: string | null;
}

/** Which connection a post is approved for. None = the business's own Meta sign-in. */
export type PublishRoute = typeof INSTAGRAM_LOGIN_ROUTE | typeof POSTING_SERVICE_ROUTE;

export type Readiness =
  | { ok: true; platform: PublishPlatform; target: PublishTarget; route?: PublishRoute }
  | { ok: false; reason: string };

type Check =
  | { ok: true; platform: PublishPlatform; target: PublishTarget; route?: PublishRoute }
  | { ok: false; block: PublishBlock };

/** A refusal as its code and values (L-4c). */
function no(code: PublishBlock["code"], values?: PublishBlock["values"]): Check {
  return { ok: false, block: values ? { code, values } : { code } };
}

type ReadinessArgs = {
  item: ReadinessItem;
  platform: string | null;
  /** The platforms the channel's own words name, when that is more than one. */
  several?: readonly string[];
  assets: MetaAssets | null;
  /** The connected TikTok account, when there is one. */
  tiktok?: TikTokAssets | null;
  /** The Instagram account from Instagram's own sign-in, when there is one (2026-12-15). */
  instagramLogin?: InstagramLoginAssets | null;
  /** What is signed in through the posting service, used only where neither of the two above is. */
  service?: PostingServiceAssets | null;
  zone: string | null;
  zoneReason?: string;
};

/**
 * Pure: can this item get a publish proposal, and if not, why not — in
 * the words the queue shows. `platform` is the channel's vocabulary value.
 */
export function publishReadiness(args: ReadinessArgs): Readiness {
  const c = check(args);
  return c.ok ? c : { ok: false, reason: blockWords(c.block) };
}

/** L-4c: why not, as a code and its values (lib/content/publish-words); null when it qualifies. */
export function publishBlockOf(args: ReadinessArgs): PublishBlock | null {
  const c = check(args);
  return c.ok ? null : c.block;
}

function check(args: ReadinessArgs): Check {
  const { item, platform, assets } = args;
  if (item.publish_proposal_id !== null) return no("proposed");
  if (item.status !== "drafted") return no("notDraft", { status: item.status });
  if (item.kind === "shot_list") return no("shotList");
  if (item.kind === "email") return no("email");
  if (!PUBLISHABLE_KINDS.has(item.kind)) return no("kind", { kind: item.kind });
  if (args.several) return no("severalPlatforms", { channel: item.channel_label });
  if (platform === null || !Object.prototype.hasOwnProperty.call(PUBLISH_PLATFORMS, platform)) {
    return no("channel", { channel: item.channel_label });
  }
  const spec = PUBLISH_PLATFORMS[platform as PublishPlatform];
  if (platform === "tiktok") {
    // TikTok takes videos only (Direct Post, FILE_UPLOAD).
    const tiktok = args.tiktok ?? null;
    // The business's own TikTok sign-in first, the posting service where there is none.
    const viaService = tiktok === null ? (args.service?.tiktok ?? null) : null;
    const openId = tiktok?.open_id ?? viaService;
    if (openId === null) return no("connectTikTok");
    if (item.media_path === null || !/\.(mp4|mov|webm)$/i.test(item.media_path)) {
      return no("tiktokNeedsVideo");
    }
    if (item.scheduled_for === null) return no("noDate");
    if (args.zone === null) return no("zone", { reason: args.zoneReason ?? ZONE_UNKNOWN });
    return {
      ok: true,
      platform: "tiktok",
      target: { open_id: openId },
      ...(viaService !== null ? { route: POSTING_SERVICE_ROUTE } : {}),
    };
  }
  // 2026-12-15: Instagram through Instagram's own sign-in, when Meta has no Instagram account.
  const igLogin = args.instagramLogin ?? null;
  const viaInstagramLogin =
    platform === "instagram" && igLogin !== null && (assets === null || assets.ig_user_id === null);
  // TASKS-TEDI 144: the posting service, only where the business has no sign-in of its own for it.
  const own =
    viaInstagramLogin ||
    (assets !== null && (platform === "facebook" || assets.ig_user_id !== null));
  const viaService = own ? null : (args.service?.[platform as "instagram" | "facebook"] ?? null);
  if (assets === null && !viaInstagramLogin && viaService === null) {
    return no("connect", { platform: spec.label });
  }
  const id = viaInstagramLogin
    ? (igLogin as InstagramLoginAssets).ig_user_id
    : viaService !== null
      ? viaService
      : spec.target === "page_id"
        ? (assets as MetaAssets).page_id
        : (assets as MetaAssets).ig_user_id;
  if (id === null) return no("noInstagram");
  if (spec.needs_media && item.media_path === null)
    return no("needsMedia", { platform: spec.label });
  if (
    platform === "instagram" &&
    // The posting service takes a PNG for Instagram; Instagram's own API doesn't.
    viaService === null &&
    item.media_path !== null &&
    /\.png$/i.test(item.media_path)
  ) {
    return no("png");
  }
  if (item.scheduled_for === null) return no("noDate");
  if (args.zone === null) return no("zone", { reason: args.zoneReason ?? ZONE_UNKNOWN });
  return {
    ok: true,
    platform: platform as PublishPlatform,
    target: { [spec.target]: id },
    ...(viaInstagramLogin ? { route: INSTAGRAM_LOGIN_ROUTE } : {}),
    ...(viaService !== null ? { route: POSTING_SERVICE_ROUTE } : {}),
  };
}

function localMs(at: Date, zone: string): number {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(at)
      .map((x) => [x.type, x.value]),
  ) as Record<string, string>;
  return Date.UTC(
    Number(p.year),
    Number(p.month) - 1,
    Number(p.day),
    Number(p.hour),
    Number(p.minute),
    Number(p.second),
  );
}

/** Pure: the instant at which a local date and hour occur in a zone (DST-aware). */
export function zonedInstant(date: string, hour: number, zone: string): Date {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const wanted = Date.UTC(y, m - 1, d, hour, 0, 0);
  let guess = wanted;
  for (let i = 0; i < 3; i++) guess = wanted - (localMs(new Date(guess), zone) - guess);
  return new Date(guess);
}

/** The connected Meta publishing assets for an account, ids only, or null. */
export async function metaAssets(accountId: string): Promise<MetaAssets | null> {
  const row = await activeExecutionConnection(accountId, "meta_publish");
  if (!row || row.status !== "connected") return null;
  const cred = parseMetaExecutionCredential(executionSecret(row), "meta_publish");
  return cred.page_id === null ? null : { page_id: cred.page_id, ig_user_id: cred.ig_user_id };
}

/** The connected TikTok posting account for an account, id only, or null (2026-11-08). */
export async function tiktokAssets(accountId: string): Promise<TikTokAssets | null> {
  const row = await activeExecutionConnection(accountId, "tiktok_publish");
  if (!row || row.status !== "connected") return null;
  return { open_id: parseTikTokCredential(executionSecret(row)).open_id };
}

/** The Instagram account from Instagram's own sign-in, id only, or null (2026-12-15). */
export async function instagramLoginAssets(
  accountId: string,
): Promise<InstagramLoginAssets | null> {
  const row = await activeExecutionConnection(accountId, INSTAGRAM_PROVIDER);
  if (!row || row.status !== "connected") return null;
  return { ig_user_id: parseInstagramCredential(executionSecret(row)).ig_user_id };
}

/** What is signed in through the posting service, ids only, or null without its key (TASKS-TEDI 144). */
export async function postingServiceAssets(
  accountId: string,
): Promise<PostingServiceAssets | null> {
  if (postingServiceEnv() === null) return null;
  const idOf = async (platform: "instagram" | "facebook" | "tiktok"): Promise<string | null> => {
    const row = await activeExecutionConnection(accountId, SERVICE_PROVIDER[platform]);
    if (!row || row.status !== "connected") return null;
    return serviceTargetId(parsePostingServiceCredential(executionSecret(row)));
  };
  const [instagram, facebook, tiktok] = await Promise.all([
    idOf("instagram"),
    idOf("facebook"),
    idOf("tiktok"),
  ]);
  return instagram === null && facebook === null && tiktok === null
    ? null
    : { instagram, facebook, tiktok };
}

/** The channel_platform value behind an item, from the planned slot's channel (./channel-kind). */
async function itemPlatform(
  profileId: string,
  provenance: unknown,
): Promise<Pick<ReadinessArgs, "platform" | "several">> {
  const channelId = (provenance as { item?: { channel_id?: unknown } } | null)?.item?.channel_id;
  if (typeof channelId !== "string") return { platform: null };
  const channel = await readChannel(profileId, channelId);
  return {
    platform: channel?.platform ?? null,
    ...(channel?.several ? { several: channel.several } : {}),
  };
}

function evidenceOf(provenance: unknown): string[] {
  const e = (provenance as { evidence?: unknown } | null)?.evidence;
  return Array.isArray(e) ? e.filter((x): x is string => typeof x === "string") : [];
}

export interface PublishRun {
  created: ProposalRow[];
  skipped: { item_id: string; reason: string }[];
  /** L-4c: each skipped item's reason as its code and values, for saying it in the reader's language. */
  blocks?: Record<string, PublishBlock>;
}

function skip(out: PublishRun, itemId: string, block: PublishBlock): void {
  out.skipped.push({ item_id: itemId, reason: blockWords(block) });
  out.blocks = { ...out.blocks, [itemId]: block };
}

/**
 * One publish proposal per qualifying drafted item, linked back on the
 * item. Idempotent: an item that already has one is skipped. Hard limits
 * (13.5) and suppression (P3-28) apply as to every proposal.
 */
export async function proposePublishing(
  profileId: string,
  itemIds: readonly string[],
  opts: { now?: Date; limitLlm?: LimitLlm; postingHour?: number } = {},
): Promise<PublishRun> {
  const out: PublishRun = { created: [], skipped: [], blocks: {} };
  if (itemIds.length === 0) return out;
  const now = opts.now ?? new Date();
  // D108: the hour and zone are the owner's, else the buyers', else the business's own.
  const clock = await postingClock(profileId);
  const hour = opts.postingHour ?? clock.hour;

  const items = await db
    .select()
    .from(contentItems)
    .where(and(eq(contentItems.profile_id, profileId), inArray(contentItems.id, [...itemIds])));
  const [profile] = await db
    .select({ account_id: businessProfiles.account_id })
    .from(businessProfiles)
    .where(eq(businessProfiles.id, profileId));
  const assets = profile ? await metaAssets(profile.account_id) : null;
  const tiktok = profile ? await tiktokAssets(profile.account_id) : null;
  const instagramLogin = profile ? await instagramLoginAssets(profile.account_id) : null;
  const service = profile ? await postingServiceAssets(profile.account_id) : null;
  const zone = clock.zone;

  let limits: HardLimit[] | null = null;
  const suppression = (await suppressedKinds(profileId)).get(PUBLISH_KIND);

  for (const item of items) {
    const ready = check({
      item,
      ...(await itemPlatform(profileId, item.provenance)),
      assets,
      tiktok,
      instagramLogin,
      service,
      zone,
      ...(clock.zone === null ? { zoneReason: clock.reason ?? ZONE_UNKNOWN } : {}),
    });
    if (!ready.ok) {
      skip(out, item.id, ready.block);
      continue;
    }
    if (suppression) {
      skip(out, item.id, { code: "declined", values: { count: suppression.rejections } });
      continue;
    }
    const date = item.scheduled_for as string;
    const publishAt = zonedInstant(date, hour, zone as string);
    if (publishAt.getTime() <= now.getTime()) {
      skip(out, item.id, { code: "passed", values: { date } });
      continue;
    }
    limits ??= (await ensureHardLimits(profileId, opts.limitLlm ?? liveLimitLlm)).limits;
    const verdict = checkHardLimits(limits, PUBLISH_KIND, { platforms: [ready.platform] });

    const spec = PUBLISH_PLATFORMS[ready.platform];
    const isTikTok = ready.platform === "tiktok";
    // 2026-12-15: Instagram's own sign-in has no delete — labelled like TikTok.
    const viaInstagramLogin = ready.route === "instagram_login";
    // TASKS-TEDI 144: through the posting service, said as it is before approval.
    const viaService = ready.route === POSTING_SERVICE_ROUTE;
    const serviceUndo = viaService ? SERVICE_PUBLISH_UNDO[ready.platform] : null;
    // On that route TikTok posts are for everyone: the settings are on the item before it is shown.
    const publicSettings =
      isTikTok && viaService ? serviceTikTokSettings(item.tiktok_settings) : null;
    const irreversible =
      isTikTok || viaInstagramLogin || (viaService && ready.platform === "instagram");
    const hh = `${String(hour).padStart(2, "0")}:00`;
    const evidence = evidenceOf(item.provenance);
    const carried = (item.provenance as { link?: unknown } | null)?.link;
    const links = [
      ...new Set([
        ...(typeof carried === "string" && carried.startsWith("https://") ? [carried] : []),
        ...linksIn(item.body),
      ]),
    ];
    const expires = Math.min(now.getTime() + PUBLISH_EXPIRY_DAYS * 86_400_000, publishAt.getTime());
    const row = await createProposal({
      profile_id: profileId,
      module: "content",
      originating_finding: `publish:${item.id}`,
      action: {
        kind: PUBLISH_KIND,
        summary: `Publish "${item.title}" to ${spec.label} on ${date} at ${hh} (${zone})`,
        detail: {
          item_id: item.id,
          platform: ready.platform,
          target: ready.target,
          posting_hour: hour,
          zone,
          publish_at: publishAt.toISOString(),
          disclosure: item.disclosure,
          evidence,
          // M-7: every link in the post, exactly as it goes out, for the approval to show.
          ...(links.length > 0 ? { links } : {}),
          ...(ready.route ? { route: ready.route } : {}),
          // TikTok's AI-generated content label goes on generated clips (rule 17).
          ...(isTikTok ? { is_aigc: mediaOf(item.provenance)?.is_ai_generated === true } : {}),
          manual_limits: verdict.manual.map((l) => l.quote),
          // Read by the queue: the approval says irreversible, not "hard to undo".
          ...(irreversible ? { irreversible: true } : {}),
          ...(publicSettings
            ? { audience: "everyone", tiktok: parseTikTokSettings(publicSettings) }
            : {}),
          // The posting service labels anything not known to be the business's own footage.
          ...(viaService
            ? {
                is_aigc:
                  item.media_path !== null && mediaOf(item.provenance)?.is_ai_generated !== false,
              }
            : {}),
        },
      },
      scenario: {
        assumptions: [
          {
            statement: `"${item.title}" goes out exactly as you read it here`,
            value: null,
            source_field: evidence[0] ?? null,
            sensitivity: "low",
          },
          ...(publicSettings
            ? [
                {
                  statement: TIKTOK_PUBLIC,
                  value: null,
                  source_field: null,
                  sensitivity: "low",
                },
              ]
            : []),
        ],
        base_case: {
          case: "base",
          statement: `Posted to ${spec.label} on ${date} at ${hh} (${zone}), as drafted, with its AI disclosure.`,
          profit_delta_monthly: null,
          formula: null,
        },
        downside_case: {
          case: "downside",
          statement: isTikTok
            ? DOWNSIDE.tiktok
            : irreversible
              ? DOWNSIDE.instagram
              : serviceUndo !== null
                ? DOWNSIDE.page
                : DOWNSIDE.easy,
          profit_delta_monthly: null,
          formula: null,
        },
        upside_case: {
          case: "upside",
          statement:
            "Its reach is measured against your previous posts, so the next calendar learns from it.",
          profit_delta_monthly: null,
          formula: null,
        },
        breakeven_condition: "no spend: the cost is your review time",
      } as never,
      // TikTok's API has no delete: labelled irreversible BEFORE approval (rule 16).
      reversibility: irreversible
        ? {
            level: "hard",
            if_you_change_your_mind: isTikTok
              ? TIKTOK_PUBLISH_UNDO
              : (serviceUndo ?? INSTAGRAM_LOGIN_PUBLISH_UNDO),
          }
        : serviceUndo !== null
          ? { level: "moderate", if_you_change_your_mind: serviceUndo }
          : { level: "easy", if_you_change_your_mind: PUBLISH_UNDO },
      expires_at: new Date(expires).toISOString(),
      blocked_by_limit: verdict.verdict === "blocked" ? limitCaption(verdict.limit) : null,
    });
    await db
      .update(contentItems)
      .set({
        // One a rule blocks is not in the queue: it can be proposed again once the rule is gone.
        publish_proposal_id: row.status === "blocked" ? null : row.id,
        ...(publicSettings
          ? { tiktok_settings: sql`${JSON.stringify(publicSettings)}::jsonb` }
          : // Filled in for the service, not chosen: on the own sign-in the owner picks.
            isTikTok && filledIn(item.tiktok_settings)
            ? { tiktok_settings: null }
            : {}),
      })
      .where(eq(contentItems.id, item.id));
    out.created.push(row);
    if (row.status === "blocked") {
      const rule = (row.blocked_by_limit ?? "").replace(/^13\.5:\s*/, "");
      skip(out, item.id, { code: "ruled", values: { rule } });
    }
  }
  return out;
}

/** True for a per-item publish proposal (it names an item), false for a calendar plan. */
export function isPublishProposal(action: unknown): boolean {
  const detail = (action as { kind?: unknown; detail?: { item_id?: unknown } } | null) ?? null;
  return detail?.kind === PUBLISH_KIND && typeof detail.detail?.item_id === "string";
}

/** The queue's "why not" line for each drafted item that has no publish proposal and can't get one. */
export async function publishNotes(
  profileId: string,
  items: readonly (ReadinessItem & { id: string; provenance: unknown })[],
): Promise<Record<string, string>> {
  const blocks = await publishBlocks(profileId, items);
  return Object.fromEntries(Object.entries(blocks).map(([id, b]) => [id, blockWords(b)]));
}

/** L-4c: the same "why not", as each item's code and values — said in the reader's language by the route. */
export async function publishBlocks(
  profileId: string,
  items: readonly (ReadinessItem & { id: string; provenance: unknown })[],
): Promise<Record<string, PublishBlock>> {
  const drafted = items.filter((i) => i.status === "drafted" && i.publish_proposal_id === null);
  if (drafted.length === 0) return {};
  const [profile] = await db
    .select({ account_id: businessProfiles.account_id })
    .from(businessProfiles)
    .where(eq(businessProfiles.id, profileId));
  const assets = profile ? await metaAssets(profile.account_id) : null;
  const tiktok = profile ? await tiktokAssets(profile.account_id) : null;
  const instagramLogin = profile ? await instagramLoginAssets(profile.account_id) : null;
  const service = profile ? await postingServiceAssets(profile.account_id) : null;
  const tz = await postingClock(profileId);
  const notes: Record<string, PublishBlock> = {};
  for (const item of drafted) {
    const block = publishBlockOf({
      item,
      ...(await itemPlatform(profileId, item.provenance)),
      assets,
      tiktok,
      instagramLogin,
      service,
      zone: tz.zone,
      ...(tz.zone === null ? { zoneReason: tz.reason ?? ZONE_UNKNOWN } : {}),
    });
    if (block) notes[item.id] = block;
  }
  return notes;
}
