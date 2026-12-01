// What's trending on Instagram right now, for the trend-bridge form (TB-4,
// D102; the owner, 2026-12-01: "build that too and ship all these").
//
// Read on demand when the team asks, through the business's own Instagram
// publishing connection (Meta's Audio API wants that consent's token), and
// never stored. Tracks Meta clears for ads come first: those are the ones a
// brand may use and still boost. Nothing here attaches a track to a post.

import { and, eq } from "drizzle-orm";
import { db } from "../../db";
import { connections } from "../../db/schema";
import { logSafeError } from "../core/log-safe";
import { decryptSecret } from "../connectors/secrets";
import type { MetaAudio, TrendingSound } from "../execution/providers/meta";
import { MetaRequestError, parseMetaExecutionCredential } from "../execution/providers/meta";

/** At most this many tracks are shown. */
export const TRENDING_AUDIO_LIMIT = 15;

export type TrendingAudioResult =
  | { status: "read"; read_at: string; sounds: TrendingSound[] }
  | { status: "not_connected" }
  | { status: "refused"; why: string };

async function defaultAudio(): Promise<MetaAudio> {
  const { metaAudio } = await import("../execution/providers/meta");
  return metaAudio;
}

/** Pure: cleared-for-ads first, then not known, then not cleared; Meta's order within each. */
export function rankSounds(sounds: readonly TrendingSound[]): TrendingSound[] {
  const rank = (s: TrendingSound) =>
    s.ads_eligible === true ? 0 : s.ads_eligible === null ? 1 : 2;
  return sounds
    .map((s, i) => ({ s, i }))
    .sort((a, b) => rank(a.s) - rank(b.s) || a.i - b.i)
    .map(({ s }) => s)
    .slice(0, TRENDING_AUDIO_LIMIT);
}

/** Trending music on Instagram now, for this account's connected Instagram. */
export async function trendingSounds(
  accountId: string,
  opts: { audio?: MetaAudio; now?: Date } = {},
): Promise<TrendingAudioResult> {
  const [row] = await db
    .select({ encrypted_secret: connections.encrypted_secret })
    .from(connections)
    .where(
      and(
        eq(connections.account_id, accountId),
        eq(connections.provider, "meta_publish"),
        eq(connections.purpose, "execute"),
        eq(connections.status, "connected"),
      ),
    )
    .limit(1);
  if (!row || row.encrypted_secret === null) return { status: "not_connected" };
  try {
    const cred = parseMetaExecutionCredential(decryptSecret(row.encrypted_secret), "meta_publish");
    const audio = opts.audio ?? (await defaultAudio());
    const sounds = await audio.trending(cred, "music", accountId);
    return {
      status: "read",
      read_at: (opts.now ?? new Date()).toISOString(),
      sounds: rankSounds(sounds),
    };
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "trending_audio_failed",
        account_id: accountId,
        ...logSafeError(error),
      }),
    );
    return {
      status: "refused",
      why:
        error instanceof MetaRequestError || error instanceof Error
          ? error.message
          : "Meta gave no usable answer",
    };
  }
}
