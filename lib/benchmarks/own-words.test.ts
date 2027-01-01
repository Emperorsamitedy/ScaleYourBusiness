// The comparison's margin where a cost or a person is in the owner's own words
// (TASKS-TEDI 185): nothing dropped in silence, nothing taken off twice.

import { describe, expect, it } from "vitest";
import type { CostLine, MoneyFact } from "../cash/model";
import { howOften } from "../economics/how-often";
import type { BenchInputs, StaffLine } from "./compare";
import { compareWithSimilar, ownMargin } from "./compare";

const eur = (major: number): MoneyFact => ({
  ...{ amount_minor: major * 100, currency: "EUR", basis: "STATED", source: "as you told me" },
  on: null,
});
const cost = (label: string, category: string, major: number, over: Partial<CostLine> = {}) => ({
  ...{ key: `costs.${label}`, label, category, list: "fixed" as const, amount: eur(major) },
  cadence: "monthly",
  ...over,
});
const count = (value: number) => ({ value, basis: "STATED" as const, source: "as you told me" });
const person = (name: string, engagement: string | null, major: number | null, words?: string) =>
  ({
    ...{ key: `operations.${name}`, name, engagement, cost: major === null ? null : eur(major) },
    ...(words === undefined ? {} : { engagement_words: words }),
  }) satisfies StaffLine;
const inputs = (over: Partial<BenchInputs> = {}): BenchInputs => ({
  as_of: "2026-10-29",
  business_type: { code: "restaurant" },
  country: { raw: "Ireland", iso: "IE" },
  team_size: count(3),
  size_band: null,
  revenue: eur(20_000),
  orders_month: count(100),
  gross_margin: count(70),
  offers: [],
  costs: [cost("rent", "rent", 2_000)],
  staff: [person("Cook", "employee", 3_000)],
  ...over,
});
const margin = (over: Partial<BenchInputs> = {}) => {
  const m = ownMargin(inputs(over));
  if ("why" in m) throw new Error(m.why);
  return m;
};
const refusal = (over: Partial<BenchInputs>) => {
  const m = ownMargin(inputs(over));
  return "why" in m ? m.why : null;
};
// 20 000 − 30% − 2 000 rent − 3 000 pay = 9 000, 45%.

describe("people in own words", () => {
  it("refuses while someone with a cost may be on the payroll, and asks", () => {
    const words = "part-time, paid by the hour";
    const staff = [person("Cook", "employee", 3_000), person("Helper", "other", 900, words)];
    expect(refusal({ staff })).toContain(`Helper (“${words}”)`);
    expect(refusal({ staff: [person("Helper", null, 900)] })).toContain("Helper");
  });

  it("counts one the owner placed, and leaves one who isn't on the payroll out", () => {
    const placed = [person("Cook", "employee", 3_000), person("Helper", "employee", 900, "helps")];
    expect(margin({ staff: placed }).pct).toBe(40.5);
    expect(
      margin({ staff: [person("Cook", "employee", 3_000), person("Ads", "agency", 900)] }).pct,
    ).toBe(45);
  });

  it("names one with no cost, without refusing", () => {
    const m = margin({
      staff: [person("Cook", "employee", 3_000), person("Aunt", "other", null, "helps")],
    });
    expect(m.pct).toBe(45);
    expect(m.left_out.join(" ")).toContain("Aunt (“helps”)");
  });

  it("never says there are no employees when it can't tell", () => {
    const line = (staff: StaffLine[]) => {
      const r = compareWithSimilar(inputs({ staff }));
      const l =
        r.status === "ready" ? r.lines.find((x) => x.key === "staff_cost_per_employee") : null;
      return l && "why" in l ? l.why : "";
    };
    expect(line([person("Helper", "other", 900, "on payroll")])).toContain("Helper (“on payroll”)");
    expect(line([person("Me", "owner", null)])).toContain("has no employees");
  });
});

