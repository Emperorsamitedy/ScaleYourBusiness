// Each permission a refusal can name is said in plain words beside its own
// name (TASKS-TEDI 159).

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import { PROVIDER_IDS, SCOPE_GUIDE } from "../../lib/connectors/scopes";
import { Permissions } from "./Refusal";

const item = (scope: string): string =>
  renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale: "en", messages: en, timeZone: "UTC" } as never,
      createElement(Permissions, { title: null, scopes: [scope] }),
    ),
  );
const inWords = (scope: string) => /<li><span>[^<]+<\/span>/.test(item(scope));

describe("a permission in a refusal", () => {
  it("has plain words for every one ScaleX reads with", () => {
    for (const id of PROVIDER_IDS.filter((p) => p !== "fixture")) {
      for (const { scope } of SCOPE_GUIDE[id]) expect(inWords(scope), `${id} ${scope}`).toBe(true);
    }
    // Older orders are asked for in Shopify's own list only.
    expect(inWords("read_all_orders")).toBe(true);
  });

  it("one it doesn't know keeps the platform's name alone", () => {
    expect(inWords("https://example.test/auth/other.readonly")).toBe(false);
    expect(item("made_up")).toContain("made_up");
  });
});
