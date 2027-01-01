// The marketing plan's choosing rules (TASKS-MARKETING M-1), each with a case
// that passes and one that must not: no guess, no comparison across
// currencies, no loss-making offer pushed, no ad money the owner ruled out.

import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import { money } from "../core/money";
import type { ChannelInput, Known, OfferInput, PlanInputs, SegmentInput } from "./plan";
import {
  PLAN,
  accountStart,
  basisOf,
  breakEvenRoas,
  chooseAudience,
  chooseChannels,
  chooseGoal,
  chooseOffer,
  choosePlan,
  isOutdated,
  nextMonday,
  paceOf,
  profitOf,
  shareJobs,
  workOutMoney,
} from "./plan";
import { adsRuledOut, foundAt, kmIn, promisesReturns, showsProof } from "./plan-words";
import type { Because, MarketingPlanBody } from "./types";

const said = <T>(value: T, key = "k"): Known<T> => ({ value, key, measured: false });
const measured = <T>(value: T, key = "k"): Known<T> => ({ value, key, measured: true });

const offer = (id: string, o: Partial<OfferInput> = {}): OfferInput => ({
  id,
  name: `Offer ${id}`,
  kind: "physical",
  lifecycle: "active",
  price: said(money(5_000, "EUR"), `offers.${id}.price`),
  cost: said(money(3_000, "EUR"), `offers.${id}.cost_to_deliver`),
  margin_stated: null,
  sale_costs_minor: 0,
  volume: said(10, `offers.${id}.volume_period`),
  main_customer: null,
  ...o,
});
const channel = (id: string, c: Partial<ChannelInput> = {}): ChannelInput => ({
  channel_id: id,
  type: "social_organic",
  platform: id,
  name: id,
  monthly_sales: null,
  posts_did_well: false,
  ...c,
});
const group = (id: string, s: Partial<SegmentInput> = {}): SegmentInput => ({
  id,
  key: `customers.${id}.name`,
  text: id,
  spend: null,
  frequency: null,
  ...s,
});

const inputs = (p: Partial<PlanInputs> = {}): PlanInputs => ({
  today: "2026-12-27", // a Sunday
  goals: [{ id: "g1", statement: "Sell more mugs", area: "increase_revenue" }],
  segments: [group("Young families")],
  sells_to: "b2c",
  typical_customer: null,
  customers_visit: false,
  offers: [offer("a")],
  best_seller_id: null,
  refund_policy: null,
  channels: [channel("instagram"), channel("facebook")],
  discovery: "Mostly Instagram",
  best_post: null,
  primary_id: null,
  underperforming_id: null,
  hours_per_week: null,
  posts_now: null,
  business_margin: null,
  ceiling: null,
  advertising: "no",
  do_not_repeat: null,
  orders_monthly: said(40, "revenue.order_count_monthly"),
  has_sales: true,
  last: null,
  ...p,
});
const says = (c: { because: readonly Because[] } | null) => c?.because.map((b) => b.say);

