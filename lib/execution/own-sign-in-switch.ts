// From the business's own sign-in to the posting service's — TASKS-TEDI 191, rule 13.
//
// Instagram's own sign-in, the Page's through Meta and TikTok's only post. The
// posting service's also reads results, comments and messages. The own one
// always comes first (hasOwnSignIn), so the way from one to the other is its
// own press: the owner types the word and signs in, and until that sign-in has
// succeeded nothing here is touched. Then, in the transaction that stores the
// new connection (endOwnSignIn):
//
//   · the own sign-in must still be the one that was there at the press, and
//     no post may be going out through it at that moment
//   · posts approved and waiting go over to the new one, still approved
//   · the own one ends, its secret wiped
//   · what it was allowed on the trust ladder goes over, never more than asking first
//   · the decision log gets a second row: the new consent, and this end
//
// If any of it fails, all of it is undone and the own sign-in posts on.
//
// It has to be the same account. Nothing documents what the service's id for
// an account is (specs/posting-service-v1.md), so an equal id proves it is the
// same, and a different one alone doesn't prove it isn't: then the name
// decides, asked of the platform with the own sign-in where it isn't stored.

import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";
import type { DbTx } from "../../db";
import { businessProfiles, connections, decisionLog } from "../../db/schema";
import { META_GRAPH_ORIGIN } from "../connectors/providers/meta-ads";
import { encryptSecret } from "../connectors/secrets";
import { carryStation } from "../ladder/ladder";
import type { ServiceAccount, ServicePlatform } from "../posting-service/client";
import type { Ask } from "../research/social-connected";
import type { ExecutionConnectionRow } from "./connections";
import { activeExecutionConnection, executionSecret } from "./connections";
import { SERVICE_PROVIDER } from "./posting-service-route";
import { INSTAGRAM_PROVIDER, parseInstagramCredential } from "./providers/instagram";
import { INSTAGRAM_GRAPH_ORIGIN, parseMetaExecutionCredential } from "./providers/meta";
import { TIKTOK_PROVIDER, parseTikTokCredential } from "./providers/tiktok";

/** One of the business's own sign-ins that posts to a platform, and whose account it is. */
export interface OwnSignIn {
  connection_id: string;
  provider: "instagram_publish" | "meta_publish" | "tiktok_publish";
  /** The platform's own id of the account or Page. */
  id: string;
  /** Its name there, where the stored sign-in has it. */
  handle: string | null;
  /** The Page's Instagram account hangs on the same sign-in. */
  with_instagram: boolean;
}

const META = "meta_publish" as const;

async function connected(
  accountId: string,
  provider: OwnSignIn["provider"],
): Promise<ExecutionConnectionRow | null> {
  const row = await activeExecutionConnection(accountId, provider);
  return row?.status === "connected" ? row : null;
}

/** Every own sign-in posts to this platform can go through, the one they take first. */
export async function ownSignInsOf(
  accountId: string,
  platform: ServicePlatform,
): Promise<OwnSignIn[]> {
  if (platform === "tiktok") {
    const row = await connected(accountId, TIKTOK_PROVIDER);
    if (row === null) return [];
    const { open_id, username } = parseTikTokCredential(executionSecret(row));
    return [
      {
        connection_id: row.id,
        provider: TIKTOK_PROVIDER,
        id: open_id,
        handle: username,
        with_instagram: false,
      },
    ];
  }
  const out: OwnSignIn[] = [];
  const meta = await connected(accountId, META);
  if (meta !== null) {
    const { page_id, ig_user_id } = parseMetaExecutionCredential(executionSecret(meta), META);
    const id = platform === "facebook" ? page_id : ig_user_id;
    if (id !== null) {
      out.push({
        connection_id: meta.id,
        provider: META,
        id,
        handle: null,
        with_instagram: ig_user_id !== null,
      });
    }
  }
  if (platform === "instagram") {
    const row = await connected(accountId, INSTAGRAM_PROVIDER);
    if (row !== null) {
      const { ig_user_id, username } = parseInstagramCredential(executionSecret(row));
      out.push({
        connection_id: row.id,
        provider: INSTAGRAM_PROVIDER,
        id: ig_user_id,
        handle: username,
        with_instagram: false,
      });
    }
  }
  return out;
}

const plain = (handle: string | null | undefined): string | null =>
  handle?.trim().replace(/^@/, "").toLowerCase() || null;

/** Pure: the Page an address names, by number or by name: facebook.com/<it>, or profile.php?id=<it>. */
function pageInAddress(url: string | null): string | null {
  if (url === null) return null;
  try {
    const u = new URL(url);
    return plain(u.searchParams.get("id") ?? u.pathname.split("/").filter(Boolean).at(-1));
  } catch {
    return null;
  }
}

/**
 * Pure: whether the account signed in through the service is the one the own
 * sign-in posts to. "unknown" where neither an id nor a name says so.
 */
export function sameAccount(
  platform: ServicePlatform,
  own: Pick<OwnSignIn, "id" | "handle">,
  there: Pick<ServiceAccount, "platform_user_id" | "username" | "profile_url">,
): "same" | "other" | "unknown" {
  if (there.platform_user_id === own.id) return "same";
  const mine = plain(own.handle);
  const theirs = plain(there.username);
  if (mine !== null && mine === theirs) return "same";
  if (platform === "facebook") {
    const address = pageInAddress(there.profile_url);
    if (address !== null && (address === own.id || address === mine)) return "same";
    // A Page needn't have a name of its own, so names that differ say nothing; two numbers do.
    return /^\d{5,}$/.test(there.platform_user_id ?? "") ? "other" : "unknown";
  }
  return mine !== null && theirs !== null ? "other" : "unknown";
}

