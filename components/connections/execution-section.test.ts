// The write-access card is drawn once per group (TASKS-TEDI 21): each says
// what is true of its own platforms, whatever the other one holds.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import de from "../../messages/de-DE.json";
import en from "../../messages/en.json";
import es from "../../messages/es-ES.json";
import fr from "../../messages/fr-FR.json";
import hu from "../../messages/hu-HU.json";
import ru from "../../messages/ru-RU.json";
import zh from "../../messages/zh-Hans.json";
import type { ExecConnection, ExecView } from "./ExecutionSection";
import { ExecutionSection } from "./ExecutionSection";
import type { PlatformGroup } from "./patch";

const provider = (id: string) => ({
  id,
  label: id,
  consent: [],
  readback_scopes: [],
  operations: [],
  confirm_phrase: null,
  credential_fields: [],
  own_app_steps: [],
});

const connected = (id: string): ExecConnection => ({
  id: `c-${id}`,
  provider: id,
  label: id,
  status: "connected",
  granted_scopes: [],
  created_at: "2026-12-20T10:00:00Z",
  disconnected_at: null,
});

function section(group: PlatformGroup, live: string[], locale = "en", messages: object = en) {
  const view: ExecView = {
    access: { level: "standard", headline: "", body: "", routes: [] },
    facebook_login: { available: false, tester_note: "", one_consent_note: "", off_note: "" },
    nothing_sent: "",
    disconnect_note: "",
    connections: live.map(connected),
    providers: ["meta_publish", "meta_ads", "shopify_write"].map(provider),
  };
  return renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale, messages, timeZone: "UTC" } as never,
      createElement(ExecutionSection, { view, group, onChanged: async () => undefined }),
    ),
  ).replace(/&#x27;/g, "'");
}

const T = en.connections.write;

describe("the write-access card of each group", () => {
  it("the shop's card speaks of the shop, also while Meta may publish", () => {
    for (const live of [[], ["meta_publish"]]) {
      const html = section("other", live);
      expect(html).toContain(T.title.offShop);
      expect(html).toContain(T.nothingSentShop);
      expect(html).not.toContain(T.title.off);
      expect(html).not.toContain(T.nothingSent);
    }
    expect(section("other", ["shopify_write"])).toContain(T.title.on);
  });

  it("the social card keeps its own words, also while the shop is connected", () => {
    const html = section("social", ["shopify_write"]);
    expect(html).toContain(T.title.off);
    expect(html).toContain(T.nothingSent);
    expect(html).not.toContain(T.title.offShop);
    expect(section("social", ["meta_publish"])).toContain(T.title.on);
  });

  it("in every language", () => {
    const all = { "de-DE": de, "es-ES": es, "fr-FR": fr, "hu-HU": hu, "ru-RU": ru, "zh-Hans": zh };
    for (const [locale, m] of Object.entries(all)) {
      const html = section("other", [], locale, m);
      expect(html, locale).toContain(m.connections.write.title.offShop);
      expect(html, locale).toContain(m.connections.write.nothingSentShop);
      expect(html, locale).not.toContain(m.connections.write.title.off);
    }
  });
});
