// P2-14..16 — the Shopify connector, against a recorded-shape Shopify.
//
// No network and no Shopify store: providers/shopify-fake.ts implements the
// token exchange and the read queries the connector sends, including
// Shopify's rule that orders older than 60 days are hidden without
// read_all_orders. What these tests hold:
//
//   · READ-ONLY, PROVEN. Shopify reports a token's scopes, so a write scope
//     is refused for real; every request is the token exchange or a fixed
//     read query to the store's own myshopify.com host; and the source
//     contains no other kind of document.
//   · THE ADDRESS GUARD. Nothing is ever sent to a host that isn't a
//     *.myshopify.com store.
//   · THE ARITHMETIC. Refunds netted, cancelled and test orders excluded,
//     UTC days, currencies apart, units per product.
//   · HISTORY AND SYNC. 60 days or a year depending on the scope, pages
//     and nested line items followed, the last 30 days re-read.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { Observation, Provider, PullPage } from "./provider";
import { ProviderError } from "./provider";
import { parseServer } from "../../components/connections/server-words";
import { refusedAt } from "../../components/connections/fix";
import type { ShopifyOrder } from "./providers/shopify";
import {
  SHOPIFY_API_VERSION,
  SHOPIFY_DEFAULT_HISTORY_DAYS,
  SHOPIFY_FULL_HISTORY_DAYS,
  SHOPIFY_MAX_ATTEMPTS,
  SHOPIFY_QUERIES,
  marketingSearch,
  ordersProtected,
  SHOPIFY_REREAD_DAYS,
  aggregateOrders,
  createShopifyProvider,
  parsePricedProduct,
  parseShopifyCredential,
  shopHost,
  shopifyExtraScopes,
} from "./providers/shopify";
import type { FakeShopify, FakeShopifyOptions } from "./providers/shopify-fake";
import {
  FAKE_SHOPIFY_CREDENTIAL,
  FAKE_SHOPIFY_SECRET,
  FAKE_TOKEN,
  fakeShopify,
  shopOrder,
  shopifyJson,
} from "./providers/shopify-fake";
import { ScopeViolationError, verifyGrantedScopes } from "./scopes";

const NOW = new Date("2026-09-14T12:00:00Z");
const P1 = "gid://shopify/Product/1";
const P2 = "gid://shopify/Product/2";

function shopify(
  options: FakeShopifyOptions = {},
  sleeps: number[] = [],
): { fake: FakeShopify; provider: Provider } {
  const fake = fakeShopify({ now: NOW, ...options });
  const provider = createShopifyProvider({
    fetch: fake.fetch,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
  });
  return { fake, provider };
}

async function runToDone(provider: Provider, cursor: string | null = null): Promise<PullPage[]> {
  const pages: PullPage[] = [];
  let at = cursor;
  for (let i = 0; i < 100; i += 1) {
    const page = await provider.pull(FAKE_SHOPIFY_SECRET, at, NOW);
    pages.push(page);
    at = page.cursor;
    if (page.done) break;
  }
  return pages;
}

const revenueOf = (obs: readonly Observation[], currency: string): number =>
  obs
    .filter((o) => o.metric_key === "revenue.daily" && o.dimensions.currency === currency)
    .reduce((sum, o) => sum + (o.value_minor ?? 0), 0);

const ordersOf = (obs: readonly Observation[]): number =>
  obs.filter((o) => o.metric_key === "orders.daily").reduce((s, o) => s + (o.value_num ?? 0), 0);

const unitsOf = (obs: readonly Observation[], ref: string): number =>
  obs
    .filter((o) => o.metric_key === "units.daily" && o.dimensions.product_ref === ref)
    .reduce((s, o) => s + (o.value_num ?? 0), 0);

const orderDays = (obs: readonly Observation[]): string[] =>
  obs.filter((o) => o.metric_key === "orders.daily").map((o) => o.period_date);

const secretWith = (overrides: Record<string, string>): string =>
  JSON.stringify({ ...FAKE_SHOPIFY_CREDENTIAL, ...overrides });

