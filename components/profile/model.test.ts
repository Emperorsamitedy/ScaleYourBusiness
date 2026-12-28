// The fact sheet's rules, each with a passing and a failing case: facts
// filed under their section (entities included), the design's basis
// words without hiding an estimate, the source in words, a gap shown as
// what it is (rule 5), and the filters.

import { describe, expect, it } from "vitest";
import { LOCALES } from "../../lib/i18n/locales";
import { trFor } from "../../lib/i18n/server-tr";
import type { EntityGroup, FactRow, FactSheet } from "./model";
import {
  LONG_VALUE,
  basisCounts,
  basisSegs,
  basisWord,
  businessName,
  changedIn,
  currentSection,
  displaySections,
  entityDetails,
  entityHeadings,
  factFigures,
  factRuns,
  filterSections,
  focusSection,
  isLongValue,
  mayTakeMoneyFigures,
  partFromSearch,
  providerOf,
  sourceText,
  valueView,
  whereView,
} from "./model";

const fact = (key: string, over: Partial<FactRow> = {}): FactRow => ({
  key,
  value: "x",
  status: "answered",
  confidence: 0.8,
  source_kind: "owner_input",
  source_detail: null,
  observed_at: "2026-10-03T00:00:00Z",
  note: null,
  ...over,
});

const CH = "channels.26c8cb8f-76b6-48c8-b529-56a040357694";

const sheet: FactSheet = {
  profile_id: "p",
  snapshot_id: "s",
  taken_at: "2026-10-17T00:00:00Z",
  fact_count: 5,
  completeness: { overall: 0.4, core_complete: false },
  provenance: [],
  sections: [
    { section: "legal", facts: [fact("legal.country", { value: "Hungary" })] },
    {
      section: "identity",
      facts: [fact("identity.business_name", { value: "Ember & Oak" })],
    },
    {
      section: "presence",
      facts: [
        fact("presence.timezone", {
          status: "inferred",
          source_kind: "inferred",
          source_detail: "single-zone-country-map-v1",
        }),
        fact("presence.hour_cost", { source_kind: "system_default", status: "answered" }),
      ],
    },
  ],
  entities: [
    {
      id: CH,
      spine: "channels",
      name: null,
      facts: [fact("platform", { value: "instagram" }), fact("type", { value: "social organic" })],
    },
  ],
  gaps: [],
  changed: ["presence.timezone"],
};

describe("displaySections — every fact filed, sections in the data model's order", () => {
  it("orders sections by the data model and names them in the owner's words", () => {
    const s = displaySections(sheet);
    expect(s.map((x) => x.section)).toEqual(["identity", "presence", "channels", "legal"]);
    expect(s[0]!.label).toBe("Who you are");
    expect(s[0]!.facts[0]!.label).toBe("Business name");
  });

  it("files an entity's facts under its spine's section, keyed by the full field key", () => {
    const channels = displaySections(sheet).find((x) => x.section === "channels")!;
    expect(channels.facts.map((f) => f.key)).toEqual([`${CH}.platform`, `${CH}.type`]);
    // a channel has no name: its platform names it, in the heading over its rows
    expect(channels.facts[1]!.label).toBe("Type");
    expect(channels.facts[1]!.group).toEqual({ id: CH, heading: "Channel · Instagram" });
  });
});

/* ── where a new topic starts (the owner, 2026-12-20) ── */

const SUP1 = "suppliers.11111111-1111-4111-8111-111111111111";
const SUP2 = "suppliers.22222222-2222-4222-8222-222222222222";
const OFF = "offers.33333333-3333-4333-8333-333333333333";

const supplier = (id: string, over: Partial<FactRow>[] = []): EntityGroup => ({
  id,
  spine: "suppliers",
  name: "CJdropshipping",
  // the server sorts an instance's facts by key, which put the name mid-list
  facts: [
    fact("country", over[0] ?? { value: "China" }),
    fact("lead_time_days", over[1] ?? { value: "16" }),
    fact("name", { value: "CJdropshipping" }),
    fact("payment_terms", { value: "per order" }),
  ],
});
const shop = (entities: EntityGroup[]): FactSheet => ({
  ...sheet,
  sections: [{ section: "offers", facts: [fact("offers.count", { value: "2" })] }],
  entities,
});

