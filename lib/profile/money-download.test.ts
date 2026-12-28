// TASKS-TEDI 129: the money facts as a document. Pure: money-export.test.ts
// holds the read and the route's door against the database.

import { describe, expect, it, vi } from "vitest";

vi.mock("../../db", () => ({ db: {} }));

import bank from "../../specs/question-bank-v1.json";
import { LOCALES, type AppLocale } from "../i18n/locales";
import { trFor } from "../i18n/server-tr";
import { ENGLISH_WORDS } from "../bank/words";
import { factWords } from "../bank/fact-words";
import { moneyDoc } from "./money-download";
import type { StoredFact } from "./money-export";
import { MONEY_NAMES, entityNames, moneyLabel, toExportRow } from "./money-export";

const NOW = new Date("2026-12-28T10:00:00Z");
const LABELS: Record<string, string> = {
  "revenue.monthly_revenue": "monthly revenue",
  "offers.a.price": "Szörp · price",
};

const fact = (over: Partial<StoredFact> = {}): StoredFact => ({
  field_key: "revenue.monthly_revenue",
  value: { amount_minor: 420_000_050, currency: "HUF" },
  status: "answered",
  confidence: "0.750",
  note: null,
  source: { kind: "owner_input" },
  observed_at: "2026-10-01T00:00:00.000Z",
  recorded_at: "2026-10-02T00:00:00.000Z",
  superseded_at: null,
  ...over,
});

const doc = (
  facts: StoredFact[],
  part: "current" | "history" = "current",
  locale: AppLocale = "en",
) =>
  moneyDoc({
    part,
    rows: facts.map((f) => toExportRow(f, (k) => LABELS[k] ?? k, part === "history")),
    business: "Fernhill",
    now: NOW,
    fs: { tr: trFor(locale, "factsheet"), st: trFor(locale, "sheet"), locale },
    tr: trFor(locale, "exports"),
  });

describe("moneyDoc", () => {
  it("keeps the amount exact, in its own currency, and says where it came from", () => {
    const d = doc([fact()]);
    expect(d.filename).toBe("scalex-money-facts-2026-12-28");
    expect(d.sections[0]!.columns.map((c) => c.label)).toEqual([
      "Figure",
      "Amount",
      "Where it came from",
      "True since",
      "How it was worked out",
    ]);
    const [figure, amount, from, since] = d.sections[0]!.rows[0]!;
    expect(figure).toEqual({ kind: "text", text: "Monthly revenue" });
    expect(amount).toEqual({ kind: "money", amount_minor: 420_000_050, currency: "HUF" });
    expect(from).toMatchObject({ kind: "text", text: expect.stringMatching(/\S/) });
    expect(since).toEqual({ kind: "date", iso: "2026-10-01T00:00:00.000Z" });
  });

  it("a figure nobody was asked for names no one as its source; a not-sure one does", () => {
    const from = (status: string) =>
      doc([fact({ value: null, status })]).sections[0]!.rows[0]![2] as { text: string };
    expect(from("unasked").text).toBe("");
    expect(from("unknown").text).not.toBe("");
  });

  it("an estimate is said to be one, whether its note or its confidence marks it", () => {
    const from = (over: Partial<StoredFact>) => doc([fact(over)]).sections[0]!.rows[0]![2];
    const stated = from({});
    expect(from({ note: "owner marked as estimate" })).not.toEqual(stated);
    expect(from({ confidence: "0.500" })).toEqual(from({ note: "owner marked as estimate" }));
  });

  it("unknown, skipped and never asked are said apart, never a zero (rule 5)", () => {
    const cells = ["unknown", "skipped", "unasked"].map(
      (status) => doc([fact({ value: null, status })]).sections[0]!.rows[0]![1],
    );
    expect(cells).toEqual([
      { kind: "gap", text: "Not known yet" },
      { kind: "gap", text: "Skipped for now" },
      { kind: "gap", text: "Not asked yet" },
    ]);
  });

  it("a worked-out figure names what it uses, in words (rule 6); a stated one names nothing", () => {
    const inferred = doc([
      fact({
        status: "inferred",
        source: { kind: "inferred", derived_from: ["offers.a.price"], method: "price × volume" },
      }),
    ]).sections[0]!.rows[0]!;
    expect(inferred.at(-1)).toMatchObject({
      text: expect.stringContaining("Uses: Szörp · price"),
    });
    expect(doc([fact()]).sections[0]!.rows[0]!.at(-1)).toEqual({ kind: "text", text: "" });
  });

  it("the earlier figures say until when each one held; the current file has no such column", () => {
    const d = doc([fact({ superseded_at: "2026-11-05T00:00:00.000Z" })], "history");
    const until = d.sections[0]!.columns.findIndex((c) => c.key === "until");
    expect(d.sections[0]!.rows[0]![until]).toEqual({
      kind: "date",
      iso: "2026-11-05T00:00:00.000Z",
    });
    expect(doc([fact()]).sections[0]!.columns.some((c) => c.key === "until")).toBe(false);
  });

  it("speaks the reader's language, headings and gaps", () => {
    const d = doc([fact({ value: null, status: "unknown" })], "current", "de-DE");
    expect(d.title).toBe("Finanzzahlen");
    expect(d.sections[0]!.columns[1]!.label).toBe("Betrag");
    expect(d.sections[0]!.rows[0]![1]).not.toEqual({ kind: "gap", text: "Not known yet" });
  });
});

