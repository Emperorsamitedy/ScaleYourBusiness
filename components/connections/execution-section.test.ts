// Each permission has its own write-access card (TASKS-TEDI 21, 103): it says
// what is true of its own platform, whatever another one holds.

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
import { InstagramLoginSection } from "./InstagramLoginSection";
import { TikTokPostingSection } from "./TikTokPostingSection";
import { connectedLine } from "./words";

const provider = (id: string) => ({
  id,
  label: id,
  consent: [],
  readback_scopes: [],
  operations: [],
  confirm_phrase: null,
  credential_fields: [],
  own_app_steps: [],
  goes_ahead: true,
  held: null,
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

type Card = "meta_publish" | "meta_ads" | "shopify_write";

function section(
  card: Card,
  live: string[],
  locale = "en",
  messages: object = en,
  earlier: string[] = [],
) {
  const view: ExecView = {
    access: { level: "standard", headline: "", body: "", routes: [] },
    facebook_login: { available: false, tester_note: "", one_consent_note: "", off_note: "" },
    nothing_sent: "",
    disconnect_note: "",
    connections: live.map((id) => ({ ...connected(id), earlier_consent: earlier.includes(id) })),
    providers: ["meta_publish", "meta_ads", "shopify_write"].map(provider),
  };
  return renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale, messages, timeZone: "UTC" } as never,
      createElement(ExecutionSection, { view, provider: card, onChanged: async () => undefined }),
    ),
  ).replace(/&#x27;/g, "'");
}

const T = en.connections.write;

/** What a permission does while nothing is approved stands in its closed fold. */
describe("the write-access card of each permission", () => {
  it("the shop's card speaks of the shop, also while Meta may publish", () => {
    for (const live of [[], ["meta_publish"]]) {
      const html = section("shopify_write", live);
      expect(html).toContain(T.notGranted);
      expect(html).toContain(T.nothingSentShop);
      expect(html).not.toContain(T.nothingSent);
    }
    const shopOn = section("shopify_write", ["shopify_write"]);
    expect(shopOn).toContain(en.connections.status.connected);
    expect(shopOn).not.toContain(T.notGranted);
  });

  it("says in one plain line what it would mean, and once given that each change needs a yes", () => {
    const C = en.connections.change;
    for (const card of ["meta_publish", "meta_ads", "shopify_write"] as const) {
      const asked = section(card, []);
      expect(asked).toContain(C.title);
      expect(asked).toContain(C.does[card]);
      expect(asked).not.toContain(C.may[card]);
      const given = section(card, [card]);
      expect(given).toContain(C.may[card]);
      expect(given).not.toContain(C.does[card]);
    }
  });

  it("the shop's steps stand open until its permission is given (TASKS-TEDI 116); the others wait", () => {
    expect(section("shopify_write", [])).toContain('id="cn-grant-shopify_write"');
    expect(section("shopify_write", ["shopify_write"])).not.toContain('id="cn-grant-');
    expect(section("meta_publish", [])).not.toContain('id="cn-grant-');
  });

  it("the typed confirmation is still asked for, and nothing is granted without it", () => {
    const html = section("shopify_write", []);
    expect(html).toContain(T.allowConnect);
    expect(html).toMatch(/<button class="next" type="submit" disabled/);
  });

  it("one given under earlier wording says how to allow the rest; one given today doesn't", () => {
    expect(section("meta_ads", ["meta_ads"], "en", en, ["meta_ads"])).toContain(T.earlier);
    expect(section("meta_ads", ["meta_ads"])).not.toContain(T.earlier);
    // …and is never said to hold what it was not asked for.
    const { may } = en.connections.change;
    expect(section("meta_ads", ["meta_ads"], "en", en, ["meta_ads"])).not.toContain(may.meta_ads);
    expect(section("meta_ads", ["meta_ads"])).toContain(may.meta_ads);
  });

  it("the social cards keep their own words, also while the shop is connected", () => {
    const html = section("meta_publish", ["shopify_write"]);
    expect(html).toContain(T.notGranted);
    expect(html).toContain(T.nothingSent);
    expect(html).not.toContain(T.nothingSentShop);
    expect(section("meta_publish", ["meta_publish"])).toContain(en.connections.status.connected);
  });

  it("each Meta card is one permission, with Meta's own access level on both", () => {
    const ads = section("meta_ads", ["meta_publish"]);
    expect(ads).toContain(T.notGranted);
    expect(ads.match(/<section/g)).toHaveLength(1);
    const level = T.access.label.replace("{level}", T.access.standard.word);
    for (const card of ["meta_ads", "meta_publish"] as const) {
      expect(section(card, [])).toContain(level);
    }
    expect(section("shopify_write", [])).not.toContain(level);
  });

  it("speaks of a key, never of a token", () => {
    const jargon = (said: string) => /token|jeton|токен|令牌/i.test(said);
    for (const m of [en, de, es, fr, hu, ru, zh]) {
      const w = m.connections.write;
      for (const said of [w.nothingSent, w.nothingSentShop, w.disconnectNote, w.disconnected]) {
        expect(jargon(said), said).toBe(false);
      }
    }
    expect(jargon("Connecting proves the token.")).toBe(true);
  });

  it("in every language", () => {
    const all = { "de-DE": de, "es-ES": es, "fr-FR": fr, "hu-HU": hu, "ru-RU": ru, "zh-Hans": zh };
    for (const [locale, m] of Object.entries(all)) {
      const html = section("shopify_write", [], locale, m);
      expect(html, locale).toContain(m.connections.write.notGranted);
      expect(html, locale).toContain(m.connections.write.nothingSentShop);
      expect(html, locale).not.toContain(m.connections.write.nothingSent);
    }
  });
});

