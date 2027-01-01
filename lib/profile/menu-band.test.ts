import { describe, expect, it } from "vitest";
import { kindFor } from "../core/own-words";
import { chose, said } from "./choices.fixtures";
import { SIZE_BAND_KEY, menuBand } from "./size-band";

const at = "2026-10-01T09:00:00.000Z";
const record = (value: unknown) => ({
  ...{ value, status: "answered", confidence: 0.75, observed_at: at },
  source: { kind: "owner_input" },
});
const wrote = (near?: string, confirmed = false) =>
  kindFor(SIZE_BAND_KEY, chose(SIZE_BAND_KEY, "us two and help", near, { confirmed }));
const own = record({ code: "other", label_raw: "us two and help" });

describe("the size the menu is drawn by", () => {
  it("is the one the owner placed their words at, whatever the headcount", () => {
    expect(menuBand(own, record(30), wrote("small", true))).toEqual({
      band: "small",
      via: "stated",
    });
  });
  it("is the headcount's before a nearest nobody confirmed, and the nearest without one", () => {
    expect(menuBand(own, record(30), wrote("small"))).toMatchObject({ band: "medium" });
    expect(menuBand(own, null, wrote("small"))).toEqual({ band: "small", via: "inferred" });
  });
  it("is none with nothing near, and a picked size stays as it is", () => {
    expect(menuBand(own, null, wrote())).toBeNull();
    const picked = kindFor(SIZE_BAND_KEY, { [SIZE_BAND_KEY]: said({ code: "solo" }) });
    expect(menuBand(record({ code: "solo" }), null, picked)).toEqual({
      band: "solo",
      via: "stated",
    });
  });
});
