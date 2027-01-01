// "What's moving now", the rules (TASKS-TEDI 160): what is kept, and which
// way a thing goes, is decided by code from what the search returned.

import { describe, expect, it } from "vitest";
import type { MarketClaim, MarketResult } from "./market-rules";
import {
  aboutCountry,
  asOf,
  checkClaim,
  checkClaims,
  dayStands,
  directionIn,
  directionOf,
  isBlocked,
  marketTrade,
  nameStands,
  pageDay,
  readClaims,
  siteOf,
  tradeOf,
  withoutLastItem,
} from "./market-rules";

const NOW = new Date("2026-12-28T09:00:00Z");
const TODAY = "2026-12-28";
const A = "https://fit-news.example/coach-pov";
const B = "https://www.gymweekly.example/trends/week-52";

const RESULTS: MarketResult[] = [
  { url: A, title: "Coach POV videos for gyms", dated: "2026-12-26" },
  { url: B, title: "Gym trends this week", dated: "2026-12-24" },
];
const ctx = { results: RESULTS, trade: "gym_fitness", country: "HU", today: TODAY };

const claim = (over: Partial<MarketClaim> = {}): MarketClaim => ({
  kind: "format",
  name: "Coach POV",
  where: "tiktok",
  scope: "trade",
  first_seen: "unknown",
  how: "The camera is the trainer's eyes while a member does one exercise.",
  cited: [
    { url: A, text: "Coach POV clips are gaining traction with gyms." },
    { url: B, text: "One to try: coach POV, rising fast on every gym account." },
  ],
  ...over,
});
const why = (over: Partial<MarketClaim>) => {
  const out = checkClaim(claim(over), ctx);
  return out.ok ? "kept" : out.why;
};
const kept = (over: Partial<MarketClaim> = {}, c: Partial<typeof ctx> = {}) => {
  const out = checkClaim(claim(over), { ...ctx, ...c });
  if (!out.ok) throw new Error(out.why);
  return out.item;
};

describe("what a page says about when it was written", () => {
  it("reads the search's own dates, and leaves the rest unknown", () => {
    expect(pageDay("April 30, 2025", NOW)).toBe("2025-04-30");
    expect(pageDay("3 days ago", NOW)).toBe("2026-12-25");
    expect(pageDay("2026-12-01", NOW)).toBe("2026-12-01");
    expect(pageDay(null, NOW)).toBeNull();
    expect(pageDay("recently", NOW)).toBeNull();
    // A date still to come says nothing about the page.
    expect(pageDay("January 30, 2027", NOW)).toBeNull();
  });
  it("finds a day written in a text, in any of the languages, and not another year's", () => {
    expect(dayStands("2026-12-22", "It started on December 22.")).toBe(true);
    expect(dayStands("2026-12-22", "Először december 22-én tűnt fel.")).toBe(true);
    expect(dayStands("2026-12-22", "Seit dem 22. Dezember 2026")).toBe(true);
    expect(dayStands("2026-12-22", "On December 22, 2024 it began")).toBe(false);
    expect(dayStands("2026-12-22", "On December 23 it began")).toBe(false);
    expect(dayStands("unknown", "unknown")).toBe(false);
  });
});

describe("sites", () => {
  it("counts a site once whatever stands before its name, and refuses what is no address", () => {
    expect(siteOf("https://blog.shop.example.co.uk/a")).toBe("example.co.uk");
    expect(siteOf("https://www.example.hu/a")).toBe("example.hu");
    expect(siteOf("not an address")).toBeNull();
  });
  it("never takes a page of a site whose terms forbid it", () => {
    expect(isBlocked("https://www.tiktok.com/@someone/video/1")).toBe(true);
    expect(isBlocked("https://ads.tiktok.com/business/creativecenter")).toBe(true);
    expect(isBlocked("https://m.facebook.com/x")).toBe(true);
    expect(isBlocked("https://nottiktok.com/x")).toBe(false);
    expect(isBlocked(A)).toBe(false);
  });
});

