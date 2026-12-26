// Nobody is stuck at the questions (TASKS-TEDI item 63): a business that says
// "I don't know" to everything moves on to its diagnosis, and one that skips
// everything stays at the questions. Read from the database as the app does.

import "dotenv/config";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "../../db";
import {
  accounts,
  bankQuestions,
  bankVersions,
  businessProfiles,
  fieldRecords,
  intakeEvents,
} from "../../db/schema";
import { loadBank } from "../bank/loader";
import { sectionOfFieldKey } from "../profile/sections";
import { journeyFor } from "./read";
import { QUESTIONS_LEFT } from "./stage";

describe("a new business that answers nothing it does not know", () => {
  const made: { account: string; profile: string }[] = [];
  const at = new Date().toISOString();

  /** A business whose core is behind it, every question of the bank left at `status`. */
  async function everyQuestion(status: "unknown" | "skipped") {
    const [account] = await db
      .insert(accounts)
      .values({ reporting_currency: "EUR", reporting_currency_chosen_at: at, locale: "en" })
      .returning();
    const accountId = account!.id;
    const [profile] = await db
      .insert(businessProfiles)
      .values({ account_id: accountId, schema_version: "1.0.0" })
      .returning();
    const profileId = profile!.id;
    made.push({ account: accountId, profile: profileId });
    const asked = await db
      .selectDistinct({ key: bankQuestions.writes_to })
      .from(bankQuestions)
      .innerJoin(bankVersions, eq(bankQuestions.bank_version, bankVersions.version))
      .where(eq(bankVersions.is_current, true));
    await db.insert(fieldRecords).values(
      asked.map(({ key }) => ({
        profile_id: profileId,
        section: sectionOfFieldKey(key),
        field_key: key,
        value: null,
        status,
        confidence: "0.750",
        source: { kind: "owner_input" } as never,
        observed_at: at,
        recorded_at: at,
      })),
    );
    await db
      .insert(intakeEvents)
      .values({ profile_id: profileId, question_id: "core", kind: "funnel_core_completed", at });
    return journeyFor(accountId, profileId);
  }

  beforeAll(async () => {
    await loadBank("specs/question-bank-v1.json");
  });

  afterAll(async () => {
    for (const { account, profile } of made) {
      await db.delete(fieldRecords).where(eq(fieldRecords.profile_id, profile));
      await db.delete(businessProfiles).where(eq(businessProfiles.id, profile));
      await db.delete(accounts).where(eq(accounts.id, account));
    }
  });

  it("goes on to the diagnosis when every answer is I don't know", async () => {
    const journey = await everyQuestion("unknown");
    expect(journey.keep_answering).toBeNull();
    expect(journey.next).toBe("diagnosis");
  });

  it("stays at the questions when every one was skipped", async () => {
    const journey = await everyQuestion("skipped");
    expect(journey.keep_answering).toBeGreaterThanOrEqual(QUESTIONS_LEFT);
    expect(journey.next).toBe("interview");
  });
});