describe("what the pages already hold (M-8)", () => {
  const creates = (value: boolean) => ({ value, key: "marketing.creates_content" }) as never;
  const start = (p: Partial<PlanInputs>) => accountStart(inputs(p)).start;
  it("is running once enough was published or the owner posts, empty when nothing is", () => {
    expect(start({ pages: { creates: null, published: PLAN.show_posts } })).toBe("running");
    expect(start({ pages: { creates: null, published: 0 }, posts_now: "weekly" })).toBe("running");
    expect(start({ pages: { creates: creates(true), published: 0 } })).toBe("running");
    expect(start({ pages: { creates: creates(false), published: 0 } })).toBe("empty");
    expect(start({ pages: { creates: null, published: 5 }, posts_now: "never" })).toBe("empty");
    expect(start({ pages: { creates: null, published: 0 }, has_sales: false })).toBe("empty");
  });
  it("is not known when nobody said, and a running plan keeps the one it was drawn up on", () => {
    expect(start({ pages: { creates: null, published: 0 } })).toBeNull();
    expect(start({})).toBeNull();
    expect(start({ pages: { creates: creates(true), published: 9 }, account: "empty" })).toBe(
      "empty",
    );
  });
  it("holds the ad back while there is nothing to see, says why, and tests the posts instead", () => {
    const said = { offers: [offer("a")], ceiling: money(100_000, "EUR") };
    const empty = choosePlan(inputs({ ...said, pages: { creates: creates(false), published: 0 } }));
    const running = choosePlan(
      inputs({ ...said, pages: { creates: creates(true), published: 0 } }),
    );
    expect(running.funnel?.ad).toBe("planned");
    expect(running.test?.value.what).toBe("one_ad");
    expect(empty.funnel).toMatchObject({ account: "empty", ad: "held" });
    expect(empty.money?.value.test_budget).toBeNull();
    expect(says(empty.money)).toContain("money_nothing_to_see");
    expect(empty.test?.value.what).toBe("main_channel");
  });
  it("never calls an ad held that the owner ruled out anyway", () => {
    const plan = choosePlan(
      inputs({ do_not_repeat: "ads", pages: { creates: creates(false), published: 0 } }),
    );
    expect(plan.funnel?.ad).toBe("none");
  });
  it("gives an empty page mostly things to see and proof, and no stage none", () => {
    expect(shareJobs(12, "empty")).toEqual({ get_noticed: 6, build_trust: 5, ask_for_the_sale: 1 });
    for (const mix of ["empty", "new", "known"] as const) {
      for (let n = 3; n <= 24; n++) {
        const jobs = Object.values(shareJobs(n, mix));
        expect(jobs.reduce((a, b) => a + b, 0)).toBe(n);
        expect(Math.min(...jobs), `${mix} ${n}`).toBeGreaterThan(0);
      }
    }
    expect(Object.values(shareJobs(2, "empty"))).toContain(0);
  });
});

describe("what the owner can show as proof (M-8)", () => {
  it("is anything they name", () => {
    for (const words of [
      "40 five-star reviews",
      "Before and after photos",
      "No complaints in ten years",
    ])
      expect(showsProof(words), words).toBe(true);
  });
  it("is nothing when they say there is none", () => {
    for (const words of [
      null,
      " ",
      "none",
      "Not yet",
      "Nothing yet.",
      "nincs",
      "Még nincs",
      "Noch nicht",
      "todavía no",
      "Pas encore",
      "пока нет",
      "没有",
    ])
      expect(showsProof(words), String(words)).toBe(false);
  });
});

describe("the goal", () => {
  it("is the first one marketing can move, not the first one", () => {
    const goal = chooseGoal([
      { id: "x", statement: "Cut supplier costs", area: "reduce_costs" },
      { id: "y", statement: "First ten customers", area: "first_customers" },
      { id: "z", statement: "Grow", area: "increase_revenue" },
    ]);
    expect(goal?.value).toEqual({ field_key: "goals.y.statement", text: "First ten customers" });
  });
  it("is a question when no goal is one marketing can move", () => {
    const plan = choosePlan(
      inputs({ goals: [{ id: "x", statement: "Cut costs", area: "reduce_costs" }] }),
    );
    expect(plan.goal).toBeNull();
    expect(plan.missing).toContainEqual({
      part: "goal",
      question_id: "13.1",
      field_key: "goals.list",
      answered: true, // there is an answer, so it is opened to be changed
    });
    expect(choosePlan(inputs({ goals: [] })).missing[0]).not.toHaveProperty("answered");
  });
});

