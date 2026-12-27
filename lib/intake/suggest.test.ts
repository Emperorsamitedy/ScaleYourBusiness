// "Suggest one" (TASKS-TEDI 75): when 8.2b is asked at all, when a sentence
// is offered, what it may rest on, and what is thrown away. The model is the
// test's own; the bank, the facts and the counters are the database's.

import "dotenv/config";
import { and, eq, isNull } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "../../db";
import { accounts, businessProfiles, fieldRecords, intakeEvents } from "../../db/schema";
import { loadBank } from "../bank/loader";
import type { VideoFact } from "../content/video-prompt";
import type { ReadTypedLlm } from "../parser/read-typed";
import { applicableQuestions } from "../resolver/applicability";
import { bootstrapIntake, getIntakeState, submitAnswer } from "./service";
import {
  MAX_ATTEMPTS,
  MAX_SENTENCE_CHARS,
  SUGGESTIONS_PER_HOUR,
  enoughToSuggest,
  sentenceOf,
  suggestAnswer,
  suggestMessage,
} from "./suggest";

const fact = (key: string, value: string): VideoFact => ({
  key,
  value,
  record_id: key,
  status: "answered",
  source_kind: "owner_input",
  recorded_at: "2026-12-26T10:00:00.000Z",
});
const open = fact("positioning.differentiator", "Open until midnight, 7 days a week");

describe("what a suggestion rests on", () => {
  it("needs a fact that says more than the kind of business", () => {
    expect(enoughToSuggest([open])).toBe(true);
    expect(enoughToSuggest([fact("offers.x.name", "Rye loaf")])).toBe(true);
    expect(enoughToSuggest([fact("identity.sells", "Services")])).toBe(false);
    expect(enoughToSuggest([fact("marketing.brand.main_promise", "We come today")])).toBe(false);
    expect(enoughToSuggest([])).toBe(false);
  });

  it("sends the facts as quoted data, without the answer it is asked for", () => {
    const sent = suggestMessage([open, fact("marketing.brand.main_promise", "Old one")], "hu-HU");
    expect(sent).toContain('"value":"Open until midnight, 7 days a week"');
    expect(sent).toContain("Hungarian");
    expect(sent).not.toContain("Old one");
  });

  it("takes one plain sentence and throws away the rest", () => {
    const of = (sentence: unknown) => sentenceOf({ sentence }, [open]);
    expect(of(" We're open until midnight, 7 days a week. ")).toBe(
      "We're open until midnight, 7 days a week.",
    );
    expect(of("We answer in 5 minutes.")).toBeNull(); // a figure nobody gave
    expect(of("We're open late.\nCome by.")).toBeNull();
    expect(of("See www.example.com")).toBeNull();
    expect(of("a".repeat(MAX_SENTENCE_CHARS + 1))).toBeNull();
    expect(of("")).toBeNull();
    expect(of(null)).toBeNull();
    expect(sentenceOf("words", [open])).toBeNull();
  });
});

describe("on question 8.2b", () => {
  let a: string;
  let p: string;
  const calls: string[] = [];
  const says =
    (text: string): ReadTypedLlm =>
    async ({ user }) => {
      calls.push(user);
      return { text, calls: [] };
    };
  const ask = (llm: ReadTypedLlm, questionId = "8.2b") =>
    suggestAnswer({ accountId: a, profileId: p, questionId, locale: "en", llm });
  const good = says(JSON.stringify({ sentence: "We're open until midnight." }));
  const asked = async () => (await applicableQuestions(p)).some((q) => q.id === "8.2b");
  const answer = (id: string, wire: unknown) => submitAnswer(a, p, id, { kind: "value", wire });

  beforeAll(async () => {
    process.env.INTERVIEWER_MODE = "deterministic";
    await loadBank("specs/question-bank-v1.json");
    const s = await bootstrapIntake({ currency: "EUR" });
    a = s.account_id;
    p = s.profile_id;
  });
  afterAll(async () => {
    await db.delete(intakeEvents).where(eq(intakeEvents.profile_id, p));
    await db.delete(fieldRecords).where(eq(fieldRecords.profile_id, p));
    await db.delete(businessProfiles).where(eq(businessProfiles.id, p));
    await db.delete(accounts).where(eq(accounts.id, a));
  });

  it("is asked only of a business that posts or pays for ads", async () => {
    expect(await asked()).toBe(false);
    await answer("8.1e", false);
    expect(await asked()).toBe(false);
    await submitAnswer(a, p, "8.1e", { kind: "reopen", reason: "it posts after all" });
    await answer("8.1e", true);
    expect(await asked()).toBe(true);
  });

  it("offers nothing, and asks no model, before it knows enough", async () => {
    expect((await getIntakeState(a, p, "8.2b")).question?.can_suggest).toBeUndefined();
    expect(await ask(good)).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it("offers one sentence once it does, and records it only on the person's press", async () => {
    await answer("12.2a", "Open until midnight");
    expect((await getIntakeState(a, p, "8.2b")).question).toMatchObject({
      can_suggest: true,
      allow_unknown: true,
    });
    const current = () =>
      db
        .select({ value: fieldRecords.value, note: fieldRecords.note })
        .from(fieldRecords)
        .where(
          and(
            eq(fieldRecords.profile_id, p),
            eq(fieldRecords.field_key, "marketing.brand.main_promise"),
            isNull(fieldRecords.superseded_at),
          ),
        );
    expect(await ask(good)).toBe("We're open until midnight.");
    expect(await current()).toEqual([]);
    expect(await ask(good, "12.2b")).toBeNull(); // the bank doesn't mark that one

    await submitAnswer(a, p, "8.2b", {
      kind: "value",
      wire: "We're open until midnight.",
      suggested: true,
    });
    expect(await current()).toEqual([
      { value: "We're open until midnight.", note: "suggested by ScaleX, kept by the owner" },
    ]);
  });

  it("tries a broken answer once more, then gives up", async () => {
    calls.length = 0;
    expect(await ask(says("not json"))).toBeNull();
    expect(calls).toHaveLength(MAX_ATTEMPTS);
  });

  it("stops asking the model past the hourly cap", async () => {
    calls.length = 0;
    for (let i = 0; i <= SUGGESTIONS_PER_HOUR; i++) await ask(good);
    expect(calls.length).toBeLessThan(SUGGESTIONS_PER_HOUR);
    expect(await ask(good)).toBeNull();
  });
});
