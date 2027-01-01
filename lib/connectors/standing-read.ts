// One business's platforms and where each stands (standing.ts), read from its
// connections. Everything outside /connections that says what is connected, or
// how many, asks here.

import { and, eq, ne, sql } from "drizzle-orm";
import { db } from "../../db";
import { connections, socialAccounts } from "../../db/schema";
import type { PlatformStanding } from "./standing";
import { standings } from "./standing";

/** Whether the Facebook Page that is connected has its Instagram account with it. */
async function pageHasInstagram(accountId: string): Promise<boolean> {
  const { metaAssets } = await import("../content/publish");
  const assets = await metaAssets(accountId).catch(() => null);
  return assets !== null && assets.ig_user_id !== null;
}

export async function readStandings(accountId: string): Promise<PlatformStanding[]> {
  const held = await db
    .select({
      provider: connections.provider,
      purpose: connections.purpose,
      status: connections.status,
      last_error: connections.last_error,
      // An account ScaleX posts to keeps its own time of reading (lib/social).
      last_sync_at: sql<
        string | null
      >`coalesce(${socialAccounts.last_read_at}, ${connections.last_sync_at})`,
    })
    .from(connections)
    .leftJoin(socialAccounts, eq(socialAccounts.connection_id, connections.id))
    .where(and(eq(connections.account_id, accountId), ne(connections.status, "disconnected")))
    .orderBy(connections.created_at);
  const page = held.some((c) => c.provider === "meta_publish" && c.status === "connected");
  return standings(held, { pageHasInstagram: page && (await pageHasInstagram(accountId)) });
}
