// Phase 1 Session B — P1-14. Every formula gets a case that computes and
// a case that refuses. The refusals matter as much as the numbers: a
// product that invents a plausible CPA is worse than one that says it
// cannot work it out.

import "dotenv/config";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "../../db";
import {
  accounts,
  businessProfiles,
  costItems,
  fieldRecords,
  offers,
  profileSnapshots,
} from "../../db/schema";
import { createField } from "../core/field";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import { money } from "../core/money";
import { writeField } from "../profile/field-store";
import { readSnapshot, takeSnapshot } from "../profile/snapshot";
import { trFor } from "../i18n/server-tr";
import { computeEconomics, uncountedSaleCosts } from "./unit-economics";
import { econText } from "./words";

const HUF = "HUF";
const accountIds: string[] = [];
const profileIds: string[] = [];
let profileId: string;

async function freshProfile(): Promise<string> {
  const [account] = await db
    .insert(accounts)
    .values({ reporting_currency: HUF, locale: "hu-HU" })
    .returning();
  if (!account) throw new Error("account insert failed");
  const [profile] = await db
    .insert(businessProfiles)
    .values({ account_id: account.id, schema_version: "1.0.0" })
    .returning();
  if (!profile) throw new Error("profile insert failed");
  accountIds.push(account.id);
  profileIds.push(profile.id);
  return profile.id;
}

async function w(key: string, value: unknown, confidence = 0.75): Promise<void> {
  const at = isoDateTime(new Date().toISOString());
  await writeField(
    profileId,
    createField<unknown>({
      id: fieldId(key),
      value,
      status: "answered",
      confidence,
      source: { kind: "owner_input" },
      observed_at: at,
      recorded_at: at,
    }),
  );
}

/** Add a priced offer; returns its spine id. */
async function addOffer(
  name: string,
  priceMajor: number,
  costMajor: number | null,
  volume: number | null,
  currency = HUF,
): Promise<string> {
  const [row] = await db
    .insert(offers)
    .values({ profile_id: profileId, kind: "physical" })
    .returning();
  if (!row) throw new Error("offer insert failed");
  await w(`offers.${row.id}.name`, name);
  await w(`offers.${row.id}.price`, money(priceMajor * 100, currency));
  if (costMajor !== null) await w(`offers.${row.id}.cost_to_deliver`, money(costMajor * 100, HUF));
  if (volume !== null) await w(`offers.${row.id}.volume_period`, volume);
  return row.id;
}

async function addFixedCost(
  label: string,
  amountMajor: number | null,
  cadence: string,
  currency = HUF,
): Promise<void> {
  const [row] = await db
    .insert(costItems)
    .values({ profile_id: profileId, bucket: "fixed", scales_with_sales: false })
    .returning();
  if (!row) throw new Error("cost insert failed");
  await w(`costs.${row.id}.label`, label);
  if (amountMajor !== null) await w(`costs.${row.id}.amount`, money(amountMajor * 100, currency));
  await w(`costs.${row.id}.cadence`, { code: cadence });
}

/** A 5.2 row: an amount with a per-sale cadence, a share of each sale, or both. */
async function addPerSaleCost(
  label: string,
  amount: { major: number; cadence: string; currency?: string } | null,
  sharePct: number | null = null,
): Promise<void> {
  const [row] = await db
    .insert(costItems)
    .values({ profile_id: profileId, bucket: "variable", scales_with_sales: true })
    .returning();
  if (!row) throw new Error("cost insert failed");
  await w(`costs.${row.id}.label`, label);
  if (amount) {
    await w(`costs.${row.id}.amount`, money(amount.major * 100, amount.currency ?? HUF));
    await w(`costs.${row.id}.cadence`, { code: amount.cadence });
  }
  if (sharePct !== null) await w(`costs.${row.id}.share_of_sale`, sharePct);
}

