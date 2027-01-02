// M-4 — one offer for the calendar, the shot list and the videos: what earns
// the most, then the owner's best seller, then the first; and never a guess
// from a figure nobody gave.

import { describe, expect, it } from "vitest";
import { money } from "../core/money";
import { type OfferFacts, chooseOffer, monthlyEarnings, offerEvidence } from "./offer-choice";

const offer = (
  offer_id: string,
  left: number | null,
  volume: number | null,
  currency = "EUR",
): OfferFacts => ({
  offer_id,
  name: offer_id,
  contribution: left === null ? null : money(left, currency),
  volume,
});
const pick = (offers: OfferFacts[], best: string | null = null) => {
  const c = chooseOffer(offers, best);
  return c && [c.offer.offer_id, c.by];
};

describe("chooseOffer", () => {
  it("takes what earns the most: margin times volume, not volume alone", () => {
    const mug = offer("mug", 200, 300); // 600.00 a month
    const lamp = offer("lamp", 4_000, 40); // 1,600.00 a month
    expect(pick([mug, lamp])).toEqual(["lamp", "earns_most"]);
    expect(chooseOffer([mug, lamp], null)?.earns).toEqual(money(160_000, "EUR"));
    // Both are known, so the owner's best seller doesn't overrule the sum.
    expect(pick([mug, lamp], "mug")).toEqual(["lamp", "earns_most"]);
  });

  it("settles a tie by the owner's best seller", () => {
    const tied = [offer("a", 100, 10), offer("b", 50, 20)];
    expect(pick(tied)).toEqual(["a", "earns_most"]);
    expect(pick(tied, "b")).toEqual(["b", "earns_most"]);
  });

  it("goes by the best seller when it can't be compared: unknown isn't zero", () => {
    const known = offer("known", 100, 10);
    expect(pick([known, offer("best", null, 900)], "best")).toEqual(["best", "best_seller"]);
    expect(pick([known, offer("best", 5_000, null)], "best")).toEqual(["best", "best_seller"]);
    // Two currencies can't be ranked either.
    const mixed = [known, offer("forint", 9_000, 90, "HUF")];
    expect(pick(mixed, "forint")).toEqual(["forint", "best_seller"]);
    expect(pick(mixed)).toEqual(["known", "first"]);
  });

  it("else the first on the fact sheet, and never one known to sell at a loss", () => {
    expect(pick([offer("a", null, 5), offer("b", null, 50)], "gone")).toEqual(["a", "first"]);
    expect(pick([offer("loss", -100, 500), offer("b", null, null)])).toEqual(["b", "first"]);
    expect(pick([offer("loss", -100, 500)])).toEqual(["loss", "first"]);
    expect(pick([])).toBeNull();
  });

  it("never lets one picked as no longer sold hold back one in the owner's own words", () => {
    const gone = { ...offer("gone", 5_000, 90), picked_off: true as const };
    const words = { ...offer("words", 100, 10), sale: "unclear" as const };
    expect(pick([gone, words], "words")?.[0]).toBe("words");
    expect(pick([gone, words])?.[0]).toBe("words");
    // One plainly on sale still comes before the unclear one.
    expect(pick([gone, words, offer("sold", 6_000, 90)], "words")?.[0]).toBe("sold");
    // With nothing in own words, a picked option moves nothing.
    expect(pick([gone, offer("sold", 100, 10)])).toEqual(["gone", "earns_most"]);
  });

  it("names the facts it rests on, and only those", () => {
    expect(offerEvidence(chooseOffer([offer("a", 100, 10)], null)!)).toEqual([
      "offers.a.name",
      "offers.a.price",
      "offers.a.cost_to_deliver",
      "offers.a.volume_period",
    ]);
    expect(offerEvidence(chooseOffer([offer("a", null, 10)], "a")!)).toEqual([
      "offers.a.name",
      "offers.best_seller_id",
    ]);
    expect(offerEvidence(chooseOffer([offer("a", null, 10)], null)!)).toEqual(["offers.a.name"]);
  });

  it("keeps earnings in whole minor units, and unknown stays unknown", () => {
    expect(monthlyEarnings(offer("a", 333, 1.5))).toEqual(money(500, "EUR"));
    expect(monthlyEarnings(offer("a", 333, null))).toBeNull();
    expect(monthlyEarnings(offer("a", 333, 0))).toBeNull();
  });
});
