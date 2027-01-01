// TASKS-MARKETING M-3 — where an ad breaks even. What must hold: the line is
// 1 ÷ margin, exact at the boundary both ways; two margins on record act only
// where both agree; no margin never earns more spend; an ad ScaleX built from
// an item about one offer is judged by that offer's margin; and every sentence
// a proposal stores is said again in every language.

import "dotenv/config";
import { inArray } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { db } from "../../db";
import {
  accounts,
  businessProfiles,
  adBuilds,
  contentItems,
  costItems,
  executions,
  fieldRecords,
  intakeEvents,
  offers,
  proposals,
} from "../../db/schema";
import { adWhyWords, evidenceLines } from "../../components/proposals/queue-model";
import { confidence } from "../core/confidence";
import { createField } from "../core/field";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import { LOCALES } from "../i18n/locales";
import { trFor } from "../i18n/server-tr";
import { bootstrapIntake } from "../intake/service";
import { writeField } from "../profile/field-store";
import type { AdMargin } from "./break-even";
import {
  RAISE_OVER_BREAK_EVEN_PCT,
  adMarginOf,
  breakEvenCondition,
  breakEvenReturn,
  earnedBp,
  earnsMoreSpend,
  loadAdMargins,
  losesMoney,
  offerOfItem,
  raiseFrom,
  whyAssumptions,
} from "./break-even";

const at = (stated: number | null, computed: number | null = null, offer: string | null = null) =>
  adMarginOf(
    { computed_pct: computed, computed_formula: null, stated_pct: stated, stated_basis: null },
    offer,
  );
/** A margin worked out from prices and costs, with what card fees and packing take of a sale. */
const afterCosts = (computed: number, costs: number) =>
  adMarginOf({
    computed_pct: computed,
    computed_formula: null,
    stated_pct: null,
    stated_basis: null,
    sale_costs_pct: costs,
  });
const back = (value_minor: number, spend_minor = 1_000) => ({
  spend_minor,
  value_minor,
  roas: spend_minor > 0 ? value_minor / spend_minor : null,
});

describe("M-3 — the line", () => {
  it("break-even is 1 ÷ margin, and more spend starts at 1.25 times it", () => {
    expect(RAISE_OVER_BREAK_EVEN_PCT).toBe(125);
    expect(breakEvenReturn(2_500)).toBe(4);
    expect(raiseFrom(at(25))).toBe(5);
    expect(breakEvenReturn(0)).toBeNull();
    expect(raiseFrom(null)).toBeNull();
  });

  it("lands exactly on the boundary, both ways, also where 1 ÷ margin has no end", () => {
    expect(losesMoney(back(3_999), at(25))).toBe(true);
    expect(losesMoney(back(4_000), at(25))).toBe(false);
    // 30%: 1,000 spent needs 3,333.33 back.
    expect(losesMoney(back(3_333), at(30))).toBe(true);
    expect(losesMoney(back(3_334), at(30))).toBe(false);
    expect(earnsMoreSpend(back(4_999), at(25))).toBe(false);
    expect(earnsMoreSpend(back(5_000), at(25))).toBe(true);
  });

  it("no margin known: a loss only below 1.00, and never more spend", () => {
    expect(losesMoney(back(999), null)).toBe(true);
    expect(losesMoney(back(1_000), null)).toBe(false);
    expect(earnsMoreSpend(back(1_000_000), null)).toBe(false);
  });

  it("nothing spent is neither a loss nor a gain", () => {
    expect(losesMoney(back(0, 0), at(25))).toBe(false);
    expect(earnsMoreSpend(back(500, 0), at(25))).toBe(false);
  });

  it("two margins on record: a pause needs a loss at the higher, more spend a profit at the lower", () => {
    const both = at(50, 25); // break-even 2.00 to 4.00
    expect(both).toMatchObject({ low_bp: 2_500, high_bp: 5_000 });
    expect(losesMoney(back(1_990), both)).toBe(true);
    expect(losesMoney(back(3_000), both)).toBe(false);
    expect(earnsMoreSpend(back(3_000), both)).toBe(false);
    expect(earnsMoreSpend(back(5_000), both)).toBe(true);
  });

  it("a margin at or below zero never breaks even; one over the whole price isn't a margin", () => {
    const none = at(null, -5);
    expect(losesMoney(back(900_000), none)).toBe(true);
    expect(earnsMoreSpend(back(900_000), none)).toBe(false);
    expect(raiseFrom(none)).toBeNull();
    expect(at(120)).toBeNull();
    expect(at(null)).toBeNull();
  });

  it("what a sale costs comes off the margin before the line is drawn", () => {
    // 60% less 20% is 40%: break-even 2.50, not 1.67; more spend from 3.125.
    const m = afterCosts(60, 20);
    expect(m).toMatchObject({ low_bp: 4_000, high_bp: 4_000, sale_costs_bp: 2_000 });
    expect(losesMoney(back(2_499), m)).toBe(true);
    expect(losesMoney(back(2_500), m)).toBe(false);
    expect(raiseFrom(m)).toBe(3.125);
    // 15% less 20%: no return pays.
    expect(breakEvenReturn(afterCosts(15, 20)!.high_bp)).toBeNull();
  });

  it("what an ad earned is counted at the margin", () => {
    expect(earnedBp(back(4_000), 2_500)).toBe(0);
    expect(earnedBp(back(2_000), 2_500)).toBe(-5_000);
    expect(earnedBp(back(6_000), 2_500)).toBe(5_000);
  });
});