async function economics() {
  const snap = await takeSnapshot(profileId, "report");
  return computeEconomics(await readSnapshot(snap.id), HUF);
}

beforeEach(async () => {
  profileId = await freshProfile();
});

afterAll(async () => {
  for (const id of profileIds) {
    // Snapshots first: snapshot_records holds a foreign key to field_records
    // precisely so a record a report depends on cannot be deleted out from
    // under it. Dropping the snapshots releases those references.
    await db.delete(profileSnapshots).where(eq(profileSnapshots.profile_id, id));
    await db.delete(fieldRecords).where(eq(fieldRecords.profile_id, id));
    await db.delete(offers).where(eq(offers.profile_id, id));
    await db.delete(costItems).where(eq(costItems.profile_id, id));
    await db.delete(businessProfiles).where(eq(businessProfiles.id, id));
  }
  for (const id of accountIds) await db.delete(accounts).where(eq(accounts.id, id));
});

describe("P1-07 — margin per offer", () => {
  it("computes it, and records what it came from", async () => {
    const id = await addOffer("Szörp 0.5L", 4990, 4090, 189);
    const e = await economics();
    const offer = e.offers.find((o) => o.offer_id === id);

    expect(offer?.margin_pct?.value).toBe(18); // (4990−4090)/4990 = 18.0%
    expect(offer?.contribution?.value).toEqual(money(90_000, HUF)); // 900 HUF
    expect(offer?.margin_pct?.formula).toBe("(price − cost_to_deliver) ÷ price × 100");
    expect(offer?.margin_pct?.derived_from).toEqual([
      `offers.${id}.price`,
      `offers.${id}.cost_to_deliver`,
    ]);
    // §8.1 — a derivation is never more certain than its weakest input.
    expect(offer?.margin_pct?.confidence).toBeCloseTo(0.675, 3);
    // Hard rule 3 over the v1 spec §6.1: both inputs are owner answers, and
    // anything that depends on an owner-stated number is grade D — however
    // precise the answer (D4's numeric band read it as B; §6.1 superseded it).
    expect(offer?.margin_pct?.grade).toBe("D");
    expect(offer?.contribution?.grade).toBe("D");
  });

  it("refuses rather than assuming a cost it was never given", async () => {
    await addOffer("Gift box", 12900, null, 17);
    const e = await economics();

    expect(e.offers[0]?.margin_pct).toBeNull();
    const refusal = e.refusals.find((r) => r.what.includes("Gift box"));
    expect(refusal?.missing[0]).toMatch(/cost_to_deliver$/);
    expect(refusal?.why).toContain("unknown rather than assumed");
  });

  it("refuses to compute a margin across two currencies", async () => {
    await addOffer("Export box", 39, 4090, 5, "EUR"); // EUR price, HUF cost
    const e = await economics();
    expect(e.offers[0]?.margin_pct).toBeNull();
    expect(e.refusals.some((r) => r.why.includes("different currencies"))).toBe(true);
  });
});

describe("P1-08 — blended margin", () => {
  it("weights by the money each offer brings in, not by offer count", async () => {
    await addOffer("Szörp 0.5L", 5000, 4100, 900); // 18%, high volume
    await addOffer("Gift box", 10000, 3900, 100); // 61%, low volume
    const e = await economics();

    // 5,000 × 900 = 4,500,000 at 18% and 10,000 × 100 = 1,000,000 at 61%:
    // (810,000 + 610,000) ÷ 5,500,000 = 25.8%. By offer count it would be 39.5%.
    expect(e.blended_margin_pct?.value).toBe(25.8);
    expect(e.blended_margin_pct?.formula).toBe(
      "Σ(offer margin × price × units sold) ÷ Σ(price × units sold)",
    );
  });

  it("coffee and cake: many cheap coffees don't hide what the cakes keep", async () => {
    await addOffer("Coffee", 1000, 200, 100); // 80%, brings in 100,000
    await addOffer("Cake", 10000, 7000, 10); // 30%, brings in 100,000
    const e = await economics();

    // Kept: 80,000 + 30,000 of 200,000 taken = 55%. By units it would read
    // (80 × 100 + 30 × 10) ÷ 110 = 75.5%, which the till never sees.
    expect(e.blended_margin_pct?.value).toBe(55);
  });

  it("says so when it had no volumes to weight with", async () => {
    await addOffer("A", 5000, 4100, null);
    await addOffer("B", 10000, 3900, null);
    const e = await economics();
    expect(e.blended_margin_pct?.value).toBeCloseTo(39.5, 1);
    expect(e.blended_margin_pct?.formula).toContain("no volumes recorded");
  });
});

