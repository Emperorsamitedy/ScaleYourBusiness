import { and, eq } from "drizzle-orm";
import { db } from "../db";
import { businessProfiles, channels, connections, contentItems, fieldRecords, modeDecisions, proposals, users } from "../db/schema";
import { writeField } from "../lib/profile/field-store";
import { createField } from "../lib/core/field";
import { confidence } from "../lib/core/confidence";
import { fieldId } from "../lib/core/ids";
import { isoDateTime } from "../lib/core/iso";
import { nearestKey, nearestNote } from "../lib/core/own-words";

async function main() {
const [field] = await db.select().from(fieldRecords).where(eq(fieldRecords.value, "Fernhill Ceramics" as never)).limit(1);
const profile_id = field!.profile_id;
const own = async (key: string, value: unknown) => { const at = isoDateTime(new Date().toISOString()); await writeField(profile_id, createField<unknown>({ id: fieldId(key), value, status: "answered", confidence: confidence(0.75), source: { kind: "owner_input" }, observed_at: at, recorded_at: at })); };
const words = (w: string) => ({ code: "other", label_raw: w });
const near = async (key: string, w: string, code: unknown, says: "same_kind" | "loosely" | "nothing") => { const at = isoDateTime(new Date().toISOString()); await writeField(profile_id, createField<unknown>({ id: fieldId(nearestKey(key)), value: code, status: "inferred", confidence: confidence(0.5), source: { kind: "inferred", derived_from: [fieldId(key)], method: "pictures" } as never, observed_at: at, recorded_at: at, note: nearestNote(says, w) } as never)); };
const rows = await db.select({ k: fieldRecords.field_key, v: fieldRecords.value }).from(fieldRecords).where(eq(fieldRecords.profile_id, profile_id));
console.log("goal keys", rows.filter((r) => /goal|legal|entity_type/.test(r.k)).map((r) => r.k + " " + JSON.stringify(r.v)).join("\n"));
const blocker = "I make everything alone and can't answer messages while I'm at the wheel";
await own("goals.growth_blocker", words(blocker));
await own("legal.entity_type", words("a family workshop registered under my aunt"));
for (const r of rows.filter((r) => /^goals\..+\.horizon$/.test(r.k))) await own(r.k, words("by Easter"));
await near("legal.entity_type", "a family workshop registered under my aunt", "sole_trader", "loosely").catch((e) => console.log("near", e.message));
for (const p of await db.select().from(proposals).where(eq(proposals.status, "pending"))) { const a = p.action as { detail?: Record<string, unknown> }; await db.update(proposals).set({ action: { ...a, detail: { ...(a.detail ?? {}), manual_limits: ["Never sell below what a piece costs me to make, whatever the season, and nothing that looks like a clearance."] } } as never }).where(eq(proposals.id, p.id)); }
process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
