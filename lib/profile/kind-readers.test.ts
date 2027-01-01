// Who reads the kind of business, its legal form and what it sells from the
// stored facts, when the answer is in the owner's own words (data-model §3.4):
// a mere nearest adds caution or an order, and decides nothing by itself.

import "dotenv/config";
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "../../db";
import {
  accounts,
  businessProfiles,
  connections,
  fieldRecords,
  intakeEvents,
  metricObservations,
  offers,
  subscriptions,
} from "../../db/schema";
import { BOOKINGS_IMPORT_PROVIDER } from "../bookings/source";
import { loadCashInputs } from "../cash/load";
import { canonicalDimensions } from "../connectors/service";
import { loadBank } from "../bank/loader";
import { readCheckPlan } from "../blindspots/checks";
import { connectFirst, connectOrder } from "../connectors/first";
import { confidence } from "../core/confidence";
import { createField } from "../core/field";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import { nearestKey } from "../core/own-words";
import { sayNearest } from "../intake/nearest";
import {
  bootstrapIntake,
  fillEntityField,
  fillableEntityRows,
  submitEntityCount,
} from "../intake/service";
import { authorize, setStation, standingOf, stationOf } from "../ladder/ladder";
import { loadKitFacts } from "../pages/kit-load";
import { peerBenchmarks } from "../peers/benchmark";
import { loadPresenceFacts, loadSiteFacts } from "../presence/load";
import { inputsMark, ruleInputs } from "../research/ad-rules-check";
import { marketKeys } from "../research/market";
import { planNicheRead } from "../research/niche";
import { loadSeasons } from "../seasons/load";
import { segmentOf } from "../segments/read";
import { nearest, ownWords } from "./choices.fixtures";
import { writeField } from "./field-store";

const TYPE = "identity.business_type";
const SELLS = "identity.sells";
const FORM = "legal.entity_type";
const created: { account_id: string; profile_id: string }[] = [];

beforeAll(async () => {
  process.env.INTERVIEWER_MODE = "deterministic";
  await loadBank("specs/question-bank-v1.json");
});

afterAll(async () => {
  const ids = created.map((s) => s.profile_id);
  const conns = await db
    .select({ id: connections.id })
    .from(connections)
    .where(
      inArray(
        connections.account_id,
        created.map((s) => s.account_id),
      ),
    );
  const held = conns.map((c) => c.id);
  await db.delete(metricObservations).where(inArray(metricObservations.connection_id, held));
  await db.delete(connections).where(inArray(connections.id, held));
  await db.delete(offers).where(inArray(offers.profile_id, ids));
  await db.delete(fieldRecords).where(inArray(fieldRecords.profile_id, ids));
  await db.delete(intakeEvents).where(inArray(intakeEvents.profile_id, ids));
  await db.delete(businessProfiles).where(inArray(businessProfiles.id, ids));
  for (const s of created) await db.delete(accounts).where(eq(accounts.id, s.account_id));
});

async function put(
  profileId: string,
  key: string,
  fact: { value: unknown; status?: string; source?: object; note?: string | null },
) {
  const at = isoDateTime(new Date().toISOString());
  await writeField(
    profileId,
    createField<unknown>({
      id: fieldId(key),
      value: fact.value,
      status: (fact.status ?? "answered") as "answered",
      confidence: confidence(0.5),
      source: (fact.source ?? { kind: "owner_input" }) as never,
      observed_at: at,
      recorded_at: at,
      note: fact.note ?? null,
    }),
  );
}

/** A business that answered these, and what ScaleX or the owner put beside them. */
async function business(
  facts: Record<string, unknown>,
  near: Record<string, ReturnType<typeof nearest>> = {},
) {
  const s = await bootstrapIntake();
  created.push(s);
  for (const [k, value] of Object.entries(facts)) await put(s.profile_id, k, { value });
  for (const [k, fact] of Object.entries(near)) await put(s.profile_id, nearestKey(k), fact);
  return s;
}

