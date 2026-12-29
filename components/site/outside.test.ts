// /site/outside in words: every finding, state and source has its sentence
// in every language, and the answer keeps the person's own lines.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { LOCALES } from "../../lib/i18n/locales";
import { localeTr } from "../../lib/i18n/request-tr";
import { AD_RULES } from "../../lib/research/ad-rules";
import type { SocialFinding } from "../../lib/research/social-profiles";
import { FINDING_CODES, SOCIAL_PLATFORMS } from "../../lib/research/social-profiles";
import {
  ToQuestion,
  countriesText,
  findingText,
  howText,
  lawText,
  reopenAnswer,
  sameLine,
  seenText,
  siteText,
  withLine,
} from "./OutsideScreen";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => undefined }) }));

const finding = (over: Partial<SocialFinding>): SocialFinding => ({
  code: "quiet",
  platforms: ["instagram"],
  seen: null,
  where: "https://www.instagram.com/bodza/",
  seen_at: "2026-12-26T10:00:00.000Z",
  ...over,
});

const SITE_STATES = [
  "read",
  "no_links",
  "robots",
  "closed",
  "platform",
  "address",
  "failed",
] as const;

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
        ...SITE_STATES.map((outcome) => siteText({ outcome, whole: false }, tr)),
        ...(["unread", "operates", "unknown"] as const).flatMap((countries_from) =>
          [[], [{ code: "HU", how: "table" as const, name: "Hungary" }]].map(
            (countries) => countriesText({ countries_from, countries }, false, tr) ?? "",
          ),
        ),
        ...["countryNothing", "countryNotLooked", "countryUnion"].map((k) =>
          tr(`rules.${k}`, { country: "Hungary" }),
        ),
        tr("rules.countryUnread", { name: "Narnia" }),
        tr("rules.changeCountries"),
      ];
      for (const t of texts) expect(t, locale).not.toMatch(/outside\.[a-z]|\{|^$/);
    }
  });

  it("offers a connection only where ScaleX has one", async () => {
    const tr = await localeTr("en", "outside");
    expect(howText({ platform: "instagram", how: "closed" }, tr)).toContain("connected");
    expect(howText({ platform: "linkedin", how: "closed" }, tr)).not.toContain("connected");
    // The posting service holds it already and shows no profile (TASKS-TEDI 144).
    const held = { platform: "instagram", how: "closed", posting: true } as const;
    expect(howText(held, tr)).not.toContain("connected");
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

  it("says a site asked not to be read only when it did", async () => {
    const tr = await localeTr("en", "outside");
    const asks = SITE_STATES.filter((outcome) =>
      siteText({ outcome, whole: true }, tr).includes("asks programs not to read"),
    );
    expect(asks).toEqual(["robots"]);
  });

  it("says that nobody told it the countries only when nobody did", async () => {
    const tr = await localeTr("en", "outside");
    const countries = [{ code: "HU", how: "table" as const, name: "Hungary" }];
    const text = (countries_from: "unread" | "operates" | "stated", answered: boolean) =>
      countriesText({ countries_from, countries }, answered, tr);
    expect(text("operates", false)).toContain("haven’t said");
    expect(text("operates", true)).toBeNull();
    expect(text("unread", true)).not.toContain("haven’t said");
    expect(text("stated", true)).toBeNull();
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

describe("the way to a question", () => {
  const draw = (answered: boolean, can = true) =>
    renderToStaticMarkup(
      createElement(ToQuestion, {
        q: { id: "8.1h", answered },
        fact: "marketing.social_accounts",
        can,
        answer: "Give",
        change: "Change",
        failed: "Failed",
      }),
    );

  it("links to an open question, and reopens an answered one first", async () => {
    expect(draw(false)).toContain('href="/intake?ask=8.1h"');
    // A plain click reopens it; a new tab opens the answer to change.
    expect(draw(true)).toContain('href="/intake?change=marketing.social_accounts"');
    expect(draw(true)).toContain("data-in-place");
    expect(draw(false)).not.toContain("data-in-place");
    expect(draw(true, false)).toBe("");
  });

  it("goes on when the question is open, also when it already was, and stays when it isn't", async () => {
    const sent: unknown[] = [];
    const answering = (status: number) =>
      (async (url: string, init: RequestInit) => {
        sent.push([url, init.method, JSON.parse(String(init.body)).action.kind]);
        return new Response("{}", { status });
      }) as unknown as typeof fetch;
    expect(await reopenAnswer("8.1h", answering(200))).toBe(true);
    expect(sent).toEqual([["/api/intake", "PUT", "reopen"]]);
    expect(await reopenAnswer("8.1h", answering(409))).toBe(true);
    expect(await reopenAnswer("8.1h", answering(403))).toBe(false);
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
