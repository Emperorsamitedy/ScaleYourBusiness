// The funnel's rules (TASKS-MARKETING M-8): no count invented, no zero for a
// gap, no weak step named on thin or equal counts, one next thing at a time.

import { describe, expect, it } from "vitest";
import { landing } from "../../components/connections/rows";
import en from "../../messages/en.json";
import type { FunnelInputs, FunnelPiece } from "./funnel";
import { FUNNEL, funnelOf, inHow, stepOf, whereMostStop } from "./funnel";
import type { MarketingPlanBody, PieceJob } from "./types";

const body = (over: Partial<MarketingPlanBody> = {}) =>
  ({
    jobs: { get_noticed: 6, build_trust: 4, ask_for_the_sale: 2 },
    channels: { value: { main: { per_week: 3 }, second: null, leave: [] }, because: [] },
    offer: { value: { offer_id: "a", name: "Oak Mug", way: "single" }, because: [] },
    funnel: { account: "running", ad: "planned", because: [] },
    money: null,
    ...over,
  }) as unknown as MarketingPlanBody;
const piece = (job: PieceJob, date: string, out = false, email = false): FunnelPiece => ({
  job,
  date,
  out,
  email,
});
const inputs = (p: Partial<FunnelInputs> = {}): FunnelInputs => ({
  body: body(),
  running: true,
  today: "2027-01-15",
  window: { from: "2026-12-18", to: "2027-01-14" },
  pieces: [piece("get_noticed", "2027-01-05", true), piece("build_trust", "2027-01-20")],
  views: { count: 4_000, sources: ["Instagram"] },
  visits: { count: 600, from_posts: 80, sources: ["Google Analytics"] },
  sales: { count: 60, kind: "orders", online: true, sources: ["Shopify"] },
  website: "oakmug.example",
  proof: true,
  reviews: 3,
  agreed: 12,
  ...p,
});
/** A plan drawn up before the funnel was. */
const older = { ...body({ offer: null }), funnel: undefined } as unknown as MarketingPlanBody;
const says = (v: ReturnType<typeof funnelOf>, i: number) => v.stages[i]!.means.map((m) => m.say);

describe("a step", () => {
  it("is a share of what started it", () => {
    expect(stepOf(3, 100)).toEqual({ through: 3, of: 100 });
    expect(stepOf(0, 100)).toEqual({ through: 0, of: 100 });
  });
  it("is nothing without both ends, or when more went through than started", () => {
    expect(stepOf(null, 100)).toBeNull();
    expect(stepOf(3, null)).toBeNull();
    expect(stepOf(0, 0)).toBeNull();
    expect(stepOf(101, 100)).toBeNull();
  });
  it("is said in a hundred, or in a thousand when a hundred is too coarse", () => {
    expect(inHow({ through: 10, of: 100 })).toEqual({ n: 10, per: 100 });
    expect(inHow({ through: 4, of: 1_000 })).toEqual({ n: 4, per: 1_000 });
    expect(inHow({ through: 1, of: 100_000 })).toEqual({ n: 0, per: 1_000 });
    // Two steps side by side are said out of the same number.
    const [a, b] = [
      { through: 35, of: 100 },
      { through: 4, of: 1_000 },
    ];
    expect([inHow(a, b), inHow(b, a)]).toEqual([
      { n: 350, per: 1_000 },
      { n: 4, per: 1_000 },
    ]);
    expect(inHow(a, null)).toEqual({ n: 35, per: 100 });
  });
});

describe("where most people stop", () => {
  it("is the step with the clearly smaller share", () => {
    expect(whereMostStop({ through: 20, of: 1_000 }, { through: 60, of: 600 })).toBe("look");
    expect(whereMostStop({ through: 200, of: 1_000 }, { through: 5, of: 600 })).toBe("buy");
    expect(whereMostStop({ through: 200, of: 1_000 }, { through: 0, of: 600 })).toBe("buy");
  });
  it("is not told from few people, nor from a difference chance explains", () => {
    const few = FUNNEL.enough - 1;
    expect(whereMostStop({ through: 1, of: few }, { through: 60, of: 600 })).toBeNull();
    expect(whereMostStop({ through: 20, of: 1_000 }, null)).toBeNull();
    expect(whereMostStop({ through: 20, of: 400 }, { through: 22, of: 400 })).toBe("even");
    expect(whereMostStop({ through: 0, of: 400 }, { through: 0, of: 400 })).toBe("even");
  });
});

