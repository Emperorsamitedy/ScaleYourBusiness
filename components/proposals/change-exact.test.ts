// What a yes posts, orders or prepares is on the card in full, wherever it is decided.
import { describe, expect, it } from "vitest";
import { previewOf } from "../home/made-model";
import { NOTHING_BEFORE, changeLines } from "./queue-model";

const eur = (amount_minor: number) => ({ amount_minor, currency: "EUR" });

describe("the exact words and items of a yes", () => {
  it("shows a review reply's own text", () => {
    const comment = "Thank you, Anna! We're glad the lamp fits your hallway.";
    const action = { summary: "Post your reply", detail: { review_id: "r1", comment } };
    expect(changeLines(action)).toEqual([
      { line: "Your reply", sub: null, before: NOTHING_BEFORE, after: comment },
    ]);
    expect(previewOf(action.detail, changeLines(action))).toBe(comment);
    // A comment that belongs to no review is nobody's reply.
    expect(changeLines({ summary: "x", detail: { comment } })).toBeNull();
  });

  it("lists a purchase order's items, where it goes and its note", () => {
    const po = {
      lines: [
        {
          name: "Cube light",
          quantity: 40,
          unit_cost: eur(300),
          line_total: eur(12000),
          price_source: "stock.unit_cost",
        },
        { name: "Strip", quantity: 1, line_total: null },
        // A total with nothing behind it is no price (lib/purchasing/priced).
        { name: "Bulb", quantity: 2, unit_cost: eur(100), line_total: eur(200) },
      ],
      delivery_address: "1 High Street",
      note: "Call first",
    };
    const lines = changeLines({ summary: "x", detail: { po } });
    expect(lines?.map((l) => [l.line, l.after])).toEqual([
      ["Cube light", "40 units · €120.00"],
      ["Strip", "1 unit · price to be confirmed by the supplier"],
      ["Bulb", "2 units · price to be confirmed by the supplier"],
      ["Deliver to", "1 High Street"],
      ["Note", "Call first"],
    ]);
    // One item's amount alone would read as the whole order's.
    expect(previewOf({ po }, lines)).toMatch(/^Cube light: 40 units · €120\.00; Strip: 1 unit/);
  });

  it("never lists part of an order", () => {
    const po = { lines: [{ name: "Cube light", quantity: 40 }, { name: "Strip" }] };
    expect(changeLines({ summary: "x", detail: { po } })).toBeNull();
  });

  it("states a prepared payment's amount and account", () => {
    const detail = { payee: "Kovács Kft.", iban_masked: "HU42 … 0000", amount: eur(45000) };
    expect(changeLines({ summary: "x", detail })).toEqual([
      {
        line: "To pay",
        sub: "Kovács Kft. · HU42 … 0000",
        before: NOTHING_BEFORE,
        after: "€450.00",
      },
    ]);
    const more = { ...detail, reference: "INV-7", execution_date: "2026-12-30" };
    expect(changeLines({ summary: "x", detail: more })?.map((l) => [l.line, l.after])).toEqual([
      ["To pay", "€450.00"],
      ["Reference", "INV-7"],
      ["Pay on", "30 Dec 2026"],
    ]);
    expect(changeLines({ summary: "x", detail: { ...detail, amount: 450 } })).toBeNull();
  });
});