describe("the offer", () => {
  it("is what earns most: what a sale leaves times how many sell", () => {
    const dear = offer("dear", { price: said(money(20_000, "EUR")), volume: said(1) });
    const busy = offer("busy", { cost: said(money(4_900, "EUR")), volume: said(100) });
    const best = offer("best", { volume: said(12) }); // 20.00 × 12 beats 170.00 × 1 and 1.00 × 100
    const picked = chooseOffer(inputs({ offers: [dear, busy, best], best_seller_id: "busy" }));
    expect(picked?.value.offer_id).toBe("best");
    expect(picked?.because[0]).toMatchObject({
      kind: "worked_out",
      say: "offer_earns_most",
      values: { margin: 40, volume: 12 },
    });
  });
  it("settles a tie by the owner's own best seller, and asks when there is none", () => {
    const tied = { offers: [offer("a"), offer("b")] };
    expect(chooseOffer(inputs({ ...tied, best_seller_id: "b" }))?.value.offer_id).toBe("b");
    const plan = choosePlan(inputs({ offers: tied.offers.map((o) => ({ ...o, volume: null })) }));
    expect(plan.offer).toBeNull();
    expect(plan.missing.find((m) => m.part === "offer")?.question_id).toBe("3.2");
  });
  it("asks how many of each sell, not the same question again, when all sell alike", () => {
    const offers = [offer("a"), { ...offer("b"), volume: null }];
    for (const best_seller_id of ["all_of_them", "other"]) {
      const plan = choosePlan(inputs({ offers, best_seller_id }));
      expect(plan.offer).toBeNull();
      expect(plan.missing.find((m) => m.part === "offer")).toEqual({
        ...{ part: "offer", question_id: "3.1", field_key: "offers.b.volume_period" },
      });
    }
    // An id that is none of the offers for sale is still opened to be changed.
    const gone = choosePlan(inputs({ offers, best_seller_id: "gone" }));
    expect(gone.missing.find((m) => m.part === "offer")).toMatchObject({
      ...{ field_key: "offers.best_seller_id", answered: true },
    });
  });
  it("never pushes a loss, a retired offer, or a figure in another currency as the best", () => {
    const loss = offer("loss", { cost: said(money(9_000, "EUR")), volume: said(500) });
    const old = offer("old", { lifecycle: "discontinued", volume: said(500) });
    const forints = offer("huf", {
      price: said(money(900_000, "HUF")),
      cost: said(money(100_000, "HUF")),
      volume: said(500),
    });
    const sound = [loss, old, offer("a"), offer("b", { volume: said(11) })];
    expect(chooseOffer(inputs({ offers: sound }))?.value.offer_id).toBe("b");
    const mixed = chooseOffer(inputs({ offers: [...sound, forints], best_seller_id: "a" }));
    expect(mixed?.because[0]?.say).toBe("offer_best_seller");
  });
  it("doesn't pass over a named best seller only because its cost isn't known", () => {
    const three = [offer("a"), offer("b", { volume: said(11) }), offer("c", { cost: null })];
    expect(chooseOffer(inputs({ offers: three, best_seller_id: "c" }))?.value.offer_id).toBe("c");
    expect(chooseOffer(inputs({ offers: three }))?.value.offer_id).toBe("b");
  });
  it("offers a first visit or the owner's own guarantee, never a discount", () => {
    const visit = chooseOffer(
      inputs({ offers: [offer("cut", { kind: "service" })], customers_visit: true }),
    );
    expect(visit?.value.way).toBe("first_visit");
    expect(chooseOffer(inputs({ refund_policy: "Money back within 30 days" }))?.value.way).toBe(
      "guarantee",
    );
    expect(chooseOffer(inputs({ refund_policy: "No refunds after 30 days" }))?.value.way).toBe(
      "as_it_is",
    );
  });
});

