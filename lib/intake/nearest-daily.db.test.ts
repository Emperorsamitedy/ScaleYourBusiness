// Words typed before their nearest was kept, read once in the daily run
// (TASKS-TEDI 188). A fake model stands in: no call leaves this machine.

import "dotenv/config";
import { inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "../../db";
import {
  accounts,
  businessProfiles,
  costItems,
  executionHalts,
  fieldRecords,
  intakeEvents,
  offers,
} from "../../db/schema";
import { loadBank } from "../bank/loader";
import { confidence } from "../core/confidence";
import { createField } from "../core/field";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import { kindFor, kindsFor, readNearestNote } from "../core/own-words";
import type { ReadTypedLlm } from "../parser/read-typed";
import { readFieldHistory, writeField } from "../profile/field-store";
import { readOwnersChoices } from "../profile/choices";
import { sayNearest } from "./nearest";
import { runDailyNearest } from "./nearest-daily";
import { bootstrapIntake, submitAnswer } from "./service";

const KIND = "identity.business_type";
const SELLS = "identity.sells";
/** After every answer here was written. */
const LATER = "2999-01-01T00:00:00Z";
const made: { account_id: string; profile_id: string }[] = [];

beforeAll(async () => {
  process.env.INTERVIEWER_MODE = "deterministic";
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  await loadBank("specs/question-bank-v1.json");
});
afterAll(async () => {
  vi.restoreAllMocks();
  const ps = made.map((m) => m.profile_id);
  const as = made.map((m) => m.account_id);
  if (ps.length === 0) return;
  for (const t of [fieldRecords, offers, costItems, intakeEvents])
    await db.delete(t).where(inArray(t.profile_id, ps));
  await db.delete(executionHalts).where(inArray(executionHalts.account_id, as));
  await db.delete(businessProfiles).where(inArray(businessProfiles.id, ps));
  await db.delete(accounts).where(inArray(accounts.id, as));
});

/** A business whose kind is in its own words, with nothing beside them. */
async function typed(words: string) {
  const s = await bootstrapIntake({ currency: "EUR" });
  made.push(s);
  await submitAnswer(s.account_id, s.profile_id, "1.1", { kind: "value", wire: "Fernhill" });
  const wire = { code: "other", label_raw: words };
  await submitAnswer(s.account_id, s.profile_id, "1.2", { kind: "value", wire });
  return s;
}
/** The same answer written straight to the record, for an idea or a business that runs. */
async function kept(
  kind: "idea" | "operating",
  words: string,
  on = new Date().toISOString(),
  near: string | null = null,
) {
  const [account] = await db
    .insert(accounts)
    .values({ reporting_currency: "EUR", locale: "en-GB" })
    .returning({ id: accounts.id });
  const [profile] = await db
    .insert(businessProfiles)
    .values({ account_id: account!.id, schema_version: "1.0.0", kind })
    .returning({ id: businessProfiles.id });
  const s = { account_id: account!.id, profile_id: profile!.id };
  made.push(s);
  const now = isoDateTime(on);
  const write = (key: string, value: unknown) =>
    writeField(
      s.profile_id,
      createField<unknown>({
        ...{ id: fieldId(key), value, status: "answered" },
        ...{ confidence: confidence(0.75), source: { kind: "owner_input" } },
        ...{ observed_at: now, recorded_at: now },
      }),
    );
  await write(KIND, { code: "other", label_raw: words });
  if (near) await write(`${KIND}_nearest`, { code: near });
  return s;
}
const at = async (profileId: string, key: string) =>
  (await readFieldHistory<unknown>(profileId, key)).find((h) => h.superseded_at === null)?.field;
/** Says the option whose name holds this is nearest; null says none is. */
const model = (near: string | null) => {
  const asked: string[] = [];
  const llm: ReadTypedLlm = async ({ user }) => {
    asked.push(user);
    const no = near && new RegExp(`^(\\d+)\\. "[^"]*${near}`, "im").exec(user);
    const nearest = no ? [Number(no[1])] : [];
    const how_near = no ? "same_kind" : "none";
    return {
      text: JSON.stringify({
        ...{ outcome: "none_fits", options: [], covers_all: false, nearest, how_near },
      }),
      calls: [],
    };
  };
  return { asked, llm };
};
const run = (
  who: readonly { profile_id: string }[],
  llm: ReadTypedLlm,
  over: Partial<Parameters<typeof runDailyNearest>[0] & object> = {},
) =>
  runDailyNearest({
    ...{ profileIds: who.map((w) => w.profile_id), llm, before: LATER },
    ...{ mayRead: async () => true },
    ...over,
  });

describe("words from before their nearest was kept", () => {
  it("are read once, and only what stands beside the answer is written", async () => {
    const s = await typed("mobile dog grooming");
    const answer = await at(s.profile_id, KIND);
    const { asked, llm } = model("salon");
    expect(await run([s], llm)).toEqual({ read: 1, near: 1, failed: 0 });
    expect(asked).toHaveLength(1);
    expect(await at(s.profile_id, KIND)).toEqual(answer);
    const facts = await readOwnersChoices(s.profile_id, [KIND]);
    expect(kindFor(KIND, facts)).toMatchObject({ code: "salon_beauty", basis: "nearest" });
    // The next day finds nothing left to read.
    expect(await run([s], llm)).toEqual({ read: 0, near: 0, failed: 0 });
    expect(asked).toHaveLength(1);
  });

  it("with nothing near are marked as read, and never read again", async () => {
    const s = await typed("zzz");
    const { asked, llm } = model(null);
    expect(await run([s], llm)).toEqual({ read: 1, near: 0, failed: 0 });
    const beside = await at(s.profile_id, `${KIND}_nearest`);
    expect(beside).toMatchObject({ status: "not_applicable", value: null });
    expect(readNearestNote(beside?.note)).toEqual({ says: "nothing", words: "zzz" });
    await run([s], llm);
    expect(asked).toHaveLength(1);
  });

  it("are one call each even when the model fails, and the rest waits", async () => {
    const [one, two] = [await typed("boat repair"), await typed("kite lessons")];
    let calls = 0;
    const down: ReadTypedLlm = async () => {
      calls += 1;
      throw new Error("down");
    };
    expect(await run([one, two], down)).toEqual({ read: 0, near: 0, failed: 1 });
    expect(calls).toBe(1);
    const { asked, llm } = model(null);
    await run([one, two], llm);
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain("kite lessons");
  });

  it("stop at the day's limit, and an option's own name needs no call", async () => {
    const [named, words] = [await typed("Restaurant"), await typed("dog hotel")];
    const { asked, llm } = model("salon");
    const out = await run([named, words], llm, { mayRead: async () => false });
    expect(asked).toHaveLength(0);
    expect(out).toEqual({ read: 1, near: 1, failed: 0 });
    expect(await at(words.profile_id, `${KIND}_nearest`)).toBeUndefined();
  });

  it("are those from before the first nearest on record, with no date to set", async () => {
    const old = await kept("operating", "dog walking", "2026-12-01T09:00:00Z");
    const first = await kept("operating", "dog spa", "2026-12-10T09:00:00Z", "salon_beauty");
    const since = await kept("operating", "dog photos", "2026-12-20T09:00:00Z");
    const { asked, llm } = model(null);
    const daily = (who: { profile_id: string }[]) =>
      runDailyNearest({
        ...{ profileIds: who.map((w) => w.profile_id), llm, mayRead: async () => true },
      });
    expect(await daily([old, first, since])).toEqual({ read: 1, near: 0, failed: 0 });
    expect(asked[0]).toContain("dog walking");
    expect(await daily([old, first, since])).toEqual({ read: 0, near: 0, failed: 0 });
    // None kept yet: every one there is was typed before.
    expect(await daily([since])).toEqual({ read: 1, near: 0, failed: 0 });
  });

  it("leave alone what the owner said about them while the run was going", async () => {
    const s = await typed("mobile dog grooming");
    const { asked, llm } = model("salon");
    const mayRead = async () => {
      await sayNearest(s.profile_id, KIND, { type: "single_select" }, "mobile dog grooming", [
        "retail_shop",
      ]);
      return true;
    };
    expect(await run([s], llm, { mayRead })).toEqual({ read: 0, near: 0, failed: 0 });
    expect(asked).toHaveLength(0);
    expect(await at(s.profile_id, `${KIND}_nearest`)).toMatchObject({
      ...{ status: "answered", value: { code: "retail_shop" } },
      source: { kind: "owner_input" },
    });
  });

  it("leave out an idea, a stopped business and an answer typed since", async () => {
    const [idea, runs] = [await kept("idea", "dog walking"), await kept("operating", "dog walks")];
    const [stopped, since] = [await typed("dog taxi"), await typed("dog photos")];
    await db.insert(executionHalts).values({ account_id: stopped.account_id, reason: "fixture" });
    const { asked, llm } = model("salon");
    await run([idea, stopped], llm);
    await run([since], llm, { before: "2020-01-01T00:00:00Z" });
    expect(asked).toHaveLength(0);
    expect(await at(idea.profile_id, `${KIND}_nearest`)).toBeUndefined();
    await run([since, runs], llm);
    expect(asked).toHaveLength(2);
  });
});

describe("what was typed under what they sell", () => {
  const facts = (profileId: string, key: string) => readOwnersChoices(profileId, [key]);
  it("is offered as the main earner, and is the answer once taken", async () => {
    const s = await typed("candle maker");
    const sells = [
      ...["services"],
      {
        ...{ code: "other", label_raw: "handmade candles" },
        nearest: { codes: ["physical_products"], near: "same_kind" },
      },
    ];
    await submitAnswer(s.account_id, s.profile_id, "1.4", { kind: "value", wire: sells });
    const { optionsFor, nearestTold } = await import("./service");
    const { loadBankWords } = await import("../bank/words");
    const spec = {
      ...{ type: "single_select" as const, vocabulary_id: "sells_type", nearest: true },
      words_from: SELLS,
    };
    const words = await loadBankWords("en");
    const options = await optionsFor(s.profile_id, spec, words, "1.4.4");
    const typedOne = options.find((o) => o.label === "handmade candles")!;
    expect(options.at(-1)?.code).toBe("other");
    const told = (wire: unknown) => nearestTold(s.profile_id, spec, { kind: "value", wire });
    expect(await told(typedOne.code)).toEqual({ codes: ["physical_products"], near: "same_kind" });
    expect(await told("services")).toBeNull();
    expect(kindsFor(SELLS, await facts(s.profile_id, SELLS))).toHaveLength(2);
    // Another question from the same list offers its own options alone.
    const plain = await optionsFor(
      s.profile_id,
      { type: "single_select", vocabulary_id: "sells_type" },
      words,
      "1.4.4",
    );
    expect(plain.some((o) => o.label === "handmade candles")).toBe(false);
  });
});