describe("P1-09 — break-even", () => {
  it("computes units and revenue, and states the mix assumption", async () => {
    await addOffer("Szörp 0.5L", 5000, 4100, 100); // contributes 900
    await addFixedCost("Rent", 450_000, "monthly");
    const e = await economics();

    expect(e.fixed_costs_monthly?.value).toEqual(money(45_000_000, HUF));
    expect(e.break_even?.value.units_per_month).toBe(500); // 450 000 ÷ 900
    expect(e.break_even?.value.contribution_per_unit).toEqual(money(90_000, HUF));
    expect(e.break_even?.formula).toContain("offer mix holds");
  });

  it("normalises an annual cost to a monthly one", async () => {
    await addOffer("X", 5000, 4100, 10);
    await addFixedCost("Insurance", 1_200_000, "annual");
    const e = await economics();
    expect(e.fixed_costs_monthly?.value).toEqual(money(10_000_000, HUF)); // 100 000/mo
  });

  it("refuses when every sale loses money", async () => {
    await addOffer("Loss leader", 4000, 4500, 50);
    await addFixedCost("Rent", 300_000, "monthly");
    const e = await economics();

    expect(e.break_even).toBeNull();
    expect(e.refusals.some((r) => r.why.includes("no volume that breaks even"))).toBe(true);
  });

  // Audit 2026-12-20, S5: the Shopify plan billed in EUR on a USD profile
  // was left out, fixed costs came to $0.98 and break-even to 1 unit.
  it("refuses break-even when a fixed cost is in another currency, and still names the row", async () => {
    await addOffer("X", 5000, 4100, 10);
    await addFixedCost("Domain", 12_000, "annual");
    await addFixedCost("Shop plan", 27, "monthly", "EUR");
    const e = await economics();

    expect(e.break_even).toBeNull();
    const refusal = e.refusals.find(
      (r) => r.what === "break-even" && r.why.includes("would come out too low"),
    );
    expect(refusal?.missing).toHaveLength(1);
    expect(refusal?.missing[0]).toMatch(/^costs\..+\.amount$/);
    // The floor in the reporting currency is still shown, beside the EUR refusal.
    expect(e.fixed_costs_monthly?.value).toEqual(money(100_000, HUF));
    expect(e.refusals.some((r) => r.why.includes("recorded in EUR"))).toBe(true);
  });

  it("refuses break-even when a fixed cost has no amount", async () => {
    await addOffer("X", 5000, 4100, 10);
    await addFixedCost("Rent", 450_000, "monthly");
    await addFixedCost("Shop plan", null, "monthly");
    const e = await economics();
    expect(e.break_even).toBeNull();
    expect(e.refusals.some((r) => r.why.includes("would come out too low"))).toBe(true);
  });

  it("only another currency: the refusal says so, not that no fixed costs exist", async () => {
    await addOffer("X", 5000, 4100, 10);
    await addFixedCost("Shop plan", 27, "monthly", "EUR");
    const e = await economics();
    expect(e.break_even).toBeNull();
    expect(e.refusals.some((r) => r.why.includes("nothing to cover"))).toBe(false);
    expect(e.refusals.some((r) => r.why.includes("would come out too low"))).toBe(true);
  });

  it("refuses when there are no fixed costs to cover", async () => {
    await addOffer("X", 5000, 4100, 10);
    const e = await economics();
    expect(e.break_even).toBeNull();
    expect(e.refusals.some((r) => r.what === "break-even")).toBe(true);
  });
});

