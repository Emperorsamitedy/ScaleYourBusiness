// Item 51 of TASKS-TEDI — the list of advertising rules end to end, over
// fakes: made once and kept, capped, held to quotes, stored as inferred with
// what it came from, and never written over the person's own answer.

import "dotenv/config";
import { and, asc, eq, inArray } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "../../db";
import { accounts, businessProfiles, fieldRecords, intakeEvents } from "../../db/schema";
import { confidence } from "../core/confidence";
import { createField } from "../core/field";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import { bootstrapIntake } from "../intake/service";
import { readCurrentField, writeField } from "../profile/field-store";
import type { FindRulesArgs } from "./ad-rules-check";
import {
  NothingToGoOn,
  RESTRICTIONS_ANSWER_KEY,
  RESTRICTIONS_CHECKED_KEY,
  RESTRICTIONS_FOUND_KEY,
  RULES_FRESH_MS,
  RULES_RETRY_MS,
  RULES_TIME,
  checkQuotes,
  checkTopics,
  confirmRestrictions,
  findRestrictions,
  findRestrictionsForAll,
  rulesDue,
} from "./ad-rules-check";
import type { JsonAsk } from "./json-call";

const created: { account_id: string; profile_id: string }[] = [];
const NOW = new Date("2026-12-26T10:00:00Z");
const later = (ms: number) => new Date(NOW.getTime() + ms);

async function tell(profileId: string, key: string, value: unknown, at = NOW) {
  const iso = isoDateTime(at.toISOString());
  await writeField(
    profileId,
    createField<unknown>({
      id: fieldId(key),
      value,
      status: "answered",
      confidence: confidence(0.75),
      source: { kind: "owner_input" },
      observed_at: iso,
      recorded_at: iso,
    }),
  );
}
async function business(facts: Record<string, unknown>) {
  const s = await bootstrapIntake();
  created.push(s);
  for (const [k, v] of Object.entries(facts)) await tell(s.profile_id, k, v);
  return s;
}
const spend = (calls: number) => async () => ({
  account_calls: calls,
  account_eur: 0,
  total_eur: 0,
});

/** The seams, each written down: a model with set answers, a search and pages. */
function seams(over: { answers?: unknown[]; hits?: string[]; text?: string; calls?: number } = {}) {
  const asks: JsonAsk[] = [];
  const searches: string[] = [];
  const fetched: string[] = [];
  const answers = [...(over.answers ?? [])];
  const args = {
    llm: async (ask: JsonAsk) => {
      asks.push(ask);
      return answers.shift() ?? { topics: [], rules: [] };
    },
    search: async (q: string) => {
      searches.push(q);
      return (over.hits ?? []).map((url) => ({ url, title: "t", snippet: "s" }));
    },
    fetchPage: async (url: string) => {
      fetched.push(url);
      return { url, title: "Advertising law", text: over.text ?? "" };
    },
    usage: spend(over.calls ?? 0),
  } satisfies Partial<FindRulesArgs>;
  return { args, asks, searches, fetched };
}
const run = (
  s: { account_id: string; profile_id: string },
  args: Partial<FindRulesArgs>,
  at = NOW,
) => findRestrictions({ accountId: s.account_id, profileId: s.profile_id, now: () => at, ...args });

const HU_SHOP = {
  "identity.business_type": { code: "retail_shop" },
  "identity.sells": [{ code: "physical_products" }],
  "identity.description": "Ajándékbolt Szegeden, kézműves sörrel és bögrékkel.",
  "customers.countries": "Hungary",
};

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterAll(async () => {
  const ids = created.map((s) => s.profile_id);
  if (ids.length > 0) {
    await db.delete(intakeEvents).where(inArray(intakeEvents.profile_id, ids));
    await db.delete(fieldRecords).where(inArray(fieldRecords.profile_id, ids));
    await db.delete(businessProfiles).where(inArray(businessProfiles.id, ids));
  }
  for (const s of created) await db.delete(accounts).where(eq(accounts.id, s.account_id));
});

