// Where a business posts (TASKS-TEDI 198): its sales channels, and the accounts
// it posts on without selling there. A web shop that connected Instagram has one
// sales channel and two places to post.
//
// An account is no sales channel: it gets no row in `channels`, so the report,
// the simulator, how much of the sales hangs on one channel and the questions
// about channels never see it. It is known by `account:<platform>`
// (./channel-kind), which every reader of a planned piece understands.
//
//   · connected: an account a post can go out on today, by either sign-in;
//   · named: a platform in the owner's own answer to where they market.
//
// A platform is one place, however many answers name it. What the owner ruled
// out, and what they said they don't need and haven't connected, is no place.

import { eq } from "drizzle-orm";
import { db } from "../../db";
import { businessProfiles, channels } from "../../db/schema";
import { notNeeded } from "../connectors/wanted-read";
import { logSafeError } from "../core/log-safe";
import { kindsFor, ownWordsListed, wordsFor } from "../core/own-words";
import type { Assumption } from "../diagnosis/recommendations";
import { englishTr } from "../i18n/tr";
import {
  bansAllSocial,
  pagesNamed,
  partsAlone,
  platformsBanned,
  platformsRuledOut,
  postsRefused,
} from "../marketing/plan-words";
import { notesOf } from "../notes/store";
import { readOwnersChoices } from "../profile/choices";
import { readCurrentField } from "../profile/field-store";
import type { HardLimit, LimitVerdict } from "../proposals/hard-limits";
import { checkHardLimits } from "../proposals/hard-limits";
import type { ChannelView } from "./channel-kind";
import { SOCIAL, accountId, accountView, readChannels } from "./channel-kind";
import type { Following } from "./follow-plan";
import { placeWord, placeWords } from "./plan-lines";

const ANSWER = "marketing.platforms";
const WONT_REPEAT = "goals.do_not_repeat";

export interface Place extends ChannelView {
  /** A post can go out there today. */
  connected: boolean;
  /** They post there and don't sell there. */
  account: boolean;
  /** What says it is theirs: fact keys, and `account:<platform>` for a connection. */
  evidence: string[];
  /**
   * The sales channels this account was told apart from: "Insta and Facebook"
   * is one channel to whatever counted or chose it before one of the two was
   * connected (the simulator, the marketing plan), and these accounts stand in for it.
   */
  stands_in?: string[];
}

export interface PlacesKnown {
  channels: readonly ChannelView[];
  connected: ReadonlySet<string>;
  /** The platforms of the marketing answer, in its order. */
  named: readonly string[];
  /** Ruled out in so many words. */
  refused: ReadonlySet<string>;
  /** Named in what they won't try again: enough to leave out one that isn't connected. */
  doubted: ReadonlySet<string>;
  notNeeded: ReadonlySet<string>;
}

/** Pure: every place once, the connected ones first, else the order they were given in. */
export function placesOf(k: PlacesKnown): Place[] {
  // "Insta and Face" is one channel until one of the two is connected: then it is those accounts.
  // Only a page is: messages on Instagram, and ads there, are not the business's posts.
  const isPage = (c: ChannelView) => c.type === "social_organic";
  const toldApart = (c: ChannelView) =>
    isPage(c) && c.several?.some((p) => k.connected.has(p)) === true;
  const sold = k.channels.filter((c) => !toldApart(c));
  const split = k.channels.filter(toldApart);
  const covered = new Set(
    sold
      .filter(isPage)
      .flatMap((c) => [...(c.platform === null ? [] : [c.platform]), ...(c.several ?? [])]),
  );
  const saidOn = new Map<string, string[]>();
  const say = (platform: string, key: string) =>
    saidOn.set(platform, [...(saidOn.get(platform) ?? []), key]);
  for (const c of split)
    for (const p of c.several ?? []) say(p, `channels.${c.channel_id}.platform`);
  for (const p of k.named) say(p, ANSWER);

  const accounts = [...new Set([...k.connected, ...saidOn.keys()])]
    .filter((p) => SOCIAL.has(p) && !covered.has(p) && !k.refused.has(p))
    .filter((p) => k.connected.has(p) || (!k.notNeeded.has(p) && !k.doubted.has(p)))
    .map((p): Place => {
      const from = split.filter((c) => c.several?.includes(p)).map((c) => c.channel_id);
      return {
        ...accountView(p),
        connected: k.connected.has(p),
        account: true,
        evidence: [...(k.connected.has(p) ? [accountId(p)] : []), ...(saidOn.get(p) ?? [])],
        ...(from.length > 0 ? { stands_in: from } : {}),
      };
    });
  const places = [
    ...sold
      .filter((c) => c.platform === null || !k.refused.has(c.platform))
      .map((c): Place => ({
        ...c,
        connected: isPage(c) && c.platform !== null && k.connected.has(c.platform),
        account: false,
        evidence: [`channels.${c.channel_id}.type`],
      })),
    ...accounts,
  ];
  return [...places.filter((p) => p.connected), ...places.filter((p) => !p.connected)];
}