describe("who first", () => {
  const spend = (n: number, currency = "EUR") => said(money(n, currency));
  it("is the group worth most a year", () => {
    const p = inputs({
      segments: [
        group("Tourists", { spend: spend(9_000), frequency: said("one_time") }),
        group("Regulars", { spend: spend(1_500), frequency: said("weekly") }),
      ],
    });
    expect(chooseAudience(p, null)?.value.text).toBe("Regulars");
    expect(says(chooseAudience(p, null))).toEqual(["audience_worth_most"]);
  });
  it("is never picked from figures only some groups have, or in two currencies", () => {
    for (const second of [null, spend(100, "HUF")]) {
      const plan = choosePlan(
        inputs({ segments: [group("A", { spend: spend(9_000) }), group("B", { spend: second })] }),
      );
      expect(plan.audience).toBeNull();
      expect(plan.missing.find((m) => m.part === "audience")?.question_id).toBe("6.2");
    }
  });
  it("is the group that buys the offer when the figures don't say", () => {
    const o = offer("a", { main_customer: said("parents", "offers.a.main_customer_segment") });
    const picked = chooseAudience(
      inputs({ segments: [group("Tourists"), group("Parents of small children")] }),
      o,
    );
    expect(picked?.value.text).toBe("Parents of small children");
  });
  it("has a distance only for a place people visit, and only one the owner gave", () => {
    const typical = said("Women from within 5 km", "customers.demographics");
    const p = { segments: [], typical_customer: typical };
    expect(chooseAudience(inputs({ ...p, customers_visit: true }), null)?.value.near_km).toBe(5);
    expect(chooseAudience(inputs(p), null)?.value.near_km).toBeNull();
    expect(chooseAudience(inputs({ customers_visit: true }), null)?.value.near_km).toBeNull();
  });
  it("asks a business that sells to companies about companies", () => {
    const plan = choosePlan(inputs({ segments: [], sells_to: "b2b" }));
    expect(plan.missing.find((m) => m.part === "audience")?.question_id).toBe("6.1e");
  });
});

describe("where", () => {
  it("goes first where customers say they find the business, then where it sells", () => {
    const picked = chooseChannels(
      inputs({
        channels: [
          channel("facebook", { monthly_sales: measured(30) }),
          channel("tiktok"),
          channel("instagram"),
        ],
        posts_now: "several_weekly",
      }),
    );
    expect(picked?.value.main).toMatchObject({ channel: "instagram", per_week: 2 });
    expect(picked?.value.second).toMatchObject({ channel: "facebook", per_week: 1 });
    expect(picked?.value.leave.map((l) => [l.channel, l.because.say])).toEqual([
      ["tiktok", "leave_not_named"],
    ]);
  });
  it("asks when nothing tells several channels apart", () => {
    const plan = choosePlan(inputs({ discovery: "Word of mouth" }));
    expect(plan.channels).toBeNull();
    expect(plan.missing.find((m) => m.part === "channels")?.question_id).toBe("6.3a");
    expect(plan.jobs).toEqual({ get_noticed: 0, build_trust: 0, ask_for_the_sale: 0 });
  });
  it("takes where they said they market when nothing else tells channels apart", () => {
    const at = (markets_on: readonly string[] | null, discovery = "Word of mouth") =>
      chooseChannels(inputs({ discovery, markets_on }));
    const one = at(["facebook", "pinterest"]);
    expect(one?.value.main.channel).toBe("facebook");
    expect(one?.because[0]).toMatchObject({ key: "marketing.platforms", say: "channel_chosen" });
    // Both of them, or neither: still a question. Where customers come from says more.
    expect(at(["facebook", "instagram"])).toBeNull();
    expect(at(["none_yet"])).toBeNull();
    expect(at(null)).toBeNull();
    expect(at(["facebook"], "Mostly Instagram")?.value.main.channel).toBe("instagram");
  });
  it("never plans on a channel that carries no pieces, or a second one that sells too little", () => {
    const till = channel("till", { type: "physical_store", platform: "in_person" });
    expect(chooseChannels(inputs({ channels: [till], discovery: null }))).toBeNull();
    const picked = chooseChannels(
      inputs({ discovery: "Instagram and Facebook", underperforming_id: "facebook" }),
    );
    expect(picked?.value.second).toBeNull();
    expect(picked?.value.leave[0]?.because.say).toBe("leave_sells_too_little");
  });
  it("holds the pace to the owner's hours, and stays modest when they aren't known", () => {
    expect(paceOf({ hours_per_week: said(7), posts_now: "daily" }).per_week).toBe(3);
    expect(paceOf({ hours_per_week: said(0.5), posts_now: null }).per_week).toBe(1);
    expect(paceOf({ hours_per_week: said(60), posts_now: null }).per_week).toBe(5);
    expect(paceOf({ hours_per_week: null, posts_now: "irregular" })).toMatchObject({
      per_week: PLAN.modest_per_week,
      because: { say: "pace_modest", kind: "worked_out" },
    });
  });
});

