// The ladder's rows for posting through the service (TASKS-TEDI 144, 182):
// there only for a business the service is open to, TikTok with the other two.

import "dotenv/config";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "../../db";
import { accounts, businessProfiles, intakeEvents } from "../../db/schema";
import { bootstrapIntake } from "../intake/service";
import { ladderOverview } from "./overview";

const SERVICE = ["facebook_service", "instagram_service", "tiktok_service"];
const NAMES = ["ZERNIO_API_KEY", "POSTING_SERVICE_OPEN_TO"] as const;
const saved = NAMES.map((n) => [n, process.env[n]] as const);
const put = (name: string, value: string | undefined) => {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
};
const created: { account_id: string; profile_id: string }[] = [];

beforeEach(() => put("ZERNIO_API_KEY", "k"));
afterEach(() => saved.forEach(([n, v]) => put(n, v)));
afterAll(async () => {
  for (const s of created) {
    await db.delete(intakeEvents).where(eq(intakeEvents.profile_id, s.profile_id));
    await db.delete(businessProfiles).where(eq(businessProfiles.id, s.profile_id));
    await db.delete(accounts).where(eq(accounts.id, s.account_id));
  }
});

async function business(testStore: boolean) {
  const s = await bootstrapIntake();
  created.push(s);
  if (testStore) {
    await db
      .update(businessProfiles)
      .set({
        test_store_since: new Date().toISOString(),
        test_store_by: "t",
        test_store_reason: "t",
      })
      .where(eq(businessProfiles.id, s.profile_id));
  }
  return s;
}
const rowsOf = async (s: { account_id: string; profile_id: string }) =>
  (await ladderOverview(s.profile_id, s.account_id)).rows.map((r) => r.capability);
const serviceRows = async (s: { account_id: string; profile_id: string }) =>
  (await rowsOf(s)).filter((c) => c.endsWith("_service")).sort();

describe("the posting service on the ladder", () => {
  it("test stores only: a marked store has its three rows, an ordinary business none", async () => {
    put("POSTING_SERVICE_OPEN_TO", undefined);
    expect(await serviceRows(await business(true))).toEqual(SERVICE);
    expect(await serviceRows(await business(false))).toEqual([]);
  });

  it("open to everyone: an ordinary business has all three; without the key nobody has", async () => {
    put("POSTING_SERVICE_OPEN_TO", "everyone");
    const s = await business(false);
    expect(await serviceRows(s)).toEqual(SERVICE);
    put("ZERNIO_API_KEY", undefined);
    expect(await serviceRows(s)).toEqual([]);
  });

  it("answering comments and messages is there exactly where those rows are (TASKS-TEDI 190)", async () => {
    put("POSTING_SERVICE_OPEN_TO", undefined);
    const ordinary = await business(false);
    expect(await rowsOf(await business(true))).toContain("service_inbox");
    expect(await rowsOf(ordinary)).not.toContain("service_inbox");
    put("POSTING_SERVICE_OPEN_TO", "everyone");
    expect(await rowsOf(ordinary)).toContain("service_inbox");
    put("ZERNIO_API_KEY", undefined);
    expect(await rowsOf(ordinary)).not.toContain("service_inbox");
  });
});
