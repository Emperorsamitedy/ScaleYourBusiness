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
import { interviewAsked, openingRead } from "../../components/chat/interview-model";
import { getIntakeState, parseAgain } from "../intake/service";
import { FIRST_INTERVIEW_SECONDS, secondsOf, spentSeconds } from "../interviewer/budget";
import { sectionOfFieldKey } from "../profile/sections";
import { applicableQuestions } from "../resolver/applicability";
import { journeyFor } from "./read";
import { QUESTIONS_LEFT, interviewWays } from "./stage";

describe("a new business that answers nothing it does not know", () => {
  const made: { account: string; profile: string }[] = [];
  const at = new Date().toISOString();

  /** A new business, its currency chosen. */
  async function business() {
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
    return { accountId, profileId };
  }

  const left = (profileId: string, key: string, status: "unknown" | "skipped") => ({
    profile_id: profileId,
    section: sectionOfFieldKey(key),
    field_key: key,
    value: null,
    status,
    confidence: "0.750",
    source: { kind: "owner_input" } as never,
    observed_at: at,
    recorded_at: at,
  });

  /** A business whose core is behind it, every question of the bank left at `status`. */
  async function everyQuestion(status: "unknown" | "skipped") {
    const { accountId, profileId } = await business();
    const asked = await db
      .selectDistinct({ key: bankQuestions.writes_to })
      .from(bankQuestions)
      .innerJoin(bankVersions, eq(bankQuestions.bank_version, bankVersions.version))
      .where(eq(bankVersions.is_current, true));
    await db.insert(fieldRecords).values(asked.map(({ key }) => left(profileId, key, status)));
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

  // The first interview stops asking at eight minutes, long before few are left.
  it.each([
    ["before the core is finished", false],
    ["with the core finished", true],
  ])("leads to a question when the first interview's time is spent %s", async (_when, core) => {
    const { accountId, profileId } = await business();
    // Answered as a person does: an answer can take later questions away, and
    // the time counts only the questions that still apply.
    const answered = new Set<string>();
    for (;;) {
      const questions = await applicableQuestions(profileId);
      let spent = spentSeconds(questions, answered);
      const now: string[] = [];
      for (const q of [
        ...questions.filter((q) => (q.priority === "core") === core),
        ...questions.filter((q) => (q.priority === "core") !== core),
      ]) {
        if (answered.has(q.writes_to)) continue;
        if (spent >= FIRST_INTERVIEW_SECONDS && !(core && q.priority === "core")) break;
        answered.add(q.writes_to);
        now.push(q.writes_to);
        spent += secondsOf(q.cost);
      }
      if (now.length === 0) break;
      await db.insert(fieldRecords).values(now.map((k) => left(profileId, k, "unknown")));
    }

    const plain = await getIntakeState(accountId, profileId);
    expect(plain.done).toBe(true);
    const journey = await journeyFor(accountId, profileId);
    expect(journey.core_done).toBe(core);
    expect(journey.next).toBe("interview");
    expect(journey.keep_answering).toBeGreaterThanOrEqual(QUESTIONS_LEFT);

    // What each address on Getting started reads as it opens.
    const ways = interviewWays(journey);
    const lex = openingRead(
      interviewAsked(Object.fromEntries(new URLSearchParams(ways.withLex.split("?")[1])))!,
    );
    for (const read of [lex, ways.withForm]) {
      const again = new URLSearchParams((read ?? "").split("?")[1]).get("again");
      const state = await getIntakeState(accountId, profileId, undefined, undefined, "en", {
        since: parseAgain(again),
      });
      expect(state.done, String(read)).toBe(false);
      expect(state.question, String(read)).not.toBeNull();
    }
  });
});
