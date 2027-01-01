// Disconnect asks once first, with what stops (TASKS-TEDI 159), on the cards
// whose access goes at once; and says what stays at the platform itself.

import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import { englishTr } from "../../lib/i18n/tr";
import { DisconnectAct } from "./DisconnectAct";
import type { CnTr } from "./words";
import { leftThere } from "./words";

const S = en.connections.settings;
const draw = (asked: boolean, busy = false): string =>
  renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale: "en", messages: en, timeZone: "UTC" } as never,
      createElement(DisconnectAct, {
        stops: "Posting stops.",
        busy,
        onDisconnect: () => undefined,
        asked,
      }),
    ),
  );

describe("Disconnect", () => {
  it("is one button at first, and does nothing yet", () => {
    const html = draw(false);
    expect(html.match(/<button/g)).toHaveLength(1);
    expect(html).toContain(`>${S.disconnect}</button>`);
    expect(html).not.toContain(S.yesDisconnect);
    expect(html).not.toContain("Posting stops.");
  });

  it("then says what stops, with a yes and a way back", () => {
    const html = draw(true);
    expect(html).toContain("Posting stops.");
    expect(html).toContain(`>${S.yesDisconnect}</button>`);
    expect(html).toContain(`>${S.keepIt}</button>`);
    expect(draw(true, true)).toContain(en.connections.write.disconnecting);
  });

  it("no card disconnects on the first press", () => {
    /** A Disconnect button that does it at once. */
    const atOnce = (src: string) =>
      /onClick=\{\(\) => void disconnect\(\)\}>?\s*(?:>\s*)?\{busy \? t\("disconnecting"\) : t\("disconnect"\)\}/.test(
        src,
      );
    for (const file of ["ExecutionSection.tsx", "EmailCampaignSection.tsx"]) {
      const src = readFileSync(`components/connections/${file}`, "utf8");
      expect(atOnce(src), file).toBe(false);
      expect(src, file).toContain("<DisconnectAct");
    }
    expect(
      atOnce(
        '<button onClick={() => void disconnect()}>\n  {busy ? t("disconnecting") : t("disconnect")}',
      ),
    ).toBe(true);
  });
});

describe("what stays at the platform", () => {
  const t = englishTr("connections") as unknown as CnTr;
  it("is said where the owner made a key or an app there, and nowhere else", () => {
    expect(leftThere(t, { provider: "stripe" })).toBe(S.there.stripe);
    expect(leftThere(t, { provider: "stripe", one_button: true })).toBe("");
    expect(leftThere(t, { provider: "woocommerce", one_button: false })).toBe(S.there.woocommerce);
    // An app is left in Shopify either way.
    expect(leftThere(t, { provider: "shopify", one_button: true })).toBe(S.there.shopify);
    expect(leftThere(t, { provider: "ga4" })).toBe("");
  });
});
