// Presence detection (TASKS-PRESENCE.md P-1): present, missing and unknown
// stay distinct (rule 5), and every state says what it was read from and how
// (rule 6).

import { describe, expect, it } from "vitest";
import type { FactRead, PresenceFacts, PresenceState } from "./detect";
import { addressIn, detectPresence, missingTargets, namesPlatform, presenceRef } from "./detect";

const unasked: FactRead = { status: "unasked", value: null };
const said = (value: unknown): FactRead => ({ status: "answered", value });

function facts(over: Partial<PresenceFacts> = {}): PresenceFacts {
  return {
    type: said("both"),
    website: unasked,
    platforms: unasked,
    social: unasked,
    channels: [],
    connected: { facebook: false, instagram: false, tiktok: false },
    ...over,
  };
}

const byKind = (states: PresenceState[], kind: PresenceState["kind"]) =>
  states.find((s) => s.kind === kind)!;

describe("a website", () => {
  it("is present when the owner gave a web address, quoted as the basis", () => {
    const s = byKind(
      detectPresence(facts({ website: said("https://www.pekseg-anna.hu/") })),
      "website",
    );
    expect(s).toEqual({
      kind: "website",
      state: "present",
      basis: {
        field: "presence.website_url",
        how: "website_answer",
        quote: "https://www.pekseg-anna.hu/",
      },
    });
  });

  it("is present once ScaleX hosts its page, whatever was answered (P-4a)", () => {
    const s = byKind(
      detectPresence(facts({ type: said("physical_only"), hosted: true })),
      "website",
    );
    expect(s).toEqual({
      kind: "website",
      state: "present",
      basis: { field: "presence_sites", how: "hosted" },
    });
  });

  it("is present when a sales channel runs on it, whatever was typed", () => {
    const s = byKind(
      detectPresence(facts({ channels: [{ type: "website", platform: "own_website" }] })),
      "website",
    );
    expect(s.state).toBe("present");
    expect(s.basis.how).toBe("sales_channel");
  });

  it("is missing when the answer names no web address", () => {
    const s = byKind(detectPresence(facts({ website: said("we don't have one") })), "website");
    expect(s.state).toBe("missing");
    expect(s.basis).toEqual({
      field: "presence.website_url",
      how: "website_answer_no_address",
      quote: "we don't have one",
    });
  });

  it("is missing when the address given is a page on a social platform, and that platform is present", () => {
    const states = detectPresence(facts({ website: said("facebook.com/annabakery") }));
    expect(byKind(states, "website").basis.how).toBe("website_answer_is_social");
    expect(byKind(states, "website").state).toBe("missing");
    expect(byKind(states, "facebook").state).toBe("present");
  });

  it("is missing for a business the owner said is physical only", () => {
    const s = byKind(detectPresence(facts({ type: said("physical_only") })), "website");
    expect(s).toEqual({
      kind: "website",
      state: "missing",
      basis: { field: "presence.type", how: "physical_only" },
    });
  });

  it("is unknown, never missing, when the owner said they don't know or skipped it", () => {
    for (const status of ["unknown", "skipped"] as const) {
      const s = byKind(detectPresence(facts({ website: { status, value: null } })), "website");
      expect(s.state).toBe("unknown");
      expect(s.state === "unknown" && s.question).toBe("2.1.2.1");
      expect(s.basis.how).toBe(status === "unknown" ? "said_unknown" : "skipped");
    }
  });

  it("asks whether the business is online at all before asking for an address", () => {
    const s = byKind(detectPresence(facts({ type: unasked })), "website");
    expect(s.state === "unknown" && s.question).toBe("2.1");
  });
});

