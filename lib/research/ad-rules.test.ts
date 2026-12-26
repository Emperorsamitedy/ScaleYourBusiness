// Item 51 of TASKS-TEDI — the advertising rules' table and its lookup, held
// to specs/ad-restrictions-v1.json, the bank's vocabulary and the seven
// languages. Pure: no request, no database.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import spec from "../../specs/ad-restrictions-v1.json";
import bank from "../../specs/question-bank-v1.json";
import en from "../../messages/en.json";
import { CATEGORY_WORDS } from "../ads/targeting";
import {
  AD_RULES,
  AD_TOPICS,
  officialPage,
  quoteStands,
  ruleUrl,
  rulesFor,
  sellsProducts,
  topicsOfType,
} from "./ad-rules";
import { EU_COUNTRIES } from "./ad-library";

const ids = (args: Partial<Parameters<typeof rulesFor>[0]>) =>
  rulesFor({ topics: [], products: false, countries: ["HU"], ...args }).map((r) => r.id);

describe("the table", () => {
  it("gives every rule a source, words that stand there and the day they were read", () => {
    expect(new Set(AD_RULES.map((r) => r.id)).size).toBe(AD_RULES.length);
    for (const r of AD_RULES) {
      expect(Boolean(r.url) !== Boolean(r.celex), `${r.id}: a page or an EU act`).toBe(true);
      expect(ruleUrl(r), r.id).toMatch(
        /^https:\/\/(net\.jogtar\.hu|eur-lex\.europa\.eu|support\.google\.com|ads\.tiktok\.com)\//,
      );
      expect(r.quote.length, r.id).toBeGreaterThan(15);
      expect(r.read_on, r.id).toMatch(/^2026-\d\d-\d\d$/);
      expect(["everyone", "products", ...AD_TOPICS], r.id).toContain(r.topic);
      expect(r.where, r.id).toMatch(/^(HU|EU|google|tiktok)$/);
    }
  });

  it("names only kinds of business and of goods the bank knows", () => {
    const words = (v: "business_type" | "sells_type") => {
      const list = (bank.vocabularies as unknown as Record<string, unknown>)[v];
      return JSON.stringify(list);
    };
    for (const type of [...Object.keys(spec.by_business_type), ...spec.products_business_types]) {
      expect(words("business_type"), type).toContain(`"${type}"`);
    }
    for (const s of spec.products_when_sells) expect(words("sells_type")).toContain(`"${s}"`);
    for (const topics of Object.values(spec.by_business_type)) {
      for (const t of topics) expect(AD_TOPICS).toContain(t);
    }
  });

  it("has words for every rule and topic, and none for a rule that is gone", () => {
    expect(Object.keys(en.outside.rule).sort()).toEqual(AD_RULES.map((r) => r.id).sort());
    expect(Object.keys(en.outside.topic).sort()).toEqual([...AD_TOPICS].sort());
  });

  it("puts no ad under Meta's special categories by a rule about something else", () => {
    // The saved answer is read for these words (lib/ads/targeting).
    const own: Record<string, string> = { credit: "credit", gambling: "gambling" };
    for (const r of AD_RULES) {
      const text = en.outside.rule[r.id as keyof typeof en.outside.rule];
      const hit = CATEGORY_WORDS.filter((c) => c.pattern.test(text)).map((c) => c.category);
      if (!(r.topic in own)) expect(hit, r.id).toEqual([]);
    }
  });
});

