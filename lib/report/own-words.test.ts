// Own words in a report (data-model §3.4): what stands beside an answer is no
// fact of the report, and a shared link carries none of their own writing.

import "dotenv/config";
import { NextIntlClientProvider } from "next-intl";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SharedReportScreen } from "../../components/report/SharedReport";
import type { ReportView } from "../../components/report/types";
import en from "../../messages/en.json";
import type { Field } from "../core/field";
import { nearestNote, withSaid } from "../core/own-words";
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

  it("never holds what was typed beside an option, and keeps the rest of its note", () => {
    const note = (n: string | null) =>
      factMapOf(facts(field("a.b", true, { note: n })), cited())["a.b"]!.note;
    expect(note(withSaid("read on your site", "only my sister"))).toBe("read on your site");
    expect(note(withSaid(null, "only my sister"))).toBeNull();
    expect(note("read on your site")).toBe("read on your site");
  });

  it("keeps an option without a stored choice beside it", () => {
    expect(factMapOf(facts(field(KIND, { code: "cafe" })), cited())[KIND]!.choice).toBeUndefined();
  });
});

describe("a shared report", () => {
  const figures = (formula: string, why: string, uncounted: object[]) => ({
    ...{ currency: "EUR", offers: [], blended_margin_pct: null, break_even: null },
    fixed_costs_monthly: {
      ...{ value: { amount_minor: 5_000, currency: "EUR" }, derived_from: [], confidence: 0.6 },
      ...{ formula, grade: "stated" },
    },
    ...{ stated_vs_computed_margin: null, costs_per_sale_uncounted: uncounted },
    refusals: [{ what: "fixed costs per month", missing: [], why }],
  });
  const shared = (fact: object, line: object, key = "goals.growth_blocker") =>
    sharedView(
      {
        ...{ findings: [{ evidence: [key] }], recommendations: [], prior: null },
        unit_economics: figures("f", "w", []),
        fact_map: { [key]: { value: "x", ...fact } },
        history: { [key]: [{ value: "y", superseded_at: AT, ...line }] },
      } as unknown as Parameters<typeof sharedView>[0],
      "2026-10-02T00:00:00.000Z",
    );

  it("keeps the line of what they wrote themselves, without the words, now and before", () => {
    const choice = own("my partner left with the keys");
    const secret = { choice, value: "my partner left with the keys", note: "said of the keys" };
    const view = shared(secret, secret);
    expect(view.fact_map["goals.growth_blocker"]).toMatchObject({ value: null, withheld: true });
    expect(view.history).toEqual({});
    expect(JSON.stringify(view)).not.toContain("keys");
    const twin = "goals.growth_blocker_other";
    expect(shared({}, {}, twin).fact_map[twin]).toMatchObject({ value: null, withheld: true });
  });

  it("keeps the options picked in a list, and drops only their own words", () => {
    const choice = [{ code: "shopify" }, own("my cousin's stall")];
    const fact = { choice, value: "shopify, my cousin's stall" };
    const view = shared(fact, fact, "presence.platforms");
    expect(view.fact_map["presence.platforms"]).toMatchObject({ value: "shopify", withheld: true });
    expect(view.history["presence.platforms"]![0]!.value).toBe("shopify");
    expect(JSON.stringify(view)).not.toContain("cousin");
  });

  it("keeps an option they picked", () => {
    const view = shared({}, {});
    expect(Object.keys(view.fact_map)).toEqual(["goals.growth_blocker"]);
    expect(Object.keys(view.history)).toEqual(["goals.growth_blocker"]);
    expect(view.fact_map["goals.growth_blocker"]!.withheld).toBeUndefined();
  });

  const withFigures = (economics: object, facts: object = {}, history: object = {}) =>
    sharedView(
      {
        ...{ unit_economics: economics, findings: [], recommendations: [], data_gaps: [] },
        ...{ fact_map: facts, history, trading_hours: null, summary: "s", completeness: 0.5 },
        ...{ id: "r", generated_at: AT, prior: { generated_at: AT, unit_economics: economics } },
      } as unknown as Parameters<typeof sharedView>[0],
      "2026-10-02T00:00:00.000Z",
    );

  it("names a cost alone in the working, and keeps what they wrote for how often", () => {
    const read = "Σ(fixed cost ÷ cadence months), with how often read from your own words: ";
    const view = withFigures(
      figures(
        `${read}Insurance (“twice a year”): 300 EUR × 2 ÷ 12 = 50 EUR; “my brother's loan” (“each Lent”): 1 EUR`,
        "how often you pay Insurance (“when my brother asks for it”) depends on something else",
        [{ key: "costs.1.cadence", name: "my brother's loan", why: "words", words: "each Lent" }],
      ),
      { "costs.1.category": { value: "my brother's loan", choice: own("my brother's loan") } },
    );
    const said = JSON.stringify([view.unit_economics, view.prior]);
    for (const theirs of ["brother", "twice", "Lent", "“"]) expect(said).not.toContain(theirs);
    expect(view.unit_economics.fixed_costs_monthly!.formula).toBe(
      `${read}Insurance: 300 EUR × 2 ÷ 12 = 50 EUR; a cost: 1 EUR`,
    );
    expect(view.unit_economics.costs_per_sale_uncounted).toEqual([
      { key: "costs.1.cadence", name: null, why: "words" },
    ]);
  });

  it("keeps how often in their words whole when they hold quotation marks, now and before", () => {
    const now = "whenever “the partner” pays me back";
    const before = "amikor „a partnerem” fizet";
    const view = withFigures(
      figures(
        `Boxes (“${before}”): 1 EUR`,
        `how often you pay Boxes (“${now}”) depends on something else; “${now}” too`,
        [],
      ),
      { "costs.1.cadence": { value: now, choice: own(now) } },
      { "costs.1.cadence": [{ value: before, superseded_at: AT, choice: own(before) }] },
    );
    const said = JSON.stringify([view.unit_economics, view.prior]);
    for (const theirs of ["partner", "pays me back", "fizet", "”"])
      expect(said).not.toContain(theirs);
    expect(view.unit_economics.refusals[0]!.why).toBe(
      "how often you pay Boxes depends on something else; a cost too",
    );
  });

  it("leaves nothing of a kind of cost with quotation marks in it, or inside another", () => {
    const kinds = ["the “big” van hire", "van", "lease for “Anna’s” flat", "boxes"];
    const often = [
      "whenever the “big” van hire asks",
      "every now and then",
      "when “boxes” run out",
    ];
    const held = (field: string, words: readonly string[]) =>
      Object.fromEntries(
        words.map((w, i) => [`costs.${field}${i}.${field}`, { value: w, choice: own(w) }]),
      );
    const view = withFigures(
      figures(
        `${kinds[0]} (“${often[0]}”): 1 EUR; ${kinds[2]} (“${often[2]}”): 2 EUR; ${kinds[1]}: 3 EUR`,
        `how often you pay the “big” van hire, lease for “Anna’s” flat (“${often[1]}”), “${often[0]}” and “${often[2]}”`,
        [],
      ),
      { ...held("category", kinds), ...held("cadence", often) },
    );
    expect(view.unit_economics.fixed_costs_monthly!.formula).toBe(
      "a cost: 1 EUR; a cost: 2 EUR; a cost: 3 EUR",
    );
    expect(view.unit_economics.refusals[0]!.why).toBe(
      "how often you pay a cost, a cost, a cost and a cost",
    );
    const said = JSON.stringify([view.unit_economics, view.prior]);
    for (const theirs of ["big", "van", "Anna", "flat", "boxes", "asks", "run out", "“", "”"])
      expect(said).not.toContain(theirs);
  });

  it("leaves a working that quotes nobody as it is", () => {
    const economics = figures("Σ(fixed cost ÷ cadence months)", "the rent has no amount", []);
    expect(withFigures(economics).unit_economics).toEqual(economics);
  });

  it("says on the page that their own words aren't shared, and names the options picked", () => {
    const view = sharedView(
      {
        ...{ unit_economics: figures("f", "w", []), recommendations: [], data_gaps: [] },
        ...{ history: {}, trading_hours: null, prior: null, summary: "s", completeness: 0.5 },
        ...{ id: "r", generated_at: AT },
        findings: [
          {
            ...{ area: "marketing", title: "Held back", detail: "d", severity: "high" },
            ...{ evidence: ["goals.growth_blocker", "goals.main_goal"], confidence: 0.8 },
          },
        ],
        fact_map: {
          "goals.growth_blocker": {
            ...{ value: "the keys", choice: own("the keys"), status: "answered", confidence: 1 },
            ...{ source_kind: "owner_input", observed_at: AT, source_detail: null, note: null },
          },
          "presence.platforms": {
            ...{ value: "shopify, a stall", choice: [{ code: "shopify" }, own("a stall")] },
            ...{ status: "answered", confidence: 1, source_kind: "owner_input", observed_at: AT },
            ...{ source_detail: null, note: null },
          },
        },
      } as unknown as Parameters<typeof sharedView>[0],
      AT,
    );
    const page = renderToStaticMarkup(
      createElement(NextIntlClientProvider, {
        ...{ locale: "en", messages: en, timeZone: "UTC" },
        children: createElement(SharedReportScreen, {
          ...{ report: view as unknown as ReportView, sharedAt: AT },
        }),
      }),
    );
    expect(page).toContain("the owner’s own words, not shared");
    // A fact the report never held still says so.
    expect(page).toContain("not in this snapshot");
    expect(page).toContain("shopify · EUR");
    for (const theirs of ["the keys", "a stall"]) expect(page).not.toContain(theirs);
  });
});
