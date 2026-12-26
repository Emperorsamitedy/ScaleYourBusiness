import { describe, expect, it } from "vitest";
import { usernameIdea } from "./kit";
import type { PlaceFacts } from "./places";
import { TIKTOK_LIMITS, X_LIMITS, googleKit, tiktokKit, xKit } from "./places";

const facts = (over: Partial<PlaceFacts> = {}): PlaceFacts => ({
  name: "Fernhill Ceramics",
  description:
    "Hand-thrown mugs, bowls and plates made in a small studio in Galway, sold online and at weekend markets across the west of Ireland.",
  business_type: "Shop",
  website: "https://fernhill.example",
  postal_address: "12 Quay Street, Galway",
  opening_hours: "Tue–Sat 10:00–18:00",
  customers_visit: true,
  ...over,
});

describe("the Google Business Profile kit", () => {
  it("hands over the address, hours and website, each with its source", () => {
    const kit = googleKit(facts());
    expect(kit.name).toEqual({ value: "Fernhill Ceramics", source_field: "identity.legal_name" });
    expect(kit.address).toEqual({
      value: "12 Quay Street, Galway",
      source_field: "legal.postal_address",
    });
    expect(kit.hours?.source_field).toBe("presence.opening_hours");
    expect(kit.website?.value).toBe("https://fernhill.example");
    expect(googleKit(facts({ website: "none" })).website).toBeNull();
    expect(googleKit(facts({ website: "None." })).website).toBeNull();
    expect(kit.service_area).toBeNull();
    expect(kit.phone_on_sheet).toBe(false);
    expect(kit.gaps).toEqual([]);
  });

  it("leaves the address off when customers don't come to it, and says why", () => {
    const kit = googleKit(facts({ customers_visit: false, postal_address: null }));
    expect(kit.address).toBeNull();
    expect(kit.service_area).toEqual({ derived_from: "presence.customers_visit" });
    expect(kit.gaps.map((g) => g.key)).not.toContain("postal_address");
  });

  it("names each missing fact with the question that fills it, never a made-up value", () => {
    const kit = googleKit(
      facts({ customers_visit: null, postal_address: null, opening_hours: null, name: null }),
    );
    expect(kit.gaps).toEqual([
      { key: "name", field: "identity.legal_name", question: "1.1" },
      { key: "customers_visit", field: "presence.customers_visit", question: "2.1.1.3" },
      { key: "postal_address", field: "legal.postal_address", question: "11.1e" },
      { key: "opening_hours", field: "presence.opening_hours", question: "2.1.1.7" },
    ]);
    expect(kit.name).toBeNull();
  });
});

describe("the X and TikTok kits keep each platform's stated limits", () => {
  it("X: a bio of 160 or fewer, an @name of letters, numbers and underscores only", () => {
    const kit = xKit(facts());
    expect(kit.bio!.value.length).toBeLessThanOrEqual(X_LIMITS.bio);
    // "fernhill_ceramics" is 17 characters, past X's limit: cut at the underscore.
    expect(kit.username!.value).toBe("fernhill");
    expect(xKit(facts({ name: "Fern Pots" })).username!.value).toBe("fern_pots");
    expect(kit.username!.value).toMatch(/^[a-z0-9_]{1,14}$/);
    expect(kit.name).toEqual({
      value: "Fernhill Ceramics",
      derived_from: "identity.legal_name",
      formula: "as_given",
    });
  });

  it("TikTok: a bio of 80 or fewer, an @name with full stops and none at the end", () => {
    const kit = tiktokKit(facts());
    expect(kit.bio!.value.length).toBeLessThanOrEqual(TIKTOK_LIMITS.bio);
    expect(kit.bio!.formula).not.toBe("as_given");
    expect(kit.username!.value).toBe("fernhill.ceramics");
    expect(kit.username!.value).not.toMatch(/\.$/);
  });

  it("shortens a name too long for TikTok at a whole word", () => {
    const kit = tiktokKit(facts({ name: "The Fernhill Hand-Thrown Ceramics Studio and Shop" }));
    expect(kit.name!.value.length).toBeLessThanOrEqual(TIKTOK_LIMITS.name);
    expect(kit.name!.formula).toBe("cut_at_word");
  });

  it("offers no X @name that X refuses (admin), and lets the owner pick", () => {
    expect(xKit(facts({ name: "Admin Services" })).username).toBeNull();
    expect(tiktokKit(facts({ name: "Admin Services" })).username?.value).toBe("admin.services");
  });

  it("names the gaps, never a made-up value", () => {
    const kit = xKit(facts({ name: null, description: null }));
    expect(kit.name).toBeNull();
    expect(kit.bio).toBeNull();
    expect(kit.username).toBeNull();
    expect(kit.gaps.map((g) => g.key)).toEqual(["name", "description"]);
  });
});

describe("usernameIdea with an underscore", () => {
  it("joins with underscores and cuts at one when it must", () => {
    expect(usernameIdea("Kovács & Társa Könyvelő", 14, "_")).toBe("kovacs_tarsa");
    expect(usernameIdea("Café Ünnep", 30, "_")).toBe("cafe_unnep");
  });

  it("is unchanged with the full stop it always used", () => {
    expect(usernameIdea("Kovács & Társa")).toBe("kovacs.tarsa");
  });
});