describe("the law on its ads", () => {
  it("reads what was written for the kind and for what it sells", async () => {
    const s = await business({
      [TYPE]: ownWords("vape bar"),
      [SELLS]: [{ code: "services" }, ownWords("e-liquids")],
    });
    const i = await ruleInputs(s.profile_id);
    expect(i.words.split("\n")).toEqual(["vape bar", "e-liquids"]);
    expect(i.keys).toEqual(expect.arrayContaining([TYPE, SELLS]));
    expect(i).toMatchObject({ business_type: "other", sells: ["services", "other"] });
    expect(i.goods_by_nearest).toBe(false);
  });

  it("still reads words an older answer kept in a record beside it", async () => {
    const s = await business({ [TYPE]: { code: "other" }, [`${TYPE}_other`]: "cider maker" });
    expect((await ruleInputs(s.profile_id)).words).toBe("cider maker");
  });

  it("adds the rules for goods from a mere nearest, and takes the kind only once it is said", async () => {
    const facts = { [TYPE]: ownWords("cat toy maker"), [SELLS]: [ownWords("felt mice")] };
    const mere = await business(facts, {
      [TYPE]: nearest({ code: "retail_shop" }, "cat toy maker"),
      [SELLS]: nearest([{ code: "physical_products" }], "felt mice"),
    });
    const a = await ruleInputs(mere.profile_id);
    expect(a).toMatchObject({ business_type: "other", sells: ["other"], goods_by_nearest: true });
    const placed = await business(facts, {
      [TYPE]: nearest({ code: "retail_shop" }, "cat toy maker", { confirmed: true }),
    });
    const b = await ruleInputs(placed.profile_id);
    expect(b.business_type).toBe("retail_shop");
    expect(b.keys).toContain(nearestKey(TYPE));
    expect(inputsMark({ ...a, goods_by_nearest: false })).not.toBe(inputsMark(a));
  });
});

