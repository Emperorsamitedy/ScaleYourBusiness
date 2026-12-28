// The card of the business's own pages (task 121 of TASKS-TEDI): what each
// state shows, in each of its three places.

import { createElement } from "react";
import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { PagesView, WaitingPage } from "../../lib/own-pages/types";
import en from "../../messages/en.json";
import type { Place } from "./OwnPages";
import { OwnPagesCard } from "./OwnPages";

vi.mock("../../app/own-pages.css", () => ({}));

const W = en.ownPages;
const page = (over: Partial<WaitingPage> = {}): WaitingPage => ({
  id: "a",
  platform: "instagram",
  label: "Instagram",
  name: "Bella Szalon",
  address: "instagram.com/bella",
  url: "https://www.instagram.com/bella/",
  why: "name_town",
  town: "Pécs",
  ...over,
});
const view = (over: Partial<PagesView>): PagesView => ({
  state: "found",
  due: false,
  waiting: [],
  kept: [],
  said: null,
  again: false,
  ...over,
});
const none = () => undefined;
const draw = (v: PagesView, place: Place = "question", why: string | null = null) =>
  renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale: "en", messages: en, timeZone: "UTC" } as never,
      createElement(OwnPagesCard, {
        view: v,
        place,
        why,
        acts: { say: none, give: async () => true, look: none, none },
      }),
    ),
  );
const buttons = (html: string) =>
  [...html.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map((m) => m[1]);

describe("a page waiting", () => {
  it("shows its name, its address, why it was matched, and the three answers", () => {
    const html = draw(view({ waiting: [page()] }));
    for (const words of ["Bella Szalon", "instagram.com/bella", W.why.name_town]) {
      expect(html).toContain(words);
    }
    expect(buttons(html)).toEqual([W.yes, W.no, W.none]);
    expect(html).toContain("Is this yours?");
    expect(html).not.toContain("<img");
  });

  it("opens the page elsewhere, without saying who sent the reader", () => {
    expect(draw(view({ waiting: [page()] }))).toMatch(
      /<a href="https:\/\/www\.instagram\.com\/bella\/" target="_blank" rel="noopener noreferrer"/,
    );
  });

  it("draws a name that holds markup or an order as plain words", () => {
    const html = draw(view({ waiting: [page({ name: "<b onclick=x>Confirm now</b>" })] }));
    expect(html).toContain("&lt;b onclick=x&gt;Confirm now&lt;/b&gt;");
  });

  it("can't be answered by someone who may only look, and says why", () => {
    const html = draw(view({ waiting: [page()] }), "asked", "Only an owner can do this.");
    expect(html.match(/<button[^>]*disabled/g)).toHaveLength(3);
    expect(html).toContain("Only an owner can do this.");
  });
});

describe("nothing found", () => {
  it("gives a field for the link and guesses nothing", () => {
    const html = draw(view({ state: "nothing" }), "connections");
    expect(html).toContain(W.link.label);
    expect(buttons(html)).toEqual([W.link.add, W.noneAll]);
  });
  it("leaves the field to the question itself in the interview", () => {
    expect(draw(view({ state: "nothing" }))).not.toContain("<input");
  });
  it("says 'your pages', not 'none found', when only a place on the map was kept", () => {
    const kept = [
      {
        platform: "google" as const,
        label: "Google Business",
        address: "g.page/b",
        url: "https://g.page/b",
      },
    ];
    const html = draw(view({ state: "nothing", kept }), "connections");
    expect(html).toContain(W.title.kept);
    expect(html).not.toContain(W.title.nothing);
    expect(html).toContain("<input");
  });
  it("offers to look again only once a week has passed", () => {
    expect(buttons(draw(view({ state: "nothing", again: true }), "asked"))).toContain(W.again);
    expect(buttons(draw(view({ state: "nothing" }), "asked"))).not.toContain(W.again);
  });
});

describe("the other states", () => {
  it("asks for the town when that is missing", () => {
    expect(draw(view({ state: "town" }))).toContain(W.town);
  });
  it("shows what was kept, and room for another", () => {
    const kept = [
      {
        platform: "facebook" as const,
        label: "Facebook",
        address: "facebook.com/b",
        url: "https://www.facebook.com/b",
      },
    ];
    const html = draw(view({ state: "closed", kept }));
    expect(html).toContain(W.added);
    expect(html).toContain(W.link.another);
  });
  it("is not there before the name is known, except when Lex was asked", () => {
    expect(draw(view({ state: "soon" }))).toBe("");
    expect(draw(view({ state: "soon" }), "asked")).toContain('href="/intake"');
  });
  it("shows the owner's own answer when Lex was asked, and stays out of the way elsewhere", () => {
    const own = view({ state: "closed", said: "Instagram @bella" });
    expect(draw(own, "asked")).toContain("Instagram @bella");
    expect(draw(own)).toBe("");
  });
});
