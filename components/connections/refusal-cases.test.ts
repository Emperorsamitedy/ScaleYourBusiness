// A refused connection says what to do (TASKS-TEDI 117): which case the two
// lists are, which plain sentence stands for a coded one, and never a
// permission's code, a status or a class name in the line itself.

import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import { LOCALES } from "../../lib/i18n/locales";
import type { AppLocale } from "../../lib/i18n/locales";
import { EXECUTION_SCOPE_REGISTRY } from "../../lib/execution/scopes";
import { stepAt } from "./fix";
import { Refusal, WriteRefusal } from "./Refusal";
import { permissionsIn, readCase, scopeFix, scopeRefusal } from "./refusal-cases";

const SHOP = ["write_products", "write_online_store_pages"];
const refused = (label: string, extra: string[], missing: string[]) =>
  `refusing to connect ${label} for execution: ${[
    ...(extra.length > 0
      ? [`granted ${extra.map((s) => `"${s}"`).join(", ")} which the consent does not name`]
      : []),
    ...(missing.length > 0 ? [`missing ${missing.map((s) => `"${s}"`).join(", ")}`] : []),
  ].join("; ")}`;
/** The owner's own picture: the reading app's details in the store-changes boxes. */
const LEVI = refused("Shopify store changes", ["read_customers", "read_orders"], SHOP);

const load = (locale: AppLocale) =>
  JSON.parse(readFileSync(`messages/${locale}.json`, "utf8")) as Record<string, unknown>;
const draw = (node: React.ReactNode, locale: AppLocale = "en") =>
  renderToStaticMarkup(
    createElement(NextIntlClientProvider, {
      locale,
      timeZone: "UTC",
      messages: load(locale) as never,
      children: node,
    }),
  );
const line = (html: string) => /<p class="cn-error">(.*?)<\/p>/.exec(html)?.[1] ?? "";

describe("which case a refused permission is", () => {
  it("is the reading app when it may only read", () => {
    expect(scopeRefusal(LEVI, SHOP)).toEqual({
      why: "reader",
      extra: ["read_customers", "read_orders"],
      missing: SHOP,
    });
  });

  it("is the right app when one permission is missing, or one is too many, or both", () => {
    const of = (extra: string[], missing: string[]) =>
      scopeRefusal(refused("x", extra, missing), SHOP)?.why;
    expect(of([], ["write_products"])).toBe("missing");
    expect(of(["write_orders"], [])).toBe("extra");
    expect(of(["read_orders"], ["write_products"])).toBe("mixed");
    expect(of(["write_orders"], SHOP)).toBe("mixed");
    expect(of([], SHOP)).toBe("none");
  });

  it("is none of them for any other sentence", () => {
    expect(scopeRefusal("shopify: the app needs write_products", SHOP)).toBeNull();
    expect(scopeRefusal("refusing to connect x for execution: something else", SHOP)).toBeNull();
  });

  it("leads to a step that exists in every owner's own app", () => {
    for (const id of ["own_app.shopify_write", "own_app.meta_ads", "own_app.meta_publish"] as const)
      for (const why of ["reader", "none", "missing", "extra", "mixed"] as const)
        expect(stepAt(id, scopeFix(why)), `${id} ${why}`).not.toBeNull();
    expect(stepAt("own_app.shopify_write", scopeFix("reader"))?.n).toBe(1);
  });
});