describe("a legal form in their own words", () => {
  const words = "me and my brother";
  const withForm = (near?: ReturnType<typeof nearest>) =>
    business(
      { [FORM]: ownWords(words), "identity.team_size": 3 },
      near === undefined ? {} : { [FORM]: near },
    );

  it("isn't a company because its code is other, and holds the ladder at 2", async () => {
    for (const near of [undefined, nearest({ code: "llc_ltd" }, words)]) {
      const s = await withForm(near);
      expect(await segmentOf(s.profile_id)).toMatchObject({ segment: null, unsure: true });
      expect(await stationOf(s.profile_id, "meta_ads")).toBe(2);
      expect((await authorize(s.profile_id, "meta_ads")).state).toBe("SHADOW");
      await expect(
        setStation({ profileId: s.profile_id, capability: "meta_ads", station: 3, by: null }),
      ).rejects.toThrow(/legal form.*me and my brother/);
    }
  });

  it("is held like a sole trader when that is the nearest", async () => {
    const s = await withForm(nearest({ code: "sole_trader" }, words));
    expect(await segmentOf(s.profile_id)).toMatchObject({ segment: "micro_sole", unsure: true });
  });

  it("is named as the reason a post is only practised, and never as a sole trader's", async () => {
    for (const near of [undefined, nearest({ code: "sole_trader" }, words)]) {
      const s = await withForm(near);
      expect(await standingOf(s.profile_id, "meta_ads")).toEqual({
        station: 2,
        held: { reason: "legal_form", until: null },
      });
    }
    const placed = nearest({ code: "sole_trader" }, words, { confirmed: true });
    const sole = await withForm(placed);
    expect((await standingOf(sole.profile_id, "meta_ads")).held?.reason).toBe("sole_trader");
  });

  it("is a company once they say which one it is", async () => {
    const placed = await withForm(nearest({ code: "llc_ltd" }, words, { confirmed: true }));
    expect((await segmentOf(placed.profile_id)).segment).toBe("small_corp");
    expect(await stationOf(placed.profile_id, "meta_ads")).toBe(3);
  });

  it("stays held when they only said the guess was not quite it", async () => {
    const s = await withForm(nearest({ code: "sole_trader" }, words));
    await sayNearest(s.profile_id, FORM, { type: "single_select" }, words, []);
    expect(await segmentOf(s.profile_id)).toMatchObject({ segment: null, unsure: true });
    expect(await stationOf(s.profile_id, "meta_ads")).toBe(2);
  });

  const refusal = (profileId: string, station = 3) =>
    setStation({ profileId, capability: "meta_ads", station, by: null }).then(
      () => "allowed",
      (e: Error) => e.message,
    );
  it("nearest to a sole trader is said to be held as one, unless it is a company", async () => {
    const s = await withForm(nearest({ code: "sole_trader" }, words));
    const why = await refusal(s.profile_id);
    expect(why).toMatch(/station 2.*as a sole trader's do, unless it is a company/);
    expect(why).not.toMatch(/until you say/);
  });

  it("is not blamed where the plan or nothing of the form holds it", async () => {
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_none");
    try {
      const plan = { billing_country: "HU", vat_country: "HU", currency: "EUR" };
      const watch = (profile_id: string) =>
        db.insert(subscriptions).values({
          ...{ ...plan, profile_id, tier: "watch", status: "active" },
          ...{ price_amount_minor: 1900, price_book_id: crypto.randomUUID() },
        });
      const s = await withForm();
      await watch(s.profile_id);
      expect(await refusal(s.profile_id)).toBe(
        "a business's capabilities stay at station 2 or below",
      );
      const store = await withForm();
      await watch(store.profile_id);
      await db
        .update(businessProfiles)
        .set({
          ...{ test_store_since: new Date().toISOString(), test_store_by: "ops" },
          test_store_reason: "a test",
        })
        .where(eq(businessProfiles.id, store.profile_id));
      expect(await refusal(store.profile_id)).not.toMatch(/legal form/);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe("other businesses' figures", () => {
  const facts = { [TYPE]: ownWords("bike café"), "legal.country": "Ireland" };
  it("places nobody by a mere nearest, and says their words", async () => {
    const s = await business(facts, { [TYPE]: nearest({ code: "cafe" }, "bike café") });
    const measured = (await peerBenchmarks(s.profile_id)).filter(
      (b) => b.status !== "not_measured",
    );
    expect(measured.length).toBeGreaterThan(0);
    for (const b of measured) {
      expect(b).toMatchObject({
        status: "unplaced",
        missing: ["business_type"],
        kind_words: "bike café",
      });
    }
  });
  it("places it once the owner said which one it is", async () => {
    const s = await business(facts, {
      [TYPE]: nearest({ code: "cafe" }, "bike café", { confirmed: true }),
    });
    expect((await peerBenchmarks(s.profile_id)).some((b) => b.status === "unplaced")).toBe(false);
  });
});

describe("what is looked for and offered first", () => {
  let groomer: { account_id: string; profile_id: string };
  let unheard: { account_id: string; profile_id: string };
  beforeAll(async () => {
    const facts = { [TYPE]: ownWords("mobile dog grooming"), "customers.countries": "Ireland" };
    groomer = await business(facts, {
      [TYPE]: nearest({ code: "salon_beauty" }, "mobile dog grooming"),
    });
    unheard = await business(facts);
  });

  it("looks for the nearest trade's ideas and says whose they are", async () => {
    expect(await marketKeys(groomer.profile_id)).toMatchObject({
      keys: [{ trade: "salon_beauty", country: "IE" }],
      near: "near",
    });
    expect(await marketKeys(unheard.profile_id)).toMatchObject({
      keys: [{ trade: "other" }],
      near: "any",
    });
    const picked = await business({ [TYPE]: { code: "cafe" }, "customers.countries": "Ireland" });
    expect((await marketKeys(picked.profile_id)).near).toBe("own");
  });

  it("searches the ads by their own words, never by the nearest", async () => {
    expect((await planNicheRead(groomer.profile_id)).terms).toEqual(["mobile dog grooming"]);
  });

  it("orders the platforms by the nearest, and by nothing when none is", async () => {
    expect(await connectFirst(groomer.account_id, groomer.profile_id)).toEqual(
      connectOrder("salon_beauty", []),
    );
    expect(await connectFirst(unheard.account_id, unheard.profile_id)).toEqual(
      connectOrder(null, []),
    );
  });

  it("checks the site for the nearest's things softly", async () => {
    const plan = await readCheckPlan(groomer.profile_id);
    expect(plan.soft.length).toBeGreaterThan(0);
    expect((await readCheckPlan(unheard.profile_id)).soft).toEqual([]);
  });
});

describe("the money series a forecast runs on", () => {
  const today = new Date("2026-12-01T09:00:00Z");
  /** Both takings and booked revenue, 60 days of each. */
  async function measured(near: ReturnType<typeof nearest>) {
    const s = await business({ [TYPE]: ownWords("mobile dog grooming") }, { [TYPE]: near });
    for (const [provider, metric_key] of [
      ["stripe", "revenue.daily"],
      [BOOKINGS_IMPORT_PROVIDER, "booking_revenue.daily"],
    ] as const) {
      const purpose = provider === "stripe" ? "measure" : "import";
      const [conn] = await db
        .insert(connections)
        .values({ account_id: s.account_id, provider, purpose, status: "connected" })
        .returning({ id: connections.id });
      const dimensions = { currency: "EUR" };
      await db.insert(metricObservations).values(
        Array.from({ length: 60 }, (_, i) => ({
          ...{ connection_id: conn!.id, provider, metric_key, dimensions, currency: "EUR" },
          ...{ dimension_key: canonicalDimensions(dimensions), value_minor: 10_000 },
          period_date: new Date(today.getTime() - (i + 1) * 86_400_000).toISOString().slice(0, 10),
          observed_at: today.toISOString(),
        })),
      );
    }
    const cash = await loadCashInputs(s.account_id, s.profile_id, today);
    const seasons = await loadSeasons(s.account_id, s.profile_id, today);
    return [cash.revenue?.metric, seasons.series_ref?.metric];
  }
  it("is never picked by a mere nearest, and follows the kind once it is said", async () => {
    const near = (confirmed: boolean) =>
      nearest({ code: "salon_beauty" }, "mobile dog grooming", { confirmed });
    expect(await measured(near(false))).toEqual(["revenue.daily", "revenue.daily"]);
    expect(await measured(near(true))).toEqual(["booking_revenue.daily", "booking_revenue.daily"]);
  });
});

describe("a product row nobody gave a kind", () => {
  const count = async (facts: Record<string, unknown>) => {
    const s = await business(facts);
    await submitEntityCount(s.account_id, s.profile_id, "3.1", 1);
    const [row] = await db.select().from(offers).where(eq(offers.profile_id, s.profile_id));
    const fill = await fillableEntityRows(s.profile_id);
    const entity = `offers.${row!.id}`;
    const asks = fill.find((r) => r.entity === entity)?.fields.some((f) => f.key === "kind");
    return { s, entity, id: row!.id, kind: row!.kind, asks };
  };
  it("is asked for it when their words say nothing, and filed by what they say", async () => {
    const r = await count({ [SELLS]: [ownWords("dog washes and nail trims")] });
    expect(r.asks).toBe(true);
    await fillEntityField(r.s.profile_id, r.entity, "kind", "service");
    const [row] = await db.select().from(offers).where(eq(offers.id, r.id));
    expect(row!.kind).toBe("service");
  });
  it("isn't where the trade or the answer says it", async () => {
    const words = { [SELLS]: [ownWords("dog washes and nail trims")] };
    const trade = await count({ ...words, [TYPE]: { code: "salon_beauty" } });
    expect(trade).toMatchObject({ kind: "service", asks: false });
    const goods = await count({ [SELLS]: [{ code: "physical_products" }] });
    expect(goods).toMatchObject({ kind: "physical", asks: false });
  });
});

describe("the words on a page customers read", () => {
  it("are what they wrote, and the nearest gives only a colour", async () => {
    const s = await business(
      { [TYPE]: ownWords("mobile dog grooming") },
      { [TYPE]: nearest({ code: "salon_beauty" }, "mobile dog grooming") },
    );
    expect((await loadKitFacts(s.profile_id, "en")).business_type).toBe("mobile dog grooming");
    expect(await loadSiteFacts(s.profile_id, "en")).toMatchObject({
      business_type: "mobile dog grooming",
      business_type_code: null,
      accent_code: "salon_beauty",
    });
  });
  it("say no more to a search engine once the owner agreed it is the closest", async () => {
    const at = async (facts: Record<string, unknown>, near = {}) =>
      loadSiteFacts((await business(facts, near)).profile_id, "en");
    const yes = nearest({ code: "salon_beauty" }, "mobile dog grooming", { confirmed: true });
    expect(await at({ [TYPE]: ownWords("mobile dog grooming") }, { [TYPE]: yes })).toMatchObject({
      business_type_code: null,
      accent_code: "salon_beauty",
    });
    expect(await at({ [TYPE]: { code: "salon_beauty" } })).toMatchObject({
      business_type_code: "salon_beauty",
      accent_code: null,
    });
  });
  it("are left out for Other with nothing written", async () => {
    const s = await business({ [TYPE]: { code: "other" } });
    expect((await loadKitFacts(s.profile_id, "en")).business_type).toBeNull();
    expect((await loadSiteFacts(s.profile_id, "en")).business_type).toBeNull();
  });
  it("carry what was written for where it sells to the search for its pages", async () => {
    const s = await business({ "presence.platforms": [ownWords("our Instagram page")] });
    expect((await loadPresenceFacts(s.account_id, s.profile_id)).own_words).toEqual([
      { field: "presence.platforms", text: "our Instagram page" },
    ]);
  });
});