describe("reading the answer", () => {
  it("gives each item the quotes on its own lines, and NONE is no item", () => {
    const pieces = [
      { text: "Here is what I found.\n\nITEM\nKIND: format\nNAME: “Coach POV”\n", cited: [] },
      {
        text: "WHERE: tiktok\nSCOPE: trade\nSEEN: unknown\nHOW: It shows a set.\nSAYS: ",
        cited: [],
      },
      { text: "It is rising.", cited: [{ url: A, text: "one" }] },
      { text: "\n\nITEM\nKIND: topic\nNAME: Protein coffee\nSAYS: ", cited: [] },
      { text: "It fades.", cited: [{ url: B, text: "two" }] },
    ];
    const claims = readClaims(pieces);
    expect(claims.map((c) => c.name)).toEqual(["Coach POV", "Protein coffee"]);
    expect(claims[0]).toMatchObject({ kind: "format", where: "tiktok", how: "It shows a set." });
    expect(claims.map((c) => c.cited.map((x) => x.text))).toEqual([["one"], ["two"]]);
    expect(readClaims([{ text: "NONE", cited: [] }])).toEqual([]);
  });
  it("reads an item however its heading is written, or with none", () => {
    const names = (text: string) => readClaims([{ text, cited: [] }]).map((c) => c.name);
    expect(
      names(
        "**ITEM 1**\n\n- **KIND:** format\n- **NAME:** One\n\n**ITEM 2**\n**KIND**: hook\n**NAME**: Two",
      ),
    ).toEqual(["One", "Two"]);
    expect(names("### 1.\nKIND: format\nNAME: One\n\n### 2.\nKIND: hook\nNAME: Two")).toEqual([
      "One",
      "Two",
    ]);
  });
  it("shows a name as a heading, without a quote mark left open", () => {
    const name = (raw: string) =>
      readClaims([{ text: `KIND: format\nNAME: ${raw}`, cited: [] }])[0]!.name;
    expect(name('"day to night" ad')).toBe("Day to night ad");
    expect(name("„Nap és éj” videó")).toBe("Nap és éj videó");
    expect(name("Tacky Lights tour")).toBe("Tacky Lights tour");
  });
  it("cuts the item an answer stopped in, wherever it stopped", () => {
    const whole = "ITEM\nKIND: format\nNAME: One\n";
    for (const rest of ["ITEM", "ITEM\nKI", "ITEM\nKIND: hook\nNAME: Tw"]) {
      expect(withoutLastItem([{ text: whole }, { text: rest }])).toEqual([{ text: whole }]);
      expect(withoutLastItem([{ text: rest }])).toBeNull();
    }
  });
});

describe("what a shop is read as", () => {
  const read = (code: string, ...sells: string[]) => marketTrade(code, sells);
  it("is a shop for the aisle most of its products are in", () => {
    expect(read("ecommerce_store", "Motion Sensor Light Strip", "Wall Lamp", "Mug")).toBe(
      "ecommerce_store:home",
    );
    expect(read("ecommerce_store", "Compression storage cube set", "Desk organiser")).toBe(
      "ecommerce_store:storage",
    );
    expect(read("retail_shop", "Női ruha", "Bőr cipő")).toBe("retail_shop:fashion");
    expect(read("ecommerce_store", "Kissen und Vorhänge", "LED-Leuchte")).toBe(
      "ecommerce_store:home",
    );
    expect(read("ecommerce_store", "Свитер", "Садовые растения")).toBe("ecommerce_store:garden");
  });
  it("hears whole words in every alphabet, and not a piece of another word", () => {
    const aisle = (name: string) => read("ecommerce_store", name).split(":")[1] ?? null;
    expect(
      ["Férfi póló", "Juguete para bebé", "Falilámpa", "Tischleuchte", "Kutyafekhely", "猫砂"].map(
        aisle,
      ),
    ).toEqual(["fashion", "kids", "home", "home", "pets", "pets"]);
    expect(["Cream Hoodie", "Light Blue Hoodie", "Light Grey T-shirt"].map(aisle)).toEqual([
      "fashion",
      "fashion",
      "fashion",
    ]);
    for (const text of [
      "Чехол для паспорта",
      "Hundreds of clips",
      "Hunderte Videos",
      "天猫",
      "está de moda",
      "night mode",
      "a storyteller",
      "Alibaba",
      "letöltő",
      "téléchargeur",
      "sikertippek",
      "花费",
      "content planner",
    ]) {
      expect([text, aisle(text)]).toEqual([text, null]);
    }
  });
  it("stays the kind of business when the products don't say, or the kind already does", () => {
    expect(read("ecommerce_store")).toBe("ecommerce_store");
    expect(read("ecommerce_store", "Model X-200")).toBe("ecommerce_store");
    expect(read("restaurant", "Honey cake", "Coffee")).toBe("restaurant");
    expect(read("never_heard_of")).toBe("other");
  });
  it("is searched by what it sells, and a page about either is about its trade", () => {
    const { search, words } = tradeOf("ecommerce_store:home");
    expect(search).toBe("online shop that sells home decor and lighting");
    expect(words.test("Three clips every lighting brand can film")).toBe(true);
    expect(words.test("What works for an online store")).toBe(true);
    expect(words.test("A dance with no hands")).toBe(false);
    expect(tradeOf("ecommerce_store").search).toBe("online shop");
    // An aisle an older or newer version wrote is read as the kind alone.
    expect(tradeOf("ecommerce_store:gone").search).toBe("online shop");
  });
});