describe("P2-14 — the credential and the address guard", () => {
  it("normalises the store address someone might paste", () => {
    expect(
      parseShopifyCredential(secretWith({ shop: " https://Ember-Oak.myshopify.com/admin/orders " }))
        .shop,
    ).toBe("ember-oak.myshopify.com");
  });

  it("takes the address in every form a person types (TASKS-TEDI 91)", () => {
    for (const typed of [
      "ember-oak",
      "Ember-Oak.myshopify.com",
      "https://ember-oak.myshopify.com/",
      "http://www.ember-oak.myshopify.com/admin?x=1",
      "ember-oak.myshopify.com:443",
      "ember-oak.myshopify.com.",
      "ember-oak.myshopify",
      "https://admin.shopify.com/store/ember-oak/settings/domains",
      "admin.shopify.com/store/ember-oak",
    ]) {
      expect(shopHost(typed), typed).toBe("ember-oak.myshopify.com");
      expect(parseShopifyCredential(secretWith({ shop: typed })).shop, typed).toBe(
        "ember-oak.myshopify.com",
      );
    }
    // Shopify alone knows which store a custom domain is, so it is refused with where to look.
    expect(() => parseShopifyCredential(secretWith({ shop: "https://emberoak.com" }))).toThrow(
      /ends in \.myshopify\.com.*Settings, then Domains/,
    );
  });

  it("refuses every address that isn't a myshopify.com store", () => {
    for (const shop of [
      "evil.com",
      "ember-oak.myshopify.com.evil.com",
      "localhost:3000/x.myshopify.com",
      "169.254.169.254",
      "evil.com/ember-oak.myshopify.com",
      "evil.com#ember-oak.myshopify.com",
      "x@evil.com",
      "admin.shopify.com",
      "myshopify.com",
      "Ember Oak",
      "",
    ]) {
      if (shop.startsWith("localhost")) {
        // A bare name is only ever a store's name on Shopify, never a host of its own.
        expect(shopHost(shop)).toBe("localhost.myshopify.com");
        continue;
      }
      expect(() => parseShopifyCredential(secretWith({ shop })), shop).toThrow(/myshopify\.com/);
    }
  });

  it("refuses a missing client ID or secret, and anything that isn't the three fields", () => {
    expect(() => parseShopifyCredential(secretWith({ client_secret: " " }))).toThrow(
      /client ID and the client secret/,
    );
    expect(() => parseShopifyCredential("shpat_just_a_token")).toThrow(ProviderError);
  });

  it("an address that fails the guard sends no request at all", async () => {
    const { fake, provider } = shopify();
    await expect(provider.connect(secretWith({ shop: "evil.com" }))).rejects.toThrow(ProviderError);
    await expect(provider.pull(secretWith({ shop: "evil.com" }), null, NOW)).rejects.toThrow(
      ProviderError,
    );
    expect(fake.calls).toHaveLength(0);
  });
});