describe("which sentence stands for a coded refusal", () => {
  it("says whether ScaleX tries again by itself", () => {
    const net = "ProviderError: stripe: network failure after 3 attempts";
    expect(readCase(net, "connected")).toBe("waiting");
    expect(readCase(net, "failed")).toBe("stopped");
    expect(readCase(net, null)).toBe("retry");
  });

  it("knows a missing permission from one too many, and no access yet", () => {
    expect(
      readCase(
        "shopify: the app needs read_orders. In its Versions, add it under Scopes, choose Release, accept the change in Shopify, then connect again",
        null,
      ),
    ).toBe("lacks");
    expect(readCase("meta_ads: the token needs the ads_read permission", null)).toBe("lacks");
    expect(readCase("ga4: the token doesn't carry read-only analytics access", null)).toBe("over");
    expect(readCase("a_b_c failed", null)).toBe("other");
    expect(readCase("ProviderError: boom", "failed")).toBe("other");
  });

  it("leaves a sentence that is plain already", () => {
    expect(
      readCase("stripe: that key was not accepted. It may be mistyped, revoked, or expired", null),
    ).toBeNull();
    expect(readCase("connect it first", null)).toBeNull();
  });

  it("finds the permissions a sentence names", () => {
    expect(permissionsIn("add read_orders and read_products, not read-only")).toEqual([
      "read_orders",
      "read_products",
    ]);
    expect(permissionsIn("nothing here")).toEqual([]);
  });
});

describe("what the owner sees", () => {
  const shop = (text: string, locale: AppLocale = "en") =>
    draw(
      createElement(WriteRefusal, {
        id: "own_app.shopify_write",
        platform: "Shopify",
        text,
        writes: SHOP,
        onStep: () => {},
      }),
      locale,
    );

  it("one plain sentence and one button, with the permissions behind Details, in every language", () => {
    for (const locale of LOCALES) {
      const html = shop(LEVI, locale);
      expect(line(html), locale).not.toBe("");
      expect(line(html), locale).not.toMatch(/_|"|refusing|execution/);
      expect(html.match(/<button/g), locale).toHaveLength(1);
      expect(html.indexOf("write_products"), locale).toBeGreaterThan(html.indexOf("<details"));
      expect(html, locale).not.toMatch(/<details[^>]* open/);
    }
    expect(line(shop(LEVI))).toBe(
      "This app can only read. To make changes, ScaleX needs a second app of its own.",
    );
    expect(shop(LEVI)).toContain("Show me step 1");
  });

  it("has words for every permission a consent can ask for by a key", () => {
    const perm = (load("en") as { connections: { refusal: { perm: Record<string, string> } } })
      .connections.refusal.perm;
    for (const id of ["shopify_write", "meta_ads", "meta_publish"] as const) {
      const p = EXECUTION_SCOPE_REGISTRY[id];
      for (const s of [...p.write_scopes, ...p.readback_scopes]) expect(perm[s], s).toBeTruthy();
    }
  });

  it("after Facebook's sign-in, signs in again or goes to the owner's own app", () => {
    const facebook = { again: () => {}, own: () => {} };
    const fb = (extra: string[], missing: string[]) =>
      draw(
        createElement(WriteRefusal, {
          id: "own_app.meta_ads",
          platform: "Meta Ads",
          text: refused("Meta Ads", extra, missing),
          writes: ["ads_management"],
          onStep: () => {},
          facebook,
        }),
      );
    expect(fb([], ["ads_read"])).toContain("Sign in again");
    expect(fb(["pages_manage_posts"], [])).toContain("Use my own Meta app");
  });

  it("a reading connection's error names the platform, never the code it came with", () => {
    const html = draw(
      createElement(Refusal, {
        id: "stripe",
        platform: "Stripe",
        text: "ProviderError: stripe: request failed with status 503",
        status: "connected",
        onStep: () => {},
      }),
    );
    expect(line(html)).toBe("Stripe didn’t answer. ScaleX tries again by itself.");
    expect(html).not.toContain("ProviderError");
  });

  it("an English sentence loses the connector's id and the class name", () => {
    const html = draw(
      createElement(Refusal, {
        id: "shopify",
        platform: "Shopify",
        text: "ProviderError: shopify: the store no longer accepts the app. Install it again from the Dev Dashboard, then connect again",
        status: "failed",
        onStep: () => {},
      }),
    );
    expect(line(html)).toMatch(/^Shopify: the store no longer accepts the app\./);
  });
});
