// TASKS-MARKETING G-4: what was pasted is judged by its shape, and never called
// wrong when the connector itself would take it.

import "dotenv/config";
import { describe, expect, it } from "vitest";
import { parseGa4Credential } from "../../lib/connectors/providers/ga4";
import { parseMetaCredential } from "../../lib/connectors/providers/meta-ads";
import { parseScCredential } from "../../lib/connectors/providers/search-console";
import { parseShopifyCredential } from "../../lib/connectors/providers/shopify";
import { parseSquareCredential } from "../../lib/connectors/providers/square";
import { classifyStripeKey } from "../../lib/connectors/providers/stripe";
import { parseWooCredential } from "../../lib/connectors/providers/woocommerce";
import en from "../../messages/en.json";
import type { KeyKind } from "./key-kind";
import { checkKey, whatIs } from "./key-kind";
import type { ConnectId } from "./openings";

// Put together here so no test file holds anything shaped like a real key.
const made = (...parts: string[]) => parts.join("_");
const TAIL = "abc123def456ghi789";
const HEX = "0123456789abcdef".repeat(2);
const FILE = JSON.stringify({
  type: "service_account",
  client_email: "reader@example.iam.gserviceaccount.com",
  private_key: "-----BEGIN PRIVATE KEY-----\nnot-a-real-key\n-----END PRIVATE KEY-----\n",
});
const META = `EAAB${TAIL}${TAIL}${TAIL}`;
const SQUARE = `EAAA${TAIL}${TAIL}${TAIL}`;

const accepts = (parse: () => unknown): boolean => {
  try {
    parse();
    return true;
  } catch {
    return false;
  }
};

/** Each connection's form as the owner should fill it in, and the check its connector runs. */
const FORMS: { id: ConnectId; good: Record<string, string>; parse: (s: string) => unknown }[] = [
  { id: "stripe", good: { key: made("rk", "live", TAIL) }, parse: classifyStripeKey },
  {
    id: "shopify",
    good: { shop: "example.myshopify.com", client_id: HEX, client_secret: made("shpss", HEX) },
    parse: parseShopifyCredential,
  },
  {
    id: "woocommerce",
    good: {
      site_url: "https://shop.example.com",
      consumer_key: made("ck", HEX),
      consumer_secret: made("cs", HEX),
    },
    parse: parseWooCredential,
  },
  {
    id: "ga4",
    good: { property_id: "123456789", service_account_json: FILE },
    parse: parseGa4Credential,
  },
  {
    id: "search_console",
    good: { site_url: "sc-domain:example.com", service_account_json: FILE },
    parse: parseScCredential,
  },
  {
    id: "square",
    good: { access_token: SQUARE, environment: "production" },
    parse: parseSquareCredential,
  },
  {
    id: "meta_ads",
    good: { ad_account_id: "act_1234567890", access_token: META },
    parse: parseMetaCredential,
  },
];

const secretOf = (values: Record<string, string>): string => {
  const all = Object.values(values);
  return all.length === 1 ? (all[0] ?? "") : JSON.stringify(values);
};

/** Things an owner may have copied instead. */
const PASTED = [
  made("sk", "live", TAIL),
  made("pk", "live", TAIL),
  made("rk", "live", TAIL),
  made("whsec", TAIL),
  made("shpat", HEX),
  made("ck", HEX),
  made("cs", HEX),
  `sq0idp-${TAIL}`,
  `AIza${TAIL}`,
  `GOCSPX-${TAIL}`,
  "G-ABC1234567",
  "owner@example.com",
  "https://shop.example.com",
  "123456789",
  "hello there",
  FILE,
  META,
  HEX,
];