describe("making the list", () => {
  it("adds a topic from the business's own words, and stores what it came from", async () => {
    const s = await business(HU_SHOP);
    const f = seams({ answers: [{ topics: [{ topic: "alcohol", quote: "kézműves sörrel" }] }] });
    const found = await run(s, f.args);
    expect(found.topics).toEqual([{ topic: "alcohol", why: "words", quote: "kézműves sörrel" }]);
    const ids = found.rules.map((r) => r.id);
    expect(ids).toEqual(
      expect.arrayContaining(["hu_misleading", "hu_sale_price", "hu_alcohol", "tiktok_alcohol"]),
    );
    expect(found.countries).toEqual([{ code: "HU", how: "table" }]);
    // Hungary is in the table: nothing is searched.
    expect(f.searches).toEqual([]);

    const field = await readCurrentField(s.profile_id, RESTRICTIONS_FOUND_KEY);
    expect(field).toMatchObject({ status: "inferred", confidence: 0.5 });
    const source = field?.source as { kind: string; derived_from: string[]; method: string };
    expect(source.kind).toBe("inferred");
    expect(source.derived_from).toEqual(
      expect.arrayContaining(["identity.business_type", "identity.description"]),
    );
    expect(source.method).toContain("ad-restrictions-v1.json");
    expect(found.label_raw).toContain("not legal advice");
    // The person's own answer is not touched.
    expect(await readCurrentField(s.profile_id, RESTRICTIONS_ANSWER_KEY)).toBeNull();
  });

  it("returns the list that stands without a request, and makes it again when answers change", async () => {
    const s = await business(HU_SHOP);
    const f = seams();
    const first = await run(s, f.args);
    expect(f.asks).toHaveLength(1);
    expect(await run(s, f.args, later(RULES_FRESH_MS - 1))).toEqual(first);
    expect(await rulesDue(s.profile_id, later(RULES_FRESH_MS - 1))).toBe(false);
    expect(f.asks).toHaveLength(1);
    expect(await rulesDue(s.profile_id, later(RULES_FRESH_MS))).toBe(true);

    await tell(s.profile_id, "identity.description", "Borkereskedés", later(1000));
    expect(await rulesDue(s.profile_id, later(2000))).toBe(true);
    await run(s, f.args, later(2000));
    expect(f.asks).toHaveLength(2);
  });

  it("still lists the kind's rules when the allowance is spent, says so, and waits a day", async () => {
    const s = await business({ ...HU_SHOP, "identity.business_type": { code: "bar" } });
    const f = seams({ calls: 10_000 });
    const found = await run(s, f.args);
    expect(f.asks).toEqual([]);
    expect(found.words_read).toBe(false);
    expect(found.rules.map((r) => r.id)).toContain("hu_alcohol");
    expect(await rulesDue(s.profile_id, later(RULES_RETRY_MS - 1))).toBe(false);
    expect(await rulesDue(s.profile_id, later(RULES_RETRY_MS))).toBe(true);
  });

  it("refuses with nothing to go on", async () => {
    const s = await business({ "customers.countries": "Hungary" });
    await expect(run(s, seams().args)).rejects.toBeInstanceOf(NothingToGoOn);
  });
});

describe("a country with no law in the table", () => {
  const LAW = "An advertisement must not mislead consumers about the price of the goods.";
  const UK = { ...HU_SHOP, "customers.countries": "United Kingdom" };

  it("keeps sentences copied from an official page, with the page and the day", async () => {
    const s = await business(UK);
    const f = seams({
      answers: [
        { topics: [] },
        {
          rules: [
            { topic: "everyone", page: 0, quote: LAW },
            {
              topic: "everyone",
              page: 0,
              quote: "Businesses must register every advertisement first.",
            },
          ],
        },
      ],
      hits: ["https://lawblog.example/uk", "https://www.gov.uk/advertising"],
      text: `Guidance. ${LAW} More.`,
    });
    const found = await run(s, f.args);
    expect(f.searches).toHaveLength(1);
    expect(f.fetched).toEqual(["https://www.gov.uk/advertising"]);
    expect(found.quotes).toEqual([
      {
        country: "GB",
        topic: "everyone",
        quote: LAW,
        title: "Advertising law",
        url: "https://www.gov.uk/advertising",
        read_at: NOW.toISOString(),
      },
    ]);
    expect(found.countries).toEqual([{ code: "GB", how: "looked" }]);
    expect(found.rules.every((r) => ["google", "tiktok"].includes(r.where))).toBe(true);
  });

  it("claims nothing when no official page was found, and asks no model about it", async () => {
    const s = await business(UK);
    const f = seams({ hits: ["https://lawblog.example/uk"], text: LAW });
    const found = await run(s, f.args);
    expect(f.fetched).toEqual([]);
    expect(f.asks).toHaveLength(1);
    expect(found.countries).toEqual([{ code: "GB", how: "nothing" }]);
    expect(found.quotes).toEqual([]);
  });

  it("searches two countries at most and names the rest", async () => {
    const s = await business({
      ...HU_SHOP,
      "customers.countries": "Hungary, Austria, Germany, Slovakia",
    });
    const f = seams();
    const found = await run(s, f.args);
    expect(f.searches).toHaveLength(2);
    expect(found.countries.map((c) => c.how)).toEqual([
      "table",
      "nothing",
      "nothing",
      "not_looked",
    ]);
    // The cap is no reason to search again tomorrow.
    expect(await rulesDue(s.profile_id, later(RULES_RETRY_MS))).toBe(false);
  });
});