describe("what is kept", () => {
  it("keeps an item that stands on returned pages, with its pages and dates", () => {
    const item = kept();
    expect(item).toMatchObject({ direction: "rising", scope: "trade", platform: "tiktok" });
    expect(item.sources.map((s) => [s.site, s.dated])).toEqual([
      ["fit-news.example", "2026-12-26"],
      ["gymweekly.example", "2026-12-24"],
    ]);
  });
  it("leaves out what no returned page says", () => {
    expect(why({ cited: [] })).toBe("no_text");
    expect(why({ cited: [{ url: "https://made-up.example/", text: "Coach POV rises" }] })).toBe(
      "no_text",
    );
    // The page is real, but it speaks of something else.
    expect(
      why({ cited: [{ url: A, text: "Protein coffee is everywhere." }], name: "Mirror flip" }),
    ).toBe("no_text");
  });
  it("never keeps a page of a blocked site, though a result names it", () => {
    const url = "https://www.tiktok.com/tag/coachpov";
    const out = checkClaim(claim({ cited: [{ url, text: "Coach POV is rising" }] }), {
      ...ctx,
      results: [{ url, title: "Coach POV", dated: TODAY }],
    });
    expect(out).toEqual({ ok: false, why: "no_text" });
  });
  it("leaves out handles, links, promises and a figure no page gives", () => {
    expect(why({ name: "Coach POV by @gymguy" })).toBe("handle");
    expect(why({ name: "Coach POV (@gymguy)" })).toBe("handle");
    expect(
      why({ how: "The camera is the trainer, as shown on gymweekly.example this week." }),
    ).toBe("link");
    expect(why({ how: "The camera is the trainer, see www.fit-news.example for one." })).toBe(
      "link",
    );
    expect(why({ how: "A viral clip where the camera is the trainer's eyes." })).toBe("promise");
    expect(why({ how: "The camera is the trainer's eyes for 7 seconds of one set." })).toBe(
      "figure",
    );
    expect(
      why({
        how: "The camera is the trainer's eyes for 7 seconds of one set.",
        cited: [{ url: A, text: "Coach POV clips run about 7 seconds." }],
      }),
    ).toBe("kept");
  });
  it("leaves out wording taken from the page", () => {
    const text = "Coach POV: the trainer films a member doing one slow squat from above.";
    expect(
      why({ cited: [{ url: A, text }], how: "The trainer films a member doing one slow squat." }),
    ).toBe("copied");
    // A short sentence is copied when all of it is, though no seven words of it are.
    expect(
      why({
        cited: [{ url: A, text: "Coach POV. The trainer slowly lowers one dumbbell." }],
        how: "The trainer slowly lowers one dumbbell.",
      }),
    ).toBe("copied");
    // Six words in a row is how anybody would say it.
    expect(
      why({
        cited: [{ url: A, text }],
        how: "From a ladder, the trainer films a member doing push-ups.",
      }),
    ).toBe("kept");
  });
  it("needs a kind, a name and one sentence", () => {
    expect(why({ kind: "sound" })).toBe("kind");
    expect(why({ name: "" })).toBe("name");
    expect(why({ how: "Short." })).toBe("how");
  });
  it("shows the same thing once, and counts what it left out", () => {
    const out = checkClaims([claim(), claim({ name: "coach pov" }), claim({ cited: [] })], ctx);
    expect(out.items).toHaveLength(1);
    expect(out.left_out).toEqual({ twice: 1, no_text: 1 });
    expect(out.dropped).toEqual([
      { name: "coach pov", why: "twice" },
      { name: "Coach POV", why: "no_text" },
    ]);
    // No creator's handle in the log.
    expect(checkClaims([claim({ name: "Coach POV by @gymguy" })], ctx).dropped).toEqual([
      { name: "", why: "handle" },
    ]);
  });
});

