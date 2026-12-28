// A reply as it is drawn: the buttons it names, and at most one chart under it.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import { ChatTurn } from "./ChatTurn";
import type { Turn } from "./chat-view";

const draw = (text: string, role: Turn["role"] = "system") =>
  renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale: "en", messages: en, timeZone: "UTC" } as never,
      createElement(ChatTurn, {
        turn: { id: "t", role, text, at: "2026-12-28T10:00:00Z", intent: "ask" },
        cards: [],
        onChanged: () => {},
        now: Date.parse("2026-12-28T10:00:00Z"),
        locale: "en",
        tr: ((k: string) => k) as never,
      }),
    ),
  );
const places = (html: string) => html.split('class="ak-chart"').length - 1;
const links = (html: string) => [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);

describe("a reply with a chart", () => {
  it("has room for that chart, its words without the path, and a button to it", () => {
    const html = draw("You may run short in January [/charts/cash].");
    expect(places(html)).toBe(1);
    expect(html).toContain("You may run short in January.");
    expect(links(html)).toEqual(["/charts#charts-cash"]);
    expect(html).toContain(`>${en.nav.item.charts}</a>`);
  });

  it("draws the first of two, and one button", () => {
    const html = draw("Try €44 [/charts/price]. Ads pay [/charts/ads].");
    expect(places(html)).toBe(1);
    expect(links(html)).toEqual(["/charts#charts-price"]);
    expect(html).not.toContain("[/charts");
  });

  it("makes nothing of a chart that does not exist", () => {
    const html = draw("See [/charts/moon].");
    expect(places(html)).toBe(0);
    expect(links(html)).toEqual([]);
    expect(html).toContain("[/charts/moon]");
  });

  it("draws an older reply as before, and never a chart the owner typed", () => {
    const old = draw("Open Cash flow [/cash].");
    expect(places(old)).toBe(0);
    expect(links(old)).toEqual(["/cash"]);
    const own = draw("what is [/charts/cash]?", "owner");
    expect(places(own)).toBe(0);
    expect(links(own)).toEqual([]);
  });
});

describe("a reply with the card of the business's own pages (task 121 of TASKS-TEDI)", () => {
  it("leaves its path out of the words, with a button to Connected platforms", () => {
    const html = draw("I look for them by name and town. [/connections/pages]");
    expect(html).not.toContain("[/connections");
    expect(links(html)).toEqual(["/connections"]);
  });
  it("makes nothing of the path typed by the owner", () => {
    expect(links(draw("what is [/connections/pages]?", "owner"))).toEqual([]);
  });
});
