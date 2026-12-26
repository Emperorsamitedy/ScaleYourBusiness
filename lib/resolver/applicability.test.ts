// Session J — applicability resolver against live Postgres.
// P0-42 applicable set · P0-43 services-only never sees inventory ·
// P0-44 adding physical products later makes the branch appear.

import "dotenv/config";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "../../db";
import { accounts, businessProfiles, fieldRecords } from "../../db/schema";
import { loadBank } from "../bank/loader";
import { enumValue } from "../core/enum-value";
import type { EnumValue } from "../core/enum-value";
import { createField } from "../core/field";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import { bootstrapIntake, getIntakeState, reconcileFinding, submitAnswer } from "../intake/service";
import { readCurrentField, writeField } from "../profile/field-store";
import { applicableQuestions } from "./applicability";

let accountId: string;
let profileId: string;

function sellsField(codes: string[]) {
  const at = isoDateTime(new Date().toISOString());
  return createField<EnumValue[]>({
    id: fieldId("identity.sells"),
    value: codes.map((c) => enumValue(c)),
    status: "answered",
    confidence: 0.75,
    source: { kind: "owner_input" },
    observed_at: at,
    recorded_at: at,
    note: null,
  });
}

beforeAll(async () => {
  await loadBank("specs/question-bank-v1.json"); // the resolver needs a current bank
  const [account] = await db
    .insert(accounts)
    .values({ reporting_currency: "HUF", locale: "hu-HU" })
    .returning();
  if (!account) throw new Error("account insert failed");
  accountId = account.id;
  const [profile] = await db
    .insert(businessProfiles)
    .values({ account_id: accountId, schema_version: "1.0.0" })
    .returning();
  if (!profile) throw new Error("profile insert failed");
  profileId = profile.id;
});

afterAll(async () => {
  await db.delete(fieldRecords).where(eq(fieldRecords.profile_id, profileId));
  await db.delete(businessProfiles).where(eq(businessProfiles.id, profileId));
  await db.delete(accounts).where(eq(accounts.id, accountId));
});

describe("P0-42 — currently applicable questions for a profile", () => {
  it("an empty profile gets the questions nothing gates, none answered", async () => {
    const applicable = await applicableQuestions(profileId);
    expect(applicable.length).toBeGreaterThan(0);
    // An empty profile gets every question no earlier answer could settle.
    expect(applicable.every((q) => q.already_answered === false)).toBe(true);
    const ids = new Set(applicable.map((q) => q.id));
    expect(ids.has("1.1")).toBe(true); // business name, always asked
    expect(ids.has("1.4.1.2")).toBe(false); // inventory branch, gated
    expect(ids.has("1.4.2.2")).toBe(false); // services branch, gated
  });
});

describe("P0-43 — a services-only profile never surfaces inventory questions", () => {
  it("shows the services branch and not one physical/inventory question", async () => {
    await writeField(profileId, sellsField(["services"]));
    const applicable = await applicableQuestions(profileId);
    const ids = new Set(applicable.map((q) => q.id));

    // Services branch present…
    expect(ids.has("1.4.2.2")).toBe(true);
    expect(ids.has("1.4.2.3")).toBe(true);
    // …inventory/physical branch entirely absent, by id prefix…
    expect([...ids].filter((id) => id.startsWith("1.4.1"))).toEqual([]);
    // …and by target namespace: nothing writing to fulfilment/suppliers applies.
    const targets = applicable.map((q) => q.writes_to);
    expect(targets.filter((t) => t.startsWith("fulfilment.") || t === "suppliers")).toEqual([]);
    // The sells question itself now reads as answered.
    expect(applicable.find((q) => q.id === "1.4")?.already_answered ?? true).toBe(true);
  });
});

describe("P0-44 — adding physical products later makes the branch appear", () => {
  it("supersedes sells and the inventory branch becomes applicable", async () => {
    await writeField(profileId, sellsField(["services", "physical_products"]));
    const applicable = await applicableQuestions(profileId);
    const ids = new Set(applicable.map((q) => q.id));

    // The gate question from the spec's own §6.2 example:
    expect(ids.has("1.4.1.2")).toBe(true);
    expect(ids.has("1.4.1.3")).toBe(true);
    // Services branch still there — both are true now.
    expect(ids.has("1.4.2.2")).toBe(true);
    // Second-level gates stay closed until their own upstream is answered
    // (ships_products is still unasked).
    expect(ids.has("1.4.1.5a")).toBe(false);
  });
});

