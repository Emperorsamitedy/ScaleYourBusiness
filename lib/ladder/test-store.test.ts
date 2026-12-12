// The test-store exemption (the owner, 2026-11-30). A marked store skips the
// 30-day shadow and the sole-trader ceiling; an unmarked one is held exactly
// as before; and the mark loosens nothing else.

import "dotenv/config";
import { eq, inArray } from "drizzle-orm";
import { NextRequest } from "next/server";
import { afterAll, describe, expect, it } from "vitest";
import { db } from "../../db";
import {
  accounts,
  businessProfiles,
  capabilityStations,
  fieldRecords,
  intakeEvents,
  ladderEvents,
  modeDecisions,
  users,
} from "../../db/schema";
import { careState } from "../care/day-zero";
import { confidence } from "../core/confidence";
import { createField } from "../core/field";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import { bootstrapIntake } from "../intake/service";
import { latestDecision, modeInForce } from "../mode/service";
import { writeField } from "../profile/field-store";
import { authorize, setStation, startShadowPeriod, stationOf } from "./ladder";
import {
  isTestStore,
  listTestStores,
  markTestStores,
  TestStoreError,
  unmarkTestStore,
} from "./test-store";

const created: { account_id: string; profile_id: string }[] = [];

afterAll(async () => {
  const ids = created.map((s) => s.profile_id);
  await db.delete(modeDecisions).where(inArray(modeDecisions.profile_id, ids));
  await db.delete(ladderEvents).where(inArray(ladderEvents.profile_id, ids));
  await db.delete(capabilityStations).where(inArray(capabilityStations.profile_id, ids));
  await db.delete(fieldRecords).where(inArray(fieldRecords.profile_id, ids));
  await db.delete(intakeEvents).where(inArray(intakeEvents.profile_id, ids));
  await db.delete(businessProfiles).where(inArray(businessProfiles.id, ids));
  for (const s of created) {
    await db.update(accounts).set({ owner_user_id: null }).where(eq(accounts.id, s.account_id));
    await db.delete(users).where(eq(users.account_id, s.account_id));
    await db.delete(accounts).where(eq(accounts.id, s.account_id));
  }
});

/** A new sole-trader business in its shadow period, with one sign-in. */
async function newSoleTrader() {
  const s = await bootstrapIntake();
  created.push(s);
  const at = isoDateTime(new Date().toISOString());
  await writeField(
    s.profile_id,
    createField({
      id: fieldId("legal.entity_type"),
      value: "sole_trader",
      status: "answered",
      confidence: confidence(0.75),
      source: { kind: "owner_input" },
      observed_at: at,
      recorded_at: at,
    }),
  );
  await startShadowPeriod(s.profile_id);
  const email = `test-store-${crypto.randomUUID()}@syb.test`;
  await db
    .insert(users)
    .values({ account_id: s.account_id, email, display_name: "Test owner", role: "owner" });
  return { ...s, email };
}

const mark = (email: string) =>
  markTestStores({ email, actor: "Sam", reason: "the dropshipping test" });