describe("a pasted key", () => {
  it("is taken in its own box: nothing wrong is said of what the connector takes", () => {
    for (const { id, good, parse } of FORMS) {
      expect(
        accepts(() => parse(secretOf(good))),
        id,
      ).toBe(true);
      for (const [field, value] of Object.entries(good)) {
        expect(checkKey(id, field, value, good)?.state, `${id} ${field}`).not.toBe("wrong");
      }
    }
    expect(checkKey("stripe", "key", made("rk", "live", TAIL))).toEqual({ state: "right" });
  });

  it("is called wrong only where that is sure", () => {
    // The connector's own check refuses it, or the text is plainly another platform's.
    const elsewhere: KeyKind[] = [
      "stripe_full",
      "stripe_public",
      "stripe_limited",
      "stripe_webhook",
      "shopify_token",
      "woo_key",
      "woo_secret",
      "google_file",
      "google_client",
      "google_api",
      "google_measurement",
      "meta_token",
      "meta_secret",
      "square_app",
      "email",
      "address",
      "number",
    ];
    for (const { id, good, parse } of FORMS) {
      for (const field of Object.keys(good)) {
        for (const text of PASTED) {
          const verdict = checkKey(id, field, text);
          if (verdict?.state !== "wrong" || elsewhere.includes(verdict.kind)) continue;
          expect(
            accepts(() => parse(secretOf({ ...good, [field]: text }))),
            `${id} ${field} ${verdict.kind}`,
          ).toBe(false);
        }
      }
    }
  });

  it("of the wrong kind is named, with the place to go back to", () => {
    const wrong = (kind: KeyKind, point: string) => ({ state: "wrong", kind, point });
    expect(checkKey("stripe", "key", made("sk", "live", TAIL))).toEqual(
      wrong("stripe_full", "start"),
    );
    expect(checkKey("stripe", "key", made("pk", "live", TAIL))).toEqual(
      wrong("stripe_public", "copy_key"),
    );
    expect(checkKey("woocommerce", "consumer_key", made("cs", HEX))).toEqual(
      wrong("woo_secret", "copy_key"),
    );
    expect(checkKey("ga4", "property_id", "G-ABC1234567")).toEqual(
      wrong("google_measurement", "number"),
    );
    expect(checkKey("ga4", "service_account_json", FILE.slice(0, 40))).toEqual(
      wrong("not_file", "copy_key"),
    );
    expect(checkKey("meta_ads", "access_token", HEX)).toEqual(wrong("meta_secret", "copy_key"));
    expect(
      checkKey("shopify", "client_secret", HEX, { client_id: HEX, client_secret: HEX }),
    ).toEqual(wrong("shopify_id", "copy_key"));
  });

  it("a WooCommerce address is taken as people type it, and one ScaleX can't open is not", () => {
    for (const typed of [
      "shop.example.com",
      "http://shop.example.com/shop",
      "https://a.example/x",
    ]) {
      expect(checkKey("woocommerce", "site_url", typed), typed).toBeNull();
    }
    for (const typed of ["https://localhost", "192.168.1.4", "my shop"]) {
      expect(checkKey("woocommerce", "site_url", typed)?.state, typed).toBe("wrong");
    }
  });

  it("from Stripe's sandbox is said to be one, with the step that makes a live one", () => {
    expect(checkKey("stripe", "key", made("rk", "test", TAIL))).toMatchObject({ state: "test" });
  });

  it("says nothing of an empty box, or of a shape that doesn't tell", () => {
    expect(checkKey("stripe", "key", "  ")).toBeNull();
    // Square's tokens and some of Meta's open alike.
    expect(whatIs(SQUARE)).toBeNull();
    expect(checkKey("shopify", "client_id", "hello there")).toBeNull();
    expect(checkKey("google_ads", "anything", "hello")).toBeNull();
  });

  it("is never repeated by what is said of it: a verdict holds a kind and a place", () => {
    for (const { id, good } of FORMS) {
      for (const field of Object.keys(good)) {
        for (const text of PASTED) {
          expect(JSON.stringify(checkKey(id, field, text)) ?? "").not.toContain(text);
        }
      }
    }
    const said = en.connections.keyKind.is as Record<string, string>;
    for (const text of PASTED) {
      const kind = whatIs(text);
      if (kind !== null) expect(said[kind], kind).toBeDefined();
    }
  });
});