describe("the countries it is for", () => {
  const sellingTo = async (countries: string) => {
    const s = await business({
      ...HU_SHOP,
      "legal.country": "Magyarország",
      "customers.countries": countries,
    });
    const f = seams();
    const found = await run(s, f.args);
    return { found, f, s };
  };

  it("reads the names in the owner's language, and none is dropped", async () => {
    const { found } = await sellingTo("Magyarország, Ausztria és Németország");
    expect(found.countries_from).toBe("stated");
    expect(found.countries.map((c) => c.code)).toEqual(["HU", "AT", "DE"]);
    expect(found.unread).toEqual([]);
  });

  it("names what it couldn't read, and doesn't say that nothing was answered", async () => {
    const some = (await sellingTo("Hungary, Narnia")).found;
    expect([some.countries_from, some.unread]).toEqual(["stated", ["Narnia"]]);
    const none = (await sellingTo("mindenhova")).found;
    expect(none.countries_from).toBe("unread");
    expect(none.unread).toEqual(["mindenhova"]);
    expect(none.countries).toEqual([{ code: "HU", how: "table" }]);
  });

  it("takes the EU as a whole for its common rules, with no search", async () => {
    const { found, f } = await sellingTo("EU");
    expect(found.countries).toEqual([{ code: "EU", how: "union" }]);
    expect(found.rules.map((r) => r.id)).toContain("eu_sale_price");
    expect(f.searches).toEqual([]);
  });

  it("reads no other government's page about a country", async () => {
    const quote = "An advertisement must not mislead consumers in the United Kingdom.";
    const s = await business({ ...HU_SHOP, "customers.countries": "Romania" });
    const f = seams({ hits: ["https://www.gov.uk/alcohol"], text: quote });
    const found = await run(s, f.args);
    expect(f.fetched).toEqual([]);
    expect(found.countries).toEqual([{ code: "RO", how: "nothing" }]);
    const pages = [{ url: "https://www.gov.uk/alcohol", title: "A", text: quote }];
    const of = (country: string) =>
      checkQuotes(
        { rules: [{ topic: "everyone", page: 0, quote }] },
        { country, topics: [], pages, at: NOW.toISOString() },
      );
    expect(of("RO")).toEqual([]);
    expect(of("GB")).toHaveLength(1);
  });
});

describe("holding the model to the text", () => {
  it("drops a topic nobody wrote, one it made up, and a second of the same", () => {
    const words = "We sell craft beer and mugs.";
    expect(
      checkTopics(
        {
          topics: [
            { topic: "alcohol", quote: "Craft beer" },
            { topic: "alcohol", quote: "beer and mugs" },
            { topic: "tobacco", quote: "cigars" },
            { topic: "politics", quote: "mugs" },
          ],
        },
        words,
      ).map((t) => t.topic),
    ).toEqual(["alcohol"]);
    expect(checkTopics("no", words)).toEqual([]);
  });

  it("drops a sentence from a page it wasn't given or on a topic it wasn't asked", () => {
    const pages = [
      {
        url: "https://www.gov.uk/a",
        title: "A",
        text: "Alcohol adverts must not target children at all.",
      },
    ];
    const args = { country: "GB", topics: ["alcohol" as const], pages, at: NOW.toISOString() };
    const quote = "Alcohol adverts must not target children at all.";
    expect(checkQuotes({ rules: [{ topic: "alcohol", page: 0, quote }] }, args)).toHaveLength(1);
    expect(checkQuotes({ rules: [{ topic: "alcohol", page: 3, quote }] }, args)).toEqual([]);
    expect(checkQuotes({ rules: [{ topic: "weapons", page: 0, quote }] }, args)).toEqual([]);
    expect(
      checkQuotes({ rules: [{ topic: "alcohol", page: 0, quote: "must not" }] }, args),
    ).toEqual([]);
  });
});