describe("entityNames — what each row's figures are filed under", () => {
  const id = (n: number) => `0000000${n}-0000-4000-8000-000000000000`;
  const noName = trFor("en", "factsheet.noName");
  const names = (rows: { field_key: string; value: unknown }[]) =>
    entityNames(rows, noName, factWords(ENGLISH_WORDS));

  it("goes by its name, a cost by its label or what it is for, a channel by its type and platform", () => {
    const n = names([
      { field_key: `offers.${id(1)}.name`, value: "Szörp 0.5L" },
      { field_key: `costs.${id(2)}.label`, value: "Studio rent" },
      { field_key: `costs.${id(2)}.category`, value: { code: "rent" } },
      { field_key: `costs.${id(3)}.category`, value: { code: "software" } },
      { field_key: `channels.${id(4)}.type`, value: { code: "marketplace" } },
      { field_key: `channels.${id(4)}.platform`, value: "Etsy" },
      { field_key: "identity.legal_name", value: "not a row" },
    ]);
    expect([...n.values()]).toEqual([
      "Szörp 0.5L",
      "Studio rent",
      "Software and apps",
      "Marketplace: Etsy",
    ]);
  });

  it("says what a row with no name is, and never files two under the same words", () => {
    const n = names([
      { field_key: `offers.${id(1)}.kind`, value: "physical" },
      { field_key: `offers.${id(2)}.price`, value: { amount_minor: 4_500, currency: "EUR" } },
      { field_key: `channels.${id(3)}.revenue_monthly`, value: null },
      { field_key: `channels.${id(4)}.type`, value: { code: "marketplace" } },
      { field_key: `channels.${id(5)}.type`, value: { code: "marketplace" } },
    ]);
    expect([...n.values()]).toEqual([
      "A product or service you haven't named (1)",
      "A product or service you haven't named (2)",
      "A sales channel you haven't named",
      "Marketplace (1)",
      "Marketplace (2)",
    ]);
  });
});

describe("moneyLabel — a figure is named, never asked", () => {
  const ID = "3c941b9e-a4e2-48ad-8e6a-4f22ff2b20ee";
  const names = new Map([[`offers.${ID}`, "Kék bögre"]]);
  const words = { label: (key: string) => `Mennyi a(z) ${key}?` };
  const hu = trFor("hu-HU", "exports.money.names");

  it("goes by its short name, after its row's", () => {
    expect(moneyLabel("revenue.monthly_revenue", names, hu, words)).toBe("havi árbevétel");
    expect(moneyLabel(`offers.${ID}.price`, names, hu, words)).toBe("Kék bögre · ár");
  });

  it("falls back to the bank's words for a figure with no short name", () => {
    expect(moneyLabel("goals.something_new", names, hu, words)).toBe(
      "Mennyi a(z) goals.something_new?",
    );
    expect(moneyLabel("goals.something_new", names, hu, null)).toBe("something new");
  });

  it("every field the bank asks for as money has a short name in every language", () => {
    const asked = [
      ...bank.questions
        .filter((q) => q.input.type === "money")
        .map((q) => q.writes_to.replaceAll(".", "_")),
      ...Object.values(bank.entity_schemas).flatMap((s) =>
        s.fields.filter((f) => f.input.type === "money").map((f) => f.key),
      ),
    ];
    expect(asked.filter((k) => !MONEY_NAMES.has(k))).toEqual([]);
    for (const locale of LOCALES) {
      const tr = trFor(locale, "exports.money.names");
      for (const k of MONEY_NAMES) {
        expect(tr(k), `${locale} ${k}`).not.toMatch(/exports|\?|_/);
      }
    }
  });
});
