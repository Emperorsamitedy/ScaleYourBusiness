// "Connect your data" on Getting started (TASKS-TEDI 140): each platform with
// its own word, the count of those that can be connected, and a way to put one
// aside only for who may.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import de from "../../messages/de-DE.json";
import en from "../../messages/en.json";
import type { WantedPlatform } from "../../lib/connectors/wanted";
import { WantedList } from "./WantedList";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => undefined }) }));

const p = (id: string, label: string, state: WantedPlatform["state"]): WantedPlatform => ({
  id,
  label,
  why: "sells",
  state,
});
const FOUR = [
  p("shopify", "Shopify", "connected"),
  p("instagram", "Instagram", "to_connect"),
  p("etsy", "Etsy", "not_yet"),
  p("stripe", "Stripe", "not_needed"),
];
const draw = (
  platforms: readonly WantedPlatform[],
  mayChange = true,
  places: Record<string, string> = {
    instagram: "/connections?focus=ig",
    square: "/connections?focus=sq",
  },
  locale: "en" | "de-DE" = "en",
  messages: unknown = en,
) =>
  renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale, messages, timeZone: "UTC" } as never,
      createElement(WantedList, { platforms, places, mayChange }),
    ),
  );

describe("the platforms from the answers", () => {
  it("names each with where it stands, and counts only those that can be connected", () => {
    const html = draw(FOUR);
    expect(html).toContain("1 of 2 connected");
    for (const word of ["Shopify", "Instagram", "Etsy", "Stripe", "Not connected"]) {
      expect(html).toContain(word);
    }
    expect(html).toContain("Not available yet");
  });

  it("offers a press only on what is left to connect, or was put aside", () => {
    const html = draw(FOUR);
    expect(html.match(/<button/g)).toHaveLength(2);
    expect(html).toContain('I don&#x27;t need this one<span class="sr-only"> Instagram</span>');
    expect(html).toContain('I need this one<span class="sr-only"> Stripe</span>');
    expect(draw(FOUR, false)).not.toContain("<button");
  });

  it("leads each one left to its own sign-in, and one that needs fixing to its row", () => {
    const html = draw([...FOUR, p("square", "Square", "needs_fixing")]);
    expect(html).toContain("1 of 3 connected");
    expect(html).toMatch(/href="[^"]*focus=ig">Connect<span class="sr-only"> Instagram</);
    expect(html).toMatch(/href="[^"]*focus=sq">Fix<span class="sr-only"> Square</);
    expect(html).toContain("Needs fixing");
    // It is connected: there is no saying it isn't needed from here.
    expect(html).not.toContain('one<span class="sr-only"> Square</span>');
    expect(html.match(/<a /g)).toHaveLength(2);
    expect(draw([...FOUR, p("square", "Square", "needs_fixing")], false)).not.toContain("<a ");
  });

  it("says when all are, and gives no count when there is nothing to count", () => {
    expect(draw(FOUR.filter((x) => x.id !== "instagram"))).toContain("All connected");
    expect(draw([p("etsy", "Etsy", "not_yet")])).not.toContain("gs-wanted-count");
  });

  it("speaks the reader's language", () => {
    const html = draw(FOUR, true, {}, "de-DE", de);
    expect(html).toContain("1 von 2 verbunden");
    expect(html).toContain("Nicht verbunden");
  });
});
