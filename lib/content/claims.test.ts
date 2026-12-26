// D110: a figure a viewer takes as a promise is in a cited source, or it is refused.
import { describe, expect, it } from "vitest";
import { unsupportedClaims } from "./claims";

describe("D110 — a percentage, a price or a stock count comes from a source", () => {
  it("finds an invented one in every language", () => {
    for (const [text, found] of [
      ["Only 3 left. 50% off until midnight.", ["50%", "Only 3 left"]],
      ["Was €9,80, now 4.90 EUR", ["€9,80", "4.90 EUR"]],
      ["4 900 Ft a 9.800 forint helyett", ["4 900 Ft", "9.800 forint"]],
      ["Már csak 3 darab maradt, 20 százalék kedvezmény", ["20 százalék", "csak 3 darab maradt"]],
      ["Nur noch 5 Stück, 10 Prozent günstiger", ["10 Prozent", "Nur noch 5 Stück"]],
      ["Solo quedan 4 bolsos por 25 €", ["25 €", "Solo quedan 4 bolsos por"]],
      ["Il ne reste que 2 mugs à 15 euros", ["15 euros", "reste que 2 mugs à"]],
      ["Осталось всего 6 штук, скидка 30 %", ["30 %", "Осталось всего 6 штук"]],
      ["仅剩三件，打8折，只要99元", ["打8折", "99元", "仅剩三件"]],
      ["现价99元起", ["99元"]],
      ["Just $12.", ["$12"]],
      ["-50% today only", ["50%"]],
    ] as const) {
      expect([...unsupportedClaims(text, [])].sort(), text).toEqual([...found].sort());
    }
  });

  it("lets through the same figure, however it is written", () => {
    const price = "offers.x.price = 4 900 HUF";
    expect(unsupportedClaims("4,900 Ft and it is yours", [price])).toEqual([]);
    expect(unsupportedClaims("4.900 forint", [price])).toEqual([]);
    expect(unsupportedClaims("€12.50 a mug", ["offers.x.price = 12.5 EUR"])).toEqual([]);
    expect(unsupportedClaims("$12", ["offers.x.price = 12 CAD"])).toEqual([]);
    expect(unsupportedClaims("10% off", ['"We take 10 percent off for students."'])).toEqual([]);
    // The figure alone is not enough: it has to be the same kind of figure.
    expect(unsupportedClaims("50% off", ["offers.x.volume_period = 50"])).toEqual(["50%"]);
    expect(unsupportedClaims("€4900", [price])).toEqual(["€4900"]);
  });

  it("leaves a scene's ordinary numbers alone", () => {
    for (const text of [
      "POV: it is 2 a.m. and the charger is in here somewhere",
      "2% battery. Boarding in 5.",
      "Az akku 2%, a kapu zár.",
      "电量只剩百分之二",
      "Only 5 minutes left before the gate closes",
      "Már csak 10 perc maradt zárásig",
      "Nur noch 10 Minuten",
      "A 6 ft shelf, 3 cups and one cat",
      "Two of us, one roll left.",
      "Egy maradt. Ketten vagyunk.",
      "48 óra, egyetlen rozskenyér",
      "On platform 9, since 1998",
    ]) {
      expect(unsupportedClaims(text, []), text).toEqual([]);
    }
  });
});
