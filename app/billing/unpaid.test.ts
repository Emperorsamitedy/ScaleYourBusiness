// /billing after Stripe's page (D111): left without paying, there is no plan
// and the page leads to them; back from paying, it only waits, so nobody pays
// a second time.

import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const page = vi.hoisted(() => ({ rows: [] as Record<string, unknown>[] }));
/** A plan's row, as Stripe's page leaves it when it is only opened. */
const sub = (over: Record<string, unknown> = {}) => ({
  id: "s1",
  profile_id: "p1",
  tier: "watch",
  status: "incomplete",
  stripe_subscription_id: null,
  currency: "EUR",
  price_amount_minor: 4_900,
  billing_interval: "month",
  billing_country: "PT",
  current_period_end: null,
  cancel_at_period_end: false,
  ...over,
});
const running = { status: "active", stripe_subscription_id: "sub_1" };
vi.mock("../../db", () => {
  const rows = {
    from: () => rows,
    where: () => rows,
    orderBy: async () => page.rows,
  };
  return { db: { select: () => rows } };
});
vi.mock("../../lib/auth/access", () => ({ resolveAccess: async () => ({ profile_id: "p1" }) }));
vi.mock("../../lib/i18n/server", () => ({ requestLocale: async () => "en" }));
vi.mock("../../lib/profile/field-store", () => ({ readCurrentField: async () => null }));
vi.mock("../../lib/billing/guarantee-run", () => ({ guaranteeProgress: async () => null }));
vi.mock("../../lib/ledger/counter", () => ({ headlineCounter: async () => ({ verified: [] }) }));
vi.mock("../../lib/billing/plans", () => ({
  planPrices: async () => [],
  periodAmount: (amount: number) => amount,
}));
vi.mock("../../components/nav/BusinessKicker", () => ({ BusinessKicker: () => null }));

async function shown(checkout?: string) {
  const { default: BillingPage } = await import("./page");
  const html = renderToStaticMarkup(
    await BillingPage({ searchParams: Promise.resolve(checkout ? { checkout } : {}) }),
  );
  return {
    none: html.includes("No plan yet"),
    waits: html.includes("Waiting for the first payment"),
    plans: html.includes('href="/pricing"'),
    card: html.includes("Update the card"),
  };
}

beforeEach(() => {
  page.rows = [sub()];
});

const noPlan = { none: true, waits: false, plans: true, card: false };
const waiting = { none: false, waits: true, plans: false, card: false };
const plan = { none: false, waits: false, plans: false, card: true };

describe("/billing when the first payment isn't in", () => {
  it("Stripe's page opened and left is no plan, and the plans are one press away", async () => {
    expect(await shown("cancelled")).toEqual(noPlan);
    expect(await shown()).toEqual(noPlan);
  });

  it("only waits right after paying", async () => {
    expect(await shown("success")).toEqual(waiting);
  });

  it("waits while Stripe has the payment, and a refused card can go back to the plans", async () => {
    page.rows = [sub({ stripe_subscription_id: "sub_1" })];
    expect(await shown()).toEqual({ ...waiting, plans: true });
  });

  it("a running plan keeps its card, and doesn't offer the plans", async () => {
    page.rows = [sub(running)];
    expect(await shown()).toEqual(plan);
  });

  it("a page opened later and left never hides the plan they have", async () => {
    const left = sub({ id: "s2", tier: "act" });
    page.rows = [left, sub(running)];
    expect(await shown()).toEqual(plan);
    page.rows = [left, sub({ stripe_subscription_id: "sub_1" })];
    expect(await shown()).toEqual({ ...waiting, plans: true });
  });
});
