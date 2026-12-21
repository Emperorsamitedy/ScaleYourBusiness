// LX-O3 (the owner, 2026-11-29: "no approve all of those Lex should be really
// powerful mate"; built 2026-12-01) — cancelling a SENT purchase order,
// against the database, with the global fetch stubbed to fail if touched and
// no model anywhere. What must hold:
//   · only an order ScaleX emailed can be cancelled: another business's, one
//     still waiting or held, and one the owner sent by hand are refused, in
//     the owner's words, and nothing is proposed;
//   · the cancellation is its own PENDING proposal, labelled irreversible
//     before approval, naming the order, its number and the supplier's
//     address; one at a time per order;
//   · nothing goes out without its recorded yes: pending refuses, the stop
//     holds it, a tampered one refuses; while real sending is off it is held,
//     approved, unclaimed;
//   · approved, the engine sends it through one POST to the email service,
//     to the address the order went to, once — and only once per order.

import "dotenv/config";
process.env.CONNECTOR_KEY ??= "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

import { and, eq, inArray } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "../../db";
import {
  accounts,
  businessProfiles,
  connections,
  decisionLog,
  executionAttempts,
  executionHalts,
  executions,
  fieldRecords,
  intakeEvents,
  measurementPlans,
  metricObservations,
  modeDecisions,
  offers,
  proposals,
  suppliers,
  users,
  watchActivity,
} from "../../db/schema";
import { mappingKey } from "../connectors/mapping";
import type { Observation } from "../connectors/provider";
import { upsertObservations } from "../connectors/service";
import { confidence } from "../core/confidence";
import { createField } from "../core/field";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import { runDueExecutions } from "../execution/due";
import { haltExecutions, resumeExecutions } from "../execution/engine";
import type { PoMailFetch } from "../execution/providers/purchase-order";
import { createPurchaseOrderExecutor } from "../execution/providers/purchase-order";
import { bootstrapIntake } from "../intake/service";
import { writeField } from "../profile/field-store";
import type { LimitLlm } from "../proposals/hard-limits";
import { approveProposal, rejectProposal } from "../proposals/service";
import { shiftDay } from "../stock/assess";
import { PoCancellationError, proposePoCancellation, sendPoCancellationNow } from "./cancel";
import { PO_CANCEL_KIND, PO_CANCEL_OP } from "./po";
import { proposePurchaseOrder } from "./propose";
import { listPurchaseOrders, markPurchaseOrderSentByHand, sendPurchaseOrderNow } from "./send";

const NOW = new Date();
const TODAY = NOW.toISOString().slice(0, 10);

const noLimits: LimitLlm = async () => ({ text: JSON.stringify({ limits: [] }), calls: [] });

