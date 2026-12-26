// The live reading: lib/economics run on the current records, assembled in
// memory — nothing written, nothing snapshotted. Pure: rows in, figure out.

import { describe, expect, it } from "vitest";
import { computeEconomics } from "../economics/unit-economics";
import type { EconomicsResult } from "../economics/unit-economics";
import type { FieldRecordRow } from "../profile/field-codec";
import type { SnapshotEntity } from "../profile/snapshot";
import { currentRecordsView, liveReadingOf } from "./live-reading";

const PROFILE = "6a1f0c3e-2b4d-4e8f-9a1b-3c5d7e9f1a2b";
const MUG = "0b6f2c1e-7a4d-4e8b-9c3f-2d1a5e6f7a8b";
const AT = "2026-10-17T12:00:00.000Z";

function row(
  field_key: string,
  value: unknown,
  over: Partial<FieldRecordRow> = {},
): FieldRecordRow {
  return {
    profile_id: PROFILE,
    section: "offers",
    field_key,
    value,
    status: "answered",
    confidence: "0.750",
    source: { kind: "owner_input" },
    observed_at: AT,
    recorded_at: AT,
    note: null,
    ...over,
  };
}

const ENTITIES: SnapshotEntity[] = [{ spine: "offers", id: MUG, kind: "physical" }];
const eur = (minor: number) => ({ amount_minor: minor, currency: "EUR" });

describe("currentRecordsView", () => {
  it("passes: current rows become Fields the economics engine computes a margin from", () => {
    const view = currentRecordsView(
      PROFILE,
      [
        row(`offers.${MUG}.name`, "Mug"),
        row(`offers.${MUG}.price`, eur(2000)),
        row(`offers.${MUG}.cost_to_deliver`, eur(1240)),
      ],
      ENTITIES,
      AT,
    );
    expect(view.facts.size).toBe(3);
    expect(view.summary.id).toBe("current-records"); // never claims to be a stored snapshot
    const reading = liveReadingOf(computeEconomics(view, "EUR"), 1);
    expect(reading.value_pct).toBe(38);
    expect(reading.missing).toBeNull();
    expect(reading.label).toBe("What you keep from each sale");
    // Rule 6: the figure carries its formula and what it rests on.
    expect(reading.formula).toBe("(price − cost_to_deliver) ÷ price × 100");
    expect(reading.inputs).toBe(2);
    // One thing sold: its share is the share of the takings, however many go.
    expect(reading.basis).toBe("takings");
  });

  it("fails closed: a row the Field codec rejects is left out, not let in", () => {
    const view = currentRecordsView(
      PROFILE,
      [
        row(`offers.${MUG}.price`, eur(2000)),
        row("offers.bad", 1, { status: "nonsense" as never }),
      ],
      ENTITIES,
      AT,
    );
    expect(view.facts.has("offers.bad")).toBe(false);
    expect(view.facts.size).toBe(1);
  });
});

