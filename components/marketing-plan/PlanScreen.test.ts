// TASKS-MARKETING M-1: the marketing plan's page in every state it can be in,
// and what each one must not offer. The words behind `because` and `test.what`
// are the engine's, so the tests bring their own two.

import { readFileSync } from "node:fs";
import { NextIntlClientProvider } from "next-intl";
import type { AbstractIntlMessages } from "next-intl";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../messages/en.json";
import { englishTr } from "../../lib/i18n/tr";
import type { MarketingPlanBody, MarketingPlanView, PlanTest } from "../../lib/marketing/types";

const held = vi.hoisted(() => ({ read: { state: "reading" } as unknown }));
vi.mock("../home/useRead", () => ({ useRead: () => [held.read, () => undefined] }));

import type { NavAccess } from "../../app/api/nav/route";
import { AccessProvider } from "../auth/RoleContext";
import { funnelOf } from "../../lib/marketing/funnel";
import { wrapped } from "./FunnelFigure";
import { PlanScreen } from "./PlanScreen";
import {
  askHref,
  becauseHref,
  breakEvenText,
  partRows,
  planActions,
  planState,
  planTitle,
  planWeeks,
  shortened,
  orderCount,
  testScale,
} from "./view";

const tr = englishTr("marketingPlan");
const answer = (key: string) => ({ kind: "answer", key, say: "said", values: { key } }) as const;

const BODY: MarketingPlanBody = {
  version: 1,
  from: "2027-01-04",
  to: "2027-01-31",
  goal: {
    value: { field_key: "goals.primary", text: "Ten more bookings a month" },
    because: [answer("goals.primary")],
  },
  audience: {
    value: { text: "brides", near_km: 25 },
    because: [
      answer("customers.segments"),
      { kind: "measured", key: "orders.repeat", say: "counted" },
      answer("customers.discovery_path"),
    ],
  },
  offer: {
    value: { offer_id: "o1", name: "Trial session", way: "first_visit" },
    because: [answer("offers.best_seller")],
  },
  channels: {
    value: {
      main: { channel: "instagram", name: "Instagram", per_week: 3 },
      second: { channel: "email", name: "Email", per_week: 1 },
      leave: [
        { channel: "tiktok", name: "TikTok", because: answer("channels.underperforming_id") },
      ],
    },
    because: [answer("channels.primary_id")],
  },
  money: {
    value: {
      profit_per_order: { amount_minor: 1250, currency: "EUR" },
      break_even_roas: 2.5,
      test_budget: { amount_minor: 15000, currency: "EUR" },
      ceiling: { amount_minor: 30000, currency: "EUR" },
    },
    because: [{ kind: "worked_out", key: "economics.margin", say: "counted" }],
  },
  jobs: { get_noticed: 8, build_trust: 5, ask_for_the_sale: 3 },
  test: {
    value: {
      what: "two_openings",
      values: {},
      measure: "orders",
      pass_at_least: 12,
      stop_below: 4,
      read_on: "2027-01-31",
    },
    because: [answer("marketing.past_ad_result")],
  },
  missing: [],
};

const plan = (over: Partial<MarketingPlanView> = {}): MarketingPlanView => ({
  id: "p1",
  status: "draft",
  body: BODY,
  created_at: "2027-01-03T10:00:00.000Z",
  approved_at: null,
  outdated: false,
  over: false,
  result: null,
  result_due: false,
  ...over,
});

const MESSAGES = {
  ...en,
  marketingPlan: {
    ...en.marketingPlan,
    because: { said: "You said so: {key}", counted: "Counted from your orders" },
    test: { ...en.marketingPlan.test, what: { two_openings: "Two openings of one video" } },
  },
} as unknown as AbstractIntlMessages;