describe("the plan as a funnel", () => {
  it("shows each stage's pieces, count and next day, and the weakest step as the next thing", () => {
    const v = funnelOf(inputs());
    expect(v.stages.map((s) => [s.key, s.planned, s.out, s.next, s.count])).toEqual([
      ["get_noticed", 6, 1, null, 4_000],
      ["build_trust", 4, 0, "2027-01-20", 600],
      ["ask_for_the_sale", 2, 0, null, 60],
    ]);
    expect(v).toMatchObject({ stop: "look", title: "look", next: { say: "link" } });
    expect(v.sources).toEqual(["Instagram", "Google Analytics", "Shopify"]);
    expect(
      funnelOf(
        inputs({
          visits: { count: 3_000, from_posts: 1_900, sources: [] },
          sales: { count: 9, kind: "orders", online: true, sources: [] },
        }),
      ),
    ).toMatchObject({ stop: "buy", next: { say: "site", href: "/site" } });
  });
  it("leaves a stage nobody counts empty, with what would count it", () => {
    const v = funnelOf(inputs({ views: "connect", visits: "connect", sales: "connect" }));
    expect(v.stages.map((s) => s.count)).toEqual([null, null, null]);
    expect(v.stages.map((s) => s.why)).toEqual(["connect", "connect", "connect"]);
    expect(v).toMatchObject({ look: null, buy: null, stop: null, title: "start" });
    expect(v.next?.say).toBe("views");
    // Where it is given: a row of the list, not only the page's top.
    expect(landing(v.next?.href.split("/connections")[1] ?? "")).toMatchObject({ row: "facebook" });
    expect(landing("?tab=write")).toBeNull();
    expect(funnelOf(inputs({ visits: "connect" })).next?.say).toBe("visits");
    expect(funnelOf(inputs({ visits: "no_site" })).next?.say).toBe("address");
    expect(funnelOf(inputs({ sales: "connect" })).next?.say).toBe("sales");
  });
  it("works out no step from views of only some of the posts", () => {
    const some = { count: 4_000, sources: ["Instagram"], seen: { read: 3, posts: 5 } };
    const v = funnelOf(inputs({ views: some }));
    expect(v.stages[0]).toMatchObject({ count: 4_000, seen: { read: 3, posts: 5 } });
    expect(v).toMatchObject({ look: null, stop: null, title: "counted" });
    expect(
      funnelOf(inputs({ views: { ...some, seen: { read: 5, posts: 5 } } })).look,
    ).not.toBeNull();
  });
  it("never holds a till's or a diary's sales against the site's visits", () => {
    const till = { count: 60, kind: "orders", online: false, sources: ["Square"] } as const;
    const v = funnelOf(inputs({ sales: till }));
    expect(v.stages[2]!.count).toBe(60);
    expect(v.buy).toBeNull();
    expect(v.stop).toBeNull();
  });
  it("starts with the calendar, then with the first post", () => {
    expect(funnelOf(inputs({ pieces: [] })).next?.say).toBe("calendar");
    expect(funnelOf(inputs({ pieces: [piece("get_noticed", "2027-01-20")] })).next?.say).toBe(
      "first",
    );
    // A plan nobody approved yet has nothing to publish.
    expect(funnelOf(inputs({ running: false, pieces: [], views: "no_posts" })).next?.say).not.toBe(
      "calendar",
    );
  });
  it("counts a post as late once its day has passed, never one that is out or an email", () => {
    const late = funnelOf(inputs({ pieces: [piece("build_trust", "2027-01-05")] }));
    expect(says(late, 0)).toEqual(["late"]);
    const fine = funnelOf(
      inputs({
        pieces: [
          piece("get_noticed", "2027-01-05", true),
          piece("build_trust", "2027-01-05", false, true),
        ],
      }),
    );
    expect(says(fine, 0)).toEqual(["pace"]);
  });
  it("names what each stage has and what it lacks", () => {
    const has = funnelOf(inputs());
    expect(says(has, 1)).toEqual(["proof", "reviews", "profile", "comments"]);
    expect(says(has, 2)).toEqual(["offer", "link", "email", "ad"]);
    const lacks = funnelOf(
      inputs({
        body: body({
          offer: null,
          funnel: { account: "empty", ad: "held", because: [] },
        }),
        pieces: [],
        proof: false,
        reviews: 0,
        website: null,
        agreed: 0,
      }),
    );
    expect(says(lacks, 1)).toEqual(["proofNone", "reviewsNone", "profile", "comments"]);
    expect(says(lacks, 2)).toEqual(["offerNone", "linkNone", "emailNone", "adHeld"]);
    expect(lacks.stages[2]!.means.at(-1)!.state).toBe("held");
  });
  it("has words for everything it can say", () => {
    const words = en.marketingPlan.funnel as unknown as Record<string, Record<string, string>>;
    const views = [
      inputs(),
      inputs({ pieces: [] }),
      inputs({ pieces: [piece("get_noticed", "2027-01-05")], visits: "no_site", proof: false }),
      inputs({ views: "connect", reviews: 0, agreed: 0, website: null }),
      inputs({
        visits: "connect",
        sales: "connect",
        body: older,
      }),
      inputs({ body: body({ funnel: { account: "empty", ad: "held", because: [] } }), pieces: [] }),
      inputs({ visits: { count: 600, from_posts: 500, sources: [] } }),
      inputs({ sales: "connect", visits: "soon", views: "not_read" }),
      inputs({ views: "no_posts" }),
    ].map(funnelOf);
    for (const v of views) {
      expect(words.title![v.title], v.title).toBeTypeOf("string");
      if (v.next) expect(words.next![v.next.say], v.next.say).toBeTypeOf("string");
      for (const s of v.stages) {
        expect(words.why![s.why === null || s.why === "connect" ? s.key : s.why]).toBeTypeOf(
          "string",
        );
        for (const m of s.means) {
          const line = words.mean![m.say];
          expect(line, m.say).toBeTypeOf("string");
          for (const [, k] of line!.matchAll(/\{(\w+)[,}]/g))
            expect(Object.keys(m.values ?? {}), m.say).toContain(k);
        }
      }
    }
  });
});