/**
 * Pure: where the pieces of one sales channel go: that channel, or the accounts
 * that stand in for it, those connected before any other. Empty when it is no
 * place to post any more.
 */
export function placesFor(channelId: string, places: readonly Place[]): Place[] {
  const own = places.filter((p) => p.channel_id === channelId);
  if (own.length > 0) return own;
  const stand = places.filter((p) => p.stands_in?.includes(channelId));
  const connected = stand.filter((p) => p.connected);
  return connected.length > 0 ? connected : stand;
}

/** The platforms a post can go out on today, by any of the sign-ins. */
async function connectedPlatforms(account: string): Promise<Set<string>> {
  // Loaded when it is needed: publish.ts reads plan.ts, which reads this file.
  const { instagramLoginAssets, metaAssets, postingServiceAssets, tiktokAssets } =
    await import("./publish");
  // A connection that can't be read is one to mend, and no reason to have no plan.
  const read = <T>(what: Promise<T | null>): Promise<T | null> =>
    what.catch((error: unknown) => {
      console.error(
        JSON.stringify({
          event: "place_read_failed",
          account_id: account,
          ...logSafeError(error),
        }),
      );
      return null;
    });
  const [meta, instagram, tiktok, service] = await Promise.all([
    read(metaAssets(account)),
    read(instagramLoginAssets(account)),
    read(tiktokAssets(account)),
    read(postingServiceAssets(account)),
  ]);
  const on = new Set<string>();
  if (instagram || meta?.ig_user_id || service?.instagram) on.add("instagram");
  if (meta || service?.facebook) on.add("facebook");
  if (tiktok || service?.tiktok) on.add("tiktok");
  return on;
}

/** The business's sales channels, each with what its own words say it is (./channel-kind). */
export async function listChannels(profileId: string): Promise<ChannelView[]> {
  const rows = await db
    .select({ id: channels.id })
    .from(channels)
    .where(eq(channels.profile_id, profileId))
    .orderBy(channels.created_at);
  return readChannels(
    profileId,
    rows.map((c) => c.id),
  );
}

/** Where this business posts. Reads only, and asks no platform anything. */
export async function listPlaces(profileId: string): Promise<Place[]> {
  const [profile] = await db
    .select({ account_id: businessProfiles.account_id })
    .from(businessProfiles)
    .where(eq(businessProfiles.id, profileId));
  if (!profile) return [];
  const [sold, connected, facts, notes, wont, off] = await Promise.all([
    listChannels(profileId),
    connectedPlatforms(profile.account_id),
    readOwnersChoices(profileId, [ANSWER]),
    notesOf(profileId),
    readCurrentField<unknown>(profileId, WONT_REPEAT),
    notNeeded(profile.account_id),
  ]);
  const said = wordsFor(ANSWER, facts);
  const wontRepeat =
    wont?.status !== "answered"
      ? []
      : typeof wont.value === "string"
        ? [wont.value]
        : ownWordsListed(wont.value);
  const rules = [...(said === null ? [] : [said]), ...notes.map((n) => n.words)];
  const everywhere = rules
    .filter(bansAllSocial)
    .flatMap((r) =>
      [...SOCIAL].filter(
        (p) => !platformsRuledOut(r).includes(p) || platformsBanned(r).includes(p),
      ),
    );
  return placesOf({
    channels: sold,
    connected,
    named: [
      ...kindsFor(ANSWER, facts)
        // What their words are only nearest to is no platform they named.
        .filter((kind) => kind.basis !== "nearest")
        .map((kind) => kind.code),
      ...pagesNamed(said),
    ],
    refused: new Set([
      ...everywhere,
      ...rules.flatMap((r) => postsRefused(r)),
      ...wontRepeat.flatMap((r) => postsRefused(r, true)),
    ]),
    doubted: new Set(
      wontRepeat.flatMap((r) =>
        partsAlone(r)
          .filter((part) => pagesNamed(part).length > 0 || postsRefused(part, true).length > 0)
          .flatMap(platformsRuledOut),
      ),
    ),
    notNeeded: off,
  });
}

