import { describe, expect, it } from "vitest";
import type { MarketingPlanBody } from "../marketing/types";
import type { PieceJob } from "../marketing/types";
import { followPlan, jobOrder, takeJob } from "./follow-plan";

const jobs = { get_noticed: 8, build_trust: 5, ask_for_the_sale: 3 };
const body = {
  from: "2027-01-04",
  to: "2027-01-31",
  goal: { value: { field_key: "goals.g.statement", text: "Grow" }, because: [] },
  channels: {
    value: {
      main: { channel: "ig", name: "Instagram", per_week: 3 },
      second: { channel: "mail", name: "Email", per_week: 1 },
      leave: [],
    },
    because: [],
  },
  jobs,
} as unknown as MarketingPlanBody;
const count = (list: readonly (string | null)[]) =>
  list.reduce<Record<string, number>>((n, j) => ({ ...n, [j!]: (n[j!] ?? 0) + 1 }), {});

describe("a calendar that follows the plan", () => {
  it("uses each job exactly as often as the plan says, spread out", () => {
    const order = jobOrder(jobs);
    expect(count(order)).toEqual(jobs);
    // The first half already asks for the sale and builds trust.
    expect(new Set(order.slice(0, 4)).size).toBe(3);
    expect(jobOrder({ get_noticed: 0, build_trust: 0, ask_for_the_sale: 0 })).toEqual([]);
  });
  it("asks for the sale last on a page with nothing on it yet, and only there (M-8)", () => {
    const order = jobOrder(jobs, "empty");
    expect(count(order)).toEqual(jobs);
    expect(order.slice(-3)).toEqual(Array(3).fill("ask_for_the_sale"));
    expect(order.slice(0, -3)).not.toContain("ask_for_the_sale");
    expect(jobOrder(jobs, "running")).toEqual(jobOrder(jobs));
    const empty = { ...body, funnel: { account: "empty", ad: "held", because: [] } };
    const f = followPlan(empty as unknown as MarketingPlanBody, "2027-01-04", 4, ["ig", "mail"])!;
    expect(f.jobAt(15)).toBe("ask_for_the_sale");
  });
  it("never spends being noticed on an email while another piece is left, and loses none", () => {
    const left: PieceJob[] = ["get_noticed", "get_noticed", "build_trust"];
    expect(takeJob(left, true)).toBe("build_trust");
    expect(takeJob(left, false)).toBe("get_noticed");
    expect(takeJob(left, true)).toBe("get_noticed"); // nothing else is left
    expect(takeJob(left, true)).toBeNull();
  });
  it("goes on in the next calendar where the last one stopped", () => {
    const first = followPlan(body, "2027-01-04", 2, ["ig", "mail"])!;
    const second = followPlan(body, "2027-01-18", 2, ["ig", "mail"])!;
    const pieces = [first, second].flatMap((f) => Array.from({ length: 8 }, (_, n) => f.jobAt(n)));
    expect(count(pieces)).toEqual(jobs);
    expect(first.channels).toEqual([
      { channel_id: "ig", per_week: 3 },
      { channel_id: "mail", per_week: 1 },
    ]);
  });
  it("stops with the plan, and leaves a calendar outside it alone", () => {
    expect(followPlan(body, "2027-01-25", 4, ["ig"])?.weeks).toBe(1);
    expect(followPlan(body, "2027-02-01", 2, ["ig"])).toBeNull();
    expect(followPlan(body, "2026-12-28", 2, ["ig"])).toBeNull();
    expect(followPlan(body, "2027-01-04", 2, ["other"])).toBeNull();
    expect(followPlan({ ...body, channels: null }, "2027-01-04", 2, ["ig"])).toBeNull();
  });
});
