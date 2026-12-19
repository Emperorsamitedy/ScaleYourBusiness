// D109 — competitors fill themselves. The owner names one; ScaleX looks up
// the rest; the fact sheet never asks the owner for what only the web
// knows. Proven offline with the research module's own seams.

import "dotenv/config";
import { and, eq, isNull } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "../../db";
import { accounts, businessProfiles, competitors, fieldRecords } from "../../db/schema";
import { loadBank } from "../bank/loader";
import { createField } from "../core/field";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import { bootstrapIntake, fillableEntityRows } from "../intake/service";
import { writeField } from "../profile/field-store";
import type { ResearchLlm, ResearchSpend } from "./competitor";
import { RESEARCH_DAILY_CAPS } from "./competitor";
import type { CompetitorLookUpState } from "./pending";
import {
  LOOKED_UP_FIELDS,
  LOOKUP_RETRY_MS,
  NOT_ASKED_COMPETITOR_FIELDS,
  competitorLookUpStates,
  lookUpCompetitors,
  lookUpPending,
  needsLookUp,
} from "./pending";

/* ── the pure rules ── */

const state = (over: Partial<CompetitorLookUpState> = {}): CompetitorLookUpState => ({
  id: "c1",
  name: "Glowline",
  tracked: true,
  researched_at: null,
  recorded: new Set(["name"]),
  attempt: null,
  ...over,
});
const NOW = new Date("2026-12-19T10:00:00Z");

describe("which competitors ScaleX looks up", () => {
  it("a named, tracked competitor nobody has looked up", () => {
    expect(needsLookUp(state(), NOW)).toBe(true);
    expect(lookUpPending(state())).toBe(true);
  });

  it("not one without a name, one taken off the list, or one already looked up", () => {
    expect(needsLookUp(state({ name: null }), NOW)).toBe(false);
    expect(needsLookUp(state({ tracked: false }), NOW)).toBe(false);
    expect(needsLookUp(state({ researched_at: "2026-12-18T10:00:00Z" }), NOW)).toBe(false);
  });

  it("not one whose every looked-up field already holds something", () => {
    const all = new Set(["name", ...LOOKED_UP_FIELDS]);
    expect(needsLookUp(state({ recorded: all }), NOW)).toBe(false);
    expect(lookUpPending(state({ recorded: all }))).toBe(false);
  });

  it("a look-up that found nothing waits a week, then tries again", () => {
    const at = (ms: number) => new Date(NOW.getTime() - ms).toISOString();
    const tried = (ms: number) =>
      state({ attempt: { outcome: "not_found", at: at(ms), reason: "nothing found" } });
    expect(needsLookUp(tried(LOOKUP_RETRY_MS - 1), NOW)).toBe(false);
    expect(needsLookUp(tried(LOOKUP_RETRY_MS), NOW)).toBe(true);
    // The sheet stops saying "looking up" once ScaleX has tried.
    expect(lookUpPending(tried(1))).toBe(false);
  });

  it("asks the owner only what is theirs to say", () => {
    for (const f of [
      "url",
      "listing_url",
      "price_pages",
      "what_they_sell",
      "price_points",
      "delivery_promise",
      "opening_hours",
      "strengths",
      "weaknesses",
      "why_customers_choose_them",
    ]) {
      expect(NOT_ASKED_COMPETITOR_FIELDS.has(f)).toBe(true);
    }
    expect(NOT_ASKED_COMPETITOR_FIELDS.has("name")).toBe(false);
    expect(NOT_ASKED_COMPETITOR_FIELDS.has("why_customers_choose_us")).toBe(false);
  });
});

/* ── against the database ── */

const accountIds: string[] = [];
const profileIds: string[] = [];
let accountId: string;
let profileId: string;

const at = () => isoDateTime(new Date().toISOString());
const stated = (key: string, value: unknown) =>
  writeField(
    profileId,
    createField<unknown>({
      id: fieldId(key),
      value,
      status: "answered",
      confidence: 0.75,
      source: { kind: "owner_input" },
      observed_at: at(),
      recorded_at: at(),
      note: null,
    }),
  );

/** Competitors named the way question 12.1 names them. */
async function named(...names: string[]): Promise<string[]> {
  const rows = await db
    .insert(competitors)
    .values(names.map(() => ({ profile_id: profileId, source: { kind: "owner_input" } })))
    .returning({ id: competitors.id });
  const ids = rows.map((r) => r.id);
  await stated("competitors", { entity_ids: ids });
  for (const [i, id] of ids.entries()) await stated(`competitors.${id}.name`, names[i]);
  return ids;
}

const free = async (): Promise<ResearchSpend> => ({
  account_calls: 0,
  account_eur: 0,
  total_eur: 0,
});

const world = (found: boolean) => ({
  searched: [] as string[],
  search: async function (this: void, q: string, limit: number) {
    return found
      ? [{ url: "https://glowline.example/", title: "Glowline", snippet: "lamps" }].slice(0, limit)
      : [];
  },
  fetchPage: async (url: string) => ({
    url,
    title: "Glowline",
    text: "Lamps from $24. Ships in 5 days.",
  }),
});