describe("entityHeadings — every instance named, no two headings alike", () => {
  it("names an instance by its kind and its name", () => {
    const product: EntityGroup = {
      id: OFF,
      spine: "offers",
      name: "Gallery: Gold Picture Light",
      facts: [fact("name", { value: "Gallery: Gold Picture Light" })],
    };
    expect(entityHeadings([product]).get(OFF)).toBe("Product · Gallery: Gold Picture Light");
    expect(entityHeadings([supplier(SUP1)]).get(SUP1)).toBe("Supplier · CJdropshipping");
  });

  it("tells two same-named suppliers apart by their country", () => {
    const h = entityHeadings([
      supplier(SUP1),
      supplier(SUP2, [{ value: "United States" }, { value: "10" }]),
    ]);
    expect(h.get(SUP1)).toBe("Supplier · CJdropshipping (China)");
    expect(h.get(SUP2)).toBe("Supplier · CJdropshipping (United States)");
  });

  it("numbers them when nothing tells them apart — never two alike headings", () => {
    const h = entityHeadings([supplier(SUP1), supplier(SUP2)]);
    expect(entityDetails([supplier(SUP1), supplier(SUP2)]).get(SUP2)).toBe("2");
    expect(entityDetails([supplier(SUP1)]).size).toBe(0);
    expect(h.get(SUP1)).toBe("Supplier · CJdropshipping (1)");
    expect(h.get(SUP2)).toBe("Supplier · CJdropshipping (2)");
    expect(h.get(SUP1)).not.toBe(h.get(SUP2));
  });

  it("an unnamed instance says what it is, and that it has no name", () => {
    const role: EntityGroup = { id: "staff_roles.x", spine: "staff_roles", name: null, facts: [] };
    expect(entityHeadings([role]).get("staff_roles.x")).toBe("A person or role you haven't named");
  });
});

describe("factRuns — each instance's rows together under its heading", () => {
  const offers = () =>
    displaySections(
      shop([supplier(SUP1), supplier(SUP2, [{ value: "United States" }, { value: "10" }])]),
    ).find((s) => s.section === "offers")!;

  it("cuts the section's own facts, then one run per supplier, the name row first", () => {
    const runs = factRuns(offers().facts);
    expect(runs.map((r) => r.group?.heading ?? null)).toEqual([
      null,
      "Supplier · CJdropshipping (China)",
      "Supplier · CJdropshipping (United States)",
    ]);
    expect(runs[1]!.facts.map((d) => d.label)).toEqual([
      "Supplier name",
      "Country",
      "Days until it arrives",
      "Payment terms",
    ]);
    expect(runs[2]!.facts.every((d) => d.key.startsWith(SUP2))).toBe(true);
  });

  it("does not merge two instances, nor split one, under a filter", () => {
    const filtered = filterSections([offers()], {
      mode: "all",
      query: "days until",
      changed: new Set(),
    })[0]!;
    const runs = factRuns(filtered.facts);
    expect(runs).toHaveLength(2);
    expect(runs.map((r) => r.facts.length)).toEqual([1, 1]);
    // a heading is searchable too: "united states" finds the second supplier's rows
    const us = filterSections([offers()], {
      mode: "all",
      query: "united states",
      changed: new Set(),
    })[0]!;
    expect(factRuns(us.facts).map((r) => r.group?.id)).toEqual([SUP2]);
  });

  it("a list with no entity facts is one run with no heading", () => {
    const own = displaySections(sheet).find((s) => s.section === "presence")!;
    const runs = factRuns(own.facts);
    expect(runs).toHaveLength(1);
    expect(runs[0]!.group).toBeNull();
    expect(factRuns([])).toEqual([]);
  });
});

describe("basisWord — the design's words, an estimate never shown as exact", () => {
  it("reads the owner's exact answer as from you, and an estimate as one", () => {
    expect(basisWord(fact("a.b"))).toMatchObject({ word: "From you", tone: "you" });
    expect(basisWord(fact("a.b", { note: "owner marked as estimate" })).word).toBe(
      "From you, estimated",
    );
  });
  it("prints Measured / Calculated / Assumed from the source, and a gap's status otherwise", () => {
    expect(basisWord(fact("a.b", { source_kind: "connector" })).word).toBe("Measured");
    expect(basisWord(fact("a.b", { status: "inferred", source_kind: "inferred" })).word).toBe(
      "Calculated",
    );
    expect(basisWord(fact("a.b", { source_kind: "system_default" }))).toMatchObject({
      word: "Assumed",
      tone: "drift",
    });
    expect(basisWord(fact("a.b", { value: null, status: "unknown" }))).toMatchObject({
      word: "Not known",
      basis: null,
    });
  });
  it("counts the head line's classes, gaps apart", () => {
    const all = displaySections(sheet).flatMap((s) => s.facts.map((d) => d.fact));
    expect(basisCounts(all)).toEqual({ observed: 0, derived: 1, fromYou: 4, assumed: 1, gaps: 0 });
    expect(basisCounts([fact("a.b", { value: null, status: "skipped" })]).gaps).toBe(1);
  });
});