// Audit 2026-12-20, S5: 5.2's costs (card fees as a share, per-item and
// per-order costs) used to be stored and then ignored by break-even.
describe("S5 — break-even nets out the costs that come with each sale", () => {
  it("a card fee as a share of the price lowers what each sale leaves", async () => {
    await addOffer("Szörp 0.5L", 5000, 4100, 100); // contributes 900
    await addFixedCost("Rent", 450_000, "monthly");
    await addPerSaleCost("Card fee", null, 2.6); // 130 of 5 000
    const e = await economics();

    expect(e.costs_per_sale?.value.share_of_sale_pct).toBe(2.6);
    expect(e.break_even?.value.contribution_per_unit).toEqual(money(77_000, HUF)); // 770
    expect(e.break_even?.value.units_per_month).toBe(585); // 450 000 ÷ 770, rounded up
    expect(e.break_even?.value.units_per_month).not.toBe(500); // what ignoring the fee gave
    expect(e.break_even?.formula).toContain("less per-sale costs");
  });

  it("spreads a per-order cost over the items in an order when the profile says how many", async () => {
    await addOffer("X", 5000, 4100, 100); // 100 items a month
    await w("revenue.order_count_monthly", 50); // 2 items an order
    await addFixedCost("Rent", 450_000, "monthly");
    await addPerSaleCost("Packaging", { major: 100, cadence: "per_unit" });
    await addPerSaleCost("Postage", { major: 200, cadence: "per_job" });
    const e = await economics();

    expect(e.costs_per_sale?.value.items_per_order).toBe(2);
    // 900 − 100 − 200 ÷ 2 = 700 a sale.
    expect(e.break_even?.value.contribution_per_unit).toEqual(money(70_000, HUF));
    expect(e.costs_per_sale?.formula).not.toContain("assumes one item per order");
  });

  it("without order figures, a per-order cost counts once a sale, and says so", async () => {
    await addOffer("X", 5000, 4100, null);
    await addFixedCost("Rent", 450_000, "monthly");
    await addPerSaleCost("Postage", { major: 200, cadence: "per_job" });
    const e = await economics();
    expect(e.break_even?.value.contribution_per_unit).toEqual(money(70_000, HUF));
    expect(e.costs_per_sale?.formula).toContain("assumes one item per order");
  });

  it("refuses break-even when a per-sale cost is in another currency", async () => {
    await addOffer("X", 5000, 4100, 10);
    await addFixedCost("Rent", 450_000, "monthly");
    await addPerSaleCost("Fee", { major: 1, cadence: "per_unit", currency: "EUR" });
    const e = await economics();
    expect(e.break_even).toBeNull();
    expect(e.refusals.some((r) => r.why.includes("per-sale costs have no amount"))).toBe(true);
  });

  it("refuses break-even when an offer is priced in another currency than the costs", async () => {
    // Priced and costed in EUR on a HUF profile: 900 EUR a sale was read as HUF.
    const id = await addOffer("X", 5000, null, 10, "EUR");
    await w(`offers.${id}.cost_to_deliver`, money(410_000, "EUR"));
    await addFixedCost("Rent", 450_000, "monthly");
    const e = await economics();
    expect(e.break_even).toBeNull();
    const refusal = e.refusals.find((r) => r.why.includes("priced in another currency"));
    expect(refusal?.missing).toEqual([`offers.${id}.price`]);
  });

  it("counts a share of each sale given on a fixed-cost row, beside its amount", async () => {
    await addOffer("X", 5000, 4100, 100);
    await addFixedCost("Rent", 450_000, "monthly");
    const [row] = await db.select().from(costItems).where(eq(costItems.profile_id, profileId));
    await w(`costs.${row!.id}.share_of_sale`, 2.6);
    const e = await economics();
    expect(e.fixed_costs_monthly?.value).toEqual(money(45_000_000, HUF));
    expect(e.break_even?.value.contribution_per_unit).toEqual(money(77_000, HUF)); // 900 − 130
  });

  it("counts a cost by how often it is paid, whichever list it was typed on", async () => {
    await addOffer("X", 5000, 4100, 100);
    await addFixedCost("Rent", 450_000, "monthly");
    await addFixedCost("Packaging", 300, "per_unit"); // on 5.1: 300 off every sale
    await addPerSaleCost("Storage", { major: 90_000, cadence: "monthly" }); // on 5.2
    const e = await economics();
    expect(e.fixed_costs_monthly?.value).toEqual(money(54_000_000, HUF));
    expect(e.break_even?.value.contribution_per_unit).toEqual(money(60_000, HUF));
    expect(e.break_even?.value.units_per_month).toBe(900); // 540 000 ÷ 600
    expect(e.refusals.filter((r) => r.what.startsWith("fixed costs"))).toEqual([]);
  });

  it("a monthly cost on 5.2 is no fixed total by itself: with nothing on 5.1, still refused", async () => {
    await addOffer("X", 5000, 4100, 100);
    await addPerSaleCost("Storage", { major: 900, cadence: "monthly" });
    const e = await economics();
    expect(e.fixed_costs_monthly).toBeNull();
    expect(e.break_even).toBeNull(); // not 1 unit a month
    expect(e.refusals.some((r) => r.what === "break-even")).toBe(true);

    // A 5.1 row that is only a share of each sale gives no fixed amount either.
    const [row] = await db
      .insert(costItems)
      .values({ profile_id: profileId, bucket: "fixed", scales_with_sales: false })
      .returning();
    await w(`costs.${row!.id}.share_of_sale`, 2.6);
    const withShare = await economics();
    expect(withShare.fixed_costs_monthly).toBeNull();
    expect(withShare.break_even).toBeNull();
  });

  it("names a per-sale amount with no frequency, though its share could be counted", async () => {
    await addOffer("X", 5000, 4100, 100);
    await addFixedCost("Rent", 450_000, "monthly");
    await addPerSaleCost("Card fee", null, 2.6);
    const rows = await db.select().from(costItems).where(eq(costItems.profile_id, profileId));
    const fee = rows.find((r) => r.bucket === "variable")!;
    await w(`costs.${fee.id}.amount`, money(3_000, HUF));
    const e = await economics();
    expect(e.break_even).toBeNull();
    expect(e.refusals.flatMap((r) => r.missing)).toContain(`costs.${fee.id}.cadence`);
  });

  it("no per-sale costs recorded: break-even reads exactly as before", async () => {
    await addOffer("X", 5000, 4100, 100);
    await addFixedCost("Rent", 450_000, "monthly");
    const e = await economics();
    expect(e.costs_per_sale).toBeNull();
    expect(e.break_even?.value.units_per_month).toBe(500);
  });
});

