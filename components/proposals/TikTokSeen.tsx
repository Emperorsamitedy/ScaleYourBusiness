"use client";

// What a yes to this TikTok post covers, beside the button that gives it
// (2027-01-01): the settings as they are now, with the way to change them, the
// piece itself with its video and words, and TikTok's music terms. Drawn on
// every card that takes the yes: Decisions, the review sheet, Home and Lex.

import Link from "next/link";
import type { TikTokSeen } from "../../lib/content/tiktok-card";
import { TIKTOK_MUSIC_TERMS, tiktokSettingsLine } from "../../lib/content/tiktok-card";
import { pieceHref } from "../content/content-view";
import { useTr } from "../sheet/useTr";

export function TikTokSeenLines({ seen }: { seen: TikTokSeen | null | undefined }) {
  const { tr } = useTr("proposals");
  const { tr: content } = useTr("content");
  if (!seen) return null;
  const piece = pieceHref(seen.item_id);
  return (
    <div className="tt-seen">
      <p>
        {tiktokSettingsLine(seen.settings, tr)} <Link href={piece}>{tr("tiktok.change")}</Link>
      </p>
      <p>
        <Link href={piece}>{tr("tiktok.open")}</Link>
      </p>
      <p>
        <a href={TIKTOK_MUSIC_TERMS} target="_blank" rel="noopener noreferrer">
          {content("tiktok.declaration")}
        </a>
      </p>
    </div>
  );
}

/** What goes back with a yes: the piece as it was on screen. Empty for every other proposal. */
export function seenBody(
  ids: readonly string[],
  seen: Readonly<Record<string, TikTokSeen>> | undefined,
): { seen?: Record<string, string> } {
  const held = ids.flatMap((id) => (seen?.[id] ? [[id, seen[id].sha256] as const] : []));
  return held.length > 0 ? { seen: Object.fromEntries(held) } : {};
}
