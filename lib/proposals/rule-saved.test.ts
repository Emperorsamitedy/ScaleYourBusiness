// A rule the owner saves is looked at right away (./new-rule, lookAtRulesSoon),
// from the answer to 13.5 and from Lex. Database-backed; no model is called.

import "dotenv/config";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "../../db";
import {
  accounts,
  assistantChanges,
  businessProfiles,
  fieldRecords,
  intakeEvents,
  utterances,
} from "../../db/schema";
import { confirmChange } from "../assistant/changes";
import { loadBank } from "../bank/loader";
import { postMessage } from "../chat/service";
import { bootstrapIntake, recordAnswer } from "../intake/service";
import type * as NewRule from "./new-rule";
import { lookAtRulesSoon } from "./new-rule";

vi.mock("./new-rule", async (real) => ({
  ...(await real<typeof NewRule>()),
  lookAtRulesSoon: vi.fn(),
}));
const looked = vi.mocked(lookAtRulesSoon);

let s: { account_id: string; profile_id: string };
beforeAll(async () => {
  await loadBank("specs/question-bank-v1.json");
  s = await bootstrapIntake();
});
beforeEach(() => looked.mockClear());
afterAll(async () => {
  await db.delete(assistantChanges).where(eq(assistantChanges.profile_id, s.profile_id));
  await db.delete(utterances).where(eq(utterances.profile_id, s.profile_id));
  await db.delete(intakeEvents).where(eq(intakeEvents.profile_id, s.profile_id));
  await db.delete(fieldRecords).where(eq(fieldRecords.profile_id, s.profile_id));
  await db.delete(businessProfiles).where(eq(businessProfiles.id, s.profile_id));
  await db.delete(accounts).where(eq(accounts.id, s.account_id));
});

describe("a rule that is saved", () => {
  it("is looked at when 13.5 is answered, and another answer isn't", async () => {
    const say = (id: string, wire: string) =>
      recordAnswer(s.account_id, s.profile_id, id, { kind: "value", wire });
    await say("1.5b", "2018");
    expect(looked).not.toHaveBeenCalled();
    await say("13.5", "No discounts.");
    expect(looked.mock.calls).toEqual([[s.profile_id]]);
  });

  it("is looked at when Lex adds it", async () => {
    const out = await postMessage(s.profile_id, s.account_id, "Never advertise on TikTok", {
      intentLlm: async () => ({ text: JSON.stringify({ intent: "limit" }), calls: [] }),
    });
    expect(looked).not.toHaveBeenCalled();
    await confirmChange({
      profileId: s.profile_id,
      accountId: s.account_id,
      changeId: out.change!.id,
      signedIn: false,
    });
    expect(looked.mock.calls).toEqual([[s.profile_id]]);
  });
});