// Audit 2026-12-20, S6: an "Other" answer said nothing about what the
// other thing was. Each core "Other" now opens its own box, in the bank.
describe("S6 — choosing Other opens an in-your-words question", () => {
  function blockerField(code: string) {
    const at = isoDateTime(new Date().toISOString());
    return createField<EnumValue>({
      id: fieldId("goals.growth_blocker"),
      value: enumValue(code),
      status: "answered",
      confidence: 0.75,
      source: { kind: "owner_input" },
      observed_at: at,
      recorded_at: at,
      note: null,
    });
  }

  it("a named blocker opens no box", async () => {
    await writeField(profileId, blockerField("cash_flow"));
    const ids = new Set((await applicableQuestions(profileId)).map((q) => q.id));
    expect(ids.has("13.2a")).toBe(false);
  });

  it("Other as the blocker opens 13.2a", async () => {
    await writeField(profileId, blockerField("other"));
    const ids = new Set((await applicableQuestions(profileId)).map((q) => q.id));
    expect(ids.has("13.2a")).toBe(true);
  });

  it("Other among what it sells opens 1.4a; without it, 1.4a stays shut", async () => {
    await writeField(profileId, sellsField(["services"]));
    expect(new Set((await applicableQuestions(profileId)).map((q) => q.id)).has("1.4a")).toBe(
      false,
    );
    await writeField(profileId, sellsField(["services", "other"]));
    expect(new Set((await applicableQuestions(profileId)).map((q) => q.id)).has("1.4a")).toBe(true);
  });
});

describe("11.1e — the postal address a marketing email must carry", () => {
  const answer = (key: string, value: unknown) => {
    const at = isoDateTime(new Date().toISOString());
    return writeField(
      profileId,
      createField<unknown>({
        id: fieldId(key),
        value,
        status: value === null ? "unknown" : "answered",
        confidence: value === null ? 0 : 0.75,
        source: { kind: "owner_input" },
        observed_at: at,
        recorded_at: at,
        note: null,
      }),
    );
  };
  const asked = async () => (await applicableQuestions(profileId)).some((q) => q.id === "11.1e");

  it("is asked when consent is unsure, and not when there is none", async () => {
    await answer("customers.has_contact_database", true);
    await answer("customers.marketing_consent_status", null);
    expect(await asked()).toBe(true);
    await answer("customers.marketing_consent_status", { code: "no_consent" });
    expect(await asked()).toBe(false);
  });
});

// Bank 1.12.0: a question about something the owner said they don't know is
// not asked; one they skipped still is (rule 5).
describe("an entity list the owner couldn't fill keeps its own status", () => {
  const say = (key: string, status: "unknown" | "skipped") => {
    const at = isoDateTime(new Date().toISOString());
    return writeField(
      profileId,
      createField<unknown>({
        id: fieldId(key),
        value: null,
        status,
        confidence: 0,
        source: { kind: "owner_input" },
        observed_at: at,
        recorded_at: at,
        note: null,
      }),
    );
  };
  const asked = async (id: string) =>
    (await applicableQuestions(profileId)).some((q) => q.id === id);

  it("asks what competitors do better until the owner says they know of none", async () => {
    expect(await asked("12.2c")).toBe(true);
    await say("competitors", "skipped");
    expect(await asked("12.2c")).toBe(true);
    await say("competitors", "unknown");
    expect(await asked("12.2c")).toBe(false);
  });
});

// TASKS-TEDI 37 and 38, through the interview's own answer path.
describe("a confirmation and Not registered store what the question stores", () => {
  const answer = (question: string, wire: string) =>
    submitAnswer(accountId, profileId, question, { kind: "value", wire });
  const stored = async (key: string) => (await readCurrentField<EnumValue>(profileId, key))?.value;

  it("4.1y writes 4.1's field with 4.1's code, and 4.1 itself can't be answered then", async () => {
    await answer("1.5", "preparing_to_launch");
    await expect(answer("4.1", "not_launched")).rejects.toThrow("not currently askable");
    await answer("4.1y", "not_launched");
    expect(await stored("revenue.generates_revenue")).toEqual({ code: "not_launched" });
  });

  it("VAT takes Not registered, and refuses a code the list doesn't have", async () => {
    await expect(answer("11.1b", "no_vat")).rejects.toThrow();
    await answer("11.1b", "not_registered");
    expect(await stored("legal.vat_status")).toEqual({ code: "not_registered" });
  });

  it("no VAT question once the business itself is not registered", async () => {
    const vat = async () => (await applicableQuestions(profileId)).some((q) => q.id === "11.1b");
    expect(await vat()).toBe(true);
    await answer("11.1a", "not_registered");
    expect(await vat()).toBe(false);
  });
});

