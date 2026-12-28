// TASKS-TEDI 129: the stock list as a document.

import { describe, expect, it, vi } from "vitest";

vi.mock("../../db", () => ({ db: {} }));

import { trFor } from "../i18n/server-tr";
import type { SlowLine, StockLine } from "./stock-download";
import { stockDoc } from "./stock-download";

const NOW = new Date("2026-12-28T10:00:00Z");
const item = (over: Partial<StockLine> = {}): StockLine => ({
  key: "c:1",
  name: "Blue Mug",
  source: "Shopify",
  as_of: "2026-12-27",
  on_hand: 12,
  sold_recent: 30,
  runs_out: { earliest: "2027-01-05", latest: "2027-01-12" },
  flag: "RUNNING LOW",
  lead_days: 10,
  ...over,
});
const slow = (over: Partial<SlowLine> = {}): SlowLine => ({
  key: "c:2",
  name: "Green Bowl",
  slow: true,
  on_hand: 40,
  sold_90: 1,
  tied: { amount_minor: 12_345, currency: "EUR" },
  stated_cost: false,
  ...over,
});
const doc = (items: StockLine[], slows: SlowLine[] = []) =>
  stockDoc({
    items,
    slow: slows,
    today: "2026-12-28",
    business: "Fernhill",
    now: NOW,
    locale: "en",
    words: { stock: trFor("en", "stock"), tr: trFor("en", "exports") },
  });

describe("stockDoc", () => {
  it("lists each item by name with its count, sales, delivery and state", () => {
    const d = doc([item(), item({ key: "c:0", name: "Ashtray" })]);
    const rows = d.sections[0]!.rows;
    expect(rows.map((r) => (r[0] as { text: string }).text)).toEqual(["Ashtray", "Blue Mug"]);
    expect(rows[1]!.slice(1, 3)).toEqual([
      { kind: "number", value: 12, decimals: 0 },
      { kind: "number", value: 30, decimals: 0 },
    ]);
    expect(rows[1]![4]).toEqual({ kind: "number", value: 10, decimals: 0 });
    expect(rows[1]![5]).toEqual({ kind: "text", text: "Order soon" });
    expect(d.facts).toEqual([
      { label: "Counted on", value: { kind: "date", iso: "2026-12-27" } },
      { label: "Read from", value: { kind: "text", text: "Shopify" } },
    ]);
  });

  it("sales not measured and a delivery time nobody gave are said, never a zero", () => {
    const row = doc([
      item({ sold_recent: null, runs_out: null, flag: "TOO EARLY", lead_days: null }),
    ]).sections[0]!.rows[0]!;
    expect(row[2]).toEqual({ kind: "gap", text: "Not known yet" });
    expect(row[3]).toMatchObject({ kind: "gap" });
    expect(row[4]).toEqual({ kind: "gap", text: "Not given yet" });
    // None sold, measured, is a zero.
    expect(doc([item({ sold_recent: 0 })]).sections[0]!.rows[0]![2]).toMatchObject({
      kind: "number",
      value: 0,
    });
  });

  it("two sources are said on each line instead of once", () => {
    const d = doc([item(), item({ key: "f:1", name: "Cup", source: "Your file" })]);
    expect(d.sections[0]!.columns.map((c) => c.key)).toContain("source");
    expect(d.facts?.map((f) => f.label)).toEqual(["Counted on"]);
  });

  it("totals the money tied up exactly, and only when all of it is known in one currency", () => {
    const two = [slow(), slow({ key: "c:3", tied: { amount_minor: 55, currency: "EUR" } })];
    expect(doc([item()], two).sections[1]!.total?.at(-1)).toEqual({
      kind: "money",
      amount_minor: 12_400,
      currency: "EUR",
    });
    const gap = doc([item()], [slow(), slow({ key: "c:3", tied: null })]).sections[1]!;
    expect(gap.total).toBeUndefined();
    expect(gap.rows[1]![3]).toEqual({ kind: "gap", text: "Not known yet" });
    const mixed = [slow(), slow({ key: "c:3", tied: { amount_minor: 1, currency: "HUF" } })];
    expect(doc([item()], mixed).sections[1]!.total).toBeUndefined();
  });

  it("says when a cost is the owner's own; has no second table when nothing is slow", () => {
    expect(doc([item()], [slow({ stated_cost: true })]).sections[1]!.note).toMatch(/you gave/);
    expect(doc([item()], [slow()]).sections[1]!.note).toBeUndefined();
    expect(doc([item()]).sections).toHaveLength(1);
  });
});
