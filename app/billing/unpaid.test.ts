// /billing after Stripe's page (D111): left without paying, it leads back to
// the plans; back from paying, it only waits, so nobody pays a second time.

import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const page = vi.hoisted(() => ({ status: "incomplete" }));
const sub = () => ({
  id: "s1",
  profile_id: "p1",
  tier: "watch",
  status: page.status,
  currency: "EUR",
  price_amount_minor: 4_900,
  billing_interval: "month",
  billing_country: "PT",
  current_period_end: null,
  cancel_at_period_end: false,
});
vi.mock("../../db", () => {
  const rows = {
    from: () => rows,
    where: () => rows,
    orderBy: () => rows,
    limit: async () => [sub()],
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
    waits: html.includes("Waiting for the first payment"),
    plans: html.includes('href="/pricing"'),
    card: html.includes("Update the card"),
  };
}

beforeEach(() => {
  page.status = "incomplete";
});

describe("/billing when the first payment isn't in", () => {
  it("leads back to the plans after Stripe's page was left, and has no card to update", async () => {
    expect(await shown("cancelled")).toEqual({ waits: true, plans: true, card: false });
    expect(await shown()).toEqual({ waits: true, plans: true, card: false });
  });

  it("only waits right after paying", async () => {
    expect(await shown("success")).toEqual({ waits: true, plans: false, card: false });
  });

  it("a running plan keeps its card, and doesn't offer the plans", async () => {
    page.status = "active";
    expect(await shown()).toEqual({ waits: false, plans: false, card: true });
  });
});