describe("the person's own answer", () => {
  const versions = async (profileId: string) =>
    db
      .select({ value: fieldRecords.value, gone: fieldRecords.superseded_at })
      .from(fieldRecords)
      .where(
        and(
          eq(fieldRecords.profile_id, profileId),
          eq(fieldRecords.field_key, RESTRICTIONS_ANSWER_KEY),
        ),
      )
      .orderBy(asc(fieldRecords.recorded_at));

  it("is written only on their save, keeps the old one, and leaves the list standing", async () => {
    const s = await business({ ...HU_SHOP, [RESTRICTIONS_ANSWER_KEY]: "Nincs ilyen." });
    await run(s, seams().args);
    const held = await readCurrentField(s.profile_id, RESTRICTIONS_ANSWER_KEY);
    expect(held?.value).toBe("Nincs ilyen.");
    await confirmRestrictions({
      profileId: s.profile_id,
      answer: "Az akciós ár mellé kiírom a korábbit.",
      applies: ["hu_sale_price", "made_up"],
      was: held!.recorded_at,
      now: () => later(5000),
    });
    const all = await versions(s.profile_id);
    expect(all.map((v) => [v.value, v.gone === null])).toEqual([
      ["Nincs ilyen.", false],
      ["Az akciós ár mellé kiírom a korábbit.", true],
    ]);
    const now = await readCurrentField(s.profile_id, RESTRICTIONS_ANSWER_KEY);
    expect(now?.source).toEqual({ kind: "owner_input" });
    const checked = await readCurrentField<{ applies: string[]; not: string[] }>(
      s.profile_id,
      RESTRICTIONS_CHECKED_KEY,
    );
    expect(checked?.value?.applies).toEqual(["hu_sale_price"]);
    expect(checked?.value?.not).toContain("hu_misleading");
    expect(await rulesDue(s.profile_id, later(6000))).toBe(false);
  });

  it("refuses an empty answer, an endless one and one changed elsewhere, writing nothing", async () => {
    const s = await business({ ...HU_SHOP, [RESTRICTIONS_ANSWER_KEY]: "Nincs ilyen." });
    const save = (answer: string, was: string | null) =>
      confirmRestrictions({
        profileId: s.profile_id,
        answer,
        applies: [],
        was,
        now: () => later(1),
      });
    const at = (await readCurrentField(s.profile_id, RESTRICTIONS_ANSWER_KEY))!.recorded_at;
    await expect(save("  ", at)).rejects.toMatchObject({ code: "empty" });
    await expect(save("x".repeat(4001), at)).rejects.toMatchObject({ code: "too_long" });
    await expect(save("Új", null)).rejects.toMatchObject({ code: "changed" });
    await expect(save("Új", later(-9000).toISOString())).rejects.toMatchObject({ code: "changed" });
    expect(await versions(s.profile_id)).toHaveLength(1);
  });
});

describe("the weekly pass", () => {
  it("starts no country that can't be finished in time, and finishes the list the next day", async () => {
    const s = await business({
      ...HU_SHOP,
      "customers.countries": "Austria, Germany, Slovakia",
    });
    const f = seams();
    const tight = { ...f.args, clock: () => 0, finishBy: RULES_TIME.country_ms - 1 };
    const found = await run(s, tight);
    expect(f.searches).toEqual([]);
    expect(found.countries.map((c) => c.how)).toEqual(["not_looked", "not_looked", "not_looked"]);
    expect(await rulesDue(s.profile_id, later(RULES_RETRY_MS - 1))).toBe(false);
    expect(await rulesDue(s.profile_id, later(RULES_RETRY_MS))).toBe(true);
    const roomy = { ...tight, finishBy: RULES_TIME.country_ms };
    await run(s, roomy, later(RULES_RETRY_MS));
    expect(f.searches).toHaveLength(2);
  });

  it("lists what is due, once, and starts nothing past its end", async () => {
    const a = await business(HU_SHOP);
    const b = await business(HU_SHOP);
    const f = seams();
    const only = [a.profile_id, b.profile_id];
    const pass = (finishBy: number) =>
      findRestrictionsForAll({ ...f.args, only, finishBy, clock: () => 100, now: () => NOW });
    const enough = 100 + RULES_TIME.words_ms;
    expect(await pass(enough - 1)).toEqual({ found: 0, failed: 0 });
    expect(await pass(enough)).toEqual({ found: 2, failed: 0 });
    expect(await pass(enough)).toEqual({ found: 0, failed: 0 });
    expect(f.asks).toHaveLength(2);
    // Each business is asked about with its own words and metered as itself.
    expect(f.asks.map((x) => x.accountId).sort()).toEqual([a.account_id, b.account_id].sort());
  });
});