let realFetchUsed = false;
const savedGate = process.env.SESSION_D_REAL_WRITES;
beforeEach(() => {
  realFetchUsed = false;
  delete process.env.SESSION_D_REAL_WRITES;
  vi.stubGlobal("fetch", async () => {
    realFetchUsed = true;
    throw new Error("no real network in tests");
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  if (savedGate === undefined) delete process.env.SESSION_D_REAL_WRITES;
  else process.env.SESSION_D_REAL_WRITES = savedGate;
  expect(realFetchUsed).toBe(false);
});

const created: { account_id: string; profile_id: string }[] = [];

afterAll(async () => {
  const ids = created.map((s) => s.profile_id);
  const accountIds = created.map((s) => s.account_id);
  if (ids.length === 0) return;
  const conns = await db
    .select({ id: connections.id })
    .from(connections)
    .where(inArray(connections.account_id, accountIds));
  if (conns.length > 0) {
    await db.delete(metricObservations).where(
      inArray(
        metricObservations.connection_id,
        conns.map((c) => c.id),
      ),
    );
    await db.delete(connections).where(inArray(connections.account_id, accountIds));
  }
  const runs = await db
    .select({ id: executions.id })
    .from(executions)
    .where(inArray(executions.profile_id, ids));
  if (runs.length > 0) {
    await db.delete(executionAttempts).where(
      inArray(
        executionAttempts.execution_id,
        runs.map((r) => r.id),
      ),
    );
  }
  await db.delete(executions).where(inArray(executions.profile_id, ids));
  await db.delete(executionHalts).where(inArray(executionHalts.account_id, accountIds));
  await db.delete(proposals).where(inArray(proposals.profile_id, ids));
  await db.delete(watchActivity).where(inArray(watchActivity.profile_id, ids));
  await db.delete(users).where(inArray(users.account_id, accountIds));
  await db.delete(modeDecisions).where(inArray(modeDecisions.profile_id, ids));
  await db.delete(suppliers).where(inArray(suppliers.profile_id, ids));
  await db.delete(intakeEvents).where(inArray(intakeEvents.profile_id, ids));
  await db.delete(fieldRecords).where(inArray(fieldRecords.profile_id, ids));
  await db.delete(offers).where(inArray(offers.profile_id, ids));
  await db.delete(businessProfiles).where(inArray(businessProfiles.id, ids));
  await db.delete(accounts).where(inArray(accounts.id, accountIds));
});

async function answer(profileId: string, key: string, value: unknown) {
  const at = isoDateTime(new Date().toISOString());
  await writeField(
    profileId,
    createField({
      id: fieldId(key),
      value,
      status: "answered",
      confidence: confidence(0.8),
      source: { kind: "owner_input" },
      observed_at: at,
      recorded_at: at,
    }),
  );
}

const MUG = "gid://shopify/Product/1";
const PLATE = "gid://shopify/Product/2";

/** The purchase-order tests' own shop: a mug running low from Midland Clay, 120 days measured. */
async function shop() {
  const s = await bootstrapIntake();
  created.push(s);
  await answer(s.profile_id, "identity.sells", [{ code: "physical_products" }]);
  await answer(s.profile_id, "identity.legal_name", "Fernhill Ceramics");
  await answer(s.profile_id, "legal.postal_address", "Unit 4, Mill Lane, Stroud GL5 1AA");
  await db.insert(modeDecisions).values({
    profile_id: s.profile_id,
    mode: "instant",
    watch_weeks: null,
    inputs: {},
    reasoning: "fixture",
    confidence: "0.800",
    review_at: new Date(NOW.getTime() + 30 * 86_400_000).toISOString(),
  });
  const [offer] = await db
    .insert(offers)
    .values({ profile_id: s.profile_id, kind: "physical" })
    .returning({ id: offers.id });
  await answer(s.profile_id, `offers.${offer!.id}.name`, "Blue Mug");
  await answer(s.profile_id, mappingKey(offer!.id, "shopify"), { product_ref: MUG });
  const [sup] = await db
    .insert(suppliers)
    .values({ profile_id: s.profile_id })
    .returning({ id: suppliers.id });
  await answer(s.profile_id, `suppliers.${sup!.id}.name`, "Midland Clay");
  await answer(s.profile_id, `suppliers.${sup!.id}.lead_time_days`, 7);
  await answer(s.profile_id, `suppliers.${sup!.id}.moq`, 50);
  await answer(s.profile_id, `suppliers.${sup!.id}.supplies_offers`, [{ code: offer!.id }]);
  const [conn] = await db
    .insert(connections)
    .values({ account_id: s.account_id, provider: "shopify" })
    .returning({ id: connections.id });
  const obs: Observation[] = [];
  const at = NOW.toISOString();
  for (let i = 1; i <= 120; i++) {
    const day = shiftDay(TODAY, -i);
    obs.push({
      metric_key: "orders.daily",
      period_date: day,
      dimensions: {},
      value_num: 4,
      observed_at: at,
    });
    for (const [ref, u] of [
      [MUG, 3],
      [PLATE, 1],
    ] as const) {
      obs.push({
        metric_key: "units.daily",
        period_date: day,
        dimensions: { product_ref: ref },
        value_num: u,
        observed_at: at,
      });
    }
  }
  for (const [ref, name, q, cost] of [
    [MUG, "Blue Mug", 12, 980],
    [PLATE, "Dinner Plate", 200, 1_250],
  ] as const) {
    const dims = { product_ref: ref, item_name: name };
    obs.push({
      metric_key: "stock.on_hand",
      period_date: TODAY,
      dimensions: dims,
      value_num: q,
      observed_at: at,
    });
    obs.push({
      metric_key: "stock.unit_cost",
      period_date: TODAY,
      dimensions: { ...dims, currency: "EUR" },
      value_minor: cost,
      observed_at: at,
    });
  }
  await upsertObservations(conn!.id, "shopify", obs);
  const [owner] = await db
    .insert(users)
    .values({
      account_id: s.account_id,
      email: `po-cancel-owner-${crypto.randomUUID()}@test.local`,
      display_name: "Stock owner",
      role: "owner",
    })
    .returning({ id: users.id, email: users.email });
  return { ...s, supplier_id: sup!.id, owner_id: owner!.id, owner_email: owner!.email };
}

type Shop = Awaited<ReturnType<typeof shop>>;

async function proposeOrder(s: Shop) {
  return proposePurchaseOrder({
    profileId: s.profile_id,
    supplierId: s.supplier_id,
    email: "Orders@Midland.test",
    now: NOW,
    limitLlm: noLimits,
  });
}

/**
 * A real-mode provider whose network is a recorder. Real mode means the
 * real-write gate is on, so it turns it on (afterEach puts it back).
 */
function realProvider() {
  process.env.SESSION_D_REAL_WRITES = "on";
  const calls: { url: string; init: RequestInit; body: Record<string, unknown> }[] = [];
  const fetch: PoMailFetch = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(String(init.body)) as Record<string, unknown> });
    return new Response(JSON.stringify({ id: `re_msg_${calls.length}` }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
  const provider = createPurchaseOrderExecutor({
    fetch,
    mode: () => ({ mode: "real", api_key: "re_test", from_address: "hello@syb.test" }),
  });
  return { provider, calls };
}

/** An order, approved and emailed for real (through the recorder): the starting point. */
async function sentOrder(s: Shop) {
  const row = await proposeOrder(s);
  await approveProposal({ proposalId: row.id, userId: s.owner_id });
  const { provider, calls } = realProvider();
  const out = await sendPurchaseOrderNow({ profileId: s.profile_id, proposalId: row.id, provider });
  expect(out.result).toBe("sent");
  expect(calls).toHaveLength(1);
  delete process.env.SESSION_D_REAL_WRITES;
  return row;
}

const cancel = (s: Shop, poProposalId: string, over: Record<string, unknown> = {}) =>
  proposePoCancellation({
    profileId: s.profile_id,
    poProposalId,
    now: NOW,
    limitLlm: noLimits,
    ...over,
  });

const runsOf = (proposalId: string) =>
  db.select().from(executions).where(eq(executions.proposal_id, proposalId));

describe("LX-O3 only an order ScaleX emailed can be cancelled", () => {
  it("another business's order, or an id that isn't one, is no such order (404)", async () => {
    const a = await shop();
    const b = await shop();
    const row = await sentOrder(a);
    for (const [s, id] of [
      [b, row.id],
      [a, "PO-0001"],
      [a, "1; drop table proposals"],
    ] as const) {
      await expect(cancel(s, id), id).rejects.toMatchObject({
        name: "PoCancellationError",
        code: "no_such_order",
        status: 404,
      });
    }
    const rows = await db.select().from(proposals).where(eq(proposals.profile_id, b.profile_id));
    expect(rows).toHaveLength(0);
  });

  it("an order still waiting, or approved and held, isn't sent: decline it instead", async () => {
    const s = await shop();
    const row = await proposeOrder(s);
    await expect(cancel(s, row.id)).rejects.toThrow(
      /PO-0001 hasn't been emailed to Midland Clay, so there is nothing to cancel\. Decline it instead/,
    );
    await approveProposal({ proposalId: row.id, userId: s.owner_id });
    // Sending is off: the approved order is held, not sent.
    const held = await sendPurchaseOrderNow({ profileId: s.profile_id, proposalId: row.id });
    expect(held.result).toBe("held");
    await expect(cancel(s, row.id)).rejects.toMatchObject({ code: "not_sent", status: 409 });
  });

  it("an order the owner sent by hand isn't ScaleX's to cancel by email", async () => {
    const s = await shop();
    const row = await proposeOrder(s);
    await approveProposal({ proposalId: row.id, userId: s.owner_id });
    await markPurchaseOrderSentByHand({
      profileId: s.profile_id,
      accountId: s.account_id,
      proposalId: row.id,
      userId: s.owner_id,
    });
    await expect(cancel(s, row.id)).rejects.toThrow(
      /You sent PO-0001 to Midland Clay yourself, so I can't cancel it by email/,
    );
    const kinds = (
      await db.select().from(proposals).where(eq(proposals.profile_id, s.profile_id))
    ).map((p) => (p.action as { kind: string }).kind);
    expect(kinds).not.toContain(PO_CANCEL_KIND);
  });
});

describe("LX-O3 a sent order's cancellation, through the queue and the engine", () => {
  it("is proposed pending and irreversible, waits for its yes, is held while sending is off, then goes out once", async () => {
    const s = await shop();
    const order = await sentOrder(s);
    const row = await cancel(s, order.id, {
      reason: "We ordered the wrong glaze.",
      replaced: true,
    });
    expect(row).toMatchObject({ status: "pending", module: "stock" });
    expect(row.reversibility).toMatchObject({ level: "hard" });
    const action = row.action as { kind: string; summary: string; detail: Record<string, unknown> };
    expect(action.kind).toBe(PO_CANCEL_KIND);
    expect(action.detail).toMatchObject({
      po_proposal_id: order.id,
      number: "PO-0001",
      supplier_name: "Midland Clay",
      supplier_email: "orders@midland.test",
      execute_on_approval: true,
    });
    expect(action.summary).toBe(
      `Email Midland Clay to cancel purchase order PO-0001, sent on ${TODAY}, to be replaced by a new order`,
    );
    // Its decision-log entry was written with it (rule 12).
    const log = await db
      .select()
      .from(decisionLog)
      .where(and(eq(decisionLog.ref_id, row.id), eq(decisionLog.kind, "proposal")));
    expect(log).toHaveLength(1);
    // It is not an order: not listed, and not counted in the order numbers.
    expect((await listPurchaseOrders(s.profile_id)).map((o) => o.id)).toEqual([order.id]);
    // One at a time per order.
    await expect(cancel(s, order.id)).rejects.toMatchObject({ code: "already_cancelling" });

    // Pending: refused, nothing sent, no run.
    const { provider, calls } = realProvider();
    const pending = await sendPoCancellationNow({
      profileId: s.profile_id,
      proposalId: row.id,
      provider,
    });
    expect(pending.result).toBe("refused");
    expect(pending.message).toMatch(/only an approved proposal can execute: this one is pending/);
    expect(calls).toHaveLength(0);
    delete process.env.SESSION_D_REAL_WRITES;

    // Approved: scheduled for now. Sending off: held, approved, unclaimed.
    const approved = await approveProposal({ proposalId: row.id, userId: s.owner_id });
    expect(approved.execute_not_before).not.toBeNull();
    const due = await runDueExecutions({ profileId: s.profile_id, sleep: async () => {} });
    expect(due).toMatchObject({ due: 1, executed: 0, refused: 1 });
    expect(due.outcomes[0]!.detail).toMatch(/^deferred: Waiting for email to be set up\./);
    expect(await runsOf(row.id)).toHaveLength(0);
    const held = await sendPoCancellationNow({
      profileId: s.profile_id,
      proposalId: row.id,
      userId: s.owner_id,
    });
    expect(held.result).toBe("held");
    expect(held.reasons).toContain("real_writes_off");
    const [still] = await db.select().from(proposals).where(eq(proposals.id, row.id));
    expect(still!.status).toBe("approved");

    // Sending on: the next due run emails it, once, to the address the order went to.
    process.env.SESSION_D_REAL_WRITES = "on";
    const next = await runDueExecutions({
      profileId: s.profile_id,
      sleep: async () => {},
      providers: { purchase_order: provider },
    });
    expect(next).toMatchObject({ due: 1, executed: 1 });
    expect(calls).toHaveLength(1);
    const call = calls[0]!;
    expect(call.url).toBe("https://api.resend.com/emails");
    expect((call.init.headers as Record<string, string>)["Idempotency-Key"]).toBe(
      `syb-po-cancel-${row.id}`,
    );
    expect(call.body).toMatchObject({
      from: '"Fernhill Ceramics via ScaleX" <hello@syb.test>',
      to: ["orders@midland.test"],
      reply_to: s.owner_email,
      subject: "Cancellation of purchase order PO-0001",
    });
    expect(call.body.attachments).toBeUndefined();
    expect(call.body.text).toContain("Fernhill Ceramics asks you to cancel purchase order PO-0001");
    expect(call.body.text).toContain("Reason:\nWe ordered the wrong glaze.");
    expect(call.body.text).toContain("A new order replacing it follows in a separate email.");
    const [run] = await runsOf(row.id);
    expect(run).toMatchObject({
      status: "succeeded",
      op: PO_CANCEL_OP,
      provider: "purchase_order",
    });
    expect(run!.result).toMatchObject({
      sent: true,
      cancellation: true,
      number: "PO-0001",
      po_proposal_id: order.id,
      to_domain: "midland.test",
    });
    const [done] = await db.select().from(proposals).where(eq(proposals.id, row.id));
    expect(done!.status).toBe("executed");
    // The journal: an execution entry on the decision log, and a measurement plan opened first.
    const exec = await db
      .select()
      .from(decisionLog)
      .where(and(eq(decisionLog.ref_id, row.id), eq(decisionLog.kind, "execution")));
    expect(exec.length).toBeGreaterThan(0);
    const plans = await db
      .select()
      .from(measurementPlans)
      .where(eq(measurementPlans.proposal_id, row.id));
    expect(plans).toHaveLength(1);

    // Never twice: the due runner doesn't pick it again, and no second cancellation is made.
    const again = await runDueExecutions({
      profileId: s.profile_id,
      sleep: async () => {},
      providers: { purchase_order: provider },
    });
    expect(again.due).toBe(0);
    expect(calls).toHaveLength(1);
    await expect(cancel(s, order.id)).rejects.toThrow(
      /A cancellation of PO-0001 was already sent to Midland Clay/,
    );
    // The order itself is untouched: still the executed, sent order.
    const [o] = await db.select().from(proposals).where(eq(proposals.id, order.id));
    expect(o!.status).toBe("executed");
  });

  it("the emergency stop holds it, and it goes after the resume", async () => {
    const s = await shop();
    const order = await sentOrder(s);
    const row = await cancel(s, order.id);
    await approveProposal({ proposalId: row.id, userId: s.owner_id });
    await haltExecutions({ accountId: s.account_id, userId: s.owner_id });
    const { provider, calls } = realProvider();
    const out = await sendPoCancellationNow({
      profileId: s.profile_id,
      proposalId: row.id,
      provider,
    });
    expect(out.result).toBe("refused");
    expect(out.message).toMatch(/emergency stop is on/);
    expect(calls).toHaveLength(0);
    await resumeExecutions(s.account_id, s.owner_id);
    const sent = await sendPoCancellationNow({
      profileId: s.profile_id,
      proposalId: row.id,
      provider,
    });
    expect(sent.result).toBe("sent");
    expect(calls).toHaveLength(1);
    expect(calls[0]!.body.text).not.toContain("Reason:");
  });

  it("a cancellation changed after its approval, or one with no recorded yes, doesn't go out", async () => {
    const s = await shop();
    const order = await sentOrder(s);
    const row = await cancel(s, order.id);
    await approveProposal({ proposalId: row.id, userId: s.owner_id });
    const action = row.action as { detail: { cancellation: Record<string, unknown> } };
    const tampered = {
      ...action,
      detail: {
        ...action.detail,
        cancellation: {
          ...action.detail.cancellation,
          supplier: { id: "x", name: "Midland Clay", email: "x@evil.test" },
        },
      },
    };
    await db.update(proposals).set({ action: tampered }).where(eq(proposals.id, row.id));
    const { provider, calls } = realProvider();
    const out = await sendPoCancellationNow({
      profileId: s.profile_id,
      proposalId: row.id,
      provider,
    });
    expect(out.result).toBe("refused");
    expect(out.message).toMatch(/changed since it was approved/);
    expect(calls).toHaveLength(0);
    expect(await runsOf(row.id)).toHaveLength(0);

    // Declined, it never goes; a new one can then be asked for. Flipped to
    // "approved" behind the queue's back, it refuses: no yes on the log.
    await db.update(proposals).set({ action: row.action }).where(eq(proposals.id, row.id));
    const s2 = await shop();
    const order2 = await sentOrder(s2);
    const declined = await cancel(s2, order2.id);
    await rejectProposal({ proposalId: declined.id, userId: s2.owner_id, reason: "not now" });
    const second = await cancel(s2, order2.id);
    expect(second.status).toBe("pending");
    await db
      .update(proposals)
      .set({ status: "approved", decided_by: s2.owner_id, decided_at: NOW.toISOString() })
      .where(eq(proposals.id, second.id));
    const real = realProvider();
    const flipped = await sendPoCancellationNow({
      profileId: s2.profile_id,
      proposalId: second.id,
      provider: real.provider,
    });
    expect(flipped.result).toBe("refused");
    expect(flipped.message).toMatch(/no recorded approval for this cancellation/);
    expect(real.calls).toHaveLength(0);
  });

  it("Send now names no cancellation for another business's proposal or the order itself", async () => {
    const s = await shop();
    const order = await sentOrder(s);
    const other = await shop();
    const row = await cancel(s, order.id);
    for (const [profileId, proposalId] of [
      [other.profile_id, row.id],
      [s.profile_id, order.id],
      [s.profile_id, "not-a-uuid"],
    ] as const) {
      await expect(
        sendPoCancellationNow({ profileId, proposalId }),
        proposalId,
      ).rejects.toBeInstanceOf(PoCancellationError);
    }
  });
});