describe("costs in own words", () => {
  const words = "wages for my two girls";
  const wages = (over: Partial<CostLine>) =>
    cost(words, "other", 3_000, { category_words: words, ...over });

  it("asks before taking what may be the team's pay off a second time", () => {
    const costs = [cost("rent", "rent", 2_000), wages({ category_near: "salaries" })];
    expect(refusal({ costs })).toContain(words);
    expect(refusal({ costs, staff: null })).toContain(words);
  });

  it("takes it off once when the owner says it is pay, and says so", () => {
    const m = margin({ costs: [cost("rent", "rent", 2_000), wages({ category: "salaries" })] });
    expect(m.pct).toBe(45);
    expect(m.notes.join(" ")).toContain(`Counted as staff pay, as you said: ${words}`);
  });

  it("keeps what may be a loan, names it, and marks the margin unsure", () => {
    const loan = cost("van", "other", 500, {
      category_words: "van",
      category_near: "loan_payments",
    });
    const m = margin({ costs: [cost("rent", "rent", 2_000), loan] });
    expect(m.pct).toBe(42.5);
    expect(m.unsure).toBe(true);
    expect(m.notes.join(" ")).toContain("If it repays a loan");
    expect(margin().unsure).toBe(false);
  });

  it("doesn't take off again what may be inside the gross margin they gave", () => {
    const towels = (near?: string): CostLine =>
      cost("towels", "other", 3, {
        ...{ category_words: "towels", list: "variable", cadence: "per_job" },
        ...(near === undefined ? {} : { category_near: near }),
      });
    const costs = (c: CostLine) => [cost("rent", "rent", 2_000), c];
    const m = margin({ costs: costs(towels()) });
    expect(m.pct).toBe(45);
    expect(m.left_out.join(" ")).toContain("may already be inside the gross margin");
    // Nearest to something that isn't in it, it is taken off: 300 a month.
    expect(margin({ costs: costs(towels("marketing")) }).pct).toBe(43.5);
  });

  it("makes a month of words it can read, showing the sum, and names those it can't", () => {
    const often = (w: string) => ({
      cadence: null,
      often: howOften({ code: "other", label_raw: w }),
    });
    const rent = cost("rent", "rent", 2_000);
    const read = margin({
      costs: [rent, cost("cover", "insurance", 1_200, often("twice a year"))],
    });
    expect(read.pct).toBe(44);
    expect(read.notes.join(" ")).toMatch(/cover \(“twice a year”\): .* × 2 ÷ 12 = /);
    const not = margin({ costs: [rent, cost("cover", "insurance", 1_200, often("now and then"))] });
    expect(not.pct).toBe(45);
    expect(not.left_out.join(" ")).toContain("“now and then”");
  });
});

describe("what an employee costs, from the pay on the costs list", () => {
  const team = [person("Cook", "employee", null), person("Waiter", "employee", null)];
  const pay = (over: Partial<CostLine>, label = "weekend bonus") =>
    cost(label, "salaries", 10, over);
  const line = (...more: CostLine[]) => {
    const r = compareWithSimilar(
      inputs({ staff: team, costs: [cost("wages", "salaries", 2_000), ...more] }),
    );
    if (r.status !== "ready") throw new Error(r.status);
    return r.lines.find((x) => x.key === "staff_cost_per_employee")!;
  };

  it("still compares beside pay per order or with no frequency, and names what it leaves out", () => {
    const l = line(pay({ cadence: "per_job" }), pay({ cadence: null }, "tips"));
    if (l.status !== "compared") throw new Error(l.status);
    // 2 000 × 12 ÷ 2
    expect(l.own).toBe(1_200_000);
    expect(l.left_out.join(" ")).toContain("weekend bonus: it's paid per piece or per order");
    expect(l.left_out.join(" ")).toContain("tips: it has no frequency");
    expect(l.derived_from).not.toContain("costs.weekend bonus.amount");
  });

  it("refuses only when the pay's own words can't be read, by that reason", () => {
    const often = (w: string) => ({
      cadence: null,
      often: howOften({ code: "other", label_raw: w }),
    });
    const unread = line(pay(often("when it's busy")));
    expect(unread.status).toBe("missing");
    expect("why" in unread && unread.why).toContain("“when it's busy”");
    expect("needs" in unread && unread.needs[0]?.what).toBe("how often you pay weekend bonus");
    expect(line(pay(often("every week"))).status).toBe("compared");
  });
});
