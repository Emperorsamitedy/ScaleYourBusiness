// The business's website (TASKS-PRESENCE.md P-3, redesigned 2026-11-28): the
// owner's own words, each with its source; a gap with its question; nothing
// invented; the AI label always last; no executable script, form or anything
// loaded; structured data search engines can read.

import { describe, expect, it } from "vitest";
import { money } from "../core/money";
import type { SiteFacts, SiteWords } from "./site";
import {
  LEDE_MAX,
  accentFor,
  dayName,
  draftSite,
  escapeHtml,
  instagramHandle,
  renderSiteHtml,
} from "./site";

const words: SiteWords = {
  offers: "What we offer",
  hours: "Opening hours",
  findUs: "Where to find us",
  label: "This page was put together with AI assistance from the owner's own answers.",
  directions: "Get directions",
  instagram: "Instagram",
  closed: "Closed",
  openNow: "Open now",
  closesAt: "Closes at {time}",
  closedNow: "Closed now",
  opensAt: "Opens at {time}",
  opensDay: "Opens {day} at {time}",
};

const t = (open: string, close: string) => [{ open, close }];
const WEEK = {
  days: {
    mon: [],
    tue: t("07:00", "15:00"),
    wed: t("07:00", "15:00"),
    thu: t("07:00", "15:00"),
    fri: t("07:00", "15:00"),
    sat: t("07:00", "15:00"),
    sun: [],
  },
  unstated: ["sun" as const],
  unparsed: ["closed on public holidays"],
};

function facts(over: Partial<SiteFacts> = {}): SiteFacts {
  return {
    name: "Anna's Bakery",
    description:
      "A small family bakery in Pécs baking sourdough every morning. Pastries, cakes to order and coffee to take away for the people of the old town, six days a week, with bread kept back for regulars who ring ahead.",
    business_type: "Café",
    business_type_code: "cafe",
    opening_hours: "Tue–Sat 7:00–15:00",
    schedule: WEEK,
    timezone: "Europe/Budapest",
    address: "Király u. 12, 7621 Pécs",
    social_accounts: "Just Instagram, @annabakes.pecs",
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
    expect(d.schedule).toMatchObject({
      source_field: "presence.opening_schedule",
      timezone: "Europe/Budapest",
    });
    expect(d.address?.source_field).toBe("legal.postal_address");
    expect(d.offers.map((o) => o.name.source_field)).toEqual(["offers.o1.name", "offers.o2.name"]);
    expect(d.offers[0]!.price).toEqual({
      value: money(180_000, "HUF"),
      source_field: "offers.o1.price",
    });
  });

  it("says how its worked-out pieces were made (rule 6)", () => {
    const d = draftSite(facts());
    expect(d.tagline?.derived_from).toBe("identity.description");
    expect(d.tagline?.formula).toBe("first_sentence");
    expect(d.instagram).toEqual({
      value: "annabakes.pecs",
      derived_from: "marketing.social_accounts",
      formula: "instagram_handle",
    });
  });

  it("names a gap with its question instead of making a line up (rule 5)", () => {
    const d = draftSite(
      facts({ opening_hours: null, schedule: null, address: "  ", offers: [], description: null }),
    );
    expect(d.gaps.map((g) => [g.field, g.question])).toEqual([
      ["identity.description", "1.3"],
      ["offers", "3.1"],
      ["presence.opening_hours", "2.1.1.7"],
      ["legal.postal_address", "11.1e"],
    ]);
    expect(d.ready).toBe(false);
  });

  it("reads an Instagram handle only where the owner gave one", () => {
    expect(instagramHandle("instagram.com/anna.bakes/ and a TikTok")).toBe("anna.bakes");
    expect(instagramHandle("Insta: @annabakes")).toBe("annabakes");
    expect(instagramHandle("TikTok @annabakes")).toBeNull();
    expect(instagramHandle("Instagram, but I forget the name")).toBeNull();
    expect(instagramHandle(null)).toBeNull();
  });
});

