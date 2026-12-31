// The platforms the owner's answers name and where each stands (TASKS-TEDI 139
// and 140): held to the bank's codes and to the rows of /connections, so a code
// or a row that goes is noticed. No database.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { NamedBy, WantedId, WantedPlatform } from "./wanted";
import {
  WANTED_IDS,
  WANTED_NAMES,
  connectStepDone,
  isWantedId,
  wantedDone,
  wantedPlatforms,
} from "./wanted";
import { WANTED_CODES, WANTED_FIELDS, WANTED_WRITTEN, stillUsed, wantedIn } from "./wanted-names";

const bank = JSON.parse(readFileSync("specs/question-bank-v1.json", "utf8")) as {
  vocabularies: Record<string, string[]>;
  questions: { writes_to: string; input: { type: string; vocabulary_id?: string } }[];
  entity_schemas: Record<string, { fields: { key: string; input: { vocabulary_id?: string } }[] }>;
};
const ids = (field: string, value: unknown) => wantedIn(field, value).map((n) => n.id);

describe("the tables", () => {
  it("name only codes the bank has, on the answers that hold them", () => {
    for (const [field, { vocabulary, codes }] of Object.entries(WANTED_CODES)) {
      const input = field.startsWith("channels.")
        ? bank.entity_schemas.channel?.fields.find((f) => f.key === "platform")?.input
        : bank.questions.find((q) => q.writes_to === field)?.input;
      expect(input?.vocabulary_id, field).toBe(vocabulary);
      for (const code of Object.keys(codes)) {
        expect(bank.vocabularies[vocabulary], `${field}: ${code}`).toContain(code);
      }
    }
    for (const field of Object.keys(WANTED_WRITTEN)) {
      const types = bank.questions.filter((q) => q.writes_to === field).map((q) => q.input.type);
      expect(types.length, field).toBeGreaterThan(0);
      expect(
        types.every((t) => t === "text" || t === "long_text"),
        field,
      ).toBe(true);
    }
  });
});

describe("what an answer names", () => {
  it("reads the codes, and says which answer it was", () => {
    expect(
      wantedIn("marketing.platforms", [{ code: "instagram" }, { code: "google" }, "pinterest"]),
    ).toEqual([
      { id: "instagram", why: "marketing" },
      { id: "google_business_reviews", why: "marketing" },
      { id: "pinterest", why: "marketing" },
    ]);
    expect(wantedIn("presence.platforms", [{ code: "shopify" }, { code: "etsy" }])).toEqual([
      { id: "shopify", why: "sells" },
      { id: "etsy", why: "sells" },
    ]);
    expect(wantedIn("marketing.ad_platforms", [{ code: "facebook_ads" }])).toEqual([
      { id: "meta_ads", why: "ads" },
    ]);
    expect(ids("channels.3f2a.platform", { code: "ebay" })).toEqual(["ebay"]);
  });

  it("names nothing for a choice that is no account, or an answer that isn't one of these", () => {
    const none = ["website", "email", "none_yet", "other"].map((code) => ({ code }));
    expect(ids("marketing.platforms", none)).toEqual([]);
    expect(ids("revenue.payment.provider", { code: "bank_only" })).toEqual([]);
    expect(ids("identity.legal_name", "Etsy & Sons")).toEqual([]);
    expect(ids("marketing.platforms", null)).toEqual([]);
    expect(ids("marketing.platforms", "toString")).toEqual([]);
  });

  it("reads a written answer by the platform's own name", () => {
    expect(ids("tooling.tools", "Shopify, Billingo, Excel and Gmail")).toEqual([
      "shopify",
      "billingo",
    ]);
    expect(wantedIn("tooling.tools", "Számlázz.hu")).toEqual([{ id: "szamlazz", why: "books" }]);
    expect(ids("service.booking_tool", "online, with Booksy")).toEqual(["booksy"]);
    expect(ids("marketing.social_accounts", "Instagram @fernhill, YouTube: Fernhill")).toEqual([
      "instagram",
      "youtube",
    ]);
    expect(ids("tooling.tools", "Etsyn árulunk, Stripe-ot használunk")).toEqual(["stripe", "etsy"]);
    expect(ids("presence.platforms", [{ code: "other", label_raw: "Shoprenter" }])).toEqual([
      "shoprenter",
    ]);
  });

  it("reads a name inside a Hungarian or a Chinese sentence", () => {
    expect(ids("service.booking_tool", "Booksyval, telefonon")).toEqual(["booksy"]);
    expect(ids("service.booking_tool", "Salonickal foglalnak")).toEqual(["salonic"]);
    expect(ids("tooling.tools", "Shopify-jal és Billingóval")).toEqual(["shopify", "billingo"]);
    expect(ids("tooling.tools", "我们用Shopify卖货，Stripe收款")).toEqual(["shopify", "stripe"]);
    // Part of another word is still not the name.
    expect(ids("tooling.tools", "pinstripe paper, Wixom office, unasked")).toEqual([]);
  });

  it("names no ads account where the ads have stopped", () => {
    const answers = (status: unknown) => [
      { field: "marketing.ad_platforms", value: [{ code: "google_ads" }] },
      { field: "marketing.advertising_status", value: status },
      { field: "presence.platforms", value: [{ code: "shopify" }] },
    ];
    const names = (status: unknown) =>
      stillUsed(answers(status)).flatMap((a) => ids(a.field, a.value));
    expect(names({ code: "previously" })).toEqual(["shopify"]);
    expect(names({ code: "no" })).toEqual(["shopify"]);
    expect(names({ code: "yes" })).toEqual(["google_ads", "shopify"]);
    expect(names(null)).toEqual(["google_ads", "shopify"]);
    // The answer that says so is read with the rest, and its codes are the bank's.
    for (const { past } of Object.values(WANTED_CODES)) {
      if (past === undefined) continue;
      expect(WANTED_FIELDS).toContain(past.field);
      const vocabulary = bank.questions.find((q) => q.writes_to === past.field)?.input
        .vocabulary_id;
      expect(bank.vocabularies[vocabulary ?? ""]).toEqual(expect.arrayContaining([...past.codes]));
    }
  });

  it("never makes one up", () => {
    expect(ids("tooling.tools", "a square notebook and Google Sheets")).toEqual([]);
    expect(ids("tooling.tools", "We left Etsy last year")).toEqual([]);
    expect(ids("marketing.social_accounts", "No Instagram, only Facebook")).toEqual(["facebook"]);
    // The page and the ads account are two things.
    expect(ids("tooling.tools", "Facebook ads")).toEqual(["meta_ads"]);
    // "Google" is the Business Profile only where the question is about reviews.
    expect(ids("marketing.has_reviews", "Google and our own site")).toEqual([
      "google_business_reviews",
    ]);
  });
});

