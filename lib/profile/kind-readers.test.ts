// Who reads the kind of business, its legal form and what it sells from the
// stored facts, when the answer is in the owner's own words (data-model §3.4):
// a mere nearest adds caution or an order, and decides nothing by itself.

import "dotenv/config";
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "../../db";
import { accounts, businessProfiles, fieldRecords, intakeEvents } from "../../db/schema";
import { readCheckPlan } from "../blindspots/checks";
import { connectFirst, connectOrder } from "../connectors/first";
import { confidence } from "../core/confidence";
import { createField } from "../core/field";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import { nearestKey } from "../core/own-words";
import { bootstrapIntake } from "../intake/service";
import { authorize, setStation, stationOf } from "../ladder/ladder";
import { loadKitFacts } from "../pages/kit-load";
import { peerBenchmarks } from "../peers/benchmark";
import { loadPresenceFacts, loadSiteFacts } from "../presence/load";
import { inputsMark, ruleInputs } from "../research/ad-rules-check";
import { marketKeys } from "../research/market";
import { planNicheRead } from "../research/niche";
import { segmentOf } from "../segments/read";
import { nearest, ownWords } from "./choices.fixtures";
import { writeField } from "./field-store";

const TYPE = "identity.business_type";
const SELLS = "identity.sells";
const FORM = "legal.entity_type";
const created: { account_id: string; profile_id: string }[] = [];

afterAll(async () => {
  const ids = created.map((s) => s.profile_id);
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

  it("is a company once they say so, or say none of the list is near", async () => {
    const placed = await withForm(nearest({ code: "llc_ltd" }, words, { confirmed: true }));
    expect((await segmentOf(placed.profile_id)).segment).toBe("small_corp");
    expect(await stationOf(placed.profile_id, "meta_ads")).toBe(3);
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