describe("basisSegs — the head line as one bar", () => {
  const gap = (status: string) => fact("a.b", { value: null, status });
  const facts = [
    fact("a.b", { source_kind: "connector" }),
    fact("a.b", { source_kind: "connector" }),
    fact("a.b", { status: "inferred", source_kind: "inferred" }),
    fact("a.b"),
    fact("a.b", { note: "owner marked as estimate" }),
    fact("a.b", { source_kind: "system_default" }),
    gap("unasked"),
    gap("unknown"),
    gap("skipped"),
    gap("unknown"),
  ];

  it("draws a segment per basis in the line's order, in the basis column's words", () => {
    expect(basisSegs(facts).slice(0, 5)).toEqual([
      { key: "OBSERVED", label: "Measured", value: 2, tone: "ink" },
      { key: "DERIVED", label: "Calculated", value: 1, tone: "ink2" },
      { key: "STATED", label: "From you", value: 1, tone: "hollow" },
      { key: "ESTIMATED", label: "From you, estimated", value: 1, tone: "okband" },
      { key: "ASSUMED", label: "Assumed", value: 1, tone: "faint" },
    ]);
  });

  it("keeps not known, skipped and not asked as separate segments (rule 5)", () => {
    expect(basisSegs(facts).slice(5)).toEqual([
      { key: "gap.unknown", label: "Not known", value: 2, tone: "soft" },
      { key: "gap.skipped", label: "Skipped", value: 1, tone: "soft" },
      { key: "gap.unasked", label: "Not asked", value: 1, tone: "soft" },
    ]);
  });

  it("adds up to the line's counts, and draws no segment for a class with no facts", () => {
    const c = basisCounts(facts);
    const of = (...keys: string[]) =>
      basisSegs(facts)
        .filter((s) => keys.includes(s.key))
        .reduce((n, s) => n + s.value, 0);
    expect(of("STATED", "ESTIMATED")).toBe(c.fromYou);
    expect(of("gap.unknown", "gap.skipped", "gap.unasked")).toBe(c.gaps);
    expect(basisSegs([fact("a.b")]).map((s) => s.key)).toEqual(["STATED"]);
    expect(basisSegs([])).toEqual([]);
  });
});

describe("sourceText and valueView", () => {
  it("names the source in words, with what it points at", () => {
    expect(sourceText(fact("a.b"))).toBe("you · answer");
    expect(sourceText({ source_kind: "web_research", source_detail: "https://www.x.hu/" })).toBe(
      "researched · x.hu",
    );
    expect(sourceText({ source_kind: "inferred", source_detail: "price − cost" })).toBe(
      "computed · price − cost",
    );
    expect(sourceText({ source_kind: "connector", source_detail: null })).toBe(
      "measured · connected account",
    );
  });
  it("sets money and numbers as figures, keeps words as words, and shows a gap as what it is", () => {
    expect(valueView(fact("a.b", { value: "4 090 EUR" }))).toEqual({
      text: "€4,090",
      figure: true,
      gap: false,
    });
    expect(valueView(fact("a.b", { value: "Hungary" })).figure).toBe(false);
    expect(valueView(fact("a.b", { value: null, status: "unknown" }))).toMatchObject({
      text: "you weren't sure, recorded",
      gap: true,
    });
    expect(valueView(fact("a.b", { value: null, status: "skipped" })).text).toBe("skipped for now");
  });
});

describe("filterSections — the design's filters over a search", () => {
  const sections = displaySections(sheet);
  const changed = new Set(sheet.changed);

  it("ALL with no query keeps everything", () => {
    expect(filterSections(sections, { mode: "all", query: "", changed })).toHaveLength(4);
  });
  it("ASSUMED keeps only facts on an assumption", () => {
    const out = filterSections(sections, { mode: "assumed", query: "", changed });
    expect(out.flatMap((s) => s.facts.map((f) => f.key))).toEqual(["presence.hour_cost"]);
  });
  it("CHANGED keeps only facts replaced this month", () => {
    const out = filterSections(sections, { mode: "changed", query: "", changed });
    expect(out.flatMap((s) => s.facts.map((f) => f.key))).toEqual(["presence.timezone"]);
    expect(changedIn(sections[1]!, changed)).toBe(1);
    expect(changedIn(sections[0]!, changed)).toBe(0);
  });
  it("the query matches label, value, source, basis or section; no match drops the section", () => {
    const q = (query: string) =>
      filterSections(sections, { mode: "all", query, changed }).flatMap((s) =>
        s.facts.map((f) => f.key),
      );
    expect(q("hungary")).toEqual(["legal.country"]);
    expect(q("instagram")).toEqual([`${CH}.platform`, `${CH}.type`]);
    expect(q("calculated")).toEqual(["presence.timezone"]);
    expect(q("who you are")).toEqual(["identity.business_name"]);
    expect(q("nothing like this")).toEqual([]);
  });
});