describe("what a sentence says is used", () => {
  const among = (field: string, said: string) => ids(field, said).sort();

  it("leaves out what the answer says is not used, no longer used or not used yet", () => {
    const social = (said: string) => among("marketing.social_accounts", said);
    const tools = (said: string) => among("tooling.tools", said);
    for (const [said, used] of [
      ["We don't have Instagram, only Facebook", ["facebook"]],
      ["Nincs Instagramunk, csak Facebook", ["facebook"]],
      ["nincs instagramunk csak facebook", ["facebook"]],
      ["none, no tiktok", []],
      ["We don't have Instagram, Facebook or TikTok", []],
      ["Sem Instagram, sem Facebook", []],
      ["Se Instagram, se TikTok", []],
      ["Facebook van, Instagram nincs", ["facebook"]],
      ["Instagram nincs, Facebook van", ["facebook"]],
      ["Instagram: nincs. Facebook: Fernhill Kerámia", ["facebook"]],
      ["TikTok nélkül, Facebook és Instagram: @fernhill", ["instagram", "facebook"]],
      ["Volt Instagramunk, de már csak a Facebook él", ["facebook"]],
      ["Kein Instagram, nur Facebook", ["facebook"]],
      ["Wir haben Facebook, aber kein TikTok", ["facebook"]],
      ["No tenemos página de Facebook, solo Instagram", ["instagram"]],
      ["Nous n’avons pas Instagram, seulement Facebook", ["facebook"]],
      ["Инстаграма нет, только Фейсбук", ["facebook"]],
      ["没有Instagram，只有Facebook", ["facebook"]],
      ["Not on TikTok yet, planning it for spring", []],
    ] as const) {
      expect(social(said), said).toEqual([...used].sort());
    }
    for (const [said, used] of [
      ["We left Shopify last year", []],
      ["We moved from Shopify to our own site. Stripe for payments", ["stripe"]],
      ["Shopify and Stripe, we stopped using both", []],
      ["Tavaly otthagytuk a Shopifyt, most Stripe", []],
      ["Már nem használunk Shopifyt", []],
      ["Wir nutzen Shopify nicht mehr", []],
    ] as const) {
      expect(tools(said), said).toEqual([...used].sort());
    }
  });

  it("still counts a name beside a denial of something else", () => {
    const social = (said: string) => among("marketing.social_accounts", said);
    for (const [said, used] of [
      ["Csak Facebook, más nincs", ["facebook"]],
      ["Just Facebook, nothing else", ["facebook"]],
      ["Nem csak Facebook, hanem Instagram is", ["instagram", "facebook"]],
      ["Not only Facebook but Instagram too", ["instagram", "facebook"]],
      ["instagram.com/no-waste-shop, facebook @not.a.bakery", ["instagram", "facebook"]],
      ["No website, Instagram @fernhill", ["instagram"]],
      ["Nuestra página de Facebook se llama Fernhill", ["facebook"]],
      ["Van Facebook oldalunk és Instagramunk", ["instagram", "facebook"]],
      ["Есть инстаграм и фейсбук", ["instagram", "facebook"]],
      ["我们有Instagram和Facebook", ["instagram", "facebook"]],
    ] as const) {
      expect(social(said), said).toEqual([...used].sort());
    }
    expect(among("tooling.tools", "Shopify-t és a Stripe-ot használjuk")).toEqual([
      "shopify",
      "stripe",
    ]);
  });
});

