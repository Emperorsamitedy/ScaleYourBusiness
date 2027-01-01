// Pictures only: puts the made-up demo shop's connections in one of several states.
import { and, eq } from "drizzle-orm";
import { db } from "../db";
import { businessProfiles, connections, fieldRecords } from "../db/schema";
import { encryptSecret } from "../lib/connectors/secrets";
import { EXECUTION_SCOPE_REGISTRY } from "../lib/execution/scopes";

async function main() {
const [field] = await db.select().from(fieldRecords).where(eq(fieldRecords.value, "Fernhill Ceramics" as never)).limit(1).catch(() => []);
const profiles = await db.select().from(businessProfiles);
const measured = await db.select().from(connections).where(and(eq(connections.provider, "shopify"), eq(connections.purpose, "measure")));
const account_id = (field ? profiles.find((p) => p.id === field.profile_id)?.account_id : undefined) ?? measured[0]!.account_id;
console.log("before", (await db.select({ p: connections.provider, u: connections.purpose, s: connections.status, e: connections.last_error, l: connections.last_sync_at }).from(connections).where(eq(connections.account_id, account_id))));
const now = new Date().toISOString();
const set = (provider: string, v: Partial<typeof connections.$inferInsert>) =>
  db.update(connections).set(v).where(and(eq(connections.account_id, account_id), eq(connections.provider, provider)));
type Exec = keyof typeof EXECUTION_SCOPE_REGISTRY;
const exec = (provider: Exec, secret: object, v: Partial<typeof connections.$inferInsert> = {}) =>
  db.insert(connections).values({ account_id, provider, purpose: "execute", status: "connected", encrypted_secret: encryptSecret(JSON.stringify(secret)), granted_scopes: [...EXECUTION_SCOPE_REGISTRY[provider].write_scopes, ...(EXECUTION_SCOPE_REGISTRY[provider].readback_scopes ?? [])], last_sync_at: now, ...v }).onConflictDoNothing();
const service = (platform: "instagram" | "facebook" | "tiktok") => ({ v: 1, service: "zernio", platform, profile_id: "p1", account_id: `a-${platform}`, platform_user_id: null, username: "fernhillceramics", display_name: "Fernhill Ceramics", profile_url: null, areas: [] });
await exec("instagram_service", service("instagram"));
await exec("tiktok_service", service("tiktok"));
console.log("after", await db.select({ p: connections.provider, u: connections.purpose, s: connections.status, e: connections.last_error }).from(connections).where(eq(connections.account_id, account_id)));
process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
