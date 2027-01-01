// What a yes to a TikTok post through the posting service is shown with
// (2027-01-01): who sees it, what people may do with it, TikTok's own label,
// and its music terms. Pure, and safe in the browser: the card on Decisions,
// the one on Home, and Lex all say it with these words.

import type { Tr } from "../i18n/tr";

/** TikTok's Music Usage Confirmation: what posting agrees to. */
export const TIKTOK_MUSIC_TERMS =
  "https://www.tiktok.com/legal/page/global/music-usage-confirmation/en";

export interface TikTokShown {
  allow_comment: boolean;
  allow_duet: boolean;
  allow_stitch: boolean;
  brand_organic: boolean;
}

/** One waiting post, as it stands now. `sha256` goes back with the yes (lib/proposals/service). */
export interface TikTokSeen {
  item_id: string;
  settings: TikTokShown;
  sha256: string;
}

/** Pure: the settings in one line. `tr` reads "proposals". */
export function tiktokSettingsLine(s: TikTokShown, tr: Tr): string {
  const on = (v: boolean) => (v ? "on" : "off");
  const line = tr("tiktok.settings", {
    comments: on(s.allow_comment),
    duets: on(s.allow_duet),
    stitches: on(s.allow_stitch),
  });
  // Chinese puts no space between sentences.
  const gap = line.endsWith("\u3002") ? "" : " ";
  return s.brand_organic ? `${line}${gap}${tr("tiktok.brand")}` : line;
}
