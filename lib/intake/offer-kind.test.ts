import { describe, expect, it } from "vitest";
import { nearestNote } from "../core/own-words";
import bank from "../../specs/question-bank-v1.json";
import { kindNotAsked, offerKindFrom, offerKinds } from "./offer-kind";

const own = { code: "other", label_raw: "dog washes" };
const sells = (value: unknown) => ({ "identity.sells": { value } });

describe("the kind of a product row that names none", () => {
  it("follows what the owner sells, goods first", () => {
    expect(offerKindFrom(sells([{ code: "services" }]))).toBe("service");
    expect(offerKindFrom(sells([{ code: "services" }, { code: "physical_products" }]))).toBe(
      "physical",
    );
  });

  it("follows what their own words are nearest to, and only while it is about those words", () => {
    const near = (words: string) => ({
      ...sells([own]),
      "identity.sells_nearest": {
        value: [{ code: "services" }],
        note: nearestNote("same_kind", words),
      },
    });
    expect(offerKindFrom(near("dog washes"))).toBe("service");
    expect(offerKindFrom(near("candles"))).toBeNull();
  });

  it("is goods only when nothing was answered, and is left to be asked when words say nothing", () => {
    expect(offerKindFrom({})).toBe("physical");
    expect(offerKindFrom({ "identity.sells": { value: null, status: "skipped" } })).toBe(
      "physical",
    );
    expect(offerKindFrom(sells([own]))).toBeNull();
    expect(offerKinds(sells([{ code: "other" }]))).toEqual([]);
    expect(kindNotAsked("o1")).toMatchObject({
      ...{ id: "offers.o1.kind", status: "unasked", value: null },
      source: { kind: "system_default" },
    });
  });

  it("follows a trade that sells one thing, and not one that sells both", () => {
    const trade = (code: string) => ({
      ...sells([own]),
      "identity.business_type": { value: { code } },
    });
    expect(offerKindFrom(trade("salon_beauty"))).toBe("service");
    expect(offerKindFrom(trade("retail_shop"))).toBe("physical");
    for (const code of ["automotive", "cafe", "nonprofit"]) {
      expect(offerKindFrom(trade(code)), code).toBeNull();
      expect(bank.vocabularies.business_type).toContain(code);
    }
  });
});