describe("P2-14 — connecting reads the real scopes", () => {
  it("exchanges the client credentials, reads the installation's scopes, then one order", async () => {
    const { fake, provider } = shopify();
    const result = await provider.connect(FAKE_SHOPIFY_SECRET);

    expect(result.granted_scopes).toEqual(["read_orders", "read_products"]);
    expect(fake.calls.map((c) => c.url.pathname)).toEqual([
      "/admin/oauth/access_token",
      `/admin/api/${SHOPIFY_API_VERSION}/graphql.json`,
      `/admin/api/${SHOPIFY_API_VERSION}/graphql.json`,
    ]);
    const form = new URLSearchParams(fake.calls[0]?.init.body);
    expect(form.get("grant_type")).toBe("client_credentials");
    expect(fake.calls[1]?.query).toBe(SHOPIFY_QUERIES.access_scopes);
    // An empty shop has none to give, and that is a read that worked.
    expect(fake.calls[2]?.query).toBe(SHOPIFY_QUERIES.orders);
    expect(JSON.parse(fake.calls[2]!.init.body)).toMatchObject({
      variables: { first: 1, lineItems: 1 },
    });
  });

  it("an app that may not read orders yet isn't connected: the refusal says what to press", async () => {
    const notYet = {
      data: null,
      errors: [
        {
          message:
            "This app is not approved to access the Order object. See https://shopify.dev/docs/apps/launch/protected-customer-data for more details.",
          extensions: { code: "ACCESS_DENIED" },
        },
      ],
    };
    const respond = (call: { query: string | null }) =>
      call.query?.startsWith("query Orders") ? shopifyJson(200, notYet) : null;
    const pasted = await shopify({ respond })
      .provider.connect(FAKE_SHOPIFY_SECRET)
      .catch((e: unknown) => e);
    expect(refusedAt((pasted as Error).message)).toBe("customer_data");
    // A sign-in can't be typed again: it is kept, with the same sentence as what it waits for.
    const held = JSON.stringify({
      via: "one_button",
      access_token: FAKE_TOKEN,
      refresh_token: "r",
      obtained_at: "2026-12-01T00:00:00Z",
      expires_at: "2099-01-01T00:00:00Z",
      shop: "ember-oak.myshopify.com",
      scope: "read_orders,read_products",
    });
    expect(await shopify({ respond }).provider.connect(held)).toEqual({
      granted_scopes: ["read_orders", "read_products"],
      waiting: (pasted as Error).message,
    });
  });

  it("an app that may do more than read is not used to read anything", async () => {
    const { fake, provider } = shopify({
      scopes: ["read_orders", "read_products", "write_orders"],
    });
    await provider.connect(FAKE_SHOPIFY_SECRET);
    expect(fake.calls.some((c) => c.query === SHOPIFY_QUERIES.orders)).toBe(false);
  });

  it("says what the app may do now, with a new token each time", async () => {
    const scopes = ["read_orders", "read_products"];
    const { fake, provider } = shopify({ scopes });
    expect(await provider.scopesHeld!(FAKE_SHOPIFY_SECRET)).toEqual(scopes);
    scopes.push("write_products");
    expect(await provider.scopesHeld!(FAKE_SHOPIFY_SECRET)).toContain("write_products");
    expect(fake.calls.filter((c) => c.url.pathname.endsWith("access_token"))).toHaveLength(2);
    // Said on a connection that stands: the press after it is Read now.
    expect(parseServer(shopifyExtraScopes(["write_products"], true))).toEqual({
      key: "said.source.shopifyExtraNow",
      values: { provider: "shopify", extra: "write_products" },
    });
    expect(refusedAt(`ProviderError: ${shopifyExtraScopes(["write_products"], true)}`)).toBe(
      "permissions",
    );
  });

  it("reports read_all_orders when Shopify granted it", async () => {
    const { provider } = shopify({ scopes: ["read_orders", "read_products", "read_all_orders"] });
    expect((await provider.connect(FAKE_SHOPIFY_SECRET)).granted_scopes).toContain(
      "read_all_orders",
    );
  });

  it("refuses an app that is missing a required read, naming it", async () => {
    const { provider } = shopify({ scopes: ["read_orders"] });
    await expect(provider.connect(FAKE_SHOPIFY_SECRET)).rejects.toThrow(/needs read_products/);
  });

  it("RULE 9, FOR REAL: an app with a write scope is refused by the registry check", async () => {
    const { provider } = shopify({ scopes: ["read_orders", "read_products", "write_orders"] });
    const { granted_scopes } = await provider.connect(FAKE_SHOPIFY_SECRET);
    expect(granted_scopes).toContain("write_orders");
    expect(() => verifyGrantedScopes("shopify", granted_scopes)).toThrow(ScopeViolationError);
  });

  it("an app with an unrelated extra read scope is refused too", async () => {
    const { provider } = shopify({ scopes: ["read_orders", "read_products", "read_themes"] });
    const { granted_scopes } = await provider.connect(FAKE_SHOPIFY_SECRET);
    expect(() => verifyGrantedScopes("shopify", granted_scopes)).toThrow(/read_themes/);
  });

  // I-47b (2026-10-30): read_customers is optional, like read_all_orders.
  it("accepts the optional read_customers, and connects without it", async () => {
    const withIt = shopify({ scopes: ["read_orders", "read_products", "read_customers"] });
    const granted = (await withIt.provider.connect(FAKE_SHOPIFY_SECRET)).granted_scopes;
    expect(granted).toContain("read_customers");
    expect(() => verifyGrantedScopes("shopify", granted)).not.toThrow();
    const without = shopify();
    const plain = (await without.provider.connect(FAKE_SHOPIFY_SECRET)).granted_scopes;
    expect(() => verifyGrantedScopes("shopify", plain)).not.toThrow();
  });

  it("wrong credentials are reported as not accepted, and the error never repeats the secret", async () => {
    const { provider } = shopify();
    try {
      await provider.connect(secretWith({ client_secret: "shpss_wrong" }));
      expect.unreachable("should have thrown");
    } catch (error) {
      expect((error as Error).message).toMatch(/wasn't accepted\. Copy both again/);
      expect((error as Error).message).not.toContain("shpss_");
    }
  });

  it("each reason Shopify gives has its own next step, as JSON or as a page (TASKS-TEDI 91)", async () => {
    const reasons: [number, string, RegExp, string][] = [
      [400, "app_not_installed", /isn't installed on this store.*Install app/, "NotInstalled"],
      [400, "shop_not_permitted", /different Shopify organizations/, "OtherOrg"],
      [400, "application_cannot_be_found", /no app has this client ID/, "UnknownApp"],
      [400, "something_new", /wasn't accepted\. Copy both again/, "Rejected"],
      [404, "Not Found", /no store at this address/, "NoStore"],
    ];
    for (const [status, code, says, key] of reasons) {
      const secretInIt = `${code}: api_key ${FAKE_SHOPIFY_CREDENTIAL.client_id}`;
      for (const response of [
        shopifyJson(status, { error: code, error_description: secretInIt }),
        {
          status,
          json: () => Promise.reject(new SyntaxError("a page")),
          text: async () => `<html><body>Oauth error ${secretInIt}</body></html>`,
        },
      ]) {
        const { provider } = shopify({ respond: () => response });
        const error = await provider.connect(FAKE_SHOPIFY_SECRET).catch((e: unknown) => e);
        expect(error, code).toBeInstanceOf(ProviderError);
        const { message } = error as Error;
        expect(message, code).toMatch(says);
        expect(message, code).not.toContain(FAKE_SHOPIFY_CREDENTIAL.client_id);
        // …and the screen can say it in the reader's language.
        expect(parseServer(message)?.key, code).toBe(`said.source.shopify${key}`);
      }
    }
  });

  it("a permission taken off after connecting is named in our words, not Shopify's", async () => {
    const denied = {
      data: null,
      errors: [
        {
          message: "Access denied for orders field. Required access: `read_orders` access scope.",
          extensions: { code: "ACCESS_DENIED" },
        },
      ],
    };
    const { provider } = shopify({
      respond: (call) => (call.query?.startsWith("query Orders") ? shopifyJson(200, denied) : null),
    });
    const error = await provider.pull(FAKE_SHOPIFY_SECRET, null, NOW).catch((e: unknown) => e);
    expect(parseServer((error as Error).message)?.key).toBe("said.source.shopifyMissing");
  });

  it("orders kept back as protected data have their own refusal, at the step that asks for them", async () => {
    const refusal = (what: string) => ({
      data: null,
      errors: [
        {
          message: `This app is not approved to access the ${what} object. See https://shopify.dev/docs/apps/launch/protected-customer-data for more details.`,
          extensions: { code: "ACCESS_DENIED" },
        },
      ],
    });
    const page = "[API] This app is not approved to access endpoints with protected customer data.";
    for (const answer of [
      shopifyJson(200, refusal("Order")),
      { status: 403, json: async () => ({ errors: page }), text: async () => page },
    ]) {
      const { provider } = shopify({
        respond: (call) => (call.query?.startsWith("query Orders") ? answer : null),
      });
      const error = await provider.pull(FAKE_SHOPIFY_SECRET, null, NOW).catch((e: unknown) => e);
      const { message } = error as Error;
      expect(parseServer(message)?.key).toBe("said.source.shopifyProtected");
      expect(refusedAt(`ProviderError: ${message}`)).toBe("customer_data");
    }
    // A plain 403 is still a missing permission, and a customer kept back is not an order.
    const { provider } = shopify({
      respond: (call) => (call.query?.startsWith("query Orders") ? shopifyJson(403, {}) : null),
    });
    const plain = await provider.pull(FAKE_SHOPIFY_SECRET, null, NOW).catch((e: unknown) => e);
    expect(refusedAt((plain as Error).message)).toBe("permissions");
    expect(ordersProtected(refusal("Order").errors[0]!.message)).toBe(true);
    expect(ordersProtected(refusal("Customer").errors[0]!.message)).toBe(false);
    expect(ordersProtected("Access denied for customer field. Required access: x")).toBe(false);
  });

  it("Shopify being down is not called a wrong secret", async () => {
    const { provider } = shopify({ respond: () => shopifyJson(503, {}) });
    await expect(provider.connect(FAKE_SHOPIFY_SECRET)).rejects.toThrow(/status 503/);
  });

  it("missing and extra permissions say where to change them, in every language", async () => {
    const { provider } = shopify({ scopes: ["read_customers"] });
    const error = await provider.connect(FAKE_SHOPIFY_SECRET).catch((e: unknown) => e);
    expect(parseServer((error as Error).message)).toEqual({
      key: "said.source.shopifyNeeds",
      values: { provider: "shopify", missing: "read_orders, read_products" },
    });
    expect(parseServer(shopifyExtraScopes(["write_orders", "read_themes"]))).toEqual({
      key: "said.source.shopifyExtra",
      values: { provider: "shopify", extra: "write_orders, read_themes" },
    });
  });
});

describe("rule 9 — the connector can only read", () => {
  it("every request is the token exchange or a registered read query, to the store itself", async () => {
    const { fake, provider } = shopify({
      scopes: ["read_orders", "read_products", "read_all_orders"],
      orders: [shopOrder("2026-03-01T10:00:00Z", "40.00", [{ quantity: 1, productId: P1 }])],
      products: [{ id: P1, title: "Candle", status: "ACTIVE" }],
    });
    await provider.connect(FAKE_SHOPIFY_SECRET);
    await runToDone(provider);
    await provider.listProducts?.(FAKE_SHOPIFY_SECRET);
    await provider.listPriced?.(FAKE_SHOPIFY_SECRET, { currency: null }, 500);
    await provider.readStock?.(FAKE_SHOPIFY_SECRET, NOW, { currency: null });
    await provider.readAbandonedCheckouts?.(FAKE_SHOPIFY_SECRET, NOW, 60);

    const queries: string[] = Object.values(SHOPIFY_QUERIES);
    expect(fake.calls.length).toBeGreaterThan(10);
    for (const call of fake.calls) {
      expect(call.url.host).toBe(FAKE_SHOPIFY_CREDENTIAL.shop);
      if (call.url.pathname === "/admin/oauth/access_token") continue;
      expect(call.url.pathname).toBe(`/admin/api/${SHOPIFY_API_VERSION}/graphql.json`);
      expect(queries).toContain(call.query);
    }
  });

  it("THE BUILD GATE: the source sends only read queries", () => {
    const source = readFileSync(
      fileURLToPath(new URL("./providers/shopify.ts", import.meta.url)),
      "utf8",
    );
    expect(source).not.toMatch(/mutation/i);
    for (const document of Object.values(SHOPIFY_QUERIES)) {
      expect(document.startsWith("query ")).toBe(true);
    }
    const methods = [...source.matchAll(/method:\s*([^,;\n}]+)/g)].map((m) => m[1]?.trim());
    expect(methods.length).toBeGreaterThan(0);
    for (const method of methods) expect(['"POST"', "init.method"]).toContain(method);
  });

  it("THE LIST: these documents and no others (idea 47 added abandoned_checkouts, I-47b its shoppers twin, review 2026-11-01 the re-check, TASKS-TEDI 50 the priced list)", () => {
    expect(Object.keys(SHOPIFY_QUERIES)).toEqual([
      "access_scopes",
      "orders",
      "order_line_items",
      "products",
      "priced_products",
      "stock",
      "abandoned_checkouts",
      "abandoned_checkouts_shoppers",
      "customer_marketing",
    ]);
  });
});

// Review 2026-11-01: the re-check of contacts made from a checkout.
describe("the marketing re-check", () => {
  it("asks by exact address, ten at a time, and leaves out one it can't quote", () => {
    expect(marketingSearch(["a@x.com", "b@x.com"])).toBe('email:"a@x.com" OR email:"b@x.com"');
    expect(marketingSearch(['bad"q@x.com', "c@x.com"])).toBe('email:"c@x.com"');
    expect(marketingSearch([])).toBe("");
  });

  it("reads only the addresses asked about, and says when it may not", async () => {
    const withIt = shopify({
      scopes: ["read_orders", "read_products", "read_customers"],
      customers: [
        {
          email: "a@example.com",
          marketingState: "UNSUBSCRIBED",
          marketingUpdatedAt: "2026-10-01T00:00:00Z",
        },
        { email: "z@example.com", marketingState: "SUBSCRIBED" },
      ],
    });
    const many = Array.from({ length: 25 }, (_, i) => `n${i}@example.com`);
    const read = await withIt.provider.readMarketingStates!(FAKE_SHOPIFY_SECRET, [
      "A@example.com",
      ...many,
    ]);
    expect(read).toEqual({
      kind: "read",
      states: [
        {
          email: "a@example.com",
          state: "UNSUBSCRIBED",
          updated_at: "2026-10-01T00:00:00Z",
          opt_in_level: null,
        },
      ],
    });
    expect(
      withIt.fake.calls.filter((c) => c.query === SHOPIFY_QUERIES.customer_marketing),
    ).toHaveLength(3);

    const without = shopify();
    expect(
      await without.provider.readMarketingStates!(FAKE_SHOPIFY_SECRET, ["a@example.com"]),
    ).toEqual({ kind: "not_granted" });
    const withheld = shopify({
      scopes: ["read_orders", "read_products", "read_customers"],
      customerDataWithheld: true,
    });
    expect(
      await withheld.provider.readMarketingStates!(FAKE_SHOPIFY_SECRET, ["a@example.com"]),
    ).toEqual({ kind: "refused" });
  });
});

describe("P2-16 — the arithmetic", () => {
  const order = (overrides: Partial<ShopifyOrder>): ShopifyOrder => ({
    id: `o-${Math.random()}`,
    createdAt: "2026-09-01T09:00:00Z",
    cancelledAt: null,
    test: false,
    total: "0.00",
    refunded: "0.00",
    currency: "EUR",
    lines: [],
    ...overrides,
  });
  const start = new Date("2026-09-01T00:00:00Z");
  const end = new Date("2026-09-03T00:00:00Z");
  const obs = aggregateOrders(
    [
      order({
        total: "100.00",
        lines: [
          { quantity: 2, productRef: P1 },
          { quantity: 1, productRef: P2 },
        ],
      }),
      order({
        createdAt: "2026-09-01T10:00:00Z",
        total: "50.00",
        refunded: "20.00",
        lines: [{ quantity: 1, productRef: P1 }],
      }),
      order({
        createdAt: "2026-09-01T11:00:00Z",
        total: "999.00",
        cancelledAt: "2026-09-01T12:00:00Z",
      }),
      order({ createdAt: "2026-09-01T12:00:00Z", total: "999.00", test: true }),
      order({
        createdAt: "2026-09-01T23:59:59Z",
        total: "10.00",
        currency: "USD",
        lines: [{ quantity: 1, productRef: null }],
      }),
      order({
        createdAt: "2026-09-02T00:00:00Z",
        total: "30.00",
        refunded: "30.00",
        lines: [{ quantity: 0, productRef: P2 }],
      }),
    ],
    start,
    end,
    NOW.toISOString(),
  );
  const find = (metric: string, day: string, dims: Record<string, string> = {}) =>
    obs.find(
      (o) =>
        o.metric_key === metric &&
        o.period_date === day &&
        o.dimensions.currency === dims["currency"] &&
        o.dimensions.product_ref === dims["product_ref"],
    );

  it("nets refunds, and ignores cancelled and test orders", () => {
    expect(find("revenue.daily", "2026-09-01", { currency: "EUR" })?.value_minor).toBe(
      10_000 + 3_000,
    );
    expect(find("revenue.daily", "2026-09-02", { currency: "EUR" })?.value_minor).toBe(0);
  });

  it("counts orders, including a fully refunded one, and keeps currencies apart", () => {
    expect(find("orders.daily", "2026-09-01")?.value_num).toBe(3);
    expect(find("orders.daily", "2026-09-02")?.value_num).toBe(1);
    expect(find("revenue.daily", "2026-09-01", { currency: "USD" })?.value_minor).toBe(1_000);
  });

  it("sums units per product from current quantities, skipping custom lines and refunded units", () => {
    expect(find("units.daily", "2026-09-01", { product_ref: P1 })?.value_num).toBe(3);
    expect(find("units.daily", "2026-09-01", { product_ref: P2 })?.value_num).toBe(1);
    expect(find("units.daily", "2026-09-02", { product_ref: P2 })).toBeUndefined();
  });

  it("emits zero days for revenue and orders", () => {
    expect(orderDays(obs)).toEqual(["2026-09-01", "2026-09-02", "2026-09-03"]);
    expect(find("orders.daily", "2026-09-03")?.value_num).toBe(0);
  });

  it("P2-27: the same orders per UTC hour, netted, cancelled and test orders left out", () => {
    const hour = (metric: string, h: string, currency?: string) =>
      obs.find(
        (o) =>
          o.metric_key === metric &&
          o.period_date === "2026-09-01" &&
          o.dimensions.hour_utc === h &&
          o.dimensions.currency === currency,
      );
    expect(hour("revenue.hourly", "09", "EUR")?.value_minor).toBe(10_000);
    expect(hour("revenue.hourly", "10", "EUR")?.value_minor).toBe(3_000);
    expect(hour("revenue.hourly", "11", "EUR")).toBeUndefined(); // cancelled
    expect(hour("revenue.hourly", "12", "EUR")).toBeUndefined(); // test
    expect(hour("revenue.hourly", "23", "USD")?.value_minor).toBe(1_000);
    expect(hour("orders.hourly", "09")?.value_num).toBe(1);
    // A fully refunded order is still an order; its revenue nets to nothing.
    const refunded = obs.filter(
      (o) => o.period_date === "2026-09-02" && o.dimensions.hour_utc === "00",
    );
    expect(refunded.map((o) => o.metric_key)).toEqual(["orders.hourly"]);
  });

  // Audit 2026-12-20, S3: a store created on 2 Dec read "zero sales" for
  // the days before it existed, and the monthly figure counted them.
  it("S3: no observation for a day before the shop existed — a gap, not a zero", () => {
    const opened = aggregateOrders([], start, end, "x", new Date("2026-09-02T15:30:00Z"));
    expect(orderDays(opened)).toEqual(["2026-09-02", "2026-09-03"]);
    expect(opened.some((o) => o.period_date === "2026-09-01")).toBe(false);
  });

  it("S3: without the opening day every day is read, as before", () => {
    expect(orderDays(aggregateOrders([], start, end, "x", null))).toEqual([
      "2026-09-01",
      "2026-09-02",
      "2026-09-03",
    ]);
  });

  it("an amount more precise than the currency is an error naming the order, not a rounding", () => {
    expect(() =>
      aggregateOrders([order({ id: "gid://shopify/Order/9", total: "10.005" })], start, end, "x"),
    ).toThrow(/gid:\/\/shopify\/Order\/9/);
  });
});

describe("P2-16 — history and sync", () => {
  it("without read_all_orders, the backfill reads exactly the 60 days Shopify shows", async () => {
    const { provider } = shopify({
      orders: [
        shopOrder("2026-06-01T10:00:00Z", "500.00"), // older than 60 days: hidden
        shopOrder("2026-09-01T10:00:00Z", "40.00"),
      ],
    });
    const pages = await runToDone(provider);
    const all = pages.flatMap((p) => p.observations);
    const days = orderDays(all);

    expect(days).toHaveLength(SHOPIFY_DEFAULT_HISTORY_DAYS);
    expect(days[0]).toBe("2026-07-16");
    expect(days.at(-1)).toBe("2026-09-13");
    expect(revenueOf(all, "EUR")).toBe(4_000);
    expect(pages.at(-1)).toMatchObject({ cursor: "2026-09-13", done: true });
  });

  it("S3: the backfill starts at the day the shop was created, read beside the orders", async () => {
    const { provider } = shopify({
      shopCreatedAt: "2026-09-02T08:00:00Z",
      orders: [shopOrder("2026-09-10T10:00:00Z", "40.00")],
    });
    const days = orderDays((await runToDone(provider)).flatMap((p) => p.observations));
    expect(days[0]).toBe("2026-09-02");
    expect(days.at(-1)).toBe("2026-09-13");
    expect(days).toHaveLength(12);
  });

  it("with read_all_orders, it reads a full year", async () => {
    const { provider } = shopify({
      scopes: ["read_orders", "read_products", "read_all_orders"],
      orders: [
        shopOrder("2026-01-10T10:00:00Z", "500.00"),
        shopOrder("2026-09-01T10:00:00Z", "40.00"),
      ],
    });
    const all = (await runToDone(provider)).flatMap((p) => p.observations);
    expect(orderDays(all)).toHaveLength(SHOPIFY_FULL_HISTORY_DAYS);
    expect(revenueOf(all, "EUR")).toBe(54_000);
  });

  it("follows order pages and nested line item pages", async () => {
    const busy = Array.from({ length: 120 }, (_, i) =>
      shopOrder(`2026-09-10T${String(i % 24).padStart(2, "0")}:00:00Z`, "10.00", [
        { quantity: 1, productId: P1 },
      ]),
    );
    const big = shopOrder(
      "2026-09-11T10:00:00Z",
      "200.00",
      Array.from({ length: 20 }, () => ({ quantity: 1, productId: P2 })),
    );
    const { fake, provider } = shopify({ orders: [...busy, big] });
    const all = (await runToDone(provider)).flatMap((p) => p.observations);

    expect(ordersOf(all)).toBe(121);
    expect(unitsOf(all, P1)).toBe(120);
    expect(unitsOf(all, P2)).toBe(20);
    expect(fake.calls.filter((c) => c.query === SHOPIFY_QUERIES.orders).length).toBeGreaterThan(2);
    expect(fake.calls.some((c) => c.query === SHOPIFY_QUERIES.order_line_items)).toBe(true);
  });

  it("a daily run re-reads the last 30 days, so a late refund is picked up", async () => {
    const { fake, provider } = shopify({ orders: [shopOrder("2026-09-01T10:00:00Z", "80.00")] });
    await runToDone(provider);

    const target = fake.orders[0];
    if (target) target.refunded = "30.00";

    const page = await provider.pull(FAKE_SHOPIFY_SECRET, "2026-09-12", NOW);
    expect(orderDays(page.observations)).toHaveLength(SHOPIFY_REREAD_DAYS);
    expect(page).toMatchObject({ cursor: "2026-09-13", done: true });
    expect(revenueOf(page.observations, "EUR")).toBe(5_000);
  });

  it("reuses the 24-hour token instead of exchanging on every call", async () => {
    const { fake, provider } = shopify();
    await provider.connect(FAKE_SHOPIFY_SECRET);
    await runToDone(provider);
    expect(fake.calls.filter((c) => c.url.pathname === "/admin/oauth/access_token")).toHaveLength(
      1,
    );
  });
});

describe("a permission given after connecting (TASKS-TEDI 159)", () => {
  it("is seen at once by a read that forgot the kept token, and not before", async () => {
    const scopes = ["read_orders", "read_products"];
    const { provider } = shopify({ scopes });
    const shopper = async () =>
      (await provider.readAbandonedCheckouts!(FAKE_SHOPIFY_SECRET, NOW, 60)).shopper;
    await provider.connect(FAKE_SHOPIFY_SECRET);
    scopes.push("read_customers");
    expect(await shopper()).toBe("not_granted");
    provider.forget!(FAKE_SHOPIFY_SECRET);
    expect(await shopper()).toBe("read");
  });
});

describe("retries are capped", () => {
  const throttled = () =>
    shopifyJson(200, { errors: [{ message: "Throttled", extensions: { code: "THROTTLED" } }] });

  it("a throttled query is retried with backoff, then succeeds", async () => {
    const sleeps: number[] = [];
    const { provider } = shopify(
      { respond: (call, n) => (call.query && n === 2 ? throttled() : null) },
      sleeps,
    );
    await expect(provider.connect(FAKE_SHOPIFY_SECRET)).resolves.toBeDefined();
    expect(sleeps).toHaveLength(1);
  });

  it("persistent throttling fails after the attempt cap", async () => {
    const { fake, provider } = shopify({ respond: (call) => (call.query ? throttled() : null) });
    await expect(provider.connect(FAKE_SHOPIFY_SECRET)).rejects.toThrow(/still throttled/);
    expect(fake.calls.filter((c) => c.query !== null)).toHaveLength(SHOPIFY_MAX_ATTEMPTS);
  });

  it("an expired token is exchanged again once", async () => {
    let rejected = false;
    const { fake, provider } = shopify({
      respond: (call) => {
        if (call.query !== null && !rejected) {
          rejected = true;
          return shopifyJson(401, { errors: "expired" });
        }
        return null;
      },
    });
    await expect(provider.connect(FAKE_SHOPIFY_SECRET)).resolves.toBeDefined();
    expect(fake.calls.filter((c) => c.url.pathname === "/admin/oauth/access_token")).toHaveLength(
      2,
    );
  });
});

describe("P2-15 — listing products", () => {
  it("returns every product across pages, with the id observations carry", async () => {
    const products = Array.from({ length: 260 }, (_, i) => ({
      id: `gid://shopify/Product/${i + 1}`,
      title: `Product ${i + 1}`,
      status: "ACTIVE",
    }));
    const { provider } = shopify({ products });
    const listed = (await provider.listProducts?.(FAKE_SHOPIFY_SECRET)) ?? [];
    expect(listed).toHaveLength(260);
    expect(listed[0]).toEqual({
      ref: "gid://shopify/Product/1",
      title: "Product 1",
      status: "ACTIVE",
    });
  });

  it("TASKS-TEDI 50: with prices, no more than asked for", async () => {
    const products = Array.from({ length: 120 }, (_, i) => ({
      id: `gid://shopify/Product/${i + 1}`,
      title: `Product ${i + 1}`,
      status: "ACTIVE",
    }));
    const { provider } = shopify({ products });
    const list = (max: number) =>
      provider.listPriced!(FAKE_SHOPIFY_SECRET, { currency: null }, max);
    expect(await list(70)).toHaveLength(70);
    const all = await list(500);
    expect(all).toHaveLength(120);
    expect(all[0]).toMatchObject({ price: { amount_minor: 1050, currency: "EUR" }, from: true });
    expect(all[1]).toMatchObject({ price: { amount_minor: 1150, currency: "EUR" }, from: false });
  });

  it("TASKS-TEDI 50: a price that isn't clear is left out, a nameless product refused", () => {
    const priced = (amount: unknown, currencyCode: unknown) =>
      parsePricedProduct({
        id: "1",
        title: "Mug",
        priceRangeV2: { minVariantPrice: { amount, currencyCode }, maxVariantPrice: { amount } },
      }).price;
    expect(priced("12.5", "EUR")).toEqual({ amount_minor: 1250, currency: "EUR" });
    expect(priced("0.0", "EUR")).toBeNull();
    expect(priced("12.345", "EUR")).toBeNull();
    expect(priced("12.5", undefined)).toBeNull();
    expect(() => parsePricedProduct({ id: "1" })).toThrow(/missing/);
  });
});