describe("a social account", () => {
  it("is present when the publishing connection holds it", () => {
    const states = detectPresence(
      facts({
        connected: { facebook: true, instagram: false, tiktok: true },
        social: said("none"),
      }),
    );
    expect(byKind(states, "facebook").basis).toEqual({
      field: "connection:meta_publish",
      how: "connected",
    });
    expect(byKind(states, "tiktok").basis).toEqual({
      field: "connection:tiktok_publish",
      how: "connected",
    });
    // The answer "none" still decides what the connection does not hold.
    expect(byKind(states, "instagram").state).toBe("missing");
  });

  it("is present when the owner names it, in any of the ways owners write it", () => {
    const states = detectPresence(facts({ social: said("Insta: @anna.bakes, and a TikTok") }));
    expect(byKind(states, "instagram").state).toBe("present");
    expect(byKind(states, "tiktok").state).toBe("present");
    expect(byKind(states, "facebook")).toEqual({
      kind: "facebook",
      state: "missing",
      basis: {
        field: "marketing.social_accounts",
        how: "social_answer_names_other",
        quote: "Insta: @anna.bakes, and a TikTok",
      },
    });
  });

  it("is missing when the owner says they don't have it, though they name it", () => {
    const states = detectPresence(facts({ social: said("Nincs Instagramunk, csak Facebook") }));
    expect(byKind(states, "instagram").state).toBe("missing");
    expect(byKind(states, "facebook").state).toBe("present");
    const site = detectPresence(facts({ website: said("nincs, csak Facebook oldalunk van") }));
    expect(byKind(site, "website").state).toBe("missing");
    expect(byKind(site, "facebook").state).toBe("present");
  });

  it("reads the names in Russian and an address on the platform", () => {
    expect(namesPlatform("есть инстаграм", "instagram")).toBe(true);
    expect(namesPlatform("www.tiktok.com/@anna", "tiktok")).toBe(true);
    expect(namesPlatform("Тикток", "tiktok")).toBe(true);
    expect(namesPlatform("nincs", "facebook")).toBe(false);
  });

  it("is present when a sales channel or a social shop runs on it", () => {
    const states = detectPresence(
      facts({
        channels: [{ type: "social_organic", platform: "instagram" }],
        platforms: said(["facebook_shop"]),
      }),
    );
    expect(byKind(states, "instagram").basis.how).toBe("sales_channel");
    expect(byKind(states, "facebook").basis.how).toBe("platforms_answer");
  });

  it("is unknown when the question was never answered", () => {
    const s = byKind(detectPresence(facts()), "facebook");
    expect(s).toEqual({
      kind: "facebook",
      state: "unknown",
      question: "8.1h",
      basis: { field: "marketing.social_accounts", how: "not_asked" },
    });
  });
});

describe("what can be proposed", () => {
  it("is one target per thing to build, the Page and Instagram together, and never an unknown", () => {
    const states = detectPresence(
      facts({ type: said("physical_only"), social: said("only Facebook") }),
    );
    const targets = missingTargets(states);
    expect(targets.map((t) => t.target)).toEqual(["website", "meta", "tiktok"]);
    expect(targets.find((t) => t.target === "meta")!.missing.map((s) => s.kind)).toEqual([
      "instagram",
    ]);

    const none = missingTargets(
      detectPresence(facts({ website: { status: "unknown", value: null } })),
    );
    expect(none).toEqual([]);
  });

  it("refers to each target by one stable ref", () => {
    expect(presenceRef("website")).toBe("presence:website");
    expect(presenceRef("meta")).toBe("presence:meta");
  });

  it("finds an address only where there is one", () => {
    expect(addressIn("see bakery.example.co.uk for prices")).toBe("bakery.example.co.uk");
    expect(addressIn("no site yet.")).toBeNull();
    expect(addressIn("e.g. nothing")).toBeNull();
    expect(addressIn("Nincs. Csak Facebook oldalunk van.")).toBeNull();
    // At the end of a sentence, in quotes, and with accented letters.
    expect(addressIn("A weboldalunk a pékség.hu.")).toBe("pékség.hu");
    expect(addressIn('"www.shop.example"')).toBe("shop.example");
    expect(addressIn("我们的网站是shop.example。")).toBe("shop.example");
    expect(addressIn("https://кофейня.рф/меню")).toBe("кофейня.рф");
    expect(addressIn("ул. Ленина, д.5")).toBeNull();
  });
});

describe("what they wrote for where they sell", () => {
  const wrote = (text: string, over: Parameters<typeof facts>[0] = {}) =>
    detectPresence(facts({ own_words: [{ field: "presence.platforms", text }], ...over }));
  it("shows a page it names, in their words", () => {
    const states = wrote("DMs on our Instagram");
    expect(byKind(states, "instagram")).toEqual({
      kind: "instagram",
      state: "present",
      basis: { field: "presence.platforms", how: "own_words", quote: "DMs on our Instagram" },
    });
    expect(byKind(states, "facebook").state).toBe("unknown");
  });
  it("takes no address there for a website of their own: it asks, quoting it", () => {
    for (const text of ["market.example and craft fairs", "annaswool.example"]) {
      expect(byKind(wrote(text), "website"), text).toEqual({
        kind: "website",
        state: "unknown",
        question: "2.1.2.1",
        basis: { field: "presence.platforms", how: "own_words", quote: text },
      });
    }
    for (const text of ["etsy.com/shop/annaswool", "the Saturday market"]) {
      expect(byKind(wrote(text), "website").basis.how, text).toBe("not_asked");
    }
  });
  it("never outweighs the owner's own answer about a website", () => {
    const none = wrote("market.example", { website: said("we don't have one") });
    expect(byKind(none, "website").state).toBe("missing");
    const shop = wrote("market.example", { type: said("physical_only") });
    expect(byKind(shop, "website").basis.how).toBe("physical_only");
    const own = wrote("market.example", { website: said("annaswool.example") });
    expect(byKind(own, "website")).toMatchObject({
      state: "present",
      basis: { how: "website_answer", quote: "annaswool.example" },
    });
  });
});
