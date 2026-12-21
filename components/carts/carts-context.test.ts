// With context (2026-11-30): when there is no fresh measure and nobody can
// be reminded, the screen says what the last read found and what opens
// reminders up; with a measure, or someone to remind, the measured screen stands.

import { describe, expect, it } from "vitest";
import type { CartsScreenView } from "../../app/api/carts/route";
import { cartsContext } from "./CartsScreen";

const base = (over: Partial<CartsScreenView> = {}): CartsScreenView =>
  ({
    applies: true,
    sources: [
      {
        label: "Shopify",
        read_at: "2026-11-19 20:01:04.193+03",
        carts: 64,
        shopper: "not_granted",
      },
    ],
    checkout_consent: { said_yes: 0, withdrawn: 0, differs: null },
    measure: { status: "refused", basis: "stale" },
    rule_of_thumb: { label: "ASSUMED", statement: "Rule of thumb.", low: 0.03, high: 0.1 },
    ...over,
  }) as unknown as CartsScreenView;

describe("the carts screen with context", () => {
  it("counts the carts, says what is missing, and puts the rule of thumb in orders", () => {
    expect(cartsContext(base())).toEqual({
      carts: 64,
      read_at: "2026-11-19 20:01:04.193+03",
      shopperBlocked: true,
      noConsent: true,
      stale: true,
      orders: { low: 2, high: 6 },
    });
  });

  it("leaves the measured screen alone, and needs carts and someone who can't be reminded", () => {
    expect(cartsContext(base({ measure: { status: "measured" } as never }))).toBeNull();
    expect(
      cartsContext(base({ sources: [{ label: "Shopify", read_at: null, carts: 0 }] })),
    ).toBeNull();
    expect(
      cartsContext(
        base({
          sources: [{ label: "Shopify", read_at: null, carts: 9, shopper: "read" }],
          checkout_consent: { said_yes: 4, withdrawn: 0, differs: null },
        }),
      ),
    ).toBeNull();
  });
});