describe("M-3 — the card's words", () => {
  const cases: [string, AdMargin | null, "pause" | "more" | "asked"][] = [
    ["loses", at(25), "pause"],
    ["more", at(25), "more"],
    ["asked", at(25), "asked"],
    ["never", at(-5), "pause"],
    ["unknown", null, "pause"],
    ["unknown, asked", null, "asked"],
    ["offer", at(null, 32.5, "Blue mug"), "pause"],
    ["two margins", at(50, 25), "pause"],
    ["the costs of a sale", afterCosts(60.8, 18.4), "pause"],
  ];
  const lines = cases.flatMap(([, m, asked]) => [
    ...whyAssumptions(back(asked === "more" ? 6_000 : 900), m, asked),
    { statement: breakEvenCondition(m, asked) },
  ]);

  it("names the offer, and both margins when they differ", () => {
    expect(
      whyAssumptions(back(900), at(null, 32.5, "Blue mug"), "pause").map((a) => a.statement),
    ).toEqual([
      "Break-even is a return of 3.08 at a 32.5% margin (100 ÷ 32.5). This campaign returned 0.90, so it loses money.",
      "The margin is that of “Blue mug”, which this ad sells.",
    ]);
    // 60.8 − 18.4 = 42.4; 100 ÷ 42.4 = 2.36.
    expect(
      whyAssumptions(back(900), afterCosts(60.8, 18.4), "pause").map((a) => a.statement),
    ).toEqual([
      "Break-even is a return of 2.36 at a 42.4% margin (100 ÷ 42.4). This campaign returned 0.90, so it loses money.",
      "The 42.4% is your 60.8% margin less the 18.4% that card fees, packing and delivery take of a sale.",
    ]);
    expect(whyAssumptions(back(900), at(50, 25), "pause")[1]?.statement).toBe(
      "Two margins are on record: 50% in your answer, 25% from your prices and costs. The more careful one is used.",
    );
  });

  it("every stored sentence is said again in every other language; another stays as it came", () => {
    for (const locale of LOCALES.filter((l) => l !== "en")) {
      const w = { tr: trFor(locale, "queueWords"), locale };
      for (const l of lines) expect(adWhyWords(l.statement, w), l.statement).not.toBe(l.statement);
      expect(adWhyWords("A person's own words.", w)).toBe("A person's own words.");
    }
    const hu = { tr: trFor("hu-HU", "queueWords"), locale: "hu-HU" as const };
    expect(evidenceLines(whyAssumptions(back(900), at(null, 32.5), "pause"), {}, hu)[0]).toEqual({
      statement:
        "A fedezeti pont 32,5%-os árrésnél 3,08 megtérülés (100 ÷ 32,5). Ennek a kampánynak a megtérülése 0,90 volt, tehát veszteséges.",
      source: "az Ön árai és költségei",
      basis: "DERIVED",
      leansHard: true,
    });
  });
});

