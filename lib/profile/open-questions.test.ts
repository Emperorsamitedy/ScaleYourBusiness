// The number beside "Fact sheet" and the sheet's own "Still open" list are
// one definition. A question is open when it applies and holds no response:
// an "I don't know" closes it, a skip does not, and one the business's
// answers rule out is never counted (rules 4 and 5).

import "dotenv/config";
import { and, eq, isNull } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "../../db";
import {
  accounts,
  businessProfiles,
  fieldRecords,
  profileSnapshots,
  snapshotRecords,
} from "../../db/schema";
import { loadBank } from "../bank/loader";
import { createField } from "../core/field";
import type { FieldStatus } from "../core/field-status";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import { applicableQuestions, buildConditionContext } from "../resolver/applicability";
import { buildFactSheet } from "./factsheet";
import { writeField } from "./field-store";
import { countOpenQuestions, stillOpen } from "./open-questions";

const q = (writes_to: string) => ({ writes_to });

describe("which questions are still open", () => {
  const open = (status: FieldStatus | undefined) =>
    stillOpen([q("identity.legal_name")], () => status).length;

  it("closes on an answer, a worked-out value and an explicit I don't know", () => {
    expect(open("answered")).toBe(0);
    expect(open("inferred")).toBe(0);
    expect(open("unknown")).toBe(0);
  });

  it("stays open when never asked, asked for nothing yet, or skipped", () => {
    expect(open(undefined)).toBe(1);
    expect(open("unasked")).toBe(1);
    expect(open("skipped")).toBe(1);
  });

  it("keeps the order and the questions it was given", () => {
    const status: Record<string, FieldStatus> = { b: "answered" };
    expect(stillOpen([q("a"), q("b"), q("c")], (k) => status[k])).toEqual([q("a"), q("c")]);
  });
});

describe("the menu's count and the fact sheet's list", () => {
  let accountId: string;
  let profileId: string;

  async function says(key: string, status: "answered" | "unknown" | "skipped", value: unknown) {
    const at = isoDateTime(new Date().toISOString());
    await writeField(
      profileId,
      createField<unknown>({
        id: fieldId(key),
        value: status === "answered" ? value : null,
        status,
        confidence: 0.75,
        source: { kind: "owner_input" },
        observed_at: at,
        recorded_at: at,
      }),
    );
  }

  /** The count as /api/nav takes it, and the list as /api/profile gives it. */
  async function both(): Promise<{ count: number | null; keys: string[] }> {
    const rows = await db
      .select({ key: fieldRecords.field_key, status: fieldRecords.status })
      .from(fieldRecords)
      .where(and(eq(fieldRecords.profile_id, profileId), isNull(fieldRecords.superseded_at)));
    const count = await countOpenQuestions(
      await buildConditionContext(profileId),
      new Map(rows.map((r) => [r.key, r.status as FieldStatus])),
    );
    const sheet = await buildFactSheet(profileId);
    const fieldOf = new Map(
      (await applicableQuestions(profileId)).map((x) => [x.id, x.writes_to] as const),
    );
    return { count, keys: sheet.gaps.map((g) => fieldOf.get(g.question_id) ?? "") };
  }

  beforeAll(async () => {
    await loadBank("specs/question-bank-v1.json");
    const [account] = await db
      .insert(accounts)
      .values({ reporting_currency: "EUR", locale: "en" })
      .returning();
    const [profile] = await db
      .insert(businessProfiles)
      .values({ account_id: account!.id, schema_version: "1.0.0" })
      .returning();
    accountId = account!.id;
    profileId = profile!.id;
  });

  afterAll(async () => {
    const snaps = await db
      .select({ id: profileSnapshots.id })
      .from(profileSnapshots)
      .where(eq(profileSnapshots.profile_id, profileId));
    for (const s of snaps)
      await db.delete(snapshotRecords).where(eq(snapshotRecords.snapshot_id, s.id));
    await db.delete(profileSnapshots).where(eq(profileSnapshots.profile_id, profileId));
    await db.delete(fieldRecords).where(eq(fieldRecords.profile_id, profileId));
    await db.delete(businessProfiles).where(eq(businessProfiles.id, profileId));
    await db.delete(accounts).where(eq(accounts.id, accountId));
  });

  it("are the same number, before any answer and after each kind of one", async () => {
    const before = await both();
    expect(before.count).toBe(before.keys.length);
    expect(before.count).toBeGreaterThan(2);
    const [first, second, third] = before.keys;

    await says(first!, "skipped", null);
    const skipped = await both();
    expect(skipped.count).toBe(skipped.keys.length);
    expect(skipped.keys).toContain(first); // a skip is still open

    await says(second!, "unknown", null);
    await says(third!, "unknown", null);
    const after = await both();
    expect(after.count).toBe(after.keys.length);
    expect(after.keys).not.toContain(second); // "I don't know" is an answer
    expect(after.keys).not.toContain(third);
  });
});