describe("P1-10 — average order value", () => {
  it("computes revenue ÷ orders", async () => {
    await w("revenue.monthly_revenue", money(450_000_000, HUF));
    await w("revenue.order_count_monthly", 310);
    const e = await economics();

    expect(e.average_order_value?.value).toEqual(money(1_451_613, HUF));
    expect(e.average_order_value?.formula).toBe("monthly revenue ÷ monthly orders");
  });

  it("refuses without an order count, naming what is missing", async () => {
    await w("revenue.monthly_revenue", money(450_000_000, HUF));
    const e = await economics();
    expect(e.average_order_value).toBeNull();
    const refusal = e.refusals.find((r) => r.what === "average order value");
    expect(refusal?.missing).toEqual(["revenue.order_count_monthly"]);
  });
});

describe("P1-11 — cost per acquisition", () => {
  it("counts only new customers", async () => {
    await w("marketing.monthly_ad_spend", money(20_000_000, HUF)); // 200 000
    await w("revenue.order_count_monthly", 300);
    await w("revenue.repeat_customer_rate", 20); // 20 % repeat → 240 new
    const e = await economics();

    expect(e.cost_per_acquisition?.value).toEqual(money(83_333, HUF)); // ≈833 HUF
    expect(e.cost_per_acquisition?.formula).toBe("ad spend ÷ (orders × (1 − repeat rate))");
  });

  it("reads the repeat rate as the percentage the bank asks for — 1 means 1 %, not 100 %", async () => {
    await w("marketing.monthly_ad_spend", money(20_000_000, HUF));
    await w("revenue.order_count_monthly", 300);
    await w("revenue.repeat_customer_rate", 1); // 297 new
    const e = await economics();
    expect(e.cost_per_acquisition?.value).toEqual(money(67_340, HUF)); // 20 000 000 ÷ 297
  });

  it("refuses without a repeat rate, and explains why it matters", async () => {
    await w("marketing.monthly_ad_spend", money(20_000_000, HUF));
    await w("revenue.order_count_monthly", 300);
    const e = await economics();

    expect(e.cost_per_acquisition).toBeNull();
    const refusal = e.refusals.find((r) => r.what === "cost per acquisition");
    expect(refusal?.missing).toEqual(["revenue.repeat_customer_rate"]);
    expect(refusal?.why).toContain("flatters the number");
  });

  it("refuses to convert ad spend held in another currency", async () => {
    await w("marketing.monthly_ad_spend", money(50_000, "EUR"));
    await w("revenue.order_count_monthly", 300);
    await w("revenue.repeat_customer_rate", 20);
    const e = await economics();

    expect(e.cost_per_acquisition).toBeNull();
    expect(e.refusals.some((r) => r.why.includes("FX rate"))).toBe(true);
  });
});

