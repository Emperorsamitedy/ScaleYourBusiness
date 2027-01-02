// What a channel of the business is, for everything that plans, drafts or
// publishes on one (TASKS-TEDI 187). A channel answered with an option is that
// option. In the owner's own words (data-model §3.4):
//
//   · the label is their words, always;
//   · the type is what they placed the words under, else the nearest on the
//     list. A mere nearest is enough to plan a pace and a format by, and `near`
//     carries the words, so every screen that leans on it can say so;
//   · the platform is only ever read, never likened: one they placed the words
//     under, or the one platform the words name ("Insta reels"). A group, a
//     shop or an ad there is not the page, and two names are two channels. So
//     nothing is posted anywhere because some words sounded like a platform.

import type { FactLike } from "../core/own-words";
import { kindFor, wordsFor } from "../core/own-words";
import { OTHER_CODE, enumCode } from "../core/enum-value";
import { VALUE_BEARING_STATUSES } from "../core/field-status";
import type { FieldStatus } from "../core/field-status";
import { pagesNamed } from "../marketing/plan-words";
import { readChoices } from "../profile/choices";

export interface ChannelView {
  channel_id: string;
  /** A channel_type code; of own words, what they are planned like, or "other". */
  type: string | null;
  /** A channel_platform code; "other" when their own words name no one platform. */
  platform: string | null;
  label: string;
  /** The owner's own words for the channel, where they are its label. */
  words?: string;
  /** Their words for its type, while `type` is only the nearest to them. */
  near?: string;
  /** The platforms their words name, when that is more than one. */
  several?: readonly string[];
}

/** Platforms whose page is the business's own posts. */
const SOCIAL: ReadonlySet<string> = new Set([
  "instagram",
  "facebook",
  "tiktok",
  "youtube",
  "linkedin",
  "pinterest",
]);

type Read = (key: string) => FactLike | null | undefined;

/** Pure: one channel, from what is on record about it. */
export function channelView(id: string, read: Read): ChannelView {
  const typeKey = `channels.${id}.type`;
  const platformKey = `channels.${id}.platform`;
  const codeAt = (key: string): string | null => {
    const fact = read(key);
    return fact != null &&
      (fact.status === undefined || VALUE_BEARING_STATUSES.has(fact.status as FieldStatus))
      ? enumCode(fact.value)
      : null;
  };
  const typeCode = codeAt(typeKey);
  const platformCode = codeAt(platformKey);
  const typeWords = wordsFor(typeKey, read);
  const platformWords = wordsFor(platformKey, read);

  const placed = platformWords === null ? null : kindFor(platformKey, read);
  // A bare "other" names no platform, so what they wrote for the type still speaks.
  const words =
    platformWords ?? (platformCode === null || platformCode === OTHER_CODE ? typeWords : null);
  const named = pagesNamed(words);
  const platform =
    platformCode !== null && platformCode !== OTHER_CODE
      ? platformCode
      : placed?.basis === "confirmed"
        ? placed.code
        : named.length === 1
          ? named[0]!
          : platformCode;

  const kind = typeWords === null ? null : kindFor(typeKey, read);
  // Nothing on the list was near, but the channel is a page on a platform of posts.
  const posts = platform !== null && SOCIAL.has(platform) ? "social_organic" : null;
  const type = typeWords === null ? typeCode : (kind?.code ?? posts ?? typeCode);
  return {
    channel_id: id,
    type,
    platform,
    label: words ?? platformCode ?? typeWords ?? typeCode ?? "channel",
    ...(words === null ? {} : { words }),
    ...(typeWords !== null && type !== typeCode && kind?.basis !== "confirmed"
      ? { near: typeWords }
      : {}),
    ...(platform === OTHER_CODE || platform === null
      ? named.length > 1
        ? { several: named }
        : {}
      : {}),
  };
}

/** These channels as they stand, in the order given. */
export async function readChannels(
  profileId: string,
  ids: readonly string[],
): Promise<ChannelView[]> {
  if (ids.length === 0) return [];
  const facts = await readChoices(
    profileId,
    ids.flatMap((id) => [`channels.${id}.type`, `channels.${id}.platform`]),
  );
  return ids.map((id) => channelView(id, (key) => facts.get(key)));
}

/** One channel's platform, for what is written or posted on it. */
export const readChannel = async (
  profileId: string,
  id: string,
): Promise<ChannelView | undefined> => (await readChannels(profileId, [id]))[0];