// The deploy reseeds the bank over profiles already part way through: an
// answer 4.1 took at "preparing to launch", before 4.1y existed, answers 4.1y.
describe("an answer given before its question had a confirmation", () => {
  it("counts as answered, and what a new condition hides keeps its record", async () => {
    const account = await db
      .insert(accounts)
      .values({ reporting_currency: "EUR", locale: "en" })
      .returning();
    const profile = await db
      .insert(businessProfiles)
      .values({ account_id: account[0]!.id, schema_version: "1.0.0" })
      .returning();
    const id = profile[0]!.id;
    const put = (key: string, code: string) => {
      const at = isoDateTime("2026-12-01T10:00:00.000Z");
      return writeField(
        id,
        createField<EnumValue>({
          id: fieldId(key),
          value: enumValue(code),
          status: "answered",
          confidence: 0.75,
          source: { kind: "owner_input" },
          observed_at: at,
          recorded_at: at,
          note: null,
        }),
      );
    };
    const confirmation = async () =>
      (await applicableQuestions(id)).find((q) => q.id === "4.1y")?.already_answered;
    try {
      await put("identity.stage", "preparing_to_launch");
      expect(await confirmation()).toBe(false);
      await put("revenue.generates_revenue", "not_launched");
      expect(await confirmation()).toBe(true);
      // 1.4.4 no longer applies before launch; its answer stays on file.
      await put("identity.primary_revenue_driver", "services");
      expect((await applicableQuestions(id)).some((q) => q.id === "1.4.4")).toBe(false);
      expect(
        (await readCurrentField<EnumValue>(id, "identity.primary_revenue_driver"))?.value,
      ).toEqual({ code: "services" });
    } finally {
      await db.delete(fieldRecords).where(eq(fieldRecords.profile_id, id));
      await db.delete(businessProfiles).where(eq(businessProfiles.id, id));
      await db.delete(accounts).where(eq(accounts.id, account[0]!.id));
    }
  });
});

// Answers given before something changed: the later fact wins, and nothing
// a changed business needs stays hidden behind the old answer.
describe("a business that changes after it answered", () => {
  let id: { account_id: string; profile_id: string };
  const answer = (question: string, wire: string) =>
    submitAnswer(id.account_id, id.profile_id, question, { kind: "value", wire });
  const change = async (question: string, wire: string) => {
    await submitAnswer(id.account_id, id.profile_id, question, {
      kind: "reopen",
      reason: "It changed",
    });
    await answer(question, wire);
  };
  const open = async (...ids: string[]) => {
    const now = new Set((await applicableQuestions(id.profile_id)).map((q) => q.id));
    return ids.filter((q) => now.has(q));
  };

  beforeAll(async () => {
    id = await bootstrapIntake();
  });
  afterAll(async () => {
    await db.delete(fieldRecords).where(eq(fieldRecords.profile_id, id.profile_id));
    await db.delete(businessProfiles).where(eq(businessProfiles.id, id.profile_id));
    await db.delete(accounts).where(eq(accounts.id, id.account_id));
  });

  it("gets the customer questions back once it launches, and 4.1 is put again", async () => {
    await answer("1.5", "preparing_to_launch");
    await answer("4.1y", "not_launched");
    await answer("9.1y", "being_set_up");
    expect(await open("6.3a", "7.1", "9.3b")).toEqual([]);

    await change("1.5", "recently_launched");
    expect(await open("6.3a", "7.1", "9.3b")).toEqual(["6.3a", "7.1", "9.3b"]);
    const { findings } = await getIntakeState(id.account_id, id.profile_id);
    const finding = findings.find((f) => f.rule_id === "launched_without_sales_answer");
    expect(finding?.question_ids).toEqual(["4.1"]);
    const fixed = await reconcileFinding(id.account_id, id.profile_id, finding!.id, "fix");
    expect(fixed.reopened).toEqual(["4.1"]);
    expect(fixed.state.question?.id).toBe("4.1");
  });

  it("is asked about making and delivering once it keeps its own stock", async () => {
    await submitAnswer(id.account_id, id.profile_id, "1.4", {
      kind: "value",
      wire: ["physical_products"],
    });
    await answer("1.4.1.2", "no");
    await answer("1.4.1.2.2", "dropshipping");
    const about = ["1.4.1.4", "1.4.1.5", "1.4.1.5y", "1.4.1.6"];
    expect(await open(...about)).toEqual(["1.4.1.5y"]);
    await change("1.4.1.2", "yes");
    expect(await open(...about)).toEqual(["1.4.1.4", "1.4.1.5", "1.4.1.6"]);
  });
});
