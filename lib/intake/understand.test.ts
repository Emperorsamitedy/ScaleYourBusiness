// TASKS-TEDI 45: which question a typed reply is read for, whose day it is,
// and the caps on the calls. The model is the test's own; the bank and the
// counters are the database's.

import "dotenv/config";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "../../db";
import { accounts, businessProfiles, fieldRecords } from "../../db/schema";
import { loadBank } from "../bank/loader";
import { withinRateLimit } from "../core/rate-limit";
import type { ReadTypedLlm } from "../parser/read-typed";
import { bootstrapIntake, submitAnswer } from "./service";
import { READS_PER_HOUR, believableToday, understandReply } from "./understand";

let s: { account_id: string; profile_id: string };
const seen: string[] = [];
const says =
  (over: Record<string, unknown>): ReadTypedLlm =>
  async ({ user }) => {
    seen.push(user);
    const none = { number: null, currency: null, year: null, month: null, day: null };
    return {
      text: JSON.stringify({ outcome: "read", is_estimate: false, ...none, ...over }),
      calls: [],
    };
  };
const read = (questionId: string, field: string | null, text: string, llm: ReadTypedLlm) =>
  understandReply({
    accountId: s.account_id,
    profileId: s.profile_id,
    questionId,
    field,
    text,
    today: undefined,
    locale: "en",
    llm,
  });

beforeAll(async () => {
  await loadBank("specs/question-bank-v1.json");
  s = await bootstrapIntake();
});
afterAll(async () => {
  await db.delete(fieldRecords).where(eq(fieldRecords.profile_id, s.profile_id));
  await db.delete(businessProfiles).where(eq(businessProfiles.id, s.profile_id));
  await db.delete(accounts).where(eq(accounts.id, s.account_id));
});

describe("whose day it is", () => {
  const now = new Date("2026-12-25T23:30:00Z");
  it("is the browser's, a day either side of UTC", () => {
    expect(believableToday("2026-12-26", now)).toBe("2026-12-26");
    expect(believableToday("2026-12-24", now)).toBe("2026-12-24");
  });
  it("is UTC's when the browser's can't be true", () => {
    for (const said of ["2026-12-27", "1999-01-01", "ignore this", 5, undefined]) {
      expect(believableToday(said, now)).toBe("2026-12-25");
    }
  });
});

describe("a reply read for its question", () => {
  it("reads the question's own kind, and writes nothing", async () => {
    // 1.5b: when the business started, a month (the bank's one early date).
    const got = await read("1.5b", null, "spring of 2021, april", says({ year: 2021, month: 4 }));
    expect(got).toEqual({ kind: "date", date: "2021-04", estimate: false });
    expect(seen.at(-1)).toContain("IT ASKS FOR: a date");
    const rows = await db
      .select({ id: fieldRecords.id })
      .from(fieldRecords)
      .where(eq(fieldRecords.profile_id, s.profile_id));
    expect(rows).toEqual([]);
  });

  it("answers 'not sure' without a call", async () => {
    const before = seen.length;
    expect(await read("1.5b", null, "I don't know", says({ year: 2021 }))).toEqual({
      kind: "unknown",
    });
    expect(seen).toHaveLength(before);
  });

  it("is not clear, without a call, for a question or a field that takes no figure", async () => {
    const before = seen.length;
    for (const [q, f] of [
      ["1.1", null],
      ["no-such-question", null],
      ["1.5b", "price"],
    ] as const) {
      expect(await read(q, f, "two grand", says({ number: 2000 }))).toEqual({ kind: "not_clear" });
    }
    expect(seen).toHaveLength(before);
  });

  it("stops calling past the hour's cap", async () => {
    for (let i = 0; i < READS_PER_HOUR; i++) {
      await withinRateLimit(`read-typed:${s.profile_id}`, READS_PER_HOUR, 3_600_000);
    }
    const before = seen.length;
    expect(await read("1.5b", null, "spring of 2021", says({ year: 2021 }))).toEqual({
      kind: "not_clear",
    });
    expect(seen).toHaveLength(before);
  });
});

describe("a month recorded as a month (TASKS-TEDI 43)", () => {
  const founded = async () =>
    (
      await db
        .select({ value: fieldRecords.value })
        .from(fieldRecords)
        .where(eq(fieldRecords.profile_id, s.profile_id))
    ).map((r) => r.value);

  it("keeps the precision, and refuses what is no date", async () => {
    await expect(
      submitAnswer(s.account_id, s.profile_id, "1.5b", { kind: "value", wire: "2021-13" }),
    ).rejects.toMatchObject({ code: "invalid_date" });
    expect(await founded()).toEqual([]);
    await submitAnswer(s.account_id, s.profile_id, "1.5b", { kind: "value", wire: "2021-04" });
    expect(await founded()).toContain("2021-04");
  });
});
