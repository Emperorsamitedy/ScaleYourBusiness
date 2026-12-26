// "Leave this out" on a field of a table's row (TASKS-TEDI 46), against the
// database: recorded as a skip, listed where it can be answered later, asked
// again on its own, and answered over the skip, which stays in history.

import "dotenv/config";
import { randomUUID } from "node:crypto";
import { and, asc, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "../../db";
import {
  accounts,
  businessProfiles,
  competitors,
  fieldRecords,
  intakeEvents,
  offers,
} from "../../db/schema";
import { loadBank } from "../bank/loader";
import { createField } from "../core/field";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import { journeyFor } from "../journey/read";
import { writeField } from "../profile/field-store";
import { competitorLookUpStates } from "../research/pending";
import { applicableQuestions } from "../resolver/applicability";
import { gapCell } from "./basis";
import {
  bootstrapIntake,
  fillableEntityRows,
  fillEntityField,
  getIntakeState,
  submitAnswer,
  submitEntities,
} from "./service";
import type { LeftOutField } from "./types";

let accountId: string;
let profileId: string;
let leftOut: LeftOutField[];

const listOf = async (writesTo: string) =>
  (await applicableQuestions(profileId)).find((q) => q.writes_to === writesTo)!.id;
const statuses = async (key: string) =>
  (
    await db
      .select({ status: fieldRecords.status })
      .from(fieldRecords)
      .where(and(eq(fieldRecords.profile_id, profileId), eq(fieldRecords.field_key, key)))
      .orderBy(asc(fieldRecords.recorded_at))
  ).map((r) => r.status);
const idOf = (field: string) => leftOut.find((f) => f.id.endsWith(`.${field}`))!.id;
const ask = (key: string) => getIntakeState(accountId, profileId, key);

beforeAll(async () => {
  process.env.INTERVIEWER_MODE = "deterministic";
  await loadBank("specs/question-bank-v1.json");
  const s = await bootstrapIntake({ currency: "EUR" });
  accountId = s.account_id;
  profileId = s.profile_id;
  const saved = await submitEntities(accountId, profileId, await listOf("offers"), [
    {
      name: "Mug",
      kind: gapCell("skipped"),
      price: { amount_major: 24 },
      cost_to_deliver: gapCell("skipped"),
      volume_period: gapCell("unknown"),
    },
  ]);
  leftOut = saved.left_out!;
});

afterAll(async () => {
  await db.delete(fieldRecords).where(eq(fieldRecords.profile_id, profileId));
  await db.delete(offers).where(eq(offers.profile_id, profileId));
  await db.delete(competitors).where(eq(competitors.profile_id, profileId));
  await db.delete(intakeEvents).where(eq(intakeEvents.profile_id, profileId));
  await db.delete(businessProfiles).where(eq(businessProfiles.id, profileId));
  await db.delete(accounts).where(eq(accounts.id, accountId));
});

describe("a field left out of a row", () => {
  it("is recorded as a skip, never as not known, and one nobody asked for is not recorded", async () => {
    expect(leftOut.map((f) => [f.id.split(".")[2], f.status])).toEqual([
      ["kind", "skipped"],
      ["cost_to_deliver", "skipped"],
      ["volume_period", "unknown"],
    ]);
    expect(leftOut[1]!.prompt).toMatch(/^Mug · ./);
    expect(await statuses(idOf("cost_to_deliver"))).toEqual(["skipped"]);
    expect(await statuses(idOf("volume_period"))).toEqual(["unknown"]);
    const row = idOf("kind").replace(/\.kind$/, "");
    expect(await statuses(`${row}.description`)).toEqual([]);
  });

  it("stands in the record with the way to answer it, and stays on the fact sheet's missing list", async () => {
    const { record } = await getIntakeState(accountId, profileId);
    const listed = record.facts.find((f) => f.key === idOf("cost_to_deliver"));
    expect(listed).toMatchObject({ status: "skipped", ask: idOf("cost_to_deliver") });
    const keys = (await fillableEntityRows(profileId))[0]!.fields.map((f) => f.key);
    expect(keys).toContain("cost_to_deliver");
    expect(keys).not.toContain("volume_period"); // "not sure" is an answer (rule 5)
  });

  it("is asked again on its own, and leaves the interview's own next question alone", async () => {
    const next = (await getIntakeState(accountId, profileId)).question?.id;
    const { question } = await ask(idOf("cost_to_deliver"));
    expect(question).toMatchObject({
      id: idOf("cost_to_deliver"),
      input_type: "money",
      section: "offers",
      row_field: { question_id: await listOf("offers"), field: "cost_to_deliver" },
    });
    expect((await getIntakeState(accountId, profileId)).question?.id).toBe(next);
  });

  it("can be skipped again, then answered: the skips stay in history (rule 3)", async () => {
    const key = idOf("cost_to_deliver");
    await submitAnswer(accountId, profileId, key, { kind: "skip" });
    const done = await submitAnswer(accountId, profileId, key, {
      kind: "value",
      wire: { amount_major: 9.5 },
    });
    expect(done.state.question?.id).not.toBe(key);
    expect(await statuses(key)).toEqual(["skipped", "skipped", "answered"]);
    const [now] = await db
      .select({ value: fieldRecords.value })
      .from(fieldRecords)
      .where(
        and(
          eq(fieldRecords.profile_id, profileId),
          eq(fieldRecords.field_key, key),
          eq(fieldRecords.status, "answered"),
        ),
      );
    expect(now?.value).toEqual({ amount_minor: 950, currency: "EUR" });
  });

  it("once answered is changed only with a reason, which asks it again", async () => {
    const key = idOf("cost_to_deliver");
    await expect(submitAnswer(accountId, profileId, key, { kind: "skip" })).rejects.toMatchObject({
      status: 409,
      code: "not_askable",
    });
    await expect(
      submitAnswer(accountId, profileId, key, { kind: "reopen", reason: " " }),
    ).rejects.toMatchObject({ code: "reason_needed" });
    const back = await submitAnswer(accountId, profileId, key, {
      kind: "reopen",
      reason: "the clay costs more now",
    });
    expect(back.state.question?.id).toBe(key);
    // Taken back and left there, it is still to be filled.
    await fillEntityField(profileId, key.replace(/\.cost_to_deliver$/, ""), "cost_to_deliver", {
      amount_major: 11,
    });
    expect((await statuses(key)).slice(-2)).toEqual(["unasked", "answered"]);
  });

  it("an offer's kind goes to its row too, which the economics reads", async () => {
    await submitAnswer(accountId, profileId, idOf("kind"), { kind: "value", wire: "service" });
    const [row] = await db
      .select({ kind: offers.kind })
      .from(offers)
      .where(eq(offers.profile_id, profileId));
    expect(row?.kind).toBe("service");
  });

  it("fails for a field no row has, and for a row a newer answer replaced", async () => {
    const old = idOf("volume_period");
    await expect(
      submitAnswer(accountId, profileId, old.replace("volume_period", "colour"), { kind: "skip" }),
    ).rejects.toMatchObject({ status: 409 });
    // A newer answer to the table names other rows.
    const at = isoDateTime(new Date().toISOString());
    await writeField(
      profileId,
      createField<unknown>({
        id: fieldId("offers"),
        value: { entity_ids: [randomUUID()] },
        status: "answered",
        confidence: 0.75,
        source: { kind: "owner_input" },
        observed_at: at,
        recorded_at: at,
      }),
    );
    await expect(submitAnswer(accountId, profileId, old, { kind: "skip" })).rejects.toMatchObject({
      status: 409,
    });
    expect((await ask(old)).question?.id).not.toBe(old);
    const { record } = await getIntakeState(accountId, profileId);
    expect(record.facts.find((f) => f.key === old)?.ask).toBeUndefined();
  });

  it("a gap for a field the table doesn't have is refused before anything is written", async () => {
    const list = await listOf("competitors");
    await expect(
      submitEntities(accountId, profileId, list, [{ name: "Bowl", colour: gapCell("skipped") }]),
    ).rejects.toMatchObject({ code: "unknown_field" });
    expect(await db.$count(competitors, eq(competitors.profile_id, profileId))).toBe(0);
  });

  it("a competitor's field left out is still looked up", async () => {
    const list = await listOf("competitors");
    await submitEntities(accountId, profileId, list, [
      { name: "Kiln & Co", weaknesses: gapCell("skipped"), strengths: "Fast delivery" },
    ]);
    const [state] = await competitorLookUpStates(profileId);
    expect(state?.recorded.has("strengths")).toBe(true);
    expect(state?.recorded.has("weaknesses")).toBe(false);
  });
});

describe("the closing card's next step", () => {
  it("is Getting started's own, so the two cannot disagree", async () => {
    let state = await getIntakeState(accountId, profileId);
    for (let i = 0; state.question && i < 200; i++) {
      state = (await submitAnswer(accountId, profileId, state.question.id, { kind: "skip" })).state;
    }
    const journey = await journeyFor(accountId, profileId);
    expect(state.readout).toMatchObject({
      keep_answering: journey.keep_answering,
      next: journey.next,
    });
    expect(state.readout!.keep_answering).toBe(state.readout!.skipped + state.readout!.not_asked);
    expect(state.readout!.next).toBe("interview");
  }, 180_000);
});