describe("the owner's words", () => {
  const ig = { type: "social_organic", platform: "instagram" };
  const fb = { type: "social_organic", platform: "facebook" };
  const site = { type: "website", platform: "own_website" };
  it("finds a channel named in any of the languages", () => {
    expect(foundAt("Az Instagramon találnak meg", ig)).not.toBeNull();
    expect(foundAt("Через инстаграм", ig)).not.toBeNull();
    expect(foundAt("在网站上", site)).not.toBeNull();
    expect(foundAt("They google us", site)).not.toBeNull();
  });
  it("doesn't take a denied channel, or a word that only contains one", () => {
    expect(foundAt("Not from Facebook, mostly Instagram", fb)).toBeNull();
    expect(foundAt("Not from Facebook, mostly Instagram", ig)).not.toBeNull();
    expect(foundAt("They dig through the paper", ig)).toBeNull();
    expect(foundAt("On Google Maps", site)).toBeNull();
  });
  it("reads one distance, and none when there are two or none", () => {
    expect(kmIn("10 km-es körzet")).toBe(10);
    expect(kmIn("в 3 км от нас")).toBe(3);
    expect(kmIn("5 km, some 20 km")).toBeNull();
    expect(kmIn("35 years old")).toBeNull();
  });
  it("hears that ads are ruled out, and not in a word that only looks like it", () => {
    expect(adsRuledOut("Facebook ads")).toBe(true);
    expect(adsRuledOut("Soha többet hirdetés")).toBe(true);
    expect(adsRuledOut("Trade fairs and badges")).toBe(false);
  });
  it("takes a refund policy as a promise only when it names its days", () => {
    expect(promisesReturns("14 nap, visszaküldéssel")).toBe(true);
    expect(promisesReturns("We look at each case")).toBe(false);
    expect(promisesReturns("Keine Rückgabe nach 14 Tagen")).toBe(false);
  });
});

describe("the money", () => {
  it("is profit on a first sale, its break-even return and a budget of a few sales", () => {
    const m = workOutMoney(inputs(), offer("a", { sale_costs_minor: 500 }));
    expect(m?.value).toEqual({
      profit_per_order: money(1_500, "EUR"),
      break_even_roas: 3.34, // 50 ÷ 15, rounded up
      test_budget: money(7_500, "EUR"),
      ceiling: null,
    });
    expect(breakEvenRoas(money(1_250, "EUR"), money(5_000, "EUR"))).toBe(4);
  });
  it("is held under the owner's monthly limit, and never converted to compare", () => {
    const low = workOutMoney(inputs({ ceiling: money(3_000, "EUR") }), offer("a"));
    expect(low?.value.test_budget).toEqual(money(3_000, "EUR"));
    expect(says(low)).toEqual(["money_cost", "money_held"]);
    const other = workOutMoney(inputs({ ceiling: money(3_000, "HUF") }), offer("a"));
    expect(other?.value.test_budget).toBeNull();
    expect(says(other)).toContain("money_limit_currency");
  });
  it("is a question when no margin is known, and uses a stated one when it is", () => {
    const plan = choosePlan(inputs({ offers: [offer("a", { cost: null })] }));
    expect(plan.money).toBeNull();
    expect(plan.missing).toContainEqual({
      part: "money",
      question_id: "3.1",
      field_key: "offers.a.cost_to_deliver",
    });
    const stated = profitOf(offer("a", { cost: null }), said(25, "costs.gross_margin"));
    expect(stated?.profit).toEqual(money(1_250, "EUR"));
  });
  it("asks for a cost of each sale it can't count, and states no profit without it", () => {
    const short = offer("a", { sale_costs_uncounted: true });
    expect(profitOf(short, null)).toBeNull();
    const plan = choosePlan(inputs({ offers: [short] }));
    expect(plan.money).toBeNull();
    expect(plan.missing.find((m) => m.part === "money")?.question_id).toBe("5.2");
    expect(choosePlan(inputs({ offers: [offer("a")] })).money).not.toBeNull();
  });
  it("spends nothing where a sale leaves nothing, or where the owner ruled ads out", () => {
    const loss = workOutMoney(inputs(), offer("a", { cost: said(money(5_000, "EUR")) }));
    expect(loss?.value).toMatchObject({ break_even_roas: null, test_budget: null });
    const never = workOutMoney(inputs({ do_not_repeat: "Google ads" }), offer("a"));
    expect(never?.value.test_budget).toBeNull();
    expect(never?.value.break_even_roas).toBe(2.5);
  });
  it("says so when the owner advertised before", () => {
    expect(says(workOutMoney(inputs({ advertising: "previously" }), offer("a")))).toContain(
      "money_ads_before",
    );
    expect(says(workOutMoney(inputs(), offer("a")))).not.toContain("money_ads_before");
  });
});

