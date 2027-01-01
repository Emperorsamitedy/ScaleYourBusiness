// The settings of a TikTok post that goes out through the posting service
// (2027-01-01). Pure.
//
// On this route TikTok takes videos for everyone to see and no other kind, so
// there is no "who can see it" to choose and the proposal says it is public.
// What the owner did choose for the post is kept. Where nothing was chosen:
//
//   comments, duets and stitches   off, as TikTok asks of an app until the
//                                  person turns them on (content/tiktok)
//   "your brand"                   on: a post ScaleX makes promotes the
//                                  business, and TikTok wants that said. The
//                                  form isn't compulsory here, so leaving it
//                                  off would skip it without a word
//
// They are on the item before the proposal is shown, so the approval's hash
// covers them, and the owner can change them on Content until it is approved.

import type { TikTokPostSettings } from "../execution/providers/tiktok";
import { parseTikTokSettings } from "../execution/providers/tiktok";

export const SERVICE_TIKTOK_DEFAULTS: Readonly<TikTokPostSettings> = {
  privacy_level: "PUBLIC_TO_EVERYONE",
  allow_comment: false,
  allow_duet: false,
  allow_stitch: false,
  brand_organic: true,
};

/** As stored: `filled` = ScaleX filled them in, nobody chose them. */
export type StoredServiceSettings = TikTokPostSettings & { filled?: true };

/** Whether these were filled in here. The business's own TikTok sign-in never takes such for a choice. */
export function filledIn(raw: unknown): boolean {
  return raw !== null && typeof raw === "object" && (raw as { filled?: unknown }).filled === true;
}

/** What is stored when a post is proposed on this route. */
export function serviceTikTokSettings(raw: unknown): StoredServiceSettings {
  const chosen = filledIn(raw) ? null : parseTikTokSettings(raw);
  return chosen === null
    ? { ...SERVICE_TIKTOK_DEFAULTS, filled: true }
    : { ...chosen, privacy_level: "PUBLIC_TO_EVERYONE" };
}
