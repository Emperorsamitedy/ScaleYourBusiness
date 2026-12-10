// Recon against the database (specs/recon-v1.md): nothing is written by a
// read (R1); confirmed answers go through the interview's own path with a
// note naming the page, and an answered question is never replaced (R3).

import "dotenv/config";
import { and, eq, isNull } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "../../db";
import { accounts, businessProfiles, fieldRecords, offers } from "../../db/schema";
import { loadBank } from "../bank/loader";
import type { ReconLlm, ReconReader } from "./recon";
import { confirmRecon, runRecon } from "./recon";
import { schemaKey } from "./recon-core";
import { bootstrapIntake, submitAnswer } from "./service";

let accountId: string;
let profileId: string;

const reader: ReconReader = async (urls) => ({
  pages: [
    {
      url: urls[0]!,
      text: "Kineglow. Walk in. Lights on. Motion sensor lights shipped across the US. Email support@kineglow.com.",
    },
  ],
  outcomes: [{ url: urls[0]!, outcome: "read", reason: null }],
  structured: [{ name: "Cat-Eye", amount: "24.99", currency: "USD", source_url: urls[0]! }],
});

const llm: ReconLlm = async () =>
  JSON.stringify({
    [schemaKey("1.1")]: { value: "Kineglow", quote: "Kineglow. Walk in." },
    [schemaKey("1.2")]: { value: "ecommerce_store", quote: "Motion sensor lights shipped" },
    [schemaKey("1.3")]: {
      value: "Motion sensor lights shipped across the US.",
      quote: "Motion sensor lights shipped across the US",
    },
    [schemaKey("6.1b")]: { value: "Invented answer", quote: "this sentence is on no page" },
    offers: [],
  });

const current = async (key: string) =>
  db
    .select()
    .from(fieldRecords)
    .where(
      and(
        eq(fieldRecords.profile_id, profileId),
        eq(fieldRecords.field_key, key),
        isNull(fieldRecords.superseded_at),
      ),
    );

beforeAll(async () => {
  process.env.INTERVIEWER_MODE = "deterministic";
  await loadBank("specs/question-bank-v1.json");
  const s = await bootstrapIntake({ currency: "USD" });
  accountId = s.account_id;
  profileId = s.profile_id;
});

afterAll(async () => {
  await db.delete(fieldRecords).where(eq(fieldRecords.profile_id, profileId));
  await db.delete(offers).where(eq(offers.profile_id, profileId));
  await db.delete(businessProfiles).where(eq(businessProfiles.id, profileId));
  await db.delete(accounts).where(eq(accounts.id, accountId));
});

describe("reading", () => {
  it("proposes checked answers and records nothing (R1, R2)", async () => {
    const before = await db
      .select()
      .from(fieldRecords)
      .where(eq(fieldRecords.profile_id, profileId));
    const res = await runRecon({ accountId, profileId, links: ["kineglow.com"], reader, llm });
    const ids = res.proposals.map((p) => p.question_id);
    expect(ids).toEqual(expect.arrayContaining(["1.1", "1.2", "1.3"]));
    expect(ids).not.toContain("6.1b");
    expect(res.proposals.find((p) => p.question_id === "2.1.2.1")?.wire).toBe("kineglow.com");
    expect(res.offers).toEqual([expect.objectContaining({ name: "Cat-Eye", price: "24.99" })]);
    const after = await db
      .select()
      .from(fieldRecords)
      .where(eq(fieldRecords.profile_id, profileId));
    expect(after.length).toBe(before.length);
  });
});

describe("confirming", () => {
  it("records ticked answers as the owner's, notes the page, and never replaces an answer (R3)", async () => {
    await submitAnswer(accountId, profileId, "1.1", { kind: "value", wire: "Kineglow LLC" });
    const res = await confirmRecon({
      accountId,
      profileId,
      answers: [
        { question_id: "1.1", wire: "Kineglow", source_url: "https://kineglow.com/" },
        { question_id: "1.2", wire: "ecommerce_store", source_url: "https://kineglow.com/" },
        { question_id: "99.9", wire: "x", source_url: "https://kineglow.com/" },
      ],
      offers: [],
    });
    expect(res.recorded).toEqual(["1.2"]);
    expect(res.not_recorded["1.1"]).toBe("not_askable");
    const [name] = await current("identity.legal_name");
    expect(name?.value).toBe("Kineglow LLC");
    const [type] = await current("identity.business_type");
    expect(type?.source).toMatchObject({ kind: "owner_input" });
    expect(type?.note).toContain("read from https://kineglow.com/");
  });
});