describe("the one test", () => {
  it("is an ad that must pay its budget back, stopped only where one that pays seldom ends", () => {
    const { test, from } = choosePlan(inputs());
    expect(from).toBe("2026-12-28");
    expect(test?.value).toMatchObject({
      what: "one_ad",
      measure: "orders",
      pass_at_least: 5,
      stop_below: 2, // an ad that brings 5 ends on 0 or 1 in 4 of 100, on 2 or fewer in 12
      read_on: "2027-01-11",
      lines: "chance",
    });
    expect(says(test)).toEqual(["test_pays_back", "test_ad_chance"]);
  });
  it("counts the sales a held budget has to bring, not the full number", () => {
    const { test } = choosePlan(inputs({ ceiling: money(3_000, "EUR") })); // 1.5 sales of profit
    // Even none at all is chance in 14 of 100 when 2 would pay: nothing is few enough to stop on.
    expect(test?.value).toMatchObject({ pass_at_least: 2, stop_below: 0 });
    expect(says(test)).toEqual(["test_pays_back"]);
  });
  it("is the main channel against today's orders when nothing is spent on ads", () => {
    const { test } = choosePlan(inputs({ do_not_repeat: "Ads" }));
    expect(test?.value).toMatchObject({
      what: "main_channel",
      pass_at_least: 46, // four weeks bring 36.8 of a month's 40; chance gets to 46 in 8 of 100
      stop_below: 29, // and to 28 or fewer in 8 of 100
      read_on: "2027-01-25",
    });
    const first = choosePlan(
      inputs({ do_not_repeat: "Ads", orders_monthly: null, has_sales: false }),
    );
    expect(first.test?.value).toMatchObject({ pass_at_least: 1, stop_below: 0 });
  });
  it("says so when only a big change would show", () => {
    const at = (orders: number) =>
      says(choosePlan(inputs({ do_not_repeat: "Ads", orders_monthly: said(orders) })).test);
    expect(at(10)).toEqual(["test_usual", "test_chance", "test_big_change"]);
    expect(at(40)).toEqual(["test_usual", "test_chance"]);
  });
  it("is a question when today's orders aren't known", () => {
    const plan = choosePlan(inputs({ do_not_repeat: "Ads", orders_monthly: null }));
    expect(plan.test).toBeNull();
    expect(plan.missing.find((m) => m.part === "test")?.question_id).toBe("4.1b");
  });
});