describe("the page", () => {
  const html = renderSiteHtml(draftSite(facts()), words, "en");

  it("carries the AI label as its last words, and takes no option to leave it out", () => {
    expect(html).toContain(
      `<footer class="wrap"><p class="label">${escapeHtml(words.label)}</p></footer></body>`,
    );
    expect(renderSiteHtml.length).toBe(3);
  });

  it("says a short description once, and leads a long one with its first sentence", () => {
    const short = renderSiteHtml(
      draftSite(facts({ description: "Sourdough every morning, cakes to order." })),
      words,
      "en",
    );
    // Once on the page itself (the head's title, description and data aside).
    const body = short.slice(short.indexOf("<body>"));
    expect(body.split("Sourdough every morning, cakes to order.").length - 1).toBe(1);
    expect(short).not.toContain('class="about"');

    const long = facts().description!;
    expect(long.length).toBeGreaterThan(LEDE_MAX);
    expect(html).toContain(
      '<p class="lede">A small family bakery in Pécs baking sourdough every morning.</p>',
    );
    expect(html).toContain('<section class="about"><p>Pastries, cakes to order');
    expect(html).not.toContain(
      '<section class="about"><p>A small family bakery in Pécs baking sourdough',
    );
  });

  it("has the week's hours, a closed day as closed, an unstated day left out, and the owner's note", () => {
    expect(html).toContain(
      '<tr data-day="mon"><th scope="row">Monday</th><td><span class="shut">Closed</span></td></tr>',
    );
    expect(html).toContain(
      '<tr data-day="tue"><th scope="row">Tuesday</th><td>07:00–15:00</td></tr>',
    );
    expect(html).not.toContain('data-day="sun"');
    expect(html).toContain('<p class="note">closed on public holidays</p>');
    // The "open now" line is left empty, with its week, for the moment it is served.
    expect(html).toMatch(/<p class="now" data-now="[^"]+"><\/p>/);
  });

  it("offers directions and Instagram as plain links, and nothing else from outside", () => {
    expect(html).toContain(
      'href="https://www.google.com/maps/search/?api=1&amp;query=Kir%C3%A1ly%20u.%2012%2C%207621%20P%C3%A9cs"',
    );
    expect(html).toContain('href="https://www.instagram.com/annabakes.pecs/"');
    const urls = [...html.matchAll(/https?:\/\/[^\s"'<)]+/g)].map((m) => m[0]);
    for (const url of urls) {
      expect(url).toMatch(
        /^https:\/\/(www\.google\.com\/maps\/search\/|www\.instagram\.com\/|schema\.org)/,
      );
    }
    expect(html).not.toMatch(/<form|<iframe|<img|<link|\ssrc=|@import|url\(/i);
  });

  it("carries structured data and no executable script", () => {
    const scripts = [...html.matchAll(/<script([^>]*)>/g)].map((m) => m[1]);
    expect(scripts).toEqual([' type="application/ld+json"']);
    const json = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)![1]!;
    const data = JSON.parse(json) as Record<string, unknown>;
    expect(data).toMatchObject({
      "@context": "https://schema.org",
      "@type": "CafeOrCoffeeShop",
      name: "Anna's Bakery",
      address: "Király u. 12, 7621 Pécs",
      sameAs: ["https://www.instagram.com/annabakes.pecs/"],
      makesOffer: [
        {
          "@type": "Offer",
          itemOffered: { "@type": "Thing", name: "Sourdough loaf" },
          price: "1800.00",
          priceCurrency: "HUF",
        },
      ],
    });
    expect((data.openingHoursSpecification as unknown[]).length).toBe(5);
  });

  it("escapes the owner's words everywhere, even inside the structured data", () => {
    const hostile = renderSiteHtml(
      draftSite(facts({ name: `</script><script>alert("x")</script> & Co` })),
      words,
      "en",
    );
    expect([...hostile.matchAll(/<script/g)]).toHaveLength(1);
    expect(hostile).toContain("&lt;/script&gt;&lt;script&gt;alert(&quot;x&quot;)");
    expect(hostile).toContain("\\u003c/script>\\u003cscript>alert");
  });

  it("writes prices and days in the page's language", () => {
    const hu = renderSiteHtml(draftSite(facts()), words, "hu-HU");
    expect(hu).toMatch(/1\s?800\s?Ft/u);
    expect(hu).toContain('lang="hu-HU"');
    expect(dayName("tue", "hu-HU")).toBe("Kedd");
    expect(dayName("tue", "de-DE")).toBe("Dienstag");
  });

  it("takes only its accent from a kind nobody confirmed", () => {
    const page = renderSiteHtml(
      draftSite(facts({ business_type_code: null, accent_code: "barber" })),
      words,
      "en",
    );
    expect(page).toContain(":root{--accent:#7a2f5a}");
    expect(page).toContain('"@type":"LocalBusiness"');
  });

  it("takes its accent from the kind of business", () => {
    expect(accentFor("cafe")).toBe("#a1401f");
    expect(accentFor("barber")).toBe("#7a2f5a");
    expect(accentFor("retail_shop")).toBe("#1f5c43");
    expect(accentFor(null)).toBe("#1d4e6b");
    expect(html).toContain(":root{--accent:#a1401f}");
  });
});
