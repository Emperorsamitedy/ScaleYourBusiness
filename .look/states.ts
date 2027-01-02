// Pictures only: the made-up demo shop with Instagram and Facebook connected, posts of its own, comments and messages.
import { and, eq } from "drizzle-orm";
import { db } from "../db";
import { businessProfiles, connections, fieldRecords, socialAccounts } from "../db/schema";
import { encryptSecret } from "../lib/connectors/secrets";
import { EXECUTION_SCOPE_REGISTRY } from "../lib/execution/scopes";
import { fileSocial } from "../lib/support/social";

const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
async function main() {
  const [field] = await db.select().from(fieldRecords).where(eq(fieldRecords.value, "Fernhill Ceramics" as never)).limit(1);
  const profile_id = field!.profile_id;
  const account_id = (await db.select().from(businessProfiles).where(eq(businessProfiles.id, profile_id)))[0]!.account_id;
  const now = new Date().toISOString();
  const all = ["posting", "analytics", "comments", "messaging"];
  const rows: Record<string, typeof socialAccounts.$inferSelect> = {};
  for (const [platform, given] of [["instagram", all], ["facebook", ["posting", "analytics"]]] as const) {
    const provider = `${platform}_service` as "instagram_service";
    const reg = EXECUTION_SCOPE_REGISTRY[provider];
    await db.delete(connections).where(and(eq(connections.account_id, account_id), eq(connections.provider, provider)));
    const secret = { v: 1, service: "zernio", platform, profile_id: "p1", account_id: `a-${platform}`, platform_user_id: `u-${platform}`, username: "fernhillceramics", display_name: "Fernhill Ceramics", profile_url: null, areas: [...given] };
    const [c] = await db.insert(connections).values({ account_id, provider, purpose: "execute", status: "connected", encrypted_secret: encryptSecret(JSON.stringify(secret)), granted_scopes: [...reg.write_scopes, ...(reg.readback_scopes ?? [])], last_sync_at: now }).returning();
    const [row] = await db.insert(socialAccounts).values({ connection_id: c!.id, account_id, profile_id, platform, service_account_id: `a-${platform}`, account_key: `u-${platform}`, service_profile_id: "p1", handle: "fernhillceramics", areas: Object.fromEntries(all.map((a) => [a, (given as readonly string[]).includes(a) ? "granted" : "not_requested"])), areas_read_at: now, history_state: "done", last_read_at: ago(90), last_sweep_at: ago(20) } as never).returning();
    rows[platform] = row!;
  }
  const file = (item: unknown) => db.transaction((tx) => fileSocial(tx, rows.instagram!, item as never, new Date(), { whole: false }));
  const who = (id: string, name: string) => ({ id, name, handle: name.toLowerCase().replace(/\W/g, ".") });
  const comment = (id: string, parent: string | null, from: object | null, words: string, min: number, post = "Our speckled mugs are back from the kiln. Each one comes out a little different.") =>
    file({ kind: "comment", service_id: id, parent_id: parent, post: { platform_post_id: "post-mug", words: post, url: "https://www.instagram.com/p/example/" }, from, own: from === null, words, sent_at: ago(min) });
  const message = (id: string, conv: string, from: { id: string }, direction: "in" | "out", words: string, min: number) =>
    file({ kind: "message", service_id: id, conversation_id: conv, participant_id: from.id, contact_id: `k-${conv}`, from: direction === "in" ? from : null, direction, via_api: false, words, sent_at: ago(min) });
  const [dora, mark, iris, tom] = [who("p-1", "Dora Lind"), who("p-2", "Mark Ellery"), who("p-3", "Iris Vale"), who("p-4", "Tom Arden")];
  await comment("c1", null, dora, "Do these go in the dishwasher? I ruined two handmade ones last year.", 140);
  await comment("c2", "c1", mark, "Same question here!", 95);
  await comment("c3", null, tom, "Overpriced rubbish.", 60);
  await message("m1", "v1", iris, "in", "Hi! I ordered the bud vase trio on Monday. Could you change the address before it goes out?", 210);
  await message("m2", "v1", iris, "out", "Hi Iris, of course. What should the new address be?", 180);
  await message("m3", "v1", iris, "in", "Thank you! I'll send it tonight when I'm home.", 30);
  await message("m4", "v2", tom, "in", "Do you ship to Austria?", 60 * 25);
  console.log("ready", profile_id);
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
