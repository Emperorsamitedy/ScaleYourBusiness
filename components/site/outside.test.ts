// /site/outside in words: every finding, state and source has its sentence
// in every language, and the answer keeps the person's own lines.

import { describe, expect, it } from "vitest";
import { LOCALES } from "../../lib/i18n/locales";
import { localeTr } from "../../lib/i18n/request-tr";
import { AD_RULES } from "../../lib/research/ad-rules";
import type { SocialFinding } from "../../lib/research/social-profiles";
import { FINDING_CODES, SOCIAL_PLATFORMS } from "../../lib/research/social-profiles";
import { findingText, howText, lawText, sameLine, seenText, withLine } from "./OutsideScreen";

const finding = (over: Partial<SocialFinding>): SocialFinding => ({
  code: "quiet",
  platforms: ["instagram"],
  seen: null,
  where: "https://www.instagram.com/bodza/",
  seen_at: "2026-12-26T10:00:00.000Z",
  ...over,
});

describe("the page's sentences", () => {
  it("has one for every finding, way of looking and source, in all seven languages", async () => {
    for (const locale of LOCALES) {
      const tr = await localeTr(locale, "outside");
      const texts = [
        ...FINDING_CODES.map((code) => findingText(finding({ code }), tr)),
        ...SOCIAL_PLATFORMS.flatMap((platform) =>
          (["connection", "public", "closed", "failed"] as const).map((how) =>
            howText({ platform, how }, tr),
          ),
        ),
        ...AD_RULES.map((r) => lawText({ ...r, celex: r.celex ?? null }, tr)),
      ];
      for (const t of texts) expect(t, locale).not.toMatch(/outside\.[a-z]|\{|^$/);
    }
  });

  it("offers a connection only where ScaleX has one", async () => {
    const tr = await localeTr("en", "outside");
    expect(howText({ platform: "instagram", how: "closed" }, tr)).toContain("connected");
    expect(howText({ platform: "linkedin", how: "closed" }, tr)).not.toContain("connected");
  });

  it("names an EU act in the reader's language and a national law as it is called", async () => {
    const hu = await localeTr("hu-HU", "outside");
    const by = (id: string) => {
      const r = AD_RULES.find((x) => x.id === id)!;
      return lawText({ ...r, celex: r.celex ?? null }, hu);
    };
    expect(by("eu_food_health")).toBe("1924/2006 EU-rendelet, 10. cikk (1)");
    expect(by("eu_cures")).toBe("2005/29 EU-irányelv, melléklet, I 17");
    expect(by("hu_alcohol")).toBe("2008. évi XLVIII. törvény, 18. § (1)");
  });

  it("says once what Hungary's law and the EU's both say, with each source", async () => {
    const tr = await localeTr("en", "outside");
    const list = ["hu_sale_price", "eu_sale_price", "hu_alcohol"].map((id) => ({ id }));
    expect(sameLine(list, tr).map((g) => g.rules.map((r) => r.id))).toEqual([
      ["hu_sale_price", "eu_sale_price"],
      ["hu_alcohol"],
    ]);
  });

  it("doesn't claim a name was seen on a profile TikTok doesn't know", async () => {
    const tr = await localeTr("en", "outside");
    const p = { platform: "tiktok" as const, how: "public" as const };
    expect(howText({ ...p, seen: { not_found: true } }, tr)).toContain("no such profile");
    expect(howText({ ...p, seen: { name: "Bodza" } }, tr)).toContain("Only the name");
  });

  it("shows what was seen, and nothing for an absence", async () => {
    const tr = await localeTr("en", "outside");
    expect(seenText(finding({ seen: "2026-10-01T09:00:00.000Z" }), tr, "en")).toBe(
      "Last post: 1 Oct 2026.",
    );
    expect(seenText(finding({ code: "bio_empty" }), tr, "en")).toBeNull();
    expect(seenText(finding({ code: "names_differ", seen: "A, B" }), tr, "en")).toBe(
      "Seen: “A, B”.",
    );
  });
});

describe("the answer on the page", () => {
  it("gains a ticked line once and loses only that line", () => {
    expect(withLine("", "Rule.", true)).toBe("Rule.");
    expect(withLine("My own words.", "Rule.", true)).toBe("My own words.\nRule.");
    expect(withLine("My own words.\nRule.", "Rule.", true)).toBe("My own words.\nRule.");
    expect(withLine("My own words.\nRule.", "Rule.", false)).toBe("My own words.");
    // A line the person has rewritten is theirs: unticking leaves it.
    expect(withLine("Rule, in my words.", "Rule.", false)).toBe("Rule, in my words.");
  });
});
