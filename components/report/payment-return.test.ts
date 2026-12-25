import { describe, expect, it } from "vitest";
import { paymentConfirmed, readStatus } from "./payment-return";

describe("back from Stripe", () => {
  it("is confirmed once the report exists, or the server says nothing is left to pay", () => {
    expect(paymentConfirmed({ status: 200 })).toBe(true);
    expect(paymentConfirmed({ status: 404, payment_required: false })).toBe(true);
  });

  it("fails: still to pay, a failed read and a read that doesn't say are not a confirmation", () => {
    expect(paymentConfirmed({ status: 404, payment_required: true })).toBe(false);
    expect(paymentConfirmed({ status: 500 })).toBe(false);
    expect(paymentConfirmed({ status: 401 })).toBe(false);
    expect(paymentConfirmed({ status: 404 })).toBe(false);
  });

  it("reads the server's answer, and survives one that isn't JSON", async () => {
    const missing = new Response(JSON.stringify({ payment_required: true }), { status: 404 });
    expect(await readStatus(missing)).toEqual({ status: 404, payment_required: true });
    expect(await readStatus(new Response("<html>", { status: 502 }))).toEqual({ status: 502 });
  });
});