describe("which rules a business gets", () => {
  it("a bar in Hungary: alcohol and food, by its kind", () => {
    const got = ids({ topics: topicsOfType("bar") });
    expect(got).toContain("hu_alcohol");
    expect(got).toContain("eu_alcohol_health");
    expect(got).toContain("eu_food_health");
    expect(got).toContain("google_alcohol");
    expect(got).not.toContain("hu_tobacco");
    expect(got).not.toContain("eu_sale_price");
  });

  it("a consultant gets what holds for everyone, and no platform's rules on goods it doesn't sell", () => {
    expect(ids({ topics: topicsOfType("consulting") })).toEqual(["hu_misleading", "eu_green"]);
    expect(topicsOfType(null)).toEqual([]);
  });

  it("goods bring the rule on sale prices", () => {
    expect(sellsProducts("consulting", ["physical_products"])).toBe(true);
    expect(sellsProducts("retail_shop", [])).toBe(true);
    expect(sellsProducts("consulting", ["services"])).toBe(false);
    expect(ids({ products: true })).toContain("hu_sale_price");
  });

  it("the EU's rule stands in for a member state's own, once each", () => {
    const de = ids({ topics: ["tobacco"], products: true, countries: ["DE"] });
    expect(de).toEqual([
      "eu_misleading",
      "eu_green",
      "eu_sale_price",
      "eu_tobacco",
      "google_tobacco",
    ]);
    expect(ids({ topics: ["tobacco"], countries: ["HU"] })).not.toContain("eu_tobacco");
    // Selling to both, the member state keeps its EU rule beside Hungary's own.
    expect(ids({ topics: ["tobacco"], countries: ["HU", "DE"] })).toEqual(
      expect.arrayContaining(["hu_tobacco", "eu_tobacco"]),
    );
  });

  it("an ad for credit in Hungary carries both the rate and the warning", () => {
    const got = ids({ topics: ["credit"] });
    expect(got).toEqual(expect.arrayContaining(["hu_credit", "hu_credit_warning"]));
    expect(got).not.toContain("eu_credit");
  });

  it("the EU named as a whole gets its common rules and no member state's own", () => {
    const got = ids({ products: true, countries: ["EU"] });
    expect(got).toEqual(["eu_misleading", "eu_green", "eu_sale_price"]);
  });

  it("outside the EU no European law is claimed", () => {
    for (const r of rulesFor({ topics: AD_TOPICS, products: true, countries: ["US"] })) {
      expect(["google", "tiktok"], r.id).toContain(r.where);
    }
    expect(ids({ countries: [] })).toEqual([]);
    expect(EU_COUNTRIES.has("US")).toBe(false);
  });
});

describe("the sources", () => {
  it("opens an EU act in the reader's language, English where the EU has none", () => {
    const act = { celex: "32003L0033" };
    expect(ruleUrl(act, "hu-HU")).toContain("/legal-content/HU/TXT/?uri=CELEX:32003L0033");
    expect(ruleUrl(act, "ru-RU")).toContain("/legal-content/EN/");
    expect(ruleUrl({ url: "https://net.jogtar.hu/x" }, "hu-HU")).toBe("https://net.jogtar.hu/x");
  });

  it("takes a country's own government or regulator, not one that looks like it", () => {
    for (const [u, country] of [
      ["https://www.gov.uk/marketing-advertising-law", "GB"],
      ["https://www.ftc.gov/business-guidance", "US"],
      ["https://www.gesetze-im-internet.de/uwg_2004/", "DE"],
      ["https://www.economie.gouv.fr/dgccrf", "FR"],
      ["https://www.ris.bka.gv.at/x", "AT"],
      ["https://www.anpc.gov.ro/x", "RO"],
      ["https://eur-lex.europa.eu/x", "RO"],
      ["https://www.asa.org.uk/codes", "GB"],
    ] as const) {
      expect(officialPage(u, country), u).toBe(true);
    }
    // Another country's page says nothing about this one's law, and the EU's nothing about Britain's.
    for (const [u, country] of [
      ["https://www.gov.uk/alcohol", "RO"],
      ["https://www.ftc.gov/x", "GB"],
      ["https://www.gesetze-im-internet.de/x", "AT"],
      ["https://eur-lex.europa.eu/x", "GB"],
    ] as const) {
      expect(officialPage(u, country), `${u} ${country}`).toBe(false);
    }
    for (const u of [
      "https://www.gov.uk.example.com/",
      "https://lawblog.example/gov",
      "https://mygov.com/",
      "https://go.com/",
      "not a page",
    ]) {
      expect(officialPage(u, "GB") || officialPage(u, "US"), u).toBe(false);
    }
  });

  it("finds a quote whatever its spacing, and not one that isn't there", () => {
    expect(quoteStands("Ads  must\nbe legal", "All ads must be legal, decent.")).toBe(true);
    expect(quoteStands("Ads must be free", "All ads must be legal")).toBe(false);
    expect(quoteStands(" ", "x")).toBe(false);
  });

  it("carries the spec's own description of what it could not read", () => {
    const md = readFileSync(join(process.cwd(), "specs/ad-restrictions-v1.md"), "utf8");
    for (const u of spec.unread) expect(md).toContain(u.url);
  });
});
