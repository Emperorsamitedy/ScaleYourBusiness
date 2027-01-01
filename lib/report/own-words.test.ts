// Own words in a report (data-model §3.4): what stands beside an answer is no
// fact of the report, and a shared link carries none of their own writing.

import "dotenv/config";
import { describe, expect, it } from "vitest";
import type { Field } from "../core/field";
import { nearestNote } from "../core/own-words";
import { factMapOf } from "./service";
import { sharedView } from "./share";

const KIND = "identity.business_type";
const AT = "2026-10-01T00:00:00.000Z";
const own = (label_raw: string) => ({ code: "other", label_raw });
const field = (id: string, value: unknown, over: object = {}) =>
  ({
    ...{ id, value, status: "answered", confidence: 0.75, source: { kind: "owner_input" } },
    ...{ observed_at: AT, recorded_at: AT, note: null },
    ...over,
  }) as unknown as Field<unknown>;
const facts = (...fields: Field<unknown>[]) => new Map(fields.map((f) => [String(f.id), f]));
const cited =
  (...keys: string[]) =>
  (key: string) =>
    keys.includes(key);

describe("the facts a report names", () => {
  const nearest = field(
    `${KIND}_nearest`,
    { code: "salon_beauty" },
    { status: "inferred", note: nearestNote("same_kind", "mobile dog grooming") },
  );

  it("holds the owner's words, and never what they are nearest to as a fact", () => {
    const map = factMapOf(facts(field(KIND, own("mobile dog grooming")), nearest), () => true);
    expect(Object.keys(map)).toEqual([KIND]);
    expect(map[KIND]).toMatchObject({
      value: "mobile dog grooming",
      choice: own("mobile dog grooming"),
    });
  });

  it("says an old twin's words in the answer, and keeps the twin only where a report cites it", () => {
    const old = facts(field(KIND, { code: "other" }), field(`${KIND}_other`, "dog hotel"));
    const map = factMapOf(old, cited());
    expect(Object.keys(map)).toEqual([KIND]);
    expect(map[KIND]!.value).toBe("dog hotel");
    expect(Object.keys(factMapOf(old, cited(`${KIND}_other`)))).toEqual([KIND, `${KIND}_other`]);
  });

  it("keeps an option without a stored choice beside it", () => {
    expect(factMapOf(facts(field(KIND, { code: "cafe" })), cited())[KIND]!.choice).toBeUndefined();
  });
});

describe("a shared report", () => {
  const shared = (fact: object, line: object, key = "goals.growth_blocker") =>
    sharedView(
      {
        ...{ findings: [{ evidence: [key] }], recommendations: [], prior: null },
        fact_map: { [key]: { value: "x", ...fact } },
        history: { [key]: [{ value: "y", superseded_at: AT, ...line }] },
      } as unknown as Parameters<typeof sharedView>[0],
      "2026-10-02T00:00:00.000Z",
    );

  it("leaves out what they wrote themselves, now and before", () => {
    const choice = own("my partner left with the keys");
    const view = shared({ choice }, { choice });
    expect(view.fact_map).toEqual({});
    expect(view.history).toEqual({});
    expect(shared({}, {}, "goals.growth_blocker_other").fact_map).toEqual({});
  });

  it("keeps an option they picked", () => {
    const view = shared({}, {});
    expect(Object.keys(view.fact_map)).toEqual(["goals.growth_blocker"]);
    expect(Object.keys(view.history)).toEqual(["goals.growth_blocker"]);
  });
});