describe("M-3 — the offer an item is about", () => {
  const A = "11111111-1111-4111-8111-111111111111";
  const B = "22222222-2222-4222-8222-222222222222";
  it("one offer in its evidence, or none", () => {
    expect(offerOfItem({ evidence: [`offers.${A}.name`, `offers.${A}.price`, "goals.x"] })).toBe(A);
    expect(offerOfItem({ evidence: [`offers.${A}.name`, `offers.${B}.name`] })).toBeNull();
    expect(offerOfItem({ evidence: ["offers.best_seller_id"] })).toBeNull();
    expect(offerOfItem(null)).toBeNull();
  });
});

/* ── against the database ── */

const created: { account_id: string; profile_id: string }[] = [];
afterAll(async () => {
  const ids = created.map((s) => s.profile_id);
  const accountIds = created.map((s) => s.account_id);
  if (ids.length === 0) return;
  await db.delete(adBuilds).where(inArray(adBuilds.profile_id, ids));
  await db.delete(contentItems).where(inArray(contentItems.profile_id, ids));
  await db.delete(executions).where(inArray(executions.profile_id, ids));
  await db.delete(proposals).where(inArray(proposals.profile_id, ids));
  await db.delete(offers).where(inArray(offers.profile_id, ids));
  await db.delete(costItems).where(inArray(costItems.profile_id, ids));
  await db.delete(intakeEvents).where(inArray(intakeEvents.profile_id, ids));
  await db.delete(fieldRecords).where(inArray(fieldRecords.profile_id, ids));
  await db.delete(businessProfiles).where(inArray(businessProfiles.id, ids));
  await db.delete(accounts).where(inArray(accounts.id, accountIds));
});

async function say(profileId: string, key: string, value: unknown) {
  const now = isoDateTime(new Date().toISOString());
  await writeField(
    profileId,
    createField<unknown>({
      id: fieldId(key),
      value,
      status: "answered",
      confidence: confidence(0.8),
      source: { kind: "owner_input" },
      observed_at: now,
      recorded_at: now,
    }),
  );
}

