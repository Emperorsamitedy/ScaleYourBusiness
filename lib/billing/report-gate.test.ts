// D106: a marked test store opens its report without paying; an unmarked
// business still has to (P1-50).

import "dotenv/config";
import { eq, inArray } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { db } from "../../db";
import { accounts, businessProfiles, intakeEvents } from "../../db/schema";
import { bootstrapIntake } from "../intake/service";
import { reportAccess } from "./report-gate";

const created: { account_id: string; profile_id: string }[] = [];

afterAll(async () => {
  const ids = created.map((s) => s.profile_id);
  await db.delete(intakeEvents).where(inArray(intakeEvents.profile_id, ids));
  await db.delete(businessProfiles).where(inArray(businessProfiles.id, ids));
  for (const s of created) await db.delete(accounts).where(eq(accounts.id, s.account_id));
});

async function business() {
  const s = await bootstrapIntake();
  created.push(s);
  return s;
}

describe("the report gate (D106)", () => {
  it("asks an unmarked, unpaid business to pay", async () => {
    const s = await business();
    expect(await reportAccess(s.profile_id)).toBe("payment_required");
  });

  it("lets a marked test store through without a payment", async () => {
    const s = await business();
    await db
      .update(businessProfiles)
      .set({
        test_store_since: new Date().toISOString(),
        test_store_by: "test",
        test_store_reason: "our own test store",
      })
      .where(eq(businessProfiles.id, s.profile_id));
    expect(await reportAccess(s.profile_id)).toBe("test_store");
  });
});
