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
  read: null,
  reading: true,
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
    expect(not).toContain(C.status.unavailable);
    expect(not).not.toContain("<button");
    const unread = draw({ unread: true });
    expect(unread).toContain(C.panel.unread);
    expect(unread).not.toContain(C.status.unavailable);
    expect(unread).not.toContain("<button");
  });

  it("says in grey that one of the owner's own isn't connected, and on no other row", () => {
    expect(draw({}, { need: "own" })).toContain(C.status.notConnected);
    expect(draw({})).not.toContain(C.status.notConnected);
    expect(draw({}, { need: "not_needed" })).not.toContain(C.status.notConnected);
    expect(draw({ held: true }, { need: "own" })).not.toContain(C.status.notConnected);
  });

  it("beside Connected: when it was read, that the last read failed, or that none has run", () => {
    const on: Partial<ListRow> = { held: true, at: "14:00" };
    const read = C.panel.readAt.replace("{at}", "14:00");
    expect(draw(on)).toContain(read);
    const failed = draw({ ...on, read: "failed" });
    expect(failed).toContain(C.status.connected);
    expect(failed).toContain(C.status.readFailed);
    expect(failed).not.toContain(read);
    expect(draw({ held: true, read: "never" })).toContain(C.status.notRead);
    const plain = draw({ held: true });
    for (const said of [C.status.readFailed, C.status.notRead]) expect(plain).not.toContain(said);
  });

  it("with only the permission to change, it isn't called connected, and is offered to be", () => {
    const shop: Partial<ListRow> = { id: "shopify", label: "Shopify", held: true, changes: true };
    const html = draw({ ...shop, reading: false });
    expect(html).toContain(C.status.notReading);
    expect(html).toContain(C.change.also);
    expect(html).toContain(`>${C.panel.connect}<span class="sr-only"> Shopify</span></button>`);
    expect(html).not.toContain("cn-live");
    const both = draw(shop);
    expect(both).toContain("cn-live");
    expect(both).toContain(`>${C.panel.settings}<span class="sr-only"> Shopify</span></button>`);
  });

  it("offers more access in one way, whatever is left to give", () => {
    const shop: Partial<ListRow> = { id: "shopify", label: "Shopify", held: true };
    for (const give of ["allow", "renew"] as const) {
      const html = draw(shop, { give });
      expect(html).toContain(C.status.more);
      // Opened, the way to give it stands under the row.
      expect(draw(shop, { give, open: true })).not.toContain(C.status.more);
    }
    expect(draw(shop, { access: "part" })).toContain(C.status.more);
    expect(draw(shop)).not.toContain(C.status.more);
  });

  it("says how much access it has where the link to give more would stand (TASKS-TEDI 145)", () => {
    const shop: Partial<ListRow> = { id: "shopify", label: "Shopify", held: true };
    const name = (html: string) => html.slice(0, html.indexOf("</th>"));
    const all = name(draw(shop, { access: "all" }));
    // The mark is for the eye; the words say it all.
    expect(all).toMatch(/<svg[^>]*aria-hidden="true"/);
    expect(all).toContain(C.status.highest);
    expect(all).not.toContain("<button");
    const part = name(draw(shop, { access: "part" }));
    expect(part).not.toContain(C.status.highest);
    expect(part).not.toContain("<svg");
    // Opened, it still says so; with something to give, the link stands there alone.
    expect(name(draw(shop, { access: "all", open: true }))).toContain(C.status.highest);
    expect(name(draw(shop, { give: "allow", access: "all" }))).not.toContain(C.status.highest);
    expect(draw(shop)).not.toContain("cn-access");
  });

  it("one to put right says so, and its button does", () => {
    const html = draw({ held: true, broken: true }, { give: "allow" });
    expect(html).toContain(C.status.needsFixing);
    expect(html).toContain(C.panel.fix);
    expect(html).not.toContain(C.status.more);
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