describe("liveReadingOf", () => {
  const base: EconomicsResult = {
    currency: "EUR",
    offers: [],
    blended_margin_pct: null,
    break_even: null,
    average_order_value: null,
    cost_per_acquisition: null,
    fixed_costs_monthly: null,
    stated_vs_computed_margin: null,
    refusals: [],
  };

  it("has no value, and says what is still missing, when the engine refused the margin", () => {
    const missing = (rows: FieldRecordRow[], sold = 1) => {
      const view = currentRecordsView(PROFILE, rows, sold === 0 ? [] : ENTITIES, AT);
      const reading = liveReadingOf(computeEconomics(view, "EUR"), sold);
      expect(reading.value_pct).toBeNull();
      return reading.missing;
    };
    expect(liveReadingOf(base, 0)).toMatchObject({ value_pct: null, missing: "offers" });
    expect(missing([], 0)).toBe("offers");
    expect(missing([row(`offers.${MUG}.name`, "Mug")])).toBe("price");
    // A price with no cost is a refusal, not a guess.
    expect(missing([row(`offers.${MUG}.price`, eur(2000))])).toBe("cost");
    expect(
      missing([
        row(`offers.${MUG}.price`, eur(2000)),
        row(`offers.${MUG}.cost_to_deliver`, { amount_minor: 1240, currency: "USD" }),
      ]),
    ).toBe("currency");
  });

  const POT = "1c7f3d2e-8b5d-4f9c-8d4e-3e2b6f7a8b9c";
  const BOTH: SnapshotEntity[] = [...ENTITIES, { spine: "offers", id: POT, kind: "physical" }];
  /** Two offers' rows: a price, a cost and a month's sales each, any of them left out as null. */
  const read = (
    mug: { price?: unknown; cost?: unknown; units?: number },
    pot: { price?: unknown; cost?: unknown; units?: number },
  ) => {
    const rows = [
      [MUG, mug],
      [POT, pot],
    ].flatMap(([id, o]) => {
      const { price, cost, units } = o as typeof mug;
      return [
        ...(price === undefined ? [] : [row(`offers.${id as string}.price`, price)]),
        ...(cost === undefined ? [] : [row(`offers.${id as string}.cost_to_deliver`, cost)]),
        ...(units === undefined ? [] : [row(`offers.${id as string}.volume_period`, units)]),
      ];
    });
    const view = currentRecordsView(PROFILE, rows, BOTH, AT);
    return liveReadingOf(computeEconomics(view, "EUR"), BOTH.length);
  };
  const DEAR = { price: eur(100_000), cost: eur(90_000) };
  const CHEAP = { price: eur(1000), cost: eur(100) };

  it("is the share of the money taken in, not of the units sold", () => {
    // 10 × €1,000 and 10 × €10 taken in, €1,090 of the €10,100 left.
    const reading = read({ ...DEAR, units: 10 }, { ...CHEAP, units: 10 });
    expect(reading).toMatchObject({ value_pct: 10.8, basis: "takings", inputs: 6 });
    expect(reading.formula).toBe(
      "Σ((price − cost to deliver) × units sold) ÷ Σ(price × units sold) × 100",
    );
    // What is given away costs money too.
    expect(
      read(
        { price: eur(1000), cost: eur(400), units: 10 },
        { price: eur(0), cost: eur(500), units: 4 },
      ),
    ).toMatchObject({ value_pct: 40, basis: "takings" });
    // Something not sold this month moves nothing, costed or not.
    expect(read({ ...DEAR, units: 3 }, { price: eur(1000), units: 0 })).toMatchObject({
      value_pct: 10,
      basis: "takings",
    });
  });

  it("claims only an average while a price, a cost or the monthly sales is missing", () => {
    expect(read(DEAR, CHEAP)).toMatchObject({ value_pct: 50, basis: "average", inputs: 4 });
    expect(read(DEAR, CHEAP).formula).toBe("mean(offer margins), each offer counted once");
    expect(read({ ...DEAR, units: 10 }, CHEAP)).toMatchObject({ value_pct: 50, basis: "average" });
    expect(read({ ...DEAR, units: 10 }, { price: eur(1000), units: 9 })).toMatchObject({
      value_pct: 10,
      basis: "average",
    });
    expect(read({ ...DEAR, units: 10 }, {})).toMatchObject({ value_pct: 10, basis: "average" });
    // Nothing sold yet: no takings to have a share of.
    expect(read({ ...DEAR, units: 0 }, { ...CHEAP, units: 0 }).basis).toBe("average");
  });

  it("never mixes two currencies, and names the one it speaks of", () => {
    const usd = (minor: number) => ({ amount_minor: minor, currency: "USD" });
    const reading = read({ price: usd(1000), cost: usd(100), units: 10 }, { ...DEAR, units: 10 });
    expect(reading).toMatchObject({ value_pct: 10, currency: "EUR" });
    expect(
      read({ price: usd(1000), cost: usd(100) }, { price: usd(1000), cost: usd(500) }),
    ).toMatchObject({ value_pct: 70, currency: "USD", basis: "average" });
  });

  it("asks for a currency only when two currencies are the trouble", () => {
    const free = { price: eur(0), cost: eur(500) };
    expect(read(free, {}).missing).toBe("price");
    expect(read(free, { price: eur(2000) }).missing).toBe("cost");
    expect(
      read(free, { price: eur(2000), cost: { amount_minor: 100, currency: "USD" } }).missing,
    ).toBe("currency");
  });

  it("carries the owner's own stated margin when there is one, else null", () => {
    const eco = computeEconomics(
      currentRecordsView(
        PROFILE,
        [row(`offers.${MUG}.price`, eur(2000)), row(`offers.${MUG}.cost_to_deliver`, eur(1240))],
        ENTITIES,
        AT,
      ),
      "EUR",
    );
    const stated = {
      stated_pct: 58,
      computed_pct: 38,
      delta_pts: -20,
      used_for_analysis: "computed" as const,
    };
    expect(liveReadingOf({ ...eco, stated_vs_computed_margin: stated }, 1).stated_pct).toBe(58);
    expect(liveReadingOf({ ...eco, stated_vs_computed_margin: null }, 1).stated_pct).toBeNull();
  });
});