describe("P1-13 — stated against computed (§8.3)", () => {
  it("shows both, uses the computed one, and overwrites neither", async () => {
    await addOffer("Szörp 0.5L", 4990, 4090, 189); // computes to 18%
    await w("costs.gross_margin", 40); // the owner's belief
    const e = await economics();

    expect(e.stated_vs_computed_margin).toEqual({
      stated_pct: 40,
      computed_pct: 18,
      delta_pts: -22,
      used_for_analysis: "computed",
    });

    // Both values survive in the profile — nothing was corrected away.
    const snap = await takeSnapshot(profileId);
    const view = await readSnapshot(snap.id);
    expect(view.facts.get("costs.gross_margin")?.value).toBe(40);
  });

  it("stays silent when the owner never stated a margin", async () => {
    await addOffer("X", 5000, 4100, 10);
    const e = await economics();
    expect(e.stated_vs_computed_margin).toBeNull();
  });
});

describe("the whole block, on a realistic profile", () => {
  it("computes what it can and refuses the rest, by name", async () => {
    await addOffer("Szörp 0.5L", 4990, 4090, 189);
    await addOffer("Gift box", 12900, 5030, 17);
    await addOffer("Winter spice", 5490, null, 21); // no cost recorded
    await addFixedCost("Rent", 320_000, "monthly");
    await addFixedCost("Insurance", 240_000, "annual");
    await w("revenue.monthly_revenue", money(450_000_000, HUF));
    await w("revenue.order_count_monthly", 310);
    await w("costs.gross_margin", 40);

    const e = await economics();

    expect(e.offers).toHaveLength(3);
    expect(e.offers[0]?.name).toBe("Gift box"); // sorted best margin first
    expect(e.blended_margin_pct).not.toBeNull();
    expect(e.break_even?.value.units_per_month).toBeGreaterThan(0);
    expect(e.average_order_value).not.toBeNull();
    expect(e.fixed_costs_monthly?.value).toEqual(money(34_000_000, HUF)); // 320k + 20k
    expect(e.stated_vs_computed_margin?.used_for_analysis).toBe("computed");

    // It declined the two it genuinely could not do, and said which.
    expect(e.cost_per_acquisition).toBeNull();
    expect(e.refusals.map((r) => r.what)).toContain("cost per acquisition");
    expect(e.refusals.some((r) => r.what.includes("Winter spice"))).toBe(true);

    // Every computed figure can name its inputs (rule 6).
    for (const o of e.offers) {
      if (o.margin_pct) expect(o.margin_pct.derived_from.length).toBeGreaterThan(0);
    }
    expect(e.break_even?.derived_from.length).toBeGreaterThan(0);
  });
});