describe("what the last test showed", () => {
  const last = (over: Partial<NonNullable<PlanInputs["last"]>>) => ({
    what: "one_ad",
    offer_id: "a",
    main_channel: "instagram",
    verdict: "stop" as const,
    ...over,
  });
  it("stops ads for an offer whose ad fell short, and only for that offer", () => {
    const stopped = choosePlan(inputs({ last: last({}) }));
    expect(stopped.money?.value.test_budget).toBeNull();
    expect(says(stopped.money)).toContain("last_ad_stopped");
    expect(stopped.test?.value.what).toBe("main_channel");
    const other = choosePlan(inputs({ last: last({ offer_id: "b" }) }));
    expect(other.test?.value.what).toBe("one_ad");
  });
  it("runs an ad that paid or came close again, and says why", () => {
    const kept = choosePlan(inputs({ last: last({ verdict: "keep" }) }));
    expect(says(kept.money)).toContain("last_ad_paid");
    const close = choosePlan(inputs({ last: last({ verdict: "change" }) }));
    expect(says(close.money)).toContain("last_ad_between");
    expect(close.test?.value.what).toBe("one_ad");
  });
  it("makes the next test of the same thing the second try, and of another the first", () => {
    const close = last({ verdict: "change" });
    expect(choosePlan(inputs({ last: close })).test?.value.again).toBe(true);
    expect(choosePlan(inputs({ last: last({ verdict: "keep" }) })).test?.value.again).toBe(
      undefined,
    );
    const other = choosePlan(inputs({ last: { ...close, offer_id: "b" } }));
    expect(other.test?.value).toMatchObject({ what: "one_ad" });
    expect(other.test?.value.again).toBe(undefined);
    const channelTest = { ...close, what: "main_channel" };
    const noAds = { do_not_repeat: "Ads", last: channelTest };
    expect(choosePlan(inputs(noAds)).test?.value).toMatchObject({
      what: "main_channel",
      again: true,
    });
    expect(
      choosePlan(inputs({ ...noAds, last: { ...channelTest, main_channel: "facebook" } })).test
        ?.value.again,
    ).toBe(undefined);
  });
  it("says it was too close twice, not that it fell short", () => {
    const ad = choosePlan(inputs({ last: last({ twice: true }) }));
    expect(ad.money?.value.test_budget).toBeNull();
    expect(says(ad.money)).toContain("last_ad_twice");
    const moved = choosePlan(inputs({ last: last({ what: "main_channel", twice: true }) }));
    expect(moved.channels?.value.main.channel).toBe("facebook");
    expect(moved.channels?.value.leave[0]?.because.say).toBe("last_channel_twice");
  });
  it("moves off a channel that fell short, and stays on one that worked", () => {
    const channelTest = (verdict: "keep" | "stop", main_channel = "instagram") =>
      choosePlan(inputs({ last: last({ what: "main_channel", verdict, main_channel }) }));
    const moved = channelTest("stop");
    expect(moved.channels?.value.main.channel).toBe("facebook");
    expect(says(moved.channels)).toContain("last_channel_next");
    expect(moved.channels?.value.leave[0]?.because.say).toBe("last_channel_stopped");
    // Facebook worked, so it stays first although customers were said to come from Instagram.
    const kept = channelTest("keep", "facebook");
    expect(kept.channels?.value.main.channel).toBe("facebook");
    expect(says(kept.channels)).toContain("last_channel_worked");
  });
});

describe("the pieces' jobs", () => {
  it("share out every piece, with each job in a month of any size", () => {
    for (let n = 4; n <= 40; n++) {
      for (const who of ["new", "known"] as const) {
        const jobs = Object.values(shareJobs(n, who));
        expect(jobs.reduce((a, b) => a + b, 0)).toBe(n);
        expect(Math.min(...jobs)).toBeGreaterThan(0);
      }
    }
  });
  it("introduces the business more before its first customers", () => {
    expect(shareJobs(20, "new").get_noticed).toBeGreaterThan(shareJobs(20, "known").get_noticed);
  });
});

