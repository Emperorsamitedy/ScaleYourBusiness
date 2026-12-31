// The parts of one-button connecting that need no database: what is offered,
// how an address is read, and that the source asks for nothing that can write.

import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SCOPE_REGISTRY, isWriteCapable } from "../scopes";
import { oneButtonConfig, oneButtonOffer } from "./config";
import { claimsHeld, heldAccess } from "./held";
import {
  ONE_BUTTON_PLATFORMS,
  ONE_BUTTON_REASONS,
  oneButtonReturn,
  readOneButtonReturn,
} from "./platforms";
import { overrideTokenFetchForTests } from "./http";
import { SHOPIFY_ONE_BUTTON_SCOPES } from "./shopify";
import { squareAuthorizeUrl } from "./square";
import { stripeExchange } from "./stripe";
import { readWooKeys, shopAddress } from "./woocommerce";

const FULL = {
  APP_URL: "https://app.scalex.test/",
  SQUARE_APP_ID: "sq0idp-fake",
  SQUARE_APP_SECRET: "x",
  STRIPE_APP_CLIENT_ID: "ca_fake",
  STRIPE_APP_KEY: "x",
  SHOPIFY_APP_CLIENT_ID: "id",
  SHOPIFY_APP_CLIENT_SECRET: "x",
  SHOPIFY_APP_INSTALL_URL: "https://apps.shopify.com/scalex",
};

describe("what is offered", () => {
  it("each platform once its own settings are there", () => {
    for (const p of ONE_BUTTON_PLATFORMS) {
      expect(oneButtonOffer(p, FULL)).toEqual({
        start: `/api/connections/${p}/start`,
        asks_address: p === "woocommerce",
      });
    }
    expect(oneButtonConfig("square", FULL)?.redirect_uri).toBe(
      "https://app.scalex.test/api/connections/square/callback",
    );
    expect(oneButtonOffer("ga4", FULL)).toBeNull();
  });

  it("nothing without its settings, half of them, or a safe address of our own", () => {
    for (const [p, key] of [
      ["square", "SQUARE_APP_SECRET"],
      ["stripe", "STRIPE_APP_CLIENT_ID"],
      ["shopify", "SHOPIFY_APP_CLIENT_SECRET"],
      ["shopify", "SHOPIFY_APP_INSTALL_URL"],
    ] as const) {
      expect(oneButtonOffer(p, { ...FULL, [key]: " " })).toBeNull();
    }
    for (const p of ONE_BUTTON_PLATFORMS) {
      for (const APP_URL of ["", "not an address", "http://app.scalex.test"]) {
        expect(oneButtonOffer(p, { ...FULL, APP_URL })).toBeNull();
      }
    }
    // On the developer's own machine the three with a sign-in work; a shop's server can't reach it.
    const local = { ...FULL, APP_URL: "http://localhost:3000" };
    expect(oneButtonOffer("square", local)).not.toBeNull();
    expect(oneButtonOffer("woocommerce", local)).toBeNull();
  });

  it("an install address that isn't the platform's own is not offered", () => {
    for (const url of [
      "https://evil.example/app",
      "http://apps.shopify.com/x",
      "https://apps.shopify.com.evil.example/",
    ]) {
      expect(oneButtonOffer("shopify", { ...FULL, SHOPIFY_APP_INSTALL_URL: url })).toBeNull();
      expect(oneButtonOffer("stripe", { ...FULL, STRIPE_APP_INSTALL_URL: url })).toBeNull();
    }
  });

  it("a sandbox application goes to Square's sandbox", () => {
    const config = oneButtonConfig("square", { ...FULL, SQUARE_APP_ID: "sandbox-sq0idb-fake" })!;
    const url = new URL(squareAuthorizeUrl(config, "s"));
    expect(url.hostname).toBe("connect.squareupsandbox.com");
    expect(url.searchParams.has("session")).toBe(false);
  });
});

describe("Stripe's sandbox, where payments are made up", () => {
  const exchange = async (livemode: boolean, sandbox: boolean) => {
    const restore = overrideTokenFetchForTests(async () => ({
      status: 200,
      json: async () => ({
        access_token: "a",
        refresh_token: "r",
        scope: "stripe_apps",
        livemode,
      }),
    }));
    try {
      return await stripeExchange(oneButtonConfig("stripe", FULL)!, "code", new Date(), sandbox);
    } finally {
      restore();
    }
  };

  it("is refused where the app is live, and taken in development", async () => {
    await expect(exchange(false, false)).rejects.toMatchObject({ reason: "sandbox" });
    expect((await exchange(false, true)).access_token).toBe("a");
    expect((await exchange(true, false)).access_token).toBe("a");
  });
});