function html(read: unknown, access: NavAccess | null = null): string {
  held.read = read;
  return renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale: "en", messages: MESSAGES, timeZone: "UTC" } as never,
      createElement(AccessProvider, { value: access }, createElement(PlanScreen)),
    ),
  );
}
const page = (p: MarketingPlanView | null, can_decide = true) =>
  html({ state: "read", data: { plan: p, can_decide } });
const buttons = (out: string) =>
  [...out.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map((m) => m[1]);

beforeEach(() => {
  held.read = { state: "reading" };
});

describe("the plan as a funnel (TASKS-MARKETING M-8)", () => {
  const funnel = funnelOf({
    body: BODY,
    running: true,
    today: "2027-01-15",
    window: { from: "2026-12-18", to: "2027-01-14" },
    pieces: [{ job: "get_noticed", date: "2027-01-05", out: true, email: false }],
    views: { count: 4_000, sources: ["Instagram"] },
    visits: { count: 600, from_posts: 80, sources: ["Google Analytics"] },
    sales: "connect",
    website: "oakmug.example",
    proof: true,
    reviews: 0,
    agreed: 0,
  });
  const read = (f: typeof funnel | null) =>
    html({
      state: "read",
      data: { plan: plan({ status: "approved" }), can_decide: true, funnel: f },
    });
  it("shows the stages, what was counted and what would count the rest", () => {
    const out = read(funnel);
    expect(out).toContain("People see you");
    expect(out).toContain("4,000");
    expect(out).toContain("Not counted. Connect your shop.");
    expect(out).toContain("Connect your shop</a>");
    // The pieces of each stage are said once.
    expect(out).not.toContain("mp-jobs");
  });
  it("says of how many posts the views are, and draws no band from some of them", () => {
    const stages = funnel.stages.map((g, i) =>
      i === 0 ? { ...g, seen: { read: 3, posts: 5 } } : g,
    );
    const out = read({ ...funnel, stages, look: null });
    expect(out).toContain("views, read for 3 of 5 posts");
    expect(read(funnel)).toContain("views of your posts");
  });
  it("leaves the plan as it was when the stages couldn't be read", () => {
    const out = read(null);
    expect(out).not.toContain("mp-funnel-card");
    expect(out).toContain("mp-jobs");
    expect(out).toContain("mp-rows");
  });
  it("breaks words by the room there is, Chinese between any two characters", () => {
    expect(wrapped("visits to your site", 60, 6)).toEqual(["visits to", "your site"]);
    expect(wrapped("visits", 10, 6)).toEqual(["visits"]);
    expect(wrapped("次网站访问", 30, 6).length).toBeGreaterThan(1);
  });
});

describe("the page in each state", () => {
  it("offers one button when there is no plan", () => {
    const out = page(null);
    expect(out).toContain("No marketing plan yet</h1>");
    expect(buttons(out)).toEqual(["Draw up my plan"]);
    expect(out).not.toContain("mp-rows");
  });

  it("asks for one yes on a draft, and says what that yes does not do", () => {
    const out = page(plan());
    expect(buttons(out)).toEqual(["Approve plan", "Not now"]);
    expect(out).toContain("Each post, email and ad still asks for its own yes.");
    expect(out).toContain("Draft, 4 Jan to 31 Jan");
  });

  it("offers no approval once approved", () => {
    const out = page(plan({ status: "approved", approved_at: "2027-01-03T11:00:00.000Z" }));
    expect(buttons(out)).toEqual(["End plan"]);
    expect(out).toContain("Approved, 4 Jan to 31 Jan");
    expect(out).not.toContain("still asks for its own yes");
  });

  it("never offers approval of a plan whose facts have changed", () => {
    const out = page(plan({ outdated: true }));
    expect(buttons(out)).toEqual(["Draw up again"]);
    expect(out).toContain("Something this plan rests on has changed.");
    expect(page(plan())).not.toContain("Something this plan rests on has changed.");
  });

  it("starts over after a plan has ended", () => {
    const out = page(plan({ status: "ended" }));
    expect(out).toContain("Your last plan has ended</h1>");
    expect(buttons(out)).toEqual(["Draw up my plan"]);
    expect(out).not.toContain("mp-rows");
  });

  it("shows a viewer the plan and who decides, with no button", () => {
    const out = page(plan(), false);
    expect(buttons(out)).toEqual([]);
    expect(out).toContain("Only an owner or a manager can decide this.");
    expect(out).toContain("mp-rows");
    expect(page(plan())).not.toContain("Only an owner or a manager");
  });

  it("asks someone not signed in to sign in, and a signed-in viewer not", () => {
    const seen = (signed_in: boolean) =>
      html(
        { state: "read", data: { plan: plan(), can_decide: false } },
        { role: "viewer", signed_in, businesses: [] },
      );
    expect(seen(false)).toContain('href="/login"');
    expect(seen(false)).not.toContain("Only an owner or a manager");
    expect(seen(true)).not.toContain('href="/login"');
  });

  it("waits, and says so when it could not be read", () => {
    expect(html({ state: "reading" })).toContain('aria-busy="true"');
    const failed = html({ state: "failed" });
    expect(buttons(failed)).toEqual(["Try again"]);
    expect(failed).not.toContain("No marketing plan yet");
    expect(html({ state: "signed_out" })).toContain('href="/login"');
  });
});

describe("the plan on paper", () => {
  it("states all six choices, and links an answer but never a counted figure", () => {
    const out = page(plan());
    expect(out.match(/class="mp-row"/g)).toHaveLength(6);
    for (const said of [
      "Ten more bookings a month",
      "brides, within 25 km",
      "Trial session, for a first visit",
      "Instagram, 3 pieces a week",
      "Email, 1 piece a week",
      "Two openings of one video",
      "Orders: 12 or more and it worked, under 4 and it stops.",
    ])
      expect(out).toContain(said);
    expect(out).toContain('href="/intake?change=customers.segments"');
    expect(out).not.toContain("change=economics.margin");
    expect(out).not.toContain("change=orders.repeat");
  });

  it("says beside the budget that all of it may be lost, and only where there is one", () => {
    expect(page(plan())).toMatch(
      /€150 for the ad test\. <span[^>]*>You may lose all of it\.<\/span>/,
    );
    expect(page(plan())).toContain("€12.50");
    expect(page(plan())).toContain("€250 back for every €100 spent");
    const free = page(
      plan({
        body: {
          ...BODY,
          money: { value: { ...BODY.money!.value, test_budget: null }, because: [] },
        },
      }),
    );
    expect(free).toContain("No ad spend");
    expect(free).not.toContain("You may lose all of it");
  });

  it("gives each missing part one row and one Answer button", () => {
    const out = page(
      plan({
        body: {
          ...BODY,
          audience: null,
          test: null,
          missing: [
            { part: "audience", question_id: "6.2", field_key: "customers.segments" },
            { part: "audience", question_id: "6.3a", field_key: "customers.discovery_path" },
          ],
        },
      }),
    );
    expect(out.match(/class="mp-btn"/g)).toHaveLength(1);
    expect(out).toContain('href="/intake?ask=6.2"');
    expect(out).toContain("Not known yet");
    expect(out).toContain("Not in this plan yet"); // the test waits for another part
    expect(page(plan())).not.toContain("mp-btn");
  });

  it("marks the read day in one of the four weeks", () => {
    const out = page(plan());
    expect(out.match(/<li class="read">/g)).toHaveLength(1);
    expect(out).toContain('<span class="mp-read">Results read on 31 Jan.</span>');
    expect(page(plan({ body: { ...BODY, test: null } }))).not.toContain("mp-read");
  });
});

describe("reading the test", () => {
  const tested = (over: Partial<MarketingPlanView>) =>
    plan({
      status: "approved",
      body: { ...BODY, test: { ...BODY.test!, value: { ...BODY.test!.value, what: "one_ad" } } },
      ...over,
    });
  it("asks one number, with the days it is for, only when it is due", () => {
    const out = page(tested({ result_due: true }));
    expect(out).toContain("How many orders came from the ad between 4 Jan and 30 Jan?");
    expect(out).toContain("It never ran");
    expect(page(tested({}))).not.toContain("How many orders");
    expect(page(tested({ result_due: true }), false)).not.toContain("How many orders");
  });
  it("says the result, who counted it, and marks it on the test's line", () => {
    const out = page(tested({ result: { orders: 14, verdict: "keep", source: "measured" } }));
    expect(out).toContain("The ad worked. Keep it running.");
    expect(out).toContain("14 orders. Counted by your connected accounts.");
    expect(out).toContain('class="mp-mark keep"');
    const never = page(tested({ result: { orders: null, verdict: "not_run", source: "owner" } }));
    expect(never).toContain("The ad never ran");
    expect(never).not.toContain("mp-mark");
  });
  it("says the lines in the words they were approved with, or by what chance can do", () => {
    const words = (over: Partial<PlanTest>) => {
      const value = { ...BODY.test!.value, what: "one_ad", ...over };
      return page(tested({ body: { ...BODY, test: { ...BODY.test!, value } } }));
    };
    expect(words({})).toContain("12 or more and it worked, under 4 and it stops.");
    const now = words({ lines: "chance" });
    expect(now).toContain("12 or more is enough to call it a success. Under 4 is clearly worse.");
    expect(now).toContain("too close to call: change one thing and test again.");
    expect(now).not.toContain("it stops");
    const second = words({ lines: "chance", again: true });
    expect(second).toContain("so in between it stops too.");
    expect(second).not.toContain("test again");
    // No number is few enough to be clearly worse: none is named.
    const low = words({ lines: "chance", pass_at_least: 2, stop_below: 0 });
    expect(low).toContain("Fewer is too close to call");
    expect(low).not.toContain("clearly worse");
  });
  it("tells a second result too close to call from one that fell short", () => {
    const read = (orders: number, over: Partial<PlanTest>) => {
      const value = { ...BODY.test!.value, what: "one_ad", ...over };
      const verdict = "stop" as const;
      return page(
        tested({
          body: { ...BODY, test: { ...BODY.test!, value } },
          result: { orders, verdict, source: "owner" },
        }),
      );
    };
    expect(read(6, { again: true })).toContain("Too close to call a second time. Stop the ad.");
    expect(read(2, { again: true })).toContain("The ad fell short. Stop it.");
    expect(read(2, {})).toContain("The ad fell short. Stop it.");
  });
  it("offers the next plan once the four weeks are over", () => {
    expect(planState(tested({ over: true, outdated: true }))).toBe("over");
    expect(page(tested({ over: true }))).toContain("These four weeks are over.");
  });
  it("keeps every number inside the line, and reads only whole orders", () => {
    expect(testScale({ pass_at_least: 8, stop_below: 4 }, null)).toEqual({
      stop: 40,
      pass: 80,
      result: null,
      near: false,
    });
    expect(testScale({ pass_at_least: 11_182, stop_below: 10_912 }, null).near).toBe(true);
    expect(testScale({ pass_at_least: 1, stop_below: 0 }, null).near).toBe(false);
    expect(testScale({ pass_at_least: 8, stop_below: 4 }, 80).result).toBe(80);
    expect(orderCount(" 1 200 ")).toBe(1200);
    for (const typed of ["", "-1", "2.5", "ten"]) expect(orderCount(typed)).toBeNull();
  });
});

describe("the sums behind the page", () => {
  it("knows the plan's state and what may be pressed", () => {
    expect(planState(null)).toBe("none");
    expect(planState(plan({ status: "replaced" }))).toBe("none");
    expect(planState(plan({ outdated: true }))).toBe("outdated");
    expect(planActions(plan({ status: "approved", outdated: true }), true)).toEqual([
      "draw_up",
      "end",
    ]);
    expect(planActions(plan(), false)).toEqual([]);
  });

  it("heads the page with who and where, or says answers are needed", () => {
    expect(planTitle(BODY, tr, "en")).toBe("Brides first, through Instagram");
    expect(planTitle({ ...BODY, channels: null }, tr, "en")).toBe("Brides first");
    expect(planTitle({ ...BODY, audience: null }, tr, "en")).toBe("Four weeks through Instagram");
    expect(planTitle({ ...BODY, audience: null, channels: null }, tr, "en")).toBe(
      "Your plan needs some answers",
    );
  });

  it("cuts long words at a word, and leaves short ones alone", () => {
    expect(shortened(" weekly   regulars ")).toBe("weekly regulars");
    expect(shortened("people who moved into the area in the last two years, with children")).toBe(
      "people who moved into the area in the last…",
    );
  });

  it("reads in the week the day falls in, on the last when it is later, on none without a test", () => {
    const read = (read_on: string) =>
      planWeeks({
        from: BODY.from,
        test: { ...BODY.test!, value: { ...BODY.test!.value, read_on } },
      })
        .filter((w) => w.read)
        .map((w) => w.n);
    expect(read("2027-01-17")).toEqual([2]);
    expect(read("2027-01-18")).toEqual([3]);
    expect(read("2027-02-02")).toEqual([4]);
    expect(planWeeks({ from: BODY.from, test: null }).some((w) => w.read)).toBe(false);
    expect(planWeeks(BODY).at(-1)?.to).toBe(BODY.to);
  });

  it("says break-even in the plan's own currency, and nothing when it is not known", () => {
    const none = {
      profit_per_order: null,
      break_even_roas: null,
      test_budget: null,
      ceiling: null,
    };
    expect(breakEvenText(none, tr, "en")).toBeNull();
    expect(breakEvenText({ ...none, break_even_roas: 2.5 }, tr, "en")).toBe("2.50");
    const huf = { amount_minor: 400000, currency: "HUF" };
    expect(breakEvenText({ ...none, break_even_roas: 4, test_budget: huf }, tr, "en")).toBe(
      "400 HUF back for every 100 HUF spent",
    );
  });

  it("asks an open question, opens an answered one, and asks a row's field by its own key", () => {
    const open = { question_id: "6.3a", field_key: "customers.discovery_path" };
    expect(askHref(open)).toBe("/intake?ask=6.3a");
    expect(askHref({ ...open, answered: true })).toBe("/intake?change=customers.discovery_path");
    const cost = "offers.0b0e7c1e-6b1e-4a53-9d5e-2f1f3c9a7d10.cost_to_deliver";
    expect(askHref({ question_id: "3.1", field_key: cost })).toBe(`/intake?ask=${cost}`);
  });

  it("opens an answer, and never a measured figure", () => {
    expect(becauseHref({ kind: "answer", key: "customers.segments" })).toBe(
      "/intake?change=customers.segments",
    );
    expect(becauseHref({ kind: "measured", key: "orders.repeat" })).toBeNull();
    expect(partRows(BODY).every((r) => r.state === "chosen" && r.ask === null)).toBe(true);
  });
});

describe("a phone (375 px)", () => {
  it("gives every button of the page a finger's height, and stacks the rows", () => {
    const css = readFileSync("app/marketing-plan.css", "utf8");
    const phone = css.slice(css.indexOf("@media (max-width: 719px)"));
    expect(phone).toMatch(/\.mp-btn \{[^}]*min-height: 44px/);
    expect(phone).toMatch(/\.mp-row \{\s*grid-template-columns: minmax\(0, 1fr\);/);
    expect(css).toMatch(/\.mp-acts \.act \{\s*min-height: 44px/);
    expect(css).not.toContain("white-space: nowrap");
  });
});
