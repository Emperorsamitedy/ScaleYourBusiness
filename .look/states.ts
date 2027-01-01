// Pictures only: puts the made-up demo shop's connections in one of several states.
import { and, eq } from "drizzle-orm";
import { db } from "../db";
import { businessProfiles, channels, connections, contentItems, fieldRecords, modeDecisions, users } from "../db/schema";
import { LABEL, limitsLlm } from "../lib/content/posting-service-fixture";
import { proposePublishing } from "../lib/content/publish";
import { approveProposal, createProposal } from "../lib/proposals/service";
import { labelledForTest } from "../lib/growth/test-support";
import { writeField } from "../lib/profile/field-store";
import { createField } from "../lib/core/field";
import { confidence } from "../lib/core/confidence";
import { fieldId } from "../lib/core/ids";
import { isoDateTime } from "../lib/core/iso";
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

const profile_id = profiles.find((p) => p.account_id === account_id)!.id;
await db.update(businessProfiles).set({ shadow_until: new Date(Date.now() + 27 * 86_400_000).toISOString(), test_store_since: null }).where(eq(businessProfiles.id, profile_id));
await db.insert(modeDecisions).values({ profile_id, mode: "instant", watch_weeks: null, inputs: { reasons: ["pictures"] }, reasoning: "pictures", confidence: "0.900", review_at: new Date(Date.now() + 42 * 86_400_000).toISOString() });
const own = async (key: string, value: unknown) => { const at = isoDateTime(new Date().toISOString()); await writeField(profile_id, createField<unknown>({ id: fieldId(key), value, status: "answered", confidence: confidence(0.75), source: { kind: "owner_input" }, observed_at: at, recorded_at: at })); };
const form = await db.select({ v: fieldRecords.value }).from(fieldRecords).where(and(eq(fieldRecords.profile_id, profile_id), eq(fieldRecords.field_key, "legal.entity_type")));
console.log("legal form", form);
await own("legal.entity_type", "llc_ltd");
const plan = await createProposal({ profile_id, module: "content", action: { kind: "content_publishing", summary: "A plan", detail: { items: [] } }, scenario: {} as never, reversibility: { level: "easy", if_you_change_your_mind: "drafts are drafts" }, expires_at: new Date(Date.now() + 86_400_000).toISOString() });
const [user] = await db.select().from(users).where(and(eq(users.account_id, account_id), eq(users.role, "owner")));
for (const [platform, title, body] of [["tiktok", "How a mug gets its glaze", "Dipped once, fired twice. Every mug comes out a little different."], ["instagram", "The kiln opens on Friday", "Forty mugs, one door. Come and see which ones made it."]] as const) {
  const [ch] = await db.insert(channels).values({ profile_id }).returning({ id: channels.id });
  await own(`channels.${ch!.id}.type`, "social_organic"); await own(`channels.${ch!.id}.platform`, platform);
  const media = "http://app.localhost:3361/landing-v2/g0.mp4";
  const [row] = await db.insert(contentItems).values({ profile_id, proposal_id: plan.id, kind: "video", channel_label: platform, scheduled_for: new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10), title, body: `${body}\n\n${LABEL}`, disclosure: LABEL, media_path: media, provenance: { item: { channel_id: ch!.id }, evidence: [`channels.${ch!.id}.type`], media: { origin: "generated_video", source_item_id: "x", is_ai_generated: true } } }).returning();
  await labelledForTest(profile_id, row!.id, media, LABEL);
  const made = await proposePublishing(profile_id, [row!.id], { limitLlm: limitsLlm });
  console.log(platform, made.created.map((p) => p.id), made.skipped);
  if (platform === "instagram" && made.created[0]) await approveProposal({ proposalId: made.created[0].id, userId: user!.id, profileId: profile_id });
}
console.log("after", await db.select({ p: connections.provider, u: connections.purpose, s: connections.status, e: connections.last_error }).from(connections).where(eq(connections.account_id, account_id)));
process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