describe("how often, in the owner's own words (TASKS-TEDI 185)", () => {
  const own = (label_raw: string) => ({ code: "other", label_raw });
  async function addRow(
    bucket: "fixed" | "variable",
    facts: Record<string, unknown>,
  ): Promise<string> {
    const [row] = await db
      .insert(costItems)
      .values({ profile_id: profileId, bucket, scales_with_sales: bucket === "variable" })
      .returning();
    for (const [k, v] of Object.entries(facts)) await w(`costs.${row!.id}.${k}`, v);
    return row!.id;
  }

  it("counts words it can read, and shows the sum", async () => {
    await addOffer("X", 5000, 4100, 100);
    await addFixedCost("Rent", 440_000, "monthly");
    const amount = money(6_000_000, HUF);
    await addRow("fixed", { label: "Insurance", amount, cadence: own("twice a year") });
    const e = await economics();
    expect(e.fixed_costs_monthly?.value).toEqual(money(45_000_000, HUF));
    expect(e.fixed_costs_monthly?.formula).toContain(
      "Insurance (“twice a year”): 60,000 HUF × 2 ÷ 12 = 10,000 HUF",
    );
    expect(e.break_even?.value.units_per_month).toBe(500);
    const german = econText(e.fixed_costs_monthly!.formula, "formula", {
      tr: trFor("de-DE", "econWords"),
      locale: "de-DE",
    });
    expect(german).toContain("Fixkosten");
    expect(german).toContain("“twice a year”");
  });

  it("names words it can't read by their real reason, and gives no break-even", async () => {
    await addOffer("X", 5000, 4100, 100);
    await addFixedCost("Rent", 450_000, "monthly");
    const amount = money(6_000_000, HUF);
    const id = await addRow("fixed", { category: own("cleaner"), amount, cadence: own("often") });
    const e = await economics();
    expect(e.fixed_costs_monthly?.value).toEqual(money(45_000_000, HUF));
    expect(e.break_even).toBeNull();
    const refused = e.refusals.find((r) => r.what === "break-even")!;
    expect(refused.missing).toEqual([`costs.${id}.cadence`]);
    expect(refused.why).toContain("cleaner (“often”)");
    expect(e.refusals.every((r) => !r.missing.some((k) => k.includes("(")))).toBe(true);
  });

  it("names a cost of each sale it can't count, though its share is counted", async () => {
    await addOffer("X", 5000, 4100, 100);
    await addFixedCost("Rent", 450_000, "monthly");
    await addRow("variable", {
      ...{ label: "Gift box", amount: money(30_000, HUF), share_of_sale: 2 },
      cadence: own("each gift box"),
    });
    const e = await economics();
    expect(e.break_even).toBeNull();
    expect(e.costs_per_sale?.value.share_of_sale_pct).toBe(2);
    expect(uncountedSaleCosts(e)).toBe("Gift box");
  });

  it("has none uncounted when every cost of a sale is known", async () => {
    await addOffer("X", 5000, 4100, 100);
    await addPerSaleCost("Card fee", null, 2);
    expect(uncountedSaleCosts(await economics())).toBeNull();
  });
});
