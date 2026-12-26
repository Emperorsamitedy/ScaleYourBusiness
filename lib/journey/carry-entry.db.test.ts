// The free check's answers in a new account (ux-spec §7.0; TASKS-TEDI 7):
// written once through the interview's own path, in the money they were
// typed in, and not asked again. A result from the six-question check
// carries its three.

import "dotenv/config";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "../../db";
import { accounts, businessProfiles, entryLeads, fieldRecords } from "../../db/schema";
import { loadBank } from "../bank/loader";
import { saveEntry } from "../entry/one-number";
import { bootstrapIntake, getIntakeState } from "../intake/service";
import { carryEntryAnswers } from "./carry-entry";
import { TAKINGS_NOTE } from "./entry-wires";

const made: { account_id: string; profile_id: string }[] = [];
const tokens: string[] = [];

async function business() {
  // The account's own currency differs on purpose: the sales keep theirs.
  const s = await bootstrapIntake({ currency: "EUR" });
  made.push(s);
  return s;
}
const current = async (profileId: string) =>
  new Map(
    (
      await db
        .select()
        .from(fieldRecords)
        .where(and(eq(fieldRecords.profile_id, profileId), isNull(fieldRecords.superseded_at)))
    ).map((r) => [r.field_key, r]),
  );

beforeAll(async () => {
  process.env.INTERVIEWER_MODE = "deterministic";
  await loadBank("specs/question-bank-v1.json");
});
afterAll(async () => {
  for (const s of made) {
    await db.delete(fieldRecords).where(eq(fieldRecords.profile_id, s.profile_id));
    await db.delete(businessProfiles).where(eq(businessProfiles.id, s.profile_id));
    await db.delete(accounts).where(eq(accounts.id, s.account_id));
  }
  if (tokens.length > 0) await db.delete(entryLeads).where(inArray(entryLeads.token, tokens));
});

describe("starting with the check filled in", () => {
  it("five answers are there, the sales in forints with their source, and none is asked again", async () => {
    const { token } = await saveEntry({
      answers: {
        sector: "cafe",
        country: "HU",
        employees: "3",
        takings: "3 000 000",
        site: "given",
        ops: { food_bought: "1 050 000" },
      },
      locale: "hu-HU",
    });
    tokens.push(token);
    const s = await business();
    expect(await carryEntryAnswers(s.account_id, s.profile_id, token)).toBe(5);
    const facts = await current(s.profile_id);
    expect(facts.get("identity.business_type")?.value).toEqual({ code: "cafe" });
    expect(facts.get("legal.country")?.value).toBe("Hungary");
    expect(facts.get("identity.team_size")?.value).toBe(3);
    expect(facts.get("revenue.generates_revenue")?.value).toEqual({ code: "yes" });
    const sales = facts.get("revenue.monthly_revenue");
    expect(sales?.value).toMatchObject({ amount_minor: 300_000_000, currency: "HUF" });
    expect(JSON.stringify(sales)).toContain(TAKINGS_NOTE);
    // Carried again (a second visit), nothing is written over.
    expect(await carryEntryAnswers(s.account_id, s.profile_id, token)).toBe(0);
    for (const id of ["1.2", "1.1b", "1.6", "4.1", "4.1a"]) {
      const next = await getIntakeState(s.account_id, s.profile_id, id);
      expect(next.question?.id, id).toBeTruthy();
      expect(next.question?.id, id).not.toBe(id);
    }
  });

  it("a result from the six-question check still carries its three", async () => {
    const token = `v1carry${Date.now().toString(36)}`;
    tokens.push(token);
    await db.insert(entryLeads).values({
      token,
      answers: {
        sector: "salon_beauty",
        country: "PT",
        revenue_band: "12k_42k",
        employees: 4,
        channel: "search_maps",
        operations: "never",
      },
      result: { leak: {}, comparison: { status: "not_enough" }, own_minor: 1 },
      locale: "en",
    });
    const s = await business();
    expect(await carryEntryAnswers(s.account_id, s.profile_id, token)).toBe(3);
    expect((await current(s.profile_id)).has("revenue.monthly_revenue")).toBe(false);
  });
});
