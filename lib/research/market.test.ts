// "What's moving now" (TASKS-TEDI 160): one read serves every business with
// the same trade, country and language for a week; once a day it can be
// asked for again; it has its own cap; a failure is kept with its reason;
// and nothing about a business is stored with it. The model is a fake. The
// clock is years ahead, so no other test's rows are counted.

import "dotenv/config";
import { and, eq, gte, inArray, like } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "../../db";
import {
  accounts,
  businessProfiles,
  creativeBriefs,
  fieldRecords,
  llmCalls,
  marketReads,
  offers,
  rateLimits,
} from "../../db/schema";
import { confidence } from "../core/confidence";
import { createField } from "../core/field";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import { writeField } from "../profile/field-store";
import { marketLine } from "../content/market-source";
import { RESEARCH_WORKLOADS } from "./competitor";
import type { MarketAnswer, MarketLlm } from "./market";
import {
  MARKET_CALL_MS,
  MARKET_CAPS,
  MARKET_WORKLOAD,
  MarketReadError,
  marketForBrief,
  pickedFirst,
  marketKeys,
  marketSummary,
  marketUser,
  marketView,
  readMarket,
  readMarketFor,
  readMarketForAll,
} from "./market";

const NOW = new Date("2037-03-02T09:00:00Z");
const EPOCH = "2036-12-01T00:00:00Z";
const later = (days: number) => new Date(NOW.getTime() + days * 86_400_000);

const accountIds: string[] = [];
const profileIds: string[] = [];

async function business(args: {
  trade?: string;
  operates?: string;
  sellsTo?: string;
  kind?: "operating" | "idea";
  /** Products by name. */
  sells?: string[];
}) {
  const [account] = await db.insert(accounts).values({ reporting_currency: "EUR" }).returning();
  accountIds.push(account!.id);
  const [profile] = await db
    .insert(businessProfiles)
    .values({ account_id: account!.id, schema_version: "1.0.0", kind: args.kind ?? "operating" })
    .returning();
  profileIds.push(profile!.id);
  const products = args.sells
    ? await db
        .insert(offers)
        .values(args.sells.map(() => ({ profile_id: profile!.id, kind: "physical" as const })))
        .returning({ id: offers.id })
    : [];
  const facts = {
    ...Object.fromEntries(products.map((o, i) => [`offers.${o.id}.name`, args.sells![i]])),
    "identity.business_type": args.trade,
    "legal.country": args.operates,
    "customers.countries": args.sellsTo,
  };
  for (const [key, value] of Object.entries(facts)) {
    if (value === undefined) continue;
    const at = isoDateTime(new Date().toISOString());
    await writeField(
      profile!.id,
      createField<unknown>({
        id: fieldId(key),
        value,
        status: "answered",
        confidence: confidence(0.75),
        source: { kind: "owner_input" },
        observed_at: at,
        recorded_at: at,
      }),
    );
  }
  return { account_id: account!.id, profile_id: profile!.id };
}

const page = (n: number, dated: string) => ({
  url: `https://site-${n}.example/coach-pov`,
  title: "Coach POV for gyms",
  dated,
});
/** What the search and the model come back with: one item two sites call rising. */
const rising = (now: Date): MarketAnswer => {
  const day = now.toISOString().slice(0, 10);
  return {
    searches: 3,
    results: [page(1, day), page(2, day)],
    pieces: [
      {
        text: "ITEM\nKIND: format\nNAME: Coach POV\nWHERE: tiktok\nSCOPE: trade\nSEEN: unknown\nHOW: The camera is the trainer's eyes while a member does one set.\nSAYS: ",
        cited: [],
      },
      { text: "It rises.", cited: [{ url: page(1, day).url, text: "Coach POV is taking off." }] },
      { text: " Here too.", cited: [{ url: page(2, day).url, text: "Gyms: coach POV, rising." }] },
    ],
  };
};
const NONE: MarketAnswer = { searches: 4, results: [], pieces: [{ text: "NONE", cited: [] }] };