/** TASKS-TEDI 182: the business's own sign-ins, as the service's row does. */
describe("a business whose approved posts aren't sent today", () => {
  const why = "Until 31 January ScaleX only practises.";
  const draw = (of: unknown, props: object) =>
    renderToStaticMarkup(
      createElement(
        NextIntlClientProvider,
        { locale: "en", messages: en, timeZone: "UTC" } as never,
        createElement(of as never, { ...props, onChanged: async () => undefined } as never),
      ),
    );
  const own = (held: string | null, status: ExecConnection["status"] = "connected") => ({
    label: "",
    configured: true,
    audited: true,
    held,
    consent: [],
    scope: "",
    readback_scopes: [],
    confirm_phrase: "",
    connection: { ...connected("x"), status, last_error: null },
    account: null,
  });
  const page = (held: string | null, status: ExecConnection["status"] = "connected") => ({
    provider: "meta_publish",
    view: {
      access: { level: "standard", headline: "", body: "", routes: [] },
      facebook_login: { available: false, tester_note: "", one_consent_note: "", off_note: "" },
      nothing_sent: "",
      disconnect_note: "",
      connections: [{ ...connected("meta_publish"), status }],
      providers: [{ ...provider("meta_publish"), goes_ahead: held === null, held }],
    },
  });

  it("says why in each row while connected, and nothing where they go out", () => {
    for (const of of [InstagramLoginSection, TikTokPostingSection]) {
      expect(draw(of, { view: own(why) })).toContain(why);
      expect(draw(of, { view: own(null) })).not.toContain(why);
      expect(draw(of, { view: own(why, "paused") })).not.toContain(why);
    }
    expect(draw(ExecutionSection, page(why))).toContain(why);
    expect(draw(ExecutionSection, page(null))).not.toContain(why);
    expect(draw(ExecutionSection, page(why, "paused"))).not.toContain(why);
  });

  it("just connected: what happens from now on is said only where it will", () => {
    const now = en.connections.firstRead.now.instagram;
    expect(connectedLine("It is connected.", now, true, "en")).toBe(`It is connected. ${now}`);
    expect(connectedLine("It is connected.", now, false, "en")).toBe("It is connected.");
  });
});