describe("how wide it reaches", () => {
  it("is the trade's only when a page speaks of the trade", () => {
    expect(kept().scope).toBe("trade");
    expect(kept({}, { trade: "restaurant" }).scope).toBe("general");
  });
  it("is the country's only when a page names it or stands on its addresses", () => {
    expect(aboutCountry("HU", "Trends in Hungary this week", [])).toBe(true);
    expect(aboutCountry("HU", "Heti trendek", ["https://lap.hu/a"])).toBe(true);
    expect(aboutCountry("HU", "Trends in Germany", ["https://lap.example/a"])).toBe(false);
    expect(kept({ scope: "country" }).scope).toBe("general");
  });
  it("matches a name with other endings, not another name", () => {
    expect(nameStands("Silent workout", "Silent workouts are all over")).toBe(true);
    expect(nameStands("Silent workout", "Loud music is all over")).toBe(false);
  });
});

describe("rising, fading, or not known", () => {
  const s = (
    site: string,
    dated: string | null,
    says: "rising" | "fading" | null,
    text = site,
  ) => ({
    site,
    dated,
    says,
    text,
  });
  it("reads the page's own words, a no in front included, in the app's languages", () => {
    expect(directionIn("This format is gaining momentum")).toBe("rising");
    expect(directionIn("Egyre népszerűbb a hazai termekben")).toBe("rising");
    expect(directionIn("Le format est en perte de vitesse")).toBe("fading");
    expect(directionIn("It isn't taking off")).toBeNull();
    // A page that only calls it a trend says nothing about where it goes.
    expect(directionIn("A trending format for gyms")).toBeNull();
    expect(directionIn("Rising here, fading there")).toBeNull();
  });
  it("doesn't take a trade's own words, or the thing's name, for a direction", () => {
    expect(directionIn("Skin fades before and after")).toBeNull();
    expect(directionIn("Dead hang challenge for beginners")).toBeNull();
    expect(directionIn("The format is dead")).toBe("fading");
    expect(directionIn("The trend fades out by January")).toBe("fading");
    const cited = [
      { url: A, text: "Rising dough close-ups for every gym kitchen." },
      { url: B, text: "We liked rising dough this week." },
    ];
    expect(kept({ name: "Rising dough", cited }).direction).toBe("seen");
    const up = cited.map((c) => ({ ...c, text: `${c.text} It is taking off.` }));
    expect(kept({ name: "Rising dough", cited: up }).direction).toBe("rising");
    // Its name in quote marks is its name all the same.
    const quoted = [{ url: A, text: 'The "fading light" shot: one lamp, dusk to night.' }];
    expect(kept({ name: "Fading light shot", cited: quoted }).direction).toBe("seen");
  });
  it("takes a title's word only when the title names the thing", () => {
    const cited = [
      { url: A, text: "Coach POV: film one set." },
      { url: B, text: "Also on the list, coach POV." },
    ];
    const titled = (title: string) => RESULTS.map((r) => ({ ...r, title }));
    const list = titled("Trends for fast-growing gyms");
    expect(kept({ cited }, { results: list }).direction).toBe("seen");
    const named = titled("Coach POV is on the rise in gyms");
    expect(kept({ cited }, { results: named }).direction).toBe("rising");
  });
  it("hears no direction in words about something else, though the title names the thing", () => {
    const cited = [
      { url: A, text: "Protein prices are rising fast." },
      { url: B, text: "Coach POV: film one set." },
    ];
    expect(kept({ cited }).direction).toBe("seen");
    const chains = [{ url: A, text: "Gym chains are declining." }];
    expect(kept({ cited: chains }).direction).toBe("seen");
  });
  it("leaves out what only old pages name, and shows an undated one as that", () => {
    const dated = (a: string | null, b: string | null) => ({
      results: RESULTS.map((r, i) => ({ ...r, dated: i === 0 ? a : b })),
    });
    const of = (a: string | null, b: string | null) => {
      const out = checkClaim(claim(), { ...ctx, ...dated(a, b) });
      return out.ok ? out.item.direction : out.why;
    };
    expect(of("2022-03-01", "2026-09-28")).toBe("old");
    expect(of("2022-03-01", "2026-09-29")).toBe("seen");
    expect(of("2022-03-01", null)).toBe("seen");
  });
  it("turns fading once it is over a week old, whatever it was when read", () => {
    const item = { direction: "rising" as const, first_seen: "2026-12-24" };
    expect(asOf(item, "2026-12-31").direction).toBe("rising");
    expect(asOf(item, "2027-01-01").direction).toBe("fading");
    expect(asOf({ ...item, first_seen: null }, "2027-01-01").direction).toBe("rising");
  });
  it("is rising when two sites say so within a week, and not with less", () => {
    const two = [s("a.example", "2026-12-26", "rising"), s("b.example", "2026-12-21", "rising")];
    expect(directionOf(two, null, TODAY)).toBe("rising");
    expect(directionOf(two.slice(0, 1), null, TODAY)).toBe("seen");
    expect(directionOf([two[0]!, s("b.example", "2026-12-20", "rising")], null, TODAY)).toBe(
      "seen",
    );
    expect(directionOf([two[0]!, s("b.example", null, "rising")], null, TODAY)).toBe("seen");
    expect(directionOf([two[0]!, s("a.example", "2026-12-27", "rising", "x")], null, TODAY)).toBe(
      "seen",
    );
  });
  it("counts one report printed on two sites once", () => {
    const text = "Coach POV is rising";
    expect(
      directionOf(
        [s("a.example", TODAY, "rising", text), s("b.example", TODAY, "rising", text)],
        null,
        TODAY,
      ),
    ).toBe("seen");
  });
  it("is fading when a dated page says so, or it is over a week old", () => {
    expect(directionOf([s("a.example", "2026-12-01", "fading")], null, TODAY)).toBe("fading");
    expect(directionOf([s("a.example", null, "fading")], null, TODAY)).toBe("seen");
    expect(directionOf([s("a.example", TODAY, "rising")], "2026-12-20", TODAY)).toBe("fading");
    expect(directionOf([s("a.example", TODAY, null)], "2026-12-21", TODAY)).toBe("seen");
  });
  it("is not known when pages disagree", () => {
    const three = [
      s("a.example", TODAY, "rising"),
      s("b.example", TODAY, "rising"),
      s("c.example", TODAY, "fading"),
    ];
    expect(directionOf(three, null, TODAY)).toBe("seen");
  });
  it("keeps the first day only when a page gives it", () => {
    const cited = [{ url: A, text: "Coach POV first showed up on December 24." }];
    expect(kept({ first_seen: "2026-12-24", cited }).first_seen).toBe("2026-12-24");
    expect(kept({ first_seen: "2026-12-23", cited }).first_seen).toBeNull();
    expect(kept({ first_seen: "unknown", cited }).first_seen).toBeNull();
  });
});