describe("M-3 — loadAdMargins", () => {
  it("no margin on record is none", async () => {
    const s = await bootstrapIntake();
    created.push(s);
    const m = await loadAdMargins(s.profile_id);
    expect(m.business).toBeNull();
    expect(m.of({ campaign_ref: "1" })).toBeNull();
  });

  it("takes the card fee on record off the margin", async () => {
    const s = await bootstrapIntake();
    created.push(s);
    const [mug] = await db
      .insert(offers)
      .values({ profile_id: s.profile_id, kind: "physical" as const })
      .returning({ id: offers.id });
    await say(s.profile_id, `offers.${mug!.id}.name`, "Mug");
    await say(s.profile_id, `offers.${mug!.id}.price`, { amount_minor: 10_000, currency: "EUR" });
    await say(s.profile_id, `offers.${mug!.id}.cost_to_deliver`, {
      amount_minor: 4_000,
      currency: "EUR",
    });
    const [fee] = await db
      .insert(costItems)
      .values({ profile_id: s.profile_id, bucket: "variable", scales_with_sales: true })
      .returning({ id: costItems.id });
    await say(s.profile_id, `costs.${fee!.id}.label`, "Card fee");
    await say(s.profile_id, `costs.${fee!.id}.share_of_sale`, 5);
    // (100 − 40) ÷ 100 = 60%, less 5% = 55%.
    expect((await loadAdMargins(s.profile_id)).business).toMatchObject({
      low_bp: 5_500,
      high_bp: 5_500,
      sale_costs_bp: 500,
    });
  });

  it("an ad built from an item about one offer takes that offer's margin; any other the business's", async () => {
    const s = await bootstrapIntake();
    created.push(s);
    const eur = (amount_minor: number) => ({ amount_minor, currency: "EUR" });
    const [mug, bowl] = await db
      .insert(offers)
      .values([
        { profile_id: s.profile_id, kind: "physical" as const },
        { profile_id: s.profile_id, kind: "physical" as const },
      ])
      .returning({ id: offers.id });
    for (const [id, name, cost] of [
      [mug!.id, "Mug", 2_000],
      [bowl!.id, "Bowl", 8_000],
    ] as const) {
      await say(s.profile_id, `offers.${id}.name`, name);
      await say(s.profile_id, `offers.${id}.price`, eur(10_000));
      await say(s.profile_id, `offers.${id}.cost_to_deliver`, eur(cost));
    }
    const [plan] = await db
      .insert(proposals)
      .values({
        profile_id: s.profile_id,
        module: "ads",
        action: { kind: "paid_ads_start_or_increase", summary: "fixture", detail: {} },
        scenario: {},
        reversibility: { level: "hard" },
        status: "pending",
        expires_at: new Date().toISOString(),
      })
      .returning({ id: proposals.id });
    const [item] = await db
      .insert(contentItems)
      .values({
        profile_id: s.profile_id,
        proposal_id: plan!.id,
        kind: "post",
        channel_label: "Instagram",
        title: "The bowl",
        body: "Fixture.",
        disclosure: "Written with AI assistance.",
        provenance: { evidence: [`offers.${bowl!.id}.name`] },
      })
      .returning({ id: contentItems.id });
    const [run] = await db
      .insert(executions)
      .values({
        proposal_id: plan!.id,
        profile_id: s.profile_id,
        account_id: s.account_id,
        provider: "meta_ads",
        op: "create_ad_paused",
        status: "succeeded",
        attempts: 1,
      })
      .returning({ id: executions.id });
    await db.insert(adBuilds).values({
      profile_id: s.profile_id,
      account_id: s.account_id,
      proposal_id: plan!.id,
      execution_id: run!.id,
      item_id: item!.id,
      build_tag: "SYB-fixture1",
      status: "built",
      campaign_id: "700000001",
      adset_id: "700000002",
      creative_id: "700000003",
      ad_id: "700000004",
    });

    const m = await loadAdMargins(s.profile_id);
    // 80% and 20%, no volumes: the business's is 50%.
    expect(m.business).toMatchObject({ low_bp: 5_000, high_bp: 5_000, offer: null });
    expect(m.of({ campaign_ref: "700000001" })).toMatchObject({ low_bp: 2_000, offer: "Bowl" });
    expect(m.of({ campaign_ref: "700000099" })).toEqual(m.business);
    // The same number on another platform is another campaign.
    expect(m.of({ platform: "google", campaign_ref: "700000001" })).toEqual(m.business);
  });
});

describe("a cost of each sale that isn't counted", () => {
  const short = (names: string) =>
    adMarginOf({
      ...{ computed_pct: 50, computed_formula: null, stated_pct: null, stated_basis: null },
      sale_costs_uncounted: names,
    })!;
  it("never earns more spend, and names it; a loss is still one", () => {
    const margin = short("Gift box");
    expect(earnsMoreSpend(back(10_000), margin)).toBe(false);
    expect(raiseFrom(margin)).toBeNull();
    expect(losesMoney(back(1_900), margin)).toBe(true);
    expect(whyAssumptions(back(10_000), margin, "asked").map((a) => a.statement)).toContain(
      "Not counted yet: Gift box. Each sale costs more than this, so the real margin is lower.",
    );
  });
  it("with every cost counted, earns it as before", () => {
    expect(earnsMoreSpend(back(10_000), at(50))).toBe(true);
  });
});
