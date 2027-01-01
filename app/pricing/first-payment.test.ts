// The line under the plans page's intro (D111): a discount code is typed on
// Stripe's page, or the paid diagnosis comes off instead. Never both, and
// nothing for a visitor or a business that already has a plan.

import { createTranslator } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../messages/en.json";

const page = vi.hoisted(() => ({
  access: null as { profile_id: string } | null,
  offer: null as unknown,
  asked: [] as unknown[],
}));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: "pricing") =>
    createTranslator({ locale: "en", messages: en as never, namespace: namespace as never }),
}));
vi.mock("../../lib/auth/access", () => ({ resolveAccess: async () => page.access }));
vi.mock("../../lib/i18n/server", () => ({ requestLocale: async () => "en" }));
vi.mock("../../lib/profile/field-store", () => ({ readCurrentField: async () => null }));
vi.mock("../../lib/billing/plans", () => ({
  planPrices: async () =>
    [
      ["watch", 4_900],
      ["act", 14_900],
      ["autonomous", 29_900],
      ["extra_business", 2_900],
    ].map(([tier, monthly_minor]) => ({
      tier,
      monthly_minor,
      yearly_minor: Number(monthly_minor) * 10,
      currency: "EUR",
      ceiling: null,
      guarantee: tier === "autonomous",
    })),
}));
vi.mock("../../lib/billing/subscribe", () => ({
  firstPaymentOffer: async (...args: unknown[]) => {
    page.asked.push(args);
    return page.offer;
  },
}));

const CODE = "Have a discount code? You can enter it on the next page.";
const CREDIT = "The \u20ac49 you paid for your diagnosis comes off the first payment.";

async function text(): Promise<string> {
  const { default: PricingPage } = await import("./page");
  return renderToStaticMarkup(await PricingPage())
    .replace(/<[^>]+>/g, "\n")
    .replaceAll("&#x27;", "'");
}

beforeEach(() => {
  page.access = { profile_id: "p1" };
  page.offer = null;
  page.asked = [];
});

describe("/pricing says what comes off the first payment", () => {
  it("a discount code, where nothing else does", async () => {
    page.offer = { kind: "code" };
    const said = await text();
    expect(said).toContain(CODE);
    expect(said).not.toContain(CREDIT);
    expect(page.asked).toEqual([["p1", "EUR"]]);
  });

  it("the paid diagnosis, and that a code can't be added", async () => {
    page.offer = { kind: "credit", amount_minor: 4_900, currency: "EUR" };
    const said = await text();
    expect(said).toContain(`${CREDIT} A discount code can't be added on top.`);
    expect(said).not.toContain(CODE);
  });

  it("nothing where no plan can be started, and a visitor isn't looked up", async () => {
    for (const access of [{ profile_id: "p1" }, null]) {
      page.access = access;
      const said = await text();
      expect(said).not.toContain(CODE);
      expect(said).not.toContain(CREDIT);
    }
    expect(page.asked).toEqual([["p1", "EUR"]]);
  });
});
