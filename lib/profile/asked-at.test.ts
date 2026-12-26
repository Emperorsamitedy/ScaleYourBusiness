// When an open question was first asked (TASKS-TEDI item 56): the earliest
// thing recorded about asking it, and nothing at all when it never was.

import "dotenv/config";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "../../db";
import { accounts, businessProfiles, fieldRecords, intakeEvents } from "../../db/schema";
import { firstAsked, firstAskedAt, longestWaitingFirst } from "./asked-at";
import { sectionOfFieldKey } from "./sections";

const EARLY = "2026-12-03T10:00:00.000Z";
const LATE = "2026-12-20T08:30:00.000Z";

describe("firstAsked", () => {
  it("takes the earlier of being shown and being skipped or answered", () => {
    expect(firstAsked(LATE, EARLY)).toBe(EARLY);
    expect(firstAsked(EARLY, LATE)).toBe(EARLY);
    expect(firstAsked(null, LATE)).toBe(LATE); // asked by Lex: nothing says "shown"
    expect(firstAsked("2026-12-03 10:00:00+00", undefined)).toBe(EARLY); // as Postgres writes it
  });

  it("has no date when there is no record of asking, and never makes one up", () => {
    expect(firstAsked(null, undefined)).toBeNull();
    expect(firstAsked("", "not a date")).toBeNull();
  });
});

describe("longestWaitingFirst", () => {
  it("puts what was asked longest ago first, and what was never asked after, in its own order", () => {
    const q = (id: string, asked_at: string | null) => ({ id, asked_at });
    const given = [q("a", null), q("b", LATE), q("c", null), q("d", EARLY)];
    expect(longestWaitingFirst(given).map((x) => x.id)).toEqual(["d", "b", "a", "c"]);
  });
});

describe("firstAskedAt, from the database", () => {
  let accountId: string;
  let profileId: string;

  const record = (key: string, kind: string, at: string, superseded: string | null = null) => ({
    profile_id: profileId,
    section: sectionOfFieldKey(key),
    field_key: key,
    value: null,
    status: "skipped" as const,
    confidence: "0.750",
    source: { kind } as never,
    observed_at: at,
    recorded_at: at,
    superseded_at: superseded,
  });

  beforeAll(async () => {
    const [account] = await db
      .insert(accounts)
      .values({ reporting_currency: "EUR", locale: "en" })
      .returning();
    accountId = account!.id;
    const [profile] = await db
      .insert(businessProfiles)
      .values({ account_id: accountId, schema_version: "1.0.0" })
      .returning();
    profileId = profile!.id;
    await db.insert(intakeEvents).values([
      { profile_id: profileId, question_id: "q-shown", kind: "question_shown", at: LATE },
      { profile_id: profileId, question_id: "q-shown", kind: "question_shown", at: EARLY },
      // Not an asking: the event kind says something else happened.
      { profile_id: profileId, question_id: "q-never", kind: "first_input", at: EARLY },
    ]);
    await db.insert(fieldRecords).values([
      record("identity.a", "owner_input", EARLY, LATE),
      record("identity.a", "owner_input", LATE),
      // Read on a page: nobody was asked.
      record("identity.b", "web_research", EARLY),
    ]);
  });

  afterAll(async () => {
    await db.delete(fieldRecords).where(eq(fieldRecords.profile_id, profileId));
    await db.delete(businessProfiles).where(eq(businessProfiles.id, profileId));
    await db.delete(accounts).where(eq(accounts.id, accountId));
  });

  it("dates what was shown or skipped, and leaves out what nobody was asked", async () => {
    const at = await firstAskedAt(profileId, [
      { id: "q-shown", writes_to: "identity.x" },
      { id: "q-skipped", writes_to: "identity.a" },
      { id: "q-read", writes_to: "identity.b" },
      { id: "q-never", writes_to: "identity.c" },
    ]);
    expect(Object.fromEntries(at)).toEqual({ "q-shown": EARLY, "q-skipped": EARLY });
    expect((await firstAskedAt(profileId, [])).size).toBe(0);
  });
});
