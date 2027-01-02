import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "../../db";
import { modeDecisions, proposals, users } from "../../db/schema";
import { confidence } from "../core/confidence";
import { createField } from "../core/field";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import { bootstrapIntake } from "../intake/service";
import { BOUNDARIES_KEY, ensureHardLimits } from "../proposals/hard-limits";
import { approveProposal, createProposal } from "../proposals/service";
import { writeField } from "../profile/field-store";
import { executeProposal } from "./engine";
import { fixtureExecuteCalls, fixtureExecutor, fixtureReset } from "./providers/fixture";

async function fresh() {
  const s = await bootstrapIntake();
  await db.insert(modeDecisions).values({
    profile_id: s.profile_id,
    mode: "instant",
    watch_weeks: null,
    inputs: { reasons: ["test fixture"] },
    reasoning: "test fixture",
    confidence: "0.900",
    review_at: new Date(Date.now() + 42 * 86_400_000).toISOString(),
  });
  const [u] = await db
    .insert(users)
    .values({
      account_id: s.account_id,
      email: `p8-${crypto.randomUUID()}@test.local`,
      display_name: "Decider",
      role: "owner",
    })
    .returning({ id: users.id });
  return { ...s, user_id: u!.id };
}
const scenario = {
  assumptions: [],
  base_case: { case: "base", statement: "t", profit_delta_monthly: null, formula: null },
  downside_case: { case: "downside", statement: "t", profit_delta_monthly: null, formula: null },
  upside_case: { case: "upside", statement: "t", profit_delta_monthly: null, formula: null },
  breakeven_condition: "none",
} as never;
const rule = async (profileId: string, text: string, at: number) => {
  const when = isoDateTime(new Date(at).toISOString());
  await writeField(
    profileId,
    createField<string>({
      id: fieldId(BOUNDARIES_KEY),
      value: text,
      status: "answered",
      confidence: confidence(0.75),
      source: { kind: "owner_input" },
      observed_at: when,
      recorded_at: when,
    }),
  );
};
const says = (quote: string, code = "no_discounts") => async () => ({
  text: JSON.stringify({ limits: [{ code, quote }] }),
  calls: [],
});
type Who = { profile_id: string; user_id: string };
const discount = async (s: Who, after = 700) => {
  const row = await createProposal({
    profile_id: s.profile_id,
    module: "diagnosis",
    action: {
      kind: "discount_or_promotion",
      summary: "a price cut",
      detail: {
        before: { amount_minor: 1_000, currency: "EUR" },
        after: { amount_minor: after, currency: "EUR" },
      },
    },
    scenario,
    reversibility: { level: "easy", if_you_change_your_mind: "n/a" },
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
  });
  return row;
};
const go = (proposalId: string, limitLlm?: never) =>
  executeProposal({
    proposalId,
    provider: fixtureExecutor,
    op: "set_value",
    params: { key: "k", value: "new" },
    sleep: async () => undefined,
    ...(limitLlm ? { limitLlm } : {}),
  });

beforeEach(() => fixtureReset());

describe("probe", () => {
  it("A: max 50 changed to max 5 stops an approved 30% cut", async () => {
    const s = await fresh();
    await rule(s.profile_id, "Max 50% off", Date.now() - 60_000);
    const p = await discount(s);
    await approveProposal({ proposalId: p.id, userId: s.user_id });
    await rule(s.profile_id, "Max 5% off", Date.now() + 1_000);
    await go(p.id, says("Max 5% off") as never).catch(() => null);
    expect(fixtureExecuteCalls()).toBe(0);
  });
  it("A2: max 50 changed to max 5, quoted without 'off'", async () => {
    const s = await fresh();
    await rule(s.profile_id, "Max 50%", Date.now() - 60_000);
    const p = await discount(s);
    await approveProposal({ proposalId: p.id, userId: s.user_id });
    await rule(s.profile_id, "Max 5%", Date.now() + 1_000);
    await go(p.id, says("Max 5%") as never).catch(() => null);
    expect(fixtureExecuteCalls()).toBe(0);
  });
  it("B: no discounts at weekends changed to no discounts stops it", async () => {
    const s = await fresh();
    await rule(s.profile_id, "No discounts at weekends", Date.now() - 60_000);
    const p = await discount(s);
    await approveProposal({ proposalId: p.id, userId: s.user_id });
    await rule(s.profile_id, "No discounts", Date.now() + 1_000);
    await go(p.id, says("No discounts") as never).catch(() => null);
    expect(fixtureExecuteCalls()).toBe(0);
  });
  it("C: two runs at once, twelve times: nothing ruled out is ever carried out", async () => {
    const s = await fresh();
    const ps = [];
    for (let i = 0; i < 12; i++) {
      const p = await discount(s);
      await approveProposal({ proposalId: p.id, userId: s.user_id });
      ps.push(p);
    }
    await rule(s.profile_id, "No discounts any more", Date.now() + 1_000);
    await new Promise((r) => setTimeout(r, 1_500));
    await ensureHardLimits(s.profile_id, says("No discounts any more") as never);
    const seen: string[] = [];
    for (const p of ps) {
      const both = await Promise.allSettled([go(p.id), go(p.id)]);
      const [row] = await db.select().from(proposals).where(eq(proposals.id, p.id));
      seen.push(
        `${row!.status}:${both.map((b) => (b.status === "rejected" ? String(b.reason.message).slice(0, 60) : b.value.status)).join(" | ")}`,
      );
    }
    console.log("PROBE C", fixtureExecuteCalls(), JSON.stringify(seen));
    expect(fixtureExecuteCalls()).toBe(0);
  });
  it("D: a rule saved while the earlier one is being read is read too", async () => {
    const s = await fresh();
    await rule(s.profile_id, "Be polite", Date.now() - 1_000);
    await ensureHardLimits(s.profile_id, (async () => {
      await rule(s.profile_id, "Be polite. No discounts.", Date.now());
      await new Promise((r) => setTimeout(r, 50));
      return { text: JSON.stringify({ limits: [] }), calls: [] };
    }) as never);
    const now = await ensureHardLimits(s.profile_id, says("No discounts.") as never);
    expect(now.limits.map((l) => l.quote)).toEqual(["No discounts."]);
  });
  it("E: approved after the rule was typed runs without a second yes", async () => {
    const s = await fresh();
    const p = await discount(s);
    await rule(s.profile_id, "Ask my sister first", Date.now() + 1_000);
    await new Promise((r) => setTimeout(r, 1_500));
    await approveProposal({ proposalId: p.id, userId: s.user_id });
    await go(p.id, says("Ask my sister first", "other") as never);
    expect(fixtureExecuteCalls()).toBe(1);
  });
});
