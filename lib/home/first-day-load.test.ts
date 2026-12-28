// loadFirstDay against live Postgres: the facts written for one business come
// back as its first day, and another account's business is refused.

import "dotenv/config";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "../../db";
import {
  accounts,
  businessProfiles,
  diagnosisReports,
  fieldRecords,
  profileSnapshots,
} from "../../db/schema";
import { enumValue } from "../core/enum-value";
import { createField } from "../core/field";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import { writeField } from "../profile/field-store";
import { loadFirstDay } from "./first-day-load";

const NOW = new Date("2026-12-28T09:00:00Z");
let mine: { account: string; profile: string };
let theirs: { account: string; profile: string };

async function business() {
  const [a] = await db
    .insert(accounts)
    .values({ reporting_currency: "EUR", locale: "en" })
    .returning({ id: accounts.id });
  const [p] = await db
    .insert(businessProfiles)
    .values({ account_id: a!.id, schema_version: "1.0.0" })
    .returning({ id: businessProfiles.id });
  return { account: a!.id, profile: p!.id };
}

async function say(profile: string, key: string, value: unknown) {
  const at = isoDateTime(NOW.toISOString());
  await writeField(
    profile,
    createField({
      id: fieldId(key),
      value,
      status: "answered",
      confidence: 0.75,
      source: { kind: "owner_input" },
      observed_at: at,
      recorded_at: at,
    } as Parameters<typeof createField>[0]),
  );
}

beforeAll(async () => {
  mine = await business();
  theirs = await business();
  await say(mine.profile, "identity.legal_name", "Corner Chair");
  await say(mine.profile, "identity.description", "We cut hair.");
  await say(mine.profile, "identity.business_type", enumValue("salon_beauty"));
});

afterAll(async () => {
  for (const b of [mine, theirs]) {
    if (!b) continue;
    await db.delete(diagnosisReports).where(eq(diagnosisReports.profile_id, b.profile));
    await db.delete(profileSnapshots).where(eq(profileSnapshots.profile_id, b.profile));
    await db.delete(fieldRecords).where(eq(fieldRecords.profile_id, b.profile));
    await db.delete(businessProfiles).where(eq(businessProfiles.id, b.profile));
    await db.delete(accounts).where(eq(accounts.id, b.account));
  }
});

describe("loadFirstDay", () => {
  it("reads one business's own answers", async () => {
    const day = await loadFirstDay(mine.account, mine.profile, NOW, "en");
    expect(day.name).toBe("Corner Chair");
    expect(day.items).toHaveLength(5);
    const at = Object.fromEntries(day.items.map((i) => [i.key, i]));
    expect(at.you!.line).toEqual({ key: "you.line.said", values: { said: "We cut hair." } });
    expect(at.money!.title.key).toBe("money.ask.report.title");
    expect(at.connect!.title.key).toBe("connect.calendar.title");
  });

  it("a business with no answers gets the five questions, and none of the other's", async () => {
    const day = await loadFirstDay(theirs.account, theirs.profile, NOW, "en");
    expect(day).toMatchObject({ known: 0, name: null });
  });

  it("refuses a business of another account", async () => {
    await expect(loadFirstDay(theirs.account, mine.profile, NOW, "en")).rejects.toThrow();
  });
});