const llm: ResearchLlm = () =>
  Promise.resolve({
    text: JSON.stringify({
      fields: {
        name: "Glowline",
        url: "https://glowline.example/",
        what_they_sell: "LED lamps",
        price_points: "from $24",
        delivery_promise: "ships in 5 days",
        opening_hours: null,
        strengths: null,
        weaknesses: null,
        why_customers_choose_them: null,
      },
    }),
    calls: [],
  });

async function current(key: string) {
  const [row] = await db
    .select()
    .from(fieldRecords)
    .where(
      and(
        eq(fieldRecords.profile_id, profileId),
        eq(fieldRecords.field_key, key),
        isNull(fieldRecords.superseded_at),
      ),
    );
  return row;
}

beforeAll(async () => {
  process.env.INTERVIEWER_MODE = "deterministic";
  await loadBank("specs/question-bank-v1.json");
});

beforeEach(async () => {
  const s = await bootstrapIntake({ currency: "USD" });
  accountId = s.account_id;
  profileId = s.profile_id;
  accountIds.push(accountId);
  profileIds.push(profileId);
});

afterAll(async () => {
  for (const id of profileIds) {
    await db.delete(fieldRecords).where(eq(fieldRecords.profile_id, id));
    await db.delete(competitors).where(eq(competitors.profile_id, id));
    await db.delete(businessProfiles).where(eq(businessProfiles.id, id));
  }
  for (const id of accountIds) await db.delete(accounts).where(eq(accounts.id, id));
});

describe("the fact sheet and the look-up", () => {
  it("asks the owner only why customers choose them, and says ScaleX is looking up the rest", async () => {
    const [id] = await named("Glowline");
    const row = (await fillableEntityRows(profileId)).find((r) => r.entity === `competitors.${id}`);
    expect(row?.looking_up).toBe(true);
    expect(row?.fields.map((f) => f.key)).toEqual(["why_customers_choose_us"]);
  });

  it("looks a named competitor up, records what the pages said, and stops saying it's looking", async () => {
    const [id] = await named("Glowline");
    const w = world(true);
    const result = await lookUpCompetitors({
      accountId,
      profileId,
      search: w.search,
      fetchPage: w.fetchPage,
      llm,
      usage: free,
    });
    expect(result).toEqual({ found: 1, not_found: 0, stopped: null });
    expect((await current(`competitors.${id}.price_points`))?.value).toBe("from $24");
    // Not on the pages: recorded as unknown, never guessed.
    expect((await current(`competitors.${id}.weaknesses`))?.status).toBe("unknown");
    expect((await current(`competitors.${id}.lookup`))?.value).toMatchObject({ outcome: "found" });

    const row = (await fillableEntityRows(profileId)).find((r) => r.entity === `competitors.${id}`);
    expect(row?.looking_up).toBe(false);
    // A second pass has nothing to do.
    const again = await lookUpCompetitors({
      accountId,
      profileId,
      search: w.search,
      fetchPage: w.fetchPage,
      llm,
      usage: free,
    });
    expect(again).toEqual({ found: 0, not_found: 0, stopped: null });
  });

  it("records a look-up that found nothing, so the next try waits a week", async () => {
    const [id] = await named("Nowhere Lamps");
    const w = world(false);
    const result = await lookUpCompetitors({
      accountId,
      profileId,
      search: w.search,
      fetchPage: w.fetchPage,
      llm,
      usage: free,
    });
    expect(result.not_found).toBe(1);
    const [s] = await competitorLookUpStates(profileId);
    expect(s?.attempt?.outcome).toBe("not_found");
    expect(needsLookUp(s!, new Date())).toBe(false);
    expect(await current(`competitors.${id}.price_points`)).toBeUndefined();
  });

  it("stops at the daily cap and records nothing, so it's first in line tomorrow", async () => {
    const [id] = await named("Glowline");
    const w = world(true);
    const result = await lookUpCompetitors({
      accountId,
      profileId,
      search: w.search,
      fetchPage: w.fetchPage,
      llm,
      usage: async () => ({
        account_calls: RESEARCH_DAILY_CAPS.max_calls_per_profile,
        account_eur: 0,
        total_eur: 0,
      }),
    });
    expect(result.found + result.not_found).toBe(0);
    expect(result.stopped).toMatch(/used up/);
    expect(await current(`competitors.${id}.lookup`)).toBeUndefined();
  });

  it("looks up at most two per pass", async () => {
    await named("A Lamps", "B Lamps", "C Lamps");
    const w = world(true);
    const result = await lookUpCompetitors({
      accountId,
      profileId,
      search: w.search,
      fetchPage: w.fetchPage,
      llm,
      usage: free,
    });
    expect(result.found).toBe(2);
  });
});