describe("when a plan is outdated", () => {
  const body = choosePlan(inputs());
  const plan = { status: "approved", body, basis: basisOf(body) };
  const now = (p: Partial<PlanInputs>, today = "2027-01-05") => ({
    today,
    basis: basisOf(choosePlan(inputs({ ...p, today }))),
  });
  it("is when a choice would be another one now", () => {
    expect(
      isOutdated(plan, now({ offers: [offer("a", { cost: said(money(4_000, "EUR")) })] })),
    ).toBe(true);
    expect(isOutdated(plan, now({ discovery: "Facebook" }))).toBe(true);
  });
  it("isn't when a day passes or a count drifts, nor once it has ended", () => {
    expect(isOutdated(plan, now({ orders_monthly: measured(43) }))).toBe(false);
    expect(isOutdated({ ...plan, status: "ended" }, now({ discovery: "Facebook" }))).toBe(false);
  });
  it("is a draft whose test became the second try, not the running plan that was the first", () => {
    const close = {
      what: "one_ad",
      offer_id: "a",
      main_channel: "instagram",
      verdict: "change" as const,
    };
    const after = now({ last: close }, "2026-12-28");
    expect(isOutdated({ ...plan, status: "draft" }, after)).toBe(true);
    expect(isOutdated(plan, after)).toBe(false);
  });
  it("is when a draft should have started, or an approved plan is over", () => {
    expect(isOutdated({ ...plan, status: "draft" }, now({}))).toBe(true);
    expect(isOutdated({ ...plan, status: "draft" }, now({}, "2026-12-28"))).toBe(false);
    expect(isOutdated(plan, now({}, "2027-02-01"))).toBe(true);
  });
  it("starts on the Monday after, on every day of the week", () => {
    expect(nextMonday("2026-12-28")).toBe("2027-01-04");
    expect(nextMonday("2026-12-29")).toBe("2027-01-04");
    expect(nextMonday("2027-01-03")).toBe("2027-01-04");
  });
});

describe("the words", () => {
  const words = (
    en as unknown as {
      marketingPlan: { because: Record<string, string>; test: { what: Record<string, string> } };
    }
  ).marketingPlan;
  const reasons = (b: MarketingPlanBody): Because[] => [
    ...[b.goal, b.audience, b.offer, b.channels, b.money, b.test].flatMap((c) => c?.because ?? []),
    ...(b.channels?.value.leave.map((l) => l.because) ?? []),
    ...(b.funnel?.because ?? []),
  ];
  it("has a line for every reason and test these cases give, with its values", () => {
    const plans = [
      inputs(),
      inputs({ hours_per_week: said(6), ceiling: money(100, "EUR"), refund_policy: "14 days" }),
      inputs({ do_not_repeat: "ads", posts_now: "weekly", discovery: "Facebook, Instagram" }),
      inputs({ offers: [offer("a"), offer("b", { volume: said(20) })], has_sales: false }),
      ...(["keep", "change", "stop"] as const).flatMap((verdict) =>
        ["one_ad", "main_channel"].map((what) =>
          inputs({ last: { what, verdict, offer_id: "a", main_channel: "instagram" } }),
        ),
      ),
      ...["one_ad", "main_channel"].map((what) =>
        inputs({
          orders_monthly: said(5),
          last: { what, verdict: "stop", twice: true, offer_id: "a", main_channel: "instagram" },
        }),
      ),
      inputs({ do_not_repeat: "ads", orders_monthly: said(5) }),
      inputs({ pages: { creates: null, published: 8 } }),
      inputs({ pages: { creates: null, published: 0 }, posts_now: "never" }),
      inputs({ pages: { creates: null, published: 0 }, posts_now: "weekly" }),
      inputs({ pages: { creates: null, published: 0 }, has_sales: false }),
    ].map(choosePlan);
    for (const plan of plans) {
      for (const b of reasons(plan)) {
        expect(words.because[b.say], b.say).toBeTypeOf("string");
        const wants = [...words.because[b.say]!.matchAll(/\{(\w+)/g)].map((m) => m[1]);
        for (const w of wants) expect(Object.keys(b.values ?? {}), b.say).toContain(w);
      }
      if (plan.test) expect(words.test.what[plan.test.value.what]).toBeTypeOf("string");
    }
  });
});
