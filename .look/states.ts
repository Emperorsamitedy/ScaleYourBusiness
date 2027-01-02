// Pictures only: the made-up demo shop, connected with its own Instagram sign-in and its Page's own.
import { eq } from "drizzle-orm";
import { db } from "../db";
import { businessProfiles, connections, fieldRecords, users } from "../db/schema";
import { consentToExecution } from "../lib/execution/consent";
import { consentToInstagramPosting, INSTAGRAM_PHRASE } from "../lib/execution/instagram-login";
import { expectedExecutionScopes } from "../lib/execution/connections";

const WITH_INSTAGRAM = process.env.LOOK_META_IG === "yes";
async function main() {
  const [field] = await db.select().from(fieldRecords).where(eq(fieldRecords.value, "Fernhill Ceramics" as never)).limit(1);
  const profile_id = field!.profile_id;
  const account_id = (await db.select().from(businessProfiles).where(eq(businessProfiles.id, profile_id)))[0]!.account_id;
  const [user] = await db.select().from(users).where(eq(users.account_id, account_id));
  await db.delete(connections).where(eq(connections.provider, "meta_publish"));
  await consentToExecution({
    accountId: account_id,
    provider: "meta_publish",
    confirmation: "allow",
    secret: JSON.stringify({ access_token: "made-up", page_id: "100000000000009", ...(WITH_INSTAGRAM ? { ig_user_id: "17841400000000001" } : {}) }),
    verify: async () => ({ granted_scopes: expectedExecutionScopes("meta_publish") }),
    userId: user?.id ?? null,
  } as never);
  if (!WITH_INSTAGRAM) {
    await consentToInstagramPosting({
      accountId: account_id,
      profileId: profile_id,
      userId: user?.id ?? null,
      confirmation: INSTAGRAM_PHRASE,
      shortToken: "made-up",
      permissions: expectedExecutionScopes("instagram_publish"),
      calls: {
        longLived: async () => ({ access_token: "made-up", expires_at: Date.now() + 50 * 86_400_000 }),
        me: async () => ({ ig_user_id: "17841400000000001", username: "fernhillceramics", account_type: "BUSINESS" }),
      } as never,
    });
  }
  console.log("ready", profile_id);
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
