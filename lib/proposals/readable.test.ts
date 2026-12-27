import { describe, expect, it } from "vitest";
import { PAYMENT_KIND } from "../payments/store";
import { changeLines } from "../../components/proposals/queue-model";
import { readableBy } from "./readable";

type Who = Parameters<typeof readableBy>[1];
const as = (role: string) => ({ role }) as unknown as Who;

const payment = {
  id: "p1",
  rejection_reason: "make it 45050, ref INV-7",
  change_request: null,
  action: {
    kind: PAYMENT_KIND,
    summary: "Prepare a payment to Kovács Kft. for your bank",
    detail: {
      payee: "Kovács Kft.",
      iban_masked: "HU•• •••• 0000",
      amount: { amount_minor: 45050, currency: "EUR" },
      reference: "INV-7",
      execution_date: "2026-12-30",
      sending: "Nothing is paid.",
    },
  },
  scenario: {
    assumptions: [{ statement: "the amount", value: { amount_minor: 45050, currency: "EUR" } }],
    base_case: { statement: "Approved, it waits." },
  },
};

describe("a payment's figures are the owner's to read", () => {
  it("leaves the owner's own view whole", () => {
    expect(readableBy(payment, as("owner"))).toBe(payment);
  });

  it("takes them out for a manager, a viewer and someone not signed in", () => {
    for (const who of [as("manager"), as("viewer"), null]) {
      const seen = readableBy(payment, who);
      expect(JSON.stringify(seen)).not.toMatch(/45050|0000|INV-7|2026-12-30/);
      expect(changeLines(seen.action)).toBeNull();
      expect(seen.action.summary).toBe(payment.action.summary);
      expect(seen.scenario.base_case).toEqual(payment.scenario.base_case);
    }
  });

  it("touches no other proposal", () => {
    const other = { ...payment, action: { ...payment.action, kind: "purchase_order" } };
    expect(readableBy(other, as("viewer"))).toBe(other);
  });
});
