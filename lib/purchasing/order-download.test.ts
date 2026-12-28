// TASKS-TEDI 129: a purchase order as an Excel document.

import { describe, expect, it } from "vitest";
import { wordsFor } from "../i18n/recipient";
import { orderDoc } from "./order-download";
import type { PurchaseOrder } from "./po";
import { poLine, poNumber, poTotals } from "./po";

const line = (name: string, cost: number | null, currency = "EUR") =>
  poLine(
    {
      key: `c:${name}`,
      name,
      suggested: 50,
      arithmetic: "x",
      unit_cost: cost === null ? null : { amount_minor: cost, currency },
      cost_basis: cost === null ? null : "measured",
      price_source: cost === null ? null : "stock.unit_cost",
    } as Parameters<typeof poLine>[0],
    null,
  );
const doc = async (lines: ReturnType<typeof line>[], locale: "en" | "de-DE" = "en") => {
  const po: PurchaseOrder = {
    number: poNumber(1),
    business: "Fernhill Ceramics",
    supplier: { id: "s", name: "Midland Clay", email: "orders@midland.test", email_field: "f" },
    lines,
    ...poTotals(lines),
    delivery_address: "Unit 4, Mill Lane",
    delivery_address_field: null,
    note: null,
    prepared_on: "2026-11-08",
  };
  return orderDoc({
    po,
    status: { kind: "approved" },
    words: await wordsFor(locale, "emails.purchaseOrder"),
    tr: (await wordsFor(locale, "exports")).t,
    now: new Date("2026-12-28T10:00:00Z"),
  });
};

describe("orderDoc", () => {
  it("prices each line exactly and totals the order", async () => {
    const d = await doc([line("Blue Mug", 981)]);
    expect(d.filename).toBe("PO-0001");
    expect(d.sections[0]!.rows[0]).toEqual([
      { kind: "text", text: "Blue Mug" },
      { kind: "number", value: 50, decimals: 0 },
      { kind: "money", amount_minor: 981, currency: "EUR" },
      { kind: "money", amount_minor: 49_050, currency: "EUR" },
    ]);
    expect(d.sections[0]!.total?.at(-1)).toEqual({
      kind: "money",
      amount_minor: 49_050,
      currency: "EUR",
    });
  });

  it("a line with no price is to be confirmed, and no total pretends to cover it", async () => {
    const d = await doc([line("Blue Mug", 980), line("Bowl", null)]);
    expect(d.sections[0]!.rows[1]!.slice(2)).toEqual([
      { kind: "gap", text: "to be confirmed" },
      { kind: "gap", text: "to be confirmed" },
    ]);
    expect(d.sections[0]!.total).toBeUndefined();
    expect(d.facts?.at(-1)).toEqual({
      label: "Price still to be confirmed",
      value: { kind: "gap", text: "1 line" },
    });
  });

  it("two currencies are two totals", async () => {
    const d = await doc([line("Blue Mug", 980), line("Bowl", 1_000, "HUF")]);
    expect(d.sections[0]!.total).toBeUndefined();
    expect(d.facts?.filter((f) => f.value.kind === "money")).toHaveLength(2);
  });

  it("is in the business's language", async () => {
    const d = await doc([line("Blue Mug", 980)], "de-DE");
    expect(d.sections[0]!.columns[0]!.label).not.toBe("Item");
    expect(d.facts?.some((f) => f.label === "Lieferadresse")).toBe(true);
  });
});