/**
 * What a plan for these places rests on, in the words the card shows: what is
 * connected, what they said they post on, and what they sell through. Stored in
 * English, read back in the reader's language (./plan-lines restsWords).
 */
export function restsOn(places: readonly Place[]): Assumption[] {
  const tr = englishTr("queueWords");
  const lines: [string, Place[]][] = [
    ["connected", places.filter((p) => p.connected)],
    ["named", places.filter((p) => !p.connected && p.account)],
    ["sells", places.filter((p) => !p.connected && !p.account)],
  ];
  return lines
    .filter(([, some]) => some.length > 0)
    .map(([key, some]) => {
      const first = some[0]!;
      const labels = some.map((p) => p.label);
      return {
        statement: tr(`plan.rests.${key}`, { places: placeWords(labels, tr) }),
        value: null,
        source_field: key === "connected" ? accountId(first.platform!) : first.evidence[0]!,
        sensitivity: "high" as const,
      };
    });
}

/**
 * The marketing plan a calendar follows, as the card says it: its pace, where
 * that goes, and the connected accounts that take a share of it.
 */
export function followsLines(
  follow: Pick<Following, "channels" | "goal_key">,
  places: readonly Place[],
): Assumption[] {
  const tr = englishTr("queueWords");
  const chosen = [...new Set(follow.channels.flatMap((c) => placesFor(c.channel_id, places)))];
  const beside = places.filter((p) => !chosen.includes(p));
  const count = follow.channels.reduce((n, c) => n + c.per_week, 0);
  const names = (some: readonly Place[]) =>
    placeWords(
      some.map((p) => p.label),
      tr,
    );
  return [
    {
      statement: tr(count === 1 ? "plan.rests.followsOne" : "plan.rests.follows", {
        ...(count === 1 ? {} : { count }),
        places: names(chosen),
      }),
      value: null,
      source_field: follow.goal_key,
      sensitivity: "medium",
    },
    ...(beside.length === 0
      ? []
      : [
          {
            statement: tr("plan.rests.beside", { places: names(beside) }),
            value: null,
            source_field: beside[0]!.evidence[0]!,
            sensitivity: "medium" as const,
          },
        ]),
  ];
}

/** What a channel in the owner's own words is planned like, said so that they can correct it. */
export function nearLine(p: Place): Assumption[] {
  if (p.near === undefined || p.type === null) return [];
  const tr = englishTr("queueWords");
  return [
    {
      statement: tr("plan.rests.near", { words: p.near, places: placeWord(p.type, tr) }),
      value: null,
      source_field: `channels.${p.channel_id}.type`,
      sensitivity: "medium",
    },
  ];
}

/** The platforms of posts a place stands for; null when it can't be told which. */
const platformsOf = (p: Place): string[] | null =>
  p.platform !== null && SOCIAL.has(p.platform)
    ? [p.platform]
    : (p.several?.slice() ?? (p.type === "social_organic" ? null : []));

/**
 * Pure: the places the owner's hard limits leave (rule 14), with the verdict on
 * a plan for them. "Never on TikTok" takes TikTok out and lets the rest be
 * planned. Where nothing is left, or the limit bans every post, the places stay
 * as they were and the verdict says what holds the plan back.
 */
export function withinLimits(
  places: readonly Place[],
  limits: readonly HardLimit[],
): { places: Place[]; verdict: LimitVerdict } {
  const check = (platforms: readonly string[] | null) =>
    checkHardLimits(
      limits,
      "content_publishing",
      platforms === null ? {} : { platforms: [...platforms] },
    );
  const anywhere = check([]);
  if (anywhere.verdict === "blocked") return { places: [...places], verdict: anywhere };
  const banned = (platform: string) => check([platform]).verdict === "blocked";
  const left = places.filter((p) => {
    const on = platformsOf(p);
    return on === null || on.length === 0 || !on.every(banned);
  });
  const kept = left.length > 0 ? left : [...places];
  const on = kept.map(platformsOf);
  return {
    places: kept,
    verdict: check(on.some((p) => p === null) ? null : on.flatMap((p) => p ?? [])),
  };
}
