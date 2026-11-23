// The one-page site draft (TASKS-PRESENCE.md P-3): the owner's own words,
// each with its source; a gap with its question; the AI label always last.

import { describe, expect, it } from "vitest";
import { money } from "../core/money";
import type { SiteFacts, SiteWords } from "./site";
import { draftSite, escapeHtml, renderSiteHtml } from "./site";

const words: SiteWords = {
  offers: "What we sell",
  hours: "Opening hours",
  findUs: "Where to find us",
  label: "This page was put together with AI assistance from the owner's own answers.",
};

function facts(over: Partial<SiteFacts> = {}): SiteFacts {
  return {
    name: "Anna's Bakery",
    description:
      "A small family bakery in Pécs baking sourdough every morning, with pastries, cakes to order and coffee to take away for the people of the old town.",
    business_type: "Food and drink",
    opening_hours: "Tue–Sat 7:00–15:00",
    address: "Király u. 12, 7621 Pécs",
    offers: [
      { id: "o1", name: "Sourdough loaf", description: null, price: money(180_000, "HUF") },
      { id: "o2", name: "Cake to order", description: "Two days' notice", price: null },
      { id: "o3", name: null, description: "nameless", price: null },
    ],
    ...over,
  };
}

describe("the draft", () => {
  it("holds the owner's words, each with the fact it came from", () => {
    const d = draftSite(facts());
    expect(d.ready).toBe(true);
    expect(d.gaps).toEqual([]);
    expect(d.name).toEqual({ value: "Anna's Bakery", source_field: "identity.legal_name" });
    expect(d.opening_hours?.source_field).toBe("presence.opening_hours");
    expect(d.address?.source_field).toBe("legal.postal_address");
    expect(d.offers.map((o) => o.name.source_field)).toEqual(["offers.o1.name", "offers.o2.name"]);
    expect(d.offers[0]!.price).toEqual({
      value: money(180_000, "HUF"),
      source_field: "offers.o1.price",
    });
  });

  it("says how its one worked-out line was made (rule 6)", () => {
    const d = draftSite(facts());
    expect(d.tagline?.derived_from).toBe("identity.description");
    expect(d.tagline?.formula).not.toBe("as_given");
    expect(d.tagline!.value.length).toBeLessThanOrEqual(100);
    // A short description is not said twice.
    expect(draftSite(facts({ description: "Sourdough, every morning." })).tagline).toBeNull();
  });

  it("names a gap with its question instead of making a line up (rule 5)", () => {
    const d = draftSite(
      facts({ opening_hours: null, address: "  ", offers: [], description: null }),
    );
    expect(d.gaps.map((g) => [g.field, g.question])).toEqual([
      ["identity.description", "1.3"],
      ["offers", "3.1"],
      ["presence.opening_hours", "2.1.1.7"],
      ["legal.postal_address", "11.1e"],
    ]);
    expect(d.ready).toBe(false);
  });
});

describe("the page", () => {
  it("carries the AI label as its last words, and takes no option to leave it out", () => {
    const html = renderSiteHtml(draftSite(facts()), words, "en");
    expect(html).toContain(`<footer><p class="label">${escapeHtml(words.label)}</p></footer>`);
    expect(html.indexOf('class="label"')).toBeGreaterThan(html.indexOf("Király"));
    expect(renderSiteHtml.length).toBe(3);
  });

  it("escapes the owner's words, and has no script, form or outside request", () => {
    const html = renderSiteHtml(
      draftSite(facts({ name: `<script>alert("x")</script> & Co` })),
      words,
      "en",
    );
    expect(html).not.toMatch(/<script|<form|<iframe|<img|<link|src=|https?:\/\//i);
    expect(html).toContain("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; Co");
  });

  it("writes a price from minor units in the page's language (HUF has two, ISO 4217)", () => {
    const html = renderSiteHtml(draftSite(facts()), words, "hu-HU");
    expect(html).toContain("Sourdough loaf");
    expect(html).toMatch(/1\s?800\s?Ft/u);
    expect(html).toContain('lang="hu-HU"');
  });
});