describe("where each stands", () => {
  const by = (why: NamedBy["why"], ...named: WantedId[]): NamedBy[] =>
    named.map((id) => ({ id, why }));
  const set = (...s: WantedId[]): ReadonlySet<string> => new Set(s);
  const list = (i: Partial<Parameters<typeof wantedPlatforms>[0]>) =>
    wantedPlatforms({
      named: [],
      connected: set(),
      broken: set(),
      open: set(),
      notNeeded: set(),
      ...i,
    });

  it("lists each one named once, the marketing answer's reason first", () => {
    const got = list({
      named: [...by("sells", "etsy", "instagram"), ...by("marketing", "instagram")],
      open: set("instagram", "stripe"),
    });
    expect(got).toEqual([
      { id: "instagram", label: "Instagram", why: "marketing", state: "to_connect" },
      { id: "etsy", label: "Etsy", why: "sells", state: "not_yet" },
    ]);
  });

  it("puts a connection before what was said about needing it", () => {
    const i = { named: by("sells", "shopify"), open: set("shopify"), notNeeded: set("shopify") };
    expect(list(i)[0]?.state).toBe("not_needed");
    expect(list({ ...i, connected: set("shopify") })[0]?.state).toBe("connected");
  });

  it("says one that stopped needs fixing, whatever was said about needing it", () => {
    const i = { named: by("sells", "shopify"), notNeeded: set("shopify") };
    expect(list({ ...i, broken: set("shopify") })[0]?.state).toBe("needs_fixing");
    expect(list({ ...i, open: set("shopify") })[0]?.state).toBe("not_needed");
  });

  it("has its own name for every id", () => {
    expect(new Set(WANTED_IDS.map((id) => WANTED_NAMES[id])).size).toBe(WANTED_IDS.length);
    expect(isWantedId("toString")).toBe(false);
  });
});

describe("whether it is done", () => {
  const p = (state: WantedPlatform["state"]): WantedPlatform => ({
    id: state,
    label: state,
    why: "sells",
    state,
  });

  it("counts what can be connected, and only that", () => {
    const some = [p("connected"), p("to_connect"), p("not_yet"), p("not_needed")];
    expect(wantedDone(some)).toEqual({ connected: 1, total: 2, done: false });
    expect(wantedDone([p("connected"), p("not_yet"), p("not_needed")])).toEqual({
      connected: 1,
      total: 1,
      done: true,
    });
  });

  it("waits for one that needs fixing", () => {
    expect(wantedDone([p("connected"), p("needs_fixing")])).toEqual({
      connected: 1,
      total: 2,
      done: false,
    });
    expect(connectStepDone([p("needs_fixing")], 1)).toBe(false);
  });

  it("is not done by nothing being there to do, unless the owner said so", () => {
    expect(wantedDone([]).done).toBe(false);
    expect(wantedDone([p("not_yet")]).done).toBe(false);
    expect(wantedDone([p("not_needed")]).done).toBe(true);
  });

  it("keeps the old rule where no answer names one that can be connected", () => {
    expect(connectStepDone([], 1)).toBe(true);
    expect(connectStepDone([], 0)).toBe(false);
    expect(connectStepDone([p("not_yet")], 1)).toBe(true);
    expect(connectStepDone([p("to_connect")], 3)).toBe(false);
  });
});