describe("a marked test store", () => {
  it("skips the 30-day shadow and the sole-trader ceiling: it asks first, from day one", async () => {
    const s = await newSoleTrader();
    // Before the mark: held twice over, shadow and ceiling.
    expect(await stationOf(s.profile_id, "meta_publish")).toBe(2);
    expect(await mark(s.email)).toEqual([s.profile_id]);
    expect(await isTestStore(s.profile_id)).toBe(true);
    expect(await stationOf(s.profile_id, "meta_publish")).toBe(3);
    expect((await authorize(s.profile_id, "shopify_write")).state).toBe("NEEDS_APPROVAL");
  });

  it("is listed with who marked it and why, and a second mark changes nothing", async () => {
    const s = await newSoleTrader();
    await mark(s.email);
    expect(await mark(s.email)).toEqual([]);
    const row = (await listTestStores()).find((r) => r.profile_id === s.profile_id);
    expect(row?.by).toBe("Sam");
    expect(row?.reason).toBe("the dropshipping test");
  });

  it("is still raised only on the ledger's evidence: the mark is not station 4", async () => {
    const s = await newSoleTrader();
    await mark(s.email);
    await expect(
      setStation({ profileId: s.profile_id, capability: "meta_publish", station: 4, by: null }),
    ).rejects.toThrow(/ledger's evidence/);
    expect(await stationOf(s.profile_id, "meta_publish")).toBe(3);
  });

  it("goes back to shadow when the mark is removed", async () => {
    const s = await newSoleTrader();
    await mark(s.email);
    await unmarkTestStore({ profileId: s.profile_id, actor: "Sam" });
    expect(await isTestStore(s.profile_id)).toBe(false);
    expect(await stationOf(s.profile_id, "meta_publish")).toBe(2);
  });
});

describe("the watch (TS-4)", () => {
  async function watched() {
    const s = await newSoleTrader();
    await db.insert(modeDecisions).values({
      profile_id: s.profile_id,
      mode: "watching",
      watch_weeks: 8,
      inputs: { reasons: [] },
      reasoning: "fixture",
      confidence: "0.900",
      review_at: new Date(Date.now() + 56 * 86_400_000).toISOString(),
    });
    return s;
  }

  it("is skipped by a marked store, with the stored decision left as it was", async () => {
    const s = await watched();
    await mark(s.email);
    expect((await careState(s.profile_id))?.watch_ends_at).toBeNull();
    expect(await modeInForce(s.profile_id)).toMatchObject({ mode: "instant", test_store: true });
    expect(await latestDecision(s.profile_id)).toMatchObject({ mode: "watching", watch_weeks: 8 });
  });

  it("holds an unmarked business, and comes back when the mark is removed", async () => {
    const s = await watched();
    expect((await careState(s.profile_id))?.watch_ends_at).not.toBeNull();
    expect((await modeInForce(s.profile_id))?.mode).toBe("watching");
    await mark(s.email);
    await unmarkTestStore({ profileId: s.profile_id, actor: "Sam" });
    expect((await careState(s.profile_id))?.watch_ends_at).not.toBeNull();
    expect((await modeInForce(s.profile_id))?.mode).toBe("watching");
  });
});

describe("what the mark refuses", () => {
  it("an unmarked sole trader stays in shadow, as before", async () => {
    const s = await newSoleTrader();
    expect((await authorize(s.profile_id, "meta_publish")).state).toBe("SHADOW");
  });

  it("needs an email that signs in to a business, a name and a reason", async () => {
    const s = await newSoleTrader();
    await expect(mark("nobody@syb.test")).rejects.toThrow(/no operating business/);
    await expect(
      markTestStores({ email: s.email, actor: " ", reason: "x" }),
    ).rejects.toBeInstanceOf(TestStoreError);
    await expect(markTestStores({ email: s.email, actor: "Sam", reason: "" })).rejects.toThrow(
      /say why/,
    );
    expect(await isTestStore(s.profile_id)).toBe(false);
  });

  it("the route answers a wrong key like a missing route, and marks with the right one", async () => {
    const s = await newSoleTrader();
    const { POST } = await import("../../app/api/ops/test-store/route");
    const post = (key: string) => {
      const body = new FormData();
      body.set("key", key);
      body.set("email", s.email);
      body.set("actor", "Sam");
      body.set("reason", "the dropshipping test");
      return POST(new NextRequest("https://syb.test/api/ops/test-store", { method: "POST", body }));
    };
    const before = process.env.OPS_KEY;
    process.env.OPS_KEY = "ops-test-key-for-test-store";
    try {
      expect((await post("wrong")).status).toBe(404);
      expect(await isTestStore(s.profile_id)).toBe(false);
      const ok = await post("ops-test-key-for-test-store");
      expect(ok.status).toBe(303);
      expect(ok.headers.get("location")).toMatch(/test_store=marked\+1\+business/);
      expect(await isTestStore(s.profile_id)).toBe(true);
    } finally {
      if (before === undefined) delete process.env.OPS_KEY;
      else process.env.OPS_KEY = before;
    }
  });
});
