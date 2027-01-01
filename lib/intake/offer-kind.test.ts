import { describe, expect, it } from "vitest";
import { nearestNote } from "../core/own-words";
import { offerKindFrom } from "./offer-kind";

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
    expect(offerKindFrom(near("candles"))).toBe("physical");
  });

  it("is goods only when nothing says", () => {
    expect(offerKindFrom({})).toBe("physical");
    expect(offerKindFrom(sells([own]))).toBe("physical");
  });
});