describe("the screen's two parts", () => {
  it("opens on the record, and on the charts only when the address asks", () => {
    expect(partFromSearch("")).toBe("record");
    expect(partFromSearch("?tab=charts")).toBe("charts");
    expect(partFromSearch("?ask=1&tab=charts")).toBe("charts");
  });

  it("an unknown part is the record, never a blank screen", () => {
    expect(partFromSearch("?tab=history")).toBe("record");
    expect(partFromSearch("?tab=")).toBe("record");
  });
});

describe("a long written answer", () => {
  it("is folded once it runs past a line or two", () => {
    expect(isLongValue({ text: "x".repeat(LONG_VALUE + 1), figure: false })).toBe(true);
  });

  it("a short answer and a figure are shown whole", () => {
    expect(isLongValue({ text: "Online shop", figure: false })).toBe(false);
    expect(isLongValue({ text: "x".repeat(LONG_VALUE), figure: false })).toBe(false);
    expect(isLongValue({ text: "9".repeat(LONG_VALUE + 30), figure: true })).toBe(false);
  });
});

describe("the section a narrow screen shows", () => {
  const listed = ["fs-identity", "fs-offers", "fs-open"];

  it("is the reader's pick while it is listed", () => {
    expect(currentSection(listed, "fs-offers", "fs-identity")).toBe("fs-offers");
  });

  it("falls back to the section an address asks for, then to the first", () => {
    expect(currentSection(listed, "", "fs-offers")).toBe("fs-offers");
    expect(currentSection(listed, "", null)).toBe("fs-identity");
    // A pick the filter has taken off the list does not leave the screen empty.
    expect(currentSection(listed, "fs-costs", null)).toBe("fs-identity");
    expect(currentSection(listed, "", "fs-costs")).toBe("fs-identity");
    expect(currentSection([], "fs-offers", null)).toBeNull();
  });

  it("finds the section that holds a focused fact, and only a fact", () => {
    const sections = [
      {
        section: "identity",
        label: "Who you are",
        facts: [{ key: "identity.size_band", label: "Size", fact: fact("identity.size_band") }],
      },
      {
        section: "presence",
        label: "Where you trade",
        facts: [
          { key: "presence.opening_hours", label: "Hours", fact: fact("presence.opening_hours") },
        ],
      },
    ];
    expect(focusSection("?focus=fact-presence.opening_hours", sections)).toBe("presence");
    expect(focusSection("?focus=fact-nothing.here", sections)).toBeNull();
    expect(focusSection("?focus=stop", sections)).toBeNull();
    expect(focusSection("", sections)).toBeNull();
  });
});