/** The account's name as the platform gives it to the own sign-in now; null when it doesn't say. */
async function handleNow(
  accountId: string,
  platform: ServicePlatform,
  own: OwnSignIn,
  ask: Ask,
): Promise<string | null> {
  if (platform === "tiktok") return null;
  const row = await connected(accountId, own.provider);
  if (row === null) return null;
  const { readInstagramSettings, readPageSettings } = await import("../social-settings/read");
  const at = new Date().toISOString();
  const access_token =
    own.provider === META
      ? parseMetaExecutionCredential(executionSecret(row), META).access_token
      : parseInstagramCredential(executionSecret(row)).access_token;
  if (platform === "facebook") {
    const page = await readPageSettings({ access_token, page_id: own.id }, ask, at);
    return page?.facts.username === true ? page.handle : null;
  }
  const origin = own.provider === META ? META_GRAPH_ORIGIN : INSTAGRAM_GRAPH_ORIGIN;
  const seen = await readInstagramSettings({ access_token, ig_user_id: own.id }, origin, ask, at);
  return seen?.handle ?? null;
}

/** The same question, with the platform asked where what is stored doesn't settle it. */
export async function isSameAccount(
  accountId: string,
  platform: ServicePlatform,
  own: OwnSignIn,
  there: ServiceAccount,
  ask?: Ask,
): Promise<"same" | "other" | "unknown"> {
  const first = sameAccount(platform, own, there);
  if (first === "same") return first;
  const asking = ask ?? (await import("../research/social-connected")).asker(fetch);
  const handle = await handleNow(accountId, platform, own, asking).catch(() => null);
  return handle === null ? first : sameAccount(platform, { id: own.id, handle }, there);
}

/** Why the switch can't be made at this moment: nothing was changed. */
export class SwitchRefused extends Error {
  readonly reason: "start_again" | "posting_now";
  constructor(reason: "start_again" | "posting_now") {
    super(`own sign-in switch: ${reason}`);
    this.name = "SwitchRefused";
    this.reason = reason;
  }
}

/** Pure: what the log keeps of the end of a sign-in, as a hash like the consent's own. */
function endHash(p: {
  account_id: string;
  connection_id: string;
  provider: string;
  platform: ServicePlatform;
  replaced_by: string;
  moved: readonly string[];
}): string {
  return createHash("sha256")
    .update(JSON.stringify({ kind: "consent_ended", ...p, moved: [...p.moved].sort() }))
    .digest("hex");
}

/**
 * In the new connection's own transaction: everything above, or none of it.
 * Answers what was done with the posts that waited.
 */
export async function endOwnSignIn(
  tx: DbTx,
  args: {
    accountId: string;
    profileId: string;
    userId: string | null;
    platform: ServicePlatform;
    /** The own sign-ins' connections, as they were at the press. */
    own: readonly string[];
    /** The new connection, and the account it posts to. */
    connectionId: string;
    target: string;
    now: Date;
  },
): Promise<{ moved: string[]; asked: Map<string, number> }> {
  const { accountId, platform } = args;
  const rows: ExecutionConnectionRow[] = [];
  for (const id of [...args.own].sort()) {
    const [row] = await tx
      .select()
      .from(connections)
      .where(
        and(
          eq(connections.id, id),
          eq(connections.account_id, accountId),
          eq(connections.purpose, "execute"),
          eq(connections.status, "connected"),
        ),
      )
      .for("update");
    if (!row) throw new SwitchRefused("start_again");
    rows.push(row);
  }
  const { moveToService } = await import("../content/posting-service-publish");
  const posts = await moveToService(tx, {
    accountId,
    platform,
    target: args.target,
    now: args.now,
  });
  if (posts === "posting_now") throw new SwitchRefused("posting_now");
  const profiles = await tx
    .select({ id: businessProfiles.id })
    .from(businessProfiles)
    .where(eq(businessProfiles.account_id, accountId));
  for (const row of rows) {
    if (platform === "instagram" && row.provider === META) {
      // The Page on the same sign-in posts on: only its Instagram account goes.
      const secret = JSON.parse(executionSecret(row)) as Record<string, unknown>;
      await tx
        .update(connections)
        .set({ encrypted_secret: encryptSecret(JSON.stringify({ ...secret, ig_user_id: null })) })
        .where(eq(connections.id, row.id));
    } else {
      await tx
        .update(connections)
        .set({
          status: "disconnected",
          encrypted_secret: null,
          disconnected_at: args.now.toISOString(),
        })
        .where(eq(connections.id, row.id));
    }
    await tx.insert(decisionLog).values({
      profile_id: args.profileId,
      actor: "owner",
      kind: "consent",
      ref_id: row.id,
      payload_hash: endHash({
        account_id: accountId,
        connection_id: row.id,
        provider: row.provider,
        platform,
        replaced_by: args.connectionId,
        moved: posts.moved,
      }),
      user_id: args.userId,
    });
    for (const { id } of profiles) {
      await carryStation(tx, {
        profileId: id,
        from: row.provider,
        to: SERVICE_PROVIDER[platform],
        by: args.userId,
      });
    }
  }
  return posts;
}
