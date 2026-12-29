// One platform's row as it is drawn (TASKS-TEDI 140, 142).

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import { PlatformRow } from "./PlatformRow";
import type { ListRow } from "./rows";
import { platformsIn } from "./useWanted";

const C = en.connections;

const base: ListRow = {
  id: "instagram",
  label: "Instagram",
  gives: "",
  held: false,
  broken: false,
  available: true,
  unread: false,
  at: null,
  source: null,
  card: "instagram_publish",
  changes: false,
  through: null,
  connect: null,
};

function draw(
  over: Partial<ListRow>,
  props: Partial<Omit<Parameters<typeof PlatformRow>[0], "row">> = {},
): string {
  return renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale: "en", messages: en, timeZone: "UTC" } as never,
      createElement(
        "table",
        null,
        createElement(
          "tbody",
          null,
          createElement(PlatformRow, {
            row: { ...base, ...over },
            lead: false,
            open: false,
            need: null,
            give: null,
            access: null,
            onPress: () => undefined,
            onGive: () => undefined,
            onNeed: () => undefined,
            ...props,
          }),
        ),
      ),
    ),
  ).replace(/&#x27;/g, "'");
}

describe("a platform's row", () => {
  it("has one button, and no word where there is nothing to say", () => {
    const html = draw({});
    expect(html.match(/<button/g)).toHaveLength(1);
    expect(html).toContain(C.panel.connect);
    expect(html).not.toContain(C.need.no);
  });

  it("says what is connected where that is a sign-in anyone can do, and only until it is", () => {
    const words = { connect: C.posting.connect.facebook, id: "facebook", label: "Facebook" };
    const html = draw(words);
    expect(html).toContain(">Connect Facebook Page</button>");
    expect(draw(words, { open: true })).toContain(C.panel.close);
    expect(draw({ ...words, held: true })).toContain(C.panel.settings);
    expect(draw({ ...words, held: true })).not.toContain(C.posting.connect.facebook);
  });

  it("one of the owner's own can be called not needed until it is connected", () => {
    expect(draw({}, { need: "own" })).toContain(C.need.no);
    expect(draw({ held: true }, { need: "own" })).not.toContain(C.need.no);
    // Someone who may not say so isn't offered it.
    expect(draw({}, { need: "own", onNeed: null })).not.toContain(C.need.no);
  });

  it("one taken off the list says so and can be taken back, also where it can't be connected", () => {
    const html = draw({ available: false, card: null }, { need: "not_needed" });
    expect(html).toContain(C.need.said);
    expect(html).toContain(C.need.yes);
    expect(html).not.toContain(C.panel.connect);
  });

  it("one that can't be connected, or couldn't be checked, has nothing to connect with", () => {
    const not = draw({ available: false });
    expect(not).toContain(C.tiktok.notSetUpYet);
    expect(not).not.toContain("<button");
    const unread = draw({ unread: true });
    expect(unread).toContain(C.panel.unread);
    expect(unread).not.toContain(C.tiktok.notSetUpYet);
    expect(unread).not.toContain("<button");
  });

  it("offers changes only as something to give, and says it once it is given", () => {
    const shop: Partial<ListRow> = { id: "shopify", label: "Shopify", held: true };
    const could = draw(shop, { give: "allow" });
    expect(could).toContain(C.change.title);
    expect(could).not.toContain(C.change.also);
    const given = draw({ ...shop, changes: true });
    // Held with no reading connection: said as what it is.
    expect(given).toContain(C.change.only);
    expect(given).not.toContain(C.change.title);
    expect(draw(shop, { give: "renew" })).toContain(C.change.rest);
  });

  it("says how much access it has where the link to give more would stand (TASKS-TEDI 145)", () => {
    const shop: Partial<ListRow> = { id: "shopify", label: "Shopify", held: true };
    const name = (html: string) => html.slice(0, html.indexOf("</th>"));
    const all = name(draw(shop, { access: { kind: "all" } }));
    // The mark is for the eye; the words say it all.
    expect(all).toContain(`<span aria-hidden="true">✓ </span>${C.change.nothingMore}`);
    expect(all).not.toContain("<button");
    const reads = name(draw(shop, { access: { kind: "reads" } }));
    expect(reads).toContain(C.change.readsNothingMore);
    const part = (left: number) => name(draw(shop, { access: { kind: "part", left } }));
    expect(part(1)).toContain("1 optional permission not allowed yet");
    expect(part(3)).toContain("3 optional permissions not allowed yet");
    expect(part(1)).not.toContain("✓");
    // Opened, it still says so; with something to give, the link stands there alone.
    expect(name(draw(shop, { access: { kind: "all" }, open: true }))).toContain(
      C.change.nothingMore,
    );
    const link = name(draw(shop, { give: "allow", access: { kind: "all" } }));
    expect(link).toContain(C.change.title);
    expect(link).not.toContain(C.change.nothingMore);
    expect(draw(shop)).not.toContain("cn-access");
  });

  it("one to put right says so, and its button does", () => {
    const html = draw({ held: true, broken: true }, { give: "allow" });
    expect(html).toContain(C.fix.needs);
    expect(html).toContain(C.panel.fix);
    expect(html).not.toContain(C.change.title);
  });
});

describe("the owner's own platforms, as the server lists them", () => {
  it("reads the list, and nothing out of anything else", () => {
    expect(platformsIn({ platforms: [], total: 0 })).toEqual([]);
    for (const bad of [null, "x", {}, { platforms: "x" }, { error: "no" }]) {
      expect(platformsIn(bad)).toBeNull();
    }
  });
});