describe("said plainly", () => {
  it("names the business from the interview, and nothing when it was not recorded", () => {
    expect(businessName(sheet)).toBe("Ember & Oak");
    expect(businessName({ sections: [] })).toBeNull();
  });

  it("counts where the facts came from, each gap on its own, and leaves a zero out", () => {
    const figs = factFigures(
      [
        fact("a"),
        fact("b"),
        fact("c", { source_kind: "connector", status: "inferred" }),
        fact("d", { source_kind: "inferred", status: "inferred" }),
        fact("e", { value: null, status: "unknown" }),
        fact("f", { value: null, status: "skipped" }),
      ],
      [],
    );
    expect(figs).toEqual([
      { key: "fromYou", count: 2 },
      { key: "observed", count: 1 },
      { key: "derived", count: 1 },
      { key: "otherUnknown", count: 1 },
      { key: "skipped", count: 1 },
    ]);
    expect(figs.some((f) => f.key === "assumed")).toBe(false);
  });

  it("leaves a question that was left out out of its gaps, and still counts a value it holds", () => {
    const gap = { value: null, status: "unknown" };
    const facts = [
      fact("a", { ...gap, left_out: true }),
      fact("b", { value: null, status: "skipped", left_out: true }),
      fact("c", gap),
    ];
    expect(factFigures(facts)).toEqual([{ key: "otherUnknown", count: 1 }]);
    expect(factFigures([fact("a", { left_out: true })])).toEqual([{ key: "fromYou", count: 1 }]);
    // A new business has no fact yet: the line above says what there is to answer, once.
    expect(factFigures([])).toEqual([]);
  });

  it('leaves the questions answered "Not sure" to the line above, and counts only other details', () => {
    // One question answered "Not sure"; a page that did not say, and a row's own "unsure".
    const gap = { value: null, status: "unknown" };
    const facts = [
      fact("identity.stage", gap),
      fact("founded_year", { ...gap, source_kind: "web_research" }),
      fact("kind_of", gap),
    ];
    expect(factFigures(facts, ["identity.stage"])).toEqual([{ key: "otherUnknown", count: 2 }]);
    // The line says "1 not sure yet"; the figures under it do not say it again.
    expect(factFigures(facts.slice(0, 1), ["identity.stage"])).toEqual([]);
  });

  it("never calls the other details questions, in any language", () => {
    const question: Record<string, RegExp> = {
      en: /question/,
      "de-DE": /Frage/,
      "es-ES": /pregunta/,
      "fr-FR": /question/,
      "hu-HU": /kérdés/,
      "ru-RU": /вопрос/,
      "zh-Hans": /问题/,
    };
    for (const l of LOCALES) {
      const tr = trFor(l, "factsheet.plain");
      for (const n of [1, 4, 12]) {
        expect(tr("fig.otherUnknown", { count: n }), l).not.toMatch(question[l]!);
      }
    }
  });

  it("names a margin given in money in the screen's own words, and one given as a share as the margin", () => {
    const id = "offers.26c8cb8f-76b6-48c8-b529-56a040357694";
    const [s] = displaySections({
      ...sheet,
      sections: [],
      entities: [
        {
          id,
          spine: "offers",
          name: "Mug",
          facts: [fact("margin_amount_stated"), fact("margin_stated")],
        },
      ],
    });
    expect(s?.facts.map((f) => f.label)).toEqual(["Margin per sale, as you gave it", "Margin"]);
  });

  it("reads the service a measurement names, and nothing from a formula that names none", () => {
    expect(
      providerOf("sum(revenue.daily) over 20 Oct 2026 to 18 Nov 2026 (30 days) from Shopify"),
    ).toBe("Shopify");
    expect(providerOf("sum(sessions.daily) over 30 days from Google Analytics")).toBe(
      "Google Analytics",
    );
    expect(providerOf("baseline_per_30d = mean(orders.daily, 23 measured days) × 30")).toBeNull();
    expect(providerOf(null)).toBeNull();
  });

  it("says where a fact came from in one line, with the rule or the measurement on a press", () => {
    // Audit 2026-12-20, S9: an owner record may come from the interview, a
    // later gap fill or a product match, so its line names no one place.
    expect(whereView(fact("a"))).toEqual({
      line: "You, in your answers",
      how: null,
      noteInHow: false,
    });
    expect(whereView(fact("a")).line).not.toMatch(/interview/);
    const measured = whereView(
      fact("revenue.monthly_revenue", {
        source_kind: "connector",
        status: "inferred",
        source_detail: "sum(revenue.daily) over 30 days from Shopify",
        note: "Measured by Shopify, 20 Oct 2026 to 18 Nov 2026.",
      }),
    );
    expect(measured.line).toBe("Measured by Shopify");
    expect(measured.how).toBe("Measured by Shopify, 20 Oct 2026 to 18 Nov 2026.");
    expect(measured.noteInHow).toBe(true);
    const worked = whereView(
      fact("presence.timezone", {
        source_kind: "inferred",
        status: "inferred",
        source_detail: "single-zone-country-map-v1",
      }),
    );
    expect(worked).toEqual({
      line: "Worked out by Lex",
      how: "single-zone-country-map-v1",
      noteInHow: false,
    });
    expect(
      whereView(fact("a", { source_kind: "connector", status: "inferred", source_detail: "x" }))
        .line,
    ).toBe("Measured by your connection");
  });
});

describe("mayTakeMoneyFigures — who is shown the money downloads", () => {
  it("a signed-in owner", () => {
    expect(mayTakeMoneyFigures({ role: "owner", signed_in: true })).toBe(true);
  });
  it("nobody the route would refuse, and nobody before the role is known", () => {
    expect(mayTakeMoneyFigures({ role: "manager", signed_in: true })).toBe(false);
    expect(mayTakeMoneyFigures({ role: "viewer", signed_in: true })).toBe(false);
    expect(mayTakeMoneyFigures({ role: "owner", signed_in: false })).toBe(false);
    expect(mayTakeMoneyFigures(null)).toBe(false);
  });
});