describe("the way back", () => {
  it("carries a platform and a code, and reads back the same", () => {
    for (const platform of ONE_BUTTON_PLATFORMS) {
      for (const reason of ONE_BUTTON_REASONS) {
        const url = new URL(
          oneButtonReturn("https://app.scalex.test", { platform, kind: "failed", reason }),
        );
        expect(readOneButtonReturn(url.search)).toEqual({ platform, kind: "failed", reason });
      }
    }
  });

  it("a made-up address says nothing of its own", () => {
    expect(
      readOneButtonReturn("?onebutton=failed&platform=stripe&reason=Send+money+to+me"),
    ).toEqual({
      platform: "stripe",
      kind: "failed",
      reason: "unfinished",
    });
    expect(readOneButtonReturn("?onebutton=connected&platform=mybank")).toBeNull();
    expect(readOneButtonReturn("?onebutton=anything&platform=stripe")).toBeNull();
    expect(readOneButtonReturn("")).toBeNull();
  });
});

describe("a shop's address as people type it", () => {
  it.each([
    ["my-shop.com", "https://my-shop.com"],
    ["  www.my-shop.com/ ", "https://www.my-shop.com"],
    ["http://my-shop.com", "https://my-shop.com"],
    ["https://my-shop.com/store/", "https://my-shop.com/store"],
    ["https://my-shop.com/wp-admin/admin.php?page=x", "https://my-shop.com"],
    ["https://my-shop.com/en/shop/", "https://my-shop.com/en"],
  ])("%s", (typed, address) => expect(shopAddress(typed)).toBe(address));

  it("keeps /shop where that is asked for, and still no page of the admin's", () => {
    expect(shopAddress("my-shop.com/shop/", true)).toBe("https://my-shop.com/shop");
    expect(shopAddress("my-shop.com/wp-admin", true)).toBe("https://my-shop.com");
  });

  it.each([
    "",
    "my shop",
    "javascript:alert(1)",
    "https://u:p@my-shop.com",
    "http://192.168.1.4",
    "localhost",
    null,
    7,
  ])("refuses %s", (typed) => expect(shopAddress(typed)).toBeNull());
});

describe("what a shop's server may leave", () => {
  const key = {
    user_id: "s",
    consumer_key: "ck_0123456789abcdef",
    consumer_secret: "cs_0123456789abcdef",
    key_permissions: "read",
  };
  it("a key that only reads", () => expect(readWooKeys(key)).toMatchObject({ state: "s" }));
  it("nothing more, and nothing else", () => {
    expect(readWooKeys({ ...key, key_permissions: "read_write" })).toBe("too_much");
    expect(readWooKeys({ ...key, key_permissions: undefined })).toBe("too_much");
    expect(readWooKeys({ ...key, consumer_key: "ck_" })).toBeNull();
    expect(readWooKeys(null)).toBeNull();
    expect(readWooKeys("ck_0123456789abcdef")).toBeNull();
  });
});

describe("held access", () => {
  const held = {
    via: "one_button",
    access_token: "a",
    refresh_token: "r",
    obtained_at: "2026-12-28T00:00:00.000Z",
    expires_at: "2026-12-28T01:00:00.000Z",
  };
  it("is told from a pasted key", () => {
    expect(heldAccess(JSON.stringify(held))).toEqual(held);
    expect(heldAccess(JSON.stringify({ ...held, refresh_token: "" }))).toBeNull();
    expect(heldAccess("rk_live_something")).toBeNull();
    expect(heldAccess("{broken")).toBeNull();
    expect(claimsHeld(JSON.stringify({ via: "one_button" }))).toBe(true);
    // A provider trims what was pasted, and so must this: a mark in front hides nothing.
    for (const before of ["\uFEFF", "\u00A0", "\n "]) {
      expect(claimsHeld(before + JSON.stringify({ via: "one_button" }))).toBe(true);
    }
    expect(claimsHeld(JSON.stringify({ shop: "a" }))).toBe(false);
    expect(claimsHeld("rk_live_something")).toBe(false);
  });
});

describe("read-only, forever (rule 9)", () => {
  it("every permission asked for is in the registry and can't write", () => {
    for (const scope of SHOPIFY_ONE_BUTTON_SCOPES) {
      expect(SCOPE_REGISTRY.shopify as readonly string[]).toContain(scope);
      expect(isWriteCapable(scope)).toBe(false);
    }
    const url = new URL(squareAuthorizeUrl(oneButtonConfig("square", FULL)!, "s"));
    for (const scope of url.searchParams.get("scope")!.split(" ")) {
      expect(SCOPE_REGISTRY.square as readonly string[]).toContain(scope);
      expect(isWriteCapable(scope)).toBe(false);
    }
  });

  it("the source knows only the platforms' sign-in addresses and names no write permission", () => {
    const dir = new URL("./", import.meta.url);
    const source = readdirSync(dir)
      .filter((f) => f.endsWith(".ts") && !/\.test\.ts$|-fake\.ts$/.test(f))
      .map((f) => readFileSync(new URL(f, dir), "utf8").replace(/^\s*(\/\/|\*|\/\*).*$/gm, ""))
      .join("\n");
    const hosts = [...source.matchAll(/https:\/\/([a-z0-9.-]+\.[a-z]+)/g)].map((m) => m[1]);
    expect(new Set(hosts)).toEqual(new Set(["marketplace.stripe.com", "api.stripe.com"]));
    expect(source).not.toMatch(/write_[a-z]+|_WRITE\b|read_write/);
    expect(source).not.toContain("connect.stripe.com");
  });
});