const model = (answer: (now: Date) => MarketAnswer = rising) =>
  vi.fn<MarketLlm>((_key, _account, now) => Promise.resolve(answer(now)));
const failing = () => vi.fn<MarketLlm>(() => Promise.reject(new MarketReadError("no_search")));

beforeAll(() => {
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterAll(async () => {
  await db.delete(marketReads).where(gte(marketReads.read_at, EPOCH));
  await db
    .delete(llmCalls)
    .where(and(eq(llmCalls.workload, MARKET_WORKLOAD), gte(llmCalls.at, EPOCH)));
  if (profileIds.length > 0) {
    await db.delete(creativeBriefs).where(inArray(creativeBriefs.profile_id, profileIds));
    await db.delete(fieldRecords).where(inArray(fieldRecords.profile_id, profileIds));
    await db.delete(offers).where(inArray(offers.profile_id, profileIds));
    await db.delete(businessProfiles).where(inArray(businessProfiles.id, profileIds));
    await db.delete(accounts).where(inArray(accounts.id, accountIds));
  }
});

describe("what is read for a business", () => {
  it("goes by where it sells, not only where it is registered", async () => {
    const b = await business({
      trade: "gym_fitness",
      operates: "Hungary",
      sellsTo: "Ireland, Austria, Germany",
    });
    const { keys } = await marketKeys(b.profile_id);
    expect(keys).toEqual([
      { trade: "gym_fitness", country: "IE", language: "en" },
      { trade: "gym_fitness", country: "AT", language: "en" },
    ]);
  });
  it("goes by what a shop sells, as an aisle and never as a product's name", async () => {
    const b = await business({
      trade: "ecommerce_store",
      operates: "Ireland",
      sells: ["Cat-Eye: Motion Sensor Light Bar", "Wall lamp", "Gift card"],
    });
    const { keys } = await marketKeys(b.profile_id);
    expect(keys).toEqual([{ trade: "ecommerce_store:home", country: "IE", language: "en" }]);
    const asked = marketUser(keys[0]!, new Date("2027-01-03T09:00:00Z"));
    expect(asked).toContain("Kind of business: online shop that sells home decor and lighting");
    // Nobody has listed January's trends on the 3rd.
    expect(asked).toContain("Month to search for: December 2026");
    expect(asked).not.toMatch(/cat-eye/i);
  });
  it("asks for the answer that is missing, and reads nothing without it", async () => {
    const llm = model();
    const noTrade = await business({ operates: "Hungary" });
    const noCountry = await business({ trade: "gym_fitness" });
    expect((await marketView(noTrade.profile_id, NOW)).missing).toBe("trade");
    expect((await marketView(noCountry.profile_id, NOW)).missing).toBe("country");
    await readMarketFor({ profileId: noTrade.profile_id, accountId: noTrade.account_id, llm });
    expect(llm).not.toHaveBeenCalled();
  });
});

describe("one read for everybody it serves", () => {
  it("serves a second business for a week, then reads again", async () => {
    const [a, b] = await Promise.all([
      business({ trade: "gym_fitness", operates: "Portugal" }),
      business({ trade: "gym_fitness", operates: "Portugal" }),
    ]);
    const llm = model();
    const read = (p: typeof a, now: Date) =>
      readMarketFor({ profileId: p.profile_id, accountId: p.account_id, now, llm });
    expect(await read(a, NOW)).toMatchObject([{ status: "read", fresh: true }]);
    expect(await read(b, later(6.9))).toMatchObject([{ status: "read", fresh: false }]);
    expect(llm).toHaveBeenCalledTimes(1);
    expect(await read(b, later(7.1))).toMatchObject([{ status: "read", fresh: true }]);

    // The row names no business.
    const rows = await db.select().from(marketReads).where(eq(marketReads.country, "PT"));
    const stored = JSON.stringify(rows);
    for (const id of [a.account_id, a.profile_id, b.account_id, b.profile_id]) {
      expect(stored).not.toContain(id);
    }
  });

  it("looks again once a day after a look that found something", async () => {
    const b = await business({ trade: "gym_fitness", operates: "Denmark" });
    const llm = model();
    const args = { profileId: b.profile_id, accountId: b.account_id, again: true, llm };
    expect(await readMarketFor({ ...args, now: NOW })).toMatchObject([{ status: "read" }]);
    expect(await readMarketFor({ ...args, now: later(0.5) })).toEqual([
      { status: "wait", why: "today" },
    ]);
    expect(llm).toHaveBeenCalledTimes(1);
    const view = await marketView(b.profile_id, later(0.5));
    expect(view.again_from).toBe(later(1).toISOString());
    expect(await readMarketFor({ ...args, now: later(1.1) })).toMatchObject([{ status: "read" }]);
  });

  it("can be asked again at once when nothing was found, three times a day, and by nobody else", async () => {
    const b = await business({ trade: "gym_fitness", operates: "Poland" });
    const llm = model(() => NONE);
    const args = { profileId: b.profile_id, accountId: b.account_id, llm };
    expect(await readMarketFor({ ...args, now: NOW })).toMatchObject([
      { status: "read", fresh: true },
    ]);
    const view = await marketView(b.profile_id, later(0.1));
    expect(view).toMatchObject({ items: [], failed: false, missing: null, again_from: null });
    expect(view.nothing_new).toBe(false);
    expect(view.read_at).toBe(NOW.toISOString());
    // An answer all the same: opening the page or the Monday job doesn't pay for it again.
    expect(await readMarketFor({ ...args, now: later(0.1) })).toMatchObject([{ fresh: false }]);
    for (let i = 1; i < MARKET_CAPS.max_tries_per_day; i++) {
      expect(
        await readMarketFor({ ...args, again: true, now: later(0.1 * (i + 1)) }),
      ).toMatchObject([{ status: "read", fresh: true }]);
    }
    expect(await readMarketFor({ ...args, again: true, now: later(0.5) })).toEqual([
      { status: "wait", why: "tries" },
    ]);
    expect(llm).toHaveBeenCalledTimes(MARKET_CAPS.max_tries_per_day);
  });

  it("keeps showing what the last look found when a newer one finds nothing", async () => {
    const b = await business({ trade: "gym_fitness", operates: "Switzerland" });
    const args = { profileId: b.profile_id, accountId: b.account_id, again: true };
    await readMarketFor({ ...args, now: NOW, llm: model() });
    await readMarketFor({ ...args, now: later(1.5), llm: failing() });
    expect(await marketView(b.profile_id, later(1.6))).toMatchObject({
      failed: true,
      nothing_new: false,
    });
    await readMarketFor({ ...args, now: later(2), llm: model(() => NONE) });
    const view = await marketView(b.profile_id, later(2));
    expect(view.items.map((i) => i.name)).toEqual(["Coach POV"]);
    expect(view.read_at).toBe(NOW.toISOString());
    // The newest look worked and says so: nobody is told to press again for a fault.
    expect(view).toMatchObject({ failed: false, nothing_new: true, again_from: null });
    // Not past its two weeks.
    expect((await marketView(b.profile_id, later(14.5))).items).toEqual([]);
  });

  it("counts the item an answer stopped in", async () => {
    const key = { trade: "gym_fitness", country: "CZ", language: "en" as const };
    const b = await business({ trade: "gym_fitness", operates: "Czechia" });
    const llm = model((now) => ({ ...rising(now), cut: true }));
    const out = await readMarket({ key, accountId: b.account_id, now: NOW, llm });
    expect(out).toMatchObject({ status: "read", row: { left_out: { cut_off: 1 } } });
  });

  it("keeps a failure with its reason, tries three times a day, and shows the read that stands", async () => {
    const key = { trade: "gym_fitness", country: "SE", language: "en" as const };
    const b = await business({ trade: "gym_fitness", operates: "Sweden" });
    await readMarket({ key, accountId: b.account_id, now: later(-3), llm: model() });
    const llm = failing();
    const again = { key, accountId: b.account_id, again: true, now: NOW, llm };
    for (let i = 0; i < MARKET_CAPS.max_tries_per_day; i++) {
      expect(await readMarket(again)).toEqual({ status: "failed", reason: "no_search" });
    }
    expect(await readMarket(again)).toEqual({ status: "wait", why: "tries" });
    expect(llm).toHaveBeenCalledTimes(MARKET_CAPS.max_tries_per_day);
    const view = await marketView(b.profile_id, NOW);
    expect(view.failed).toBe(true);
    expect(view.items.map((i) => i.name)).toEqual(["Coach POV"]);
  });

  it("does not read the same thing twice at once", async () => {
    const key = { trade: "gym_fitness", country: "FI", language: "en" as const };
    const b = await business({ trade: "gym_fitness", operates: "Finland" });
    let open: () => void = () => undefined;
    const waits = new Promise<void>((r) => (open = r));
    const llm = vi.fn<MarketLlm>(async (_k, _a, now) => {
      await waits;
      return rising(now);
    });
    const args = { key, accountId: b.account_id, now: NOW, llm };
    const first = readMarket(args);
    await vi.waitFor(() => expect(llm).toHaveBeenCalled());
    expect(await readMarket(args)).toEqual({ status: "wait", why: "running" });
    open();
    expect(await first).toMatchObject({ status: "read", fresh: true });
  });
});

describe("its own cap", () => {
  it("is a euro a day across every business, and apart from competitor look-ups", async () => {
    expect(Object.values(RESEARCH_WORKLOADS)).not.toContain(MARKET_WORKLOAD);
    const b = await business({ trade: "gym_fitness", operates: "Greece" });
    const at = later(100);
    const spend = (cost_eur: string) =>
      db.insert(llmCalls).values({
        account_id: b.account_id,
        at: at.toISOString(),
        workload: MARKET_WORKLOAD,
        model: "claude-haiku-5-5",
        duration_ms: 1,
        input_tokens: 1,
        output_tokens: 1,
        cache_creation_input_tokens: 0,
        cache_read_input_tokens: 0,
        cost_eur,
      });
    const llm = model();
    const read = (country: string) =>
      readMarket({
        key: { trade: "gym_fitness", country, language: "en" },
        accountId: b.account_id,
        now: at,
        llm,
      });
    await spend("0.800000");
    expect(await read("GR")).toMatchObject({ status: "read", fresh: true });
    await spend("0.150000");
    expect(await read("CY")).toEqual({ status: "wait", why: "budget" });
    expect(llm).toHaveBeenCalledTimes(1);
    // Spent in the other tests' future: it would count there too.
    await db.delete(llmCalls).where(eq(llmCalls.account_id, b.account_id));
    // One account can't use up everybody's day by naming other countries, however cheap.
    // The read above was its first; one that never answers counts as well.
    llm.mockRejectedValueOnce(new Error("the line went dead"));
    expect(await read("JP")).toEqual({ status: "failed", reason: "timed_out" });
    llm.mockRejectedValueOnce(Object.assign(new Error("busy"), { status: 529 }));
    expect(await read("KR")).toEqual({ status: "failed", reason: "unreachable" });
    const more = ["BR", "MX", "CA", "CL"].slice(0, MARKET_CAPS.max_account_reads_per_day - 3);
    for (const country of more) expect(await read(country)).toMatchObject({ status: "read" });
    expect(await read("CY")).toEqual({ status: "wait", why: "tries" });
    await db.delete(rateLimits).where(like(rateLimits.key, `market-read:${b.account_id}%`));
    const other = await business({ trade: "gym_fitness", operates: "Cyprus" });
    const theirs = await readMarket({
      key: { trade: "gym_fitness", country: "CY", language: "en" },
      accountId: other.account_id,
      now: at,
      llm,
    });
    expect(theirs).toMatchObject({ status: "read", fresh: true });
    await db.delete(llmCalls).where(eq(llmCalls.account_id, b.account_id));
  });
});

describe("a read that died", () => {
  it("counts against the day's money, because it never told its cost", async () => {
    const b = await business({ trade: "gym_fitness", operates: "Greece" });
    const at = later(200);
    const died = (countries: string[]) =>
      db.insert(marketReads).values(
        countries.map((country) => ({
          trade: "gym_fitness",
          country,
          language: "en",
          read_at: new Date(at.getTime() - 10 * 60_000).toISOString(),
        })),
      );
    const llm = model();
    const read = (country: string) =>
      readMarket({
        key: { trade: "gym_fitness", country, language: "en" },
        accountId: b.account_id,
        now: at,
        llm,
      });
    await died(["LT", "LV"]);
    expect(await read("EE")).toMatchObject({ status: "read", fresh: true });
    await died(["MT", "LU", "SI", "SK", "HR", "RO", "BG", "PL"]);
    expect(await read("CY")).toEqual({ status: "wait", why: "budget" });
    expect(llm).toHaveBeenCalledTimes(1);
    // Later than the other tests' clock: they would count there too.
    await db.delete(marketReads).where(gte(marketReads.read_at, later(199).toISOString()));
  });
});

describe("what other parts take from it", () => {
  it("shows a thing as fading once it is over a week old, before the read is", async () => {
    const b = await business({ trade: "gym_fitness", operates: "Austria" });
    const llm = model((now) => {
      const a = rising(now);
      return {
        ...a,
        pieces: a.pieces.map((p) => ({
          text: p.text.replace("SEEN: unknown", "SEEN: 2037-02-27"),
          cited: p.cited.map((c) => ({ ...c, text: `${c.text} First seen on February 27.` })),
        })),
      };
    });
    await readMarketFor({ profileId: b.profile_id, accountId: b.account_id, now: NOW, llm });
    const on = async (days: number) => (await marketView(b.profile_id, later(days))).items;
    expect(await on(4)).toMatchObject([{ direction: "rising", first_seen: "2037-02-27" }]);
    expect(await marketSummary(b.profile_id, later(4))).toEqual({ rising: 1, where: "trade" });
    expect(await on(5)).toMatchObject([{ direction: "fading" }]);
    expect(await marketSummary(b.profile_id, later(5))).toBeNull();
    expect((await marketForBrief(b.profile_id, later(5)))[0]).toMatchObject({ state: "fading" });
  });

  it("gives the brief dated lines from the last 14 days, and none after that", async () => {
    const b = await business({ trade: "gym_fitness", operates: "Norway" });
    const args = { profileId: b.profile_id, accountId: b.account_id, now: NOW, llm: model() };
    expect(await marketForBrief(b.profile_id, NOW)).toEqual([]);
    await readMarketFor(args);
    const [line, ...rest] = await marketForBrief(b.profile_id, later(13));
    expect(rest).toEqual([]);
    expect(line).toMatchObject({ state: "rising", read_on: "2037-03-02" });
    expect(line!.id).toMatch(/^market:/);
    expect(line!.line).toContain("reported rising by 2 sites in the business's own trade");
    // Its date stands once, in front, where the brief's source line is made.
    expect(line!.line).not.toContain("read 2037-03-02");
    expect(line!.line).toContain("newest page 2037-03-02");
    expect(line).toMatchObject({ name: "Coach POV" });
    expect(marketLine(line!)).toMatch(/^rising, read 2037-03-02: /i);
    expect(await marketForBrief(b.profile_id, later(14.1))).toEqual([]);
    // The screen and the brief name it alike, and one shown below the sixth still gets in.
    const shown = (await marketView(b.profile_id, later(13))).items;
    expect(shown.map((i) => i.id)).toEqual([line!.id]);
    const ten = Array.from({ length: 10 }, (_, i) => ({ id: String(i) }));
    const ids = (picked: string | null) => pickedFirst(ten, picked, 6).map((i) => i.id);
    expect(ids("8")).toEqual(["8", "0", "1", "2", "3", "4"]);
    expect(ids("gone")).toEqual(ids(null));
    expect(await marketView(b.profile_id, later(14.1))).toMatchObject({ items: [], read_at: null });
    // One line for /content, from this week's read only.
    expect(await marketSummary(b.profile_id, later(6))).toEqual({ rising: 1, where: "trade" });
    expect(await marketSummary(b.profile_id, later(8))).toBeNull();
  });
});

describe("the weekly job", () => {
  const makes = (profile_id: string, created_at: Date) =>
    db.insert(creativeBriefs).values({
      profile_id,
      campaign: "c",
      brief: {},
      sources: [],
      model: "m",
      attempts: 1,
      cost_eur: "0",
      created_at: created_at.toISOString(),
    });

  it("reads once for businesses that make content, and one failure stops nobody", async () => {
    const one = await business({ trade: "gym_fitness", operates: "Belgium" });
    const twin = await business({ trade: "gym_fitness", operates: "Belgium" });
    const other = await business({ trade: "cafe", operates: "Belgium" });
    const quiet = await business({ trade: "bar", operates: "Belgium" });
    const idea = await business({ trade: "events", operates: "Belgium", kind: "idea" });
    for (const b of [one, twin, other, idea]) await makes(b.profile_id, later(-2));
    await makes(quiet.profile_id, later(-60));
    const llm = vi.fn<MarketLlm>((key, _a, now) =>
      key.trade === "cafe"
        ? Promise.reject(new MarketReadError("refused"))
        : Promise.resolve(rising(now)),
    );
    const only = [one, twin, other, quiet, idea].map((b) => b.profile_id);
    const out = await readMarketForAll({ finishBy: Date.now() + 285_000, now: NOW, llm, only });
    expect(llm.mock.calls.map(([k]) => k.trade).sort()).toEqual(["cafe", "gym_fitness"]);
    expect(out).toEqual({ businesses: 3, read: 1, reused: 0, waiting: 0, failed: 1 });
  });

  it("leaves out the one tried last when there is no time for all, a failed try included", async () => {
    const made: Awaited<ReturnType<typeof business>>[] = [];
    for (const operates of ["Slovenia", "Croatia", "Slovakia", "Estonia", "Latvia"]) {
      const b = await business({ trade: "gym_fitness", operates });
      await makes(b.profile_id, later(-2));
      made.push(b);
    }
    const llm = model();
    const read = (b: (typeof made)[number], days: number) =>
      readMarketFor({ profileId: b.profile_id, accountId: b.account_id, now: later(days), llm });
    await read(made[1]!, -9);
    await read(made[2]!, -8);
    llm.mockRejectedValueOnce(new MarketReadError("refused"));
    expect(await read(made[0]!, -7)).toEqual([{ status: "failed", reason: "refused" }]);
    llm.mockClear();
    // Time for one batch of four.
    let asked = 0;
    const out = await readMarketForAll({
      finishBy: MARKET_CALL_MS,
      clock: () => asked++,
      now: NOW,
      llm,
      only: made.map((b) => b.profile_id),
    });
    expect(llm.mock.calls.map(([k]) => k.country).sort()).toEqual(["EE", "HR", "LV", "SK"]);
    expect(out).toMatchObject({ read: 4, waiting: 1 });
  });

  it("starts no read that wouldn't fit in its time", async () => {
    const b = await business({ trade: "gym_fitness", operates: "Iceland" });
    await makes(b.profile_id, later(-2));
    const llm = model();
    const args = { now: NOW, llm, only: [b.profile_id], clock: () => 0 };
    const out = await readMarketForAll({ ...args, finishBy: MARKET_CALL_MS - 1 });
    expect(out).toMatchObject({ read: 0, waiting: 1 });
    expect(llm).not.toHaveBeenCalled();
    expect(await readMarketForAll({ ...args, finishBy: MARKET_CALL_MS })).toMatchObject({
      read: 1,
    });
  });
});
