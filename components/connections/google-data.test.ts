// "Which website is yours?" (task 120): what is listed, what is chosen already,
// and what is said when only one of Google's two will connect.

import { createElement } from "react";
import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { GoogleDataPick } from "../../lib/connectors/oauth-google/login";
import { GOOGLE_DATA_REASONS } from "../../lib/connectors/oauth-google/reasons";
import en from "../../messages/en.json";
import { WebsitePick, googleDataCardIn, isGoogleDataCard } from "./GoogleData";

const C = en.connections.googleData;
const site = (name: string, property_id: string | null, site_url: string | null) => ({
  id: name,
  name,
  property_name: null,
  property_id,
  site_url,
  own: false,
});
const pick = (over: Partial<GoogleDataPick> = {}): GoogleDataPick => ({
  websites: [site("one.example", "1", "s"), site("two.example", null, "s")],
  chosen: "two.example",
  left_out: [],
  unread: [],
  ...over,
});
const drawn = (of: GoogleDataPick): string =>
  renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale: "en", messages: en, timeZone: "UTC" } as never,
      createElement(WebsitePick, {
        at: "ga4",
        pick: of,
        busy: false,
        onChoose: () => undefined,
        onForget: () => undefined,
      }),
    ),
  );

describe("which website is yours", () => {
  it("lists each with what it gives, the likeliest chosen", () => {
    const html = drawn(pick());
    expect(html).toContain(C.gives.both);
    expect(html).toContain(C.gives.searches);
    expect(html.match(/checked=""/g)).toHaveLength(1);
    expect(html).toMatch(/checked="" value="two\.example"|value="two\.example" checked=""/);
    expect(html).not.toContain(C.again);
  });
  it("waits for a choice when none is likelier", () => {
    const html = drawn(pick({ chosen: null }));
    expect(html).not.toContain('checked=""');
    expect(html).toMatch(/class="next" disabled=""/);
  });
  it("names the one that wasn't ticked, and offers the sign-in again", () => {
    const html = drawn(pick({ left_out: ["ga4"] }));
    expect(html).toContain("Google Analytics wasn’t ticked");
    expect(html).toContain("only Search Console connects");
    expect(html).toContain(C.again);
  });
  it("says when Google shows none", () => {
    const html = drawn(pick({ websites: [], chosen: null }));
    expect(html).toContain(C.none.title);
    expect(html).not.toContain('type="radio"');
  });
});

it("stands on its two cards only, and opens the one a sign-in came back to", () => {
  expect(isGoogleDataCard("ga4")).toBe(true);
  expect(isGoogleDataCard("stripe")).toBe(false);
  expect(googleDataCardIn("?google_data=pick&at=search_console")).toBe("search_console");
  // An address that names neither card still says how the sign-in went.
  expect(googleDataCardIn("?google_data=pick&at=stripe")).toBe("ga4");
  expect(googleDataCardIn("")).toBeNull();
});

it("has a sentence for every reason", () => {
  for (const reason of GOOGLE_DATA_REASONS) expect(C.reason).toHaveProperty(reason);
});
