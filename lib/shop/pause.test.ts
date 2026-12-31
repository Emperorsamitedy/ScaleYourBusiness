// The store-changes connection stops by itself once Shopify turns its app
// away: the owner is told on the connection and in the watch log, and what was
// approved waits. Against the real database; nothing reaches Shopify.

import "dotenv/config";

import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { db } from "../../db";
import {
  accounts,
  businessProfiles,
  connections,
  fieldRecords,
  intakeEvents,
  watchActivity,
} from "../../db/schema";
import { APP_STOPPED } from "../execution/providers/shopify";
import { bootstrapIntake } from "../intake/service";
import { dbShopifyWriteBackend } from "./writes";

const created: { account_id: string; profile_id: string }[] = [];

async function business(status: "connected" | "disconnected") {
  const s = await bootstrapIntake();
  created.push(s);
  const [row] = await db
    .insert(connections)
    .values({
      account_id: s.account_id,
      provider: "shopify_write",
      purpose: "execute",
      status,
      encrypted_secret: null,
      granted_scopes: ["write_products", "write_online_store_pages"],
    })
    .returning({ id: connections.id });
  return { ...s, connection_id: row!.id };
}

const standing = async (id: string) => {
  const [row] = await db.select().from(connections).where(eq(connections.id, id));
  return { status: row?.status, last_error: row?.last_error };
};
const said = async (profileId: string) =>
  (await db.select().from(watchActivity).where(eq(watchActivity.profile_id, profileId))).filter(
    (l) => l.kind === "connection_paused",
  );

afterAll(async () => {
  for (const s of created) {
    await db.delete(connections).where(eq(connections.account_id, s.account_id));
    await db.delete(watchActivity).where(eq(watchActivity.profile_id, s.profile_id));
    await db.delete(intakeEvents).where(eq(intakeEvents.profile_id, s.profile_id));
    await db.delete(fieldRecords).where(eq(fieldRecords.profile_id, s.profile_id));
    await db.delete(businessProfiles).where(eq(businessProfiles.id, s.profile_id));
    await db.delete(accounts).where(eq(accounts.id, s.account_id));
  }
});

describe("the store-changes connection", () => {
  it("pauses with Shopify's reason, and says so once", async () => {
    const b = await business("connected");
    const backend = dbShopifyWriteBackend();
    await backend.paused(b.account_id, APP_STOPPED);
    await backend.paused(b.account_id, APP_STOPPED);
    expect(await standing(b.connection_id)).toEqual({ status: "paused", last_error: APP_STOPPED });
    expect(await said(b.profile_id)).toHaveLength(1);
  });

  it("one the owner disconnected stays disconnected", async () => {
    const b = await business("disconnected");
    await dbShopifyWriteBackend().paused(b.account_id, APP_STOPPED);
    expect((await standing(b.connection_id)).status).toBe("disconnected");
    expect(await said(b.profile_id)).toHaveLength(0);
  });
});
