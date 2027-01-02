// What becomes of a proposal when the owner's rules change (./new-rule),
// against the database, on real posts through a posting service in memory:
// every waiting and approved one is looked at once, a yes covers the rules on
// the card, a post put back keeps its time and goes out on the new yes, and a
// blocked one leaves the queue. No model and no network.

import "dotenv/config";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "../../db";
import {
  contentItems,
  decisionLog,
  executions,
  proposals,
  pushOutbox,
  pushSubscriptions,
  watchActivity,
} from "../../db/schema";
import type { ServiceBusiness } from "../content/posting-service-fixture";
import {
  cleanUpServiceBusinesses,
  itemRow,
  noSleep,
  serviceBusiness,
} from "../content/posting-service-fixture";
import { proposePublishing } from "../content/publish";
import { confidence } from "../core/confidence";
import { createField } from "../core/field";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import { executeProposal } from "../execution/engine";
import { FAKE_KEY, fakePostingService } from "../posting-service/fake";
import type { FakePostingService } from "../posting-service/fake";
import { writeField } from "../profile/field-store";
import { device } from "../push/test-fixtures";
import type { LimitLlm } from "./hard-limits";
import { BOUNDARIES_KEY, ensureHardLimits } from "./hard-limits";
import { lookAtRules, underRules } from "./new-rule";
import { rulesToWeigh } from "./rules-to-weigh";
import { approveProposal, createProposal } from "./service";

const HOUR = 3_600_000;
const SISTER = "Ask my sister first.";
let service: FakePostingService = fakePostingService();
const before = { gate: process.env.SESSION_D_REAL_WRITES, key: process.env.ZERNIO_API_KEY };
const put = (name: string, value: string | undefined) => {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
};
const businesses: ServiceBusiness[] = [];

beforeAll(() => {
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const r = await service.fetch(String(url), init as never);
    return new Response(await r.text(), { status: r.status });
  });
});
beforeEach(() => {
  service = fakePostingService();
  put("SESSION_D_REAL_WRITES", "on");
  put("ZERNIO_API_KEY", FAKE_KEY);
});
afterAll(async () => {
  vi.unstubAllGlobals();
  put("SESSION_D_REAL_WRITES", before.gate);
  put("ZERNIO_API_KEY", before.key);
  for (const b of businesses)
    await db.delete(pushSubscriptions).where(eq(pushSubscriptions.account_id, b.account_id));
  await cleanUpServiceBusinesses();
});

async function business() {
  const b = await serviceBusiness(service, { connect: ["instagram"] });
  businesses.push(b);
  return b;
}

/** One rule typed now, and what reads it: counts how often it was asked. */
async function typed(b: ServiceBusiness, quote: string, code = "other") {
  const at = isoDateTime(new Date().toISOString());
  await writeField(
    b.profile_id,
    createField<string>({
      id: fieldId(BOUNDARIES_KEY),
      value: quote,
      status: "answered",
      confidence: confidence(0.75),
      source: { kind: "owner_input" },
      observed_at: at,
      recorded_at: at,
    }),
  );
  const read = { calls: 0 };
  const limitLlm: LimitLlm = async () => {
    read.calls += 1;
    return { text: JSON.stringify({ limits: [{ code, quote }] }), calls: [] };
  };
  return { limitLlm, read };
}

const stored = async (id: string) =>
  (await db.select().from(proposals).where(eq(proposals.id, id)))[0]!;
const toldOf = (b: ServiceBusiness) =>
  db
    .select()
    .from(watchActivity)
    .where(and(eq(watchActivity.profile_id, b.profile_id), eq(watchActivity.kind, "held_by_rule")));
const through = (b: ServiceBusiness) => ({ instagram_service: b.provider("instagram") });

/** A post approved for `inHours` from now. */
async function approvedFor(b: ServiceBusiness, inHours: number) {
  const item = await b.draft("instagram");
  const made = (await b.propose(item.id)).created[0]!;
  const at = new Date(Date.now() + inHours * HOUR).toISOString();
  await approveProposal({
    proposalId: made.id,
    userId: b.user_id,
    profileId: b.profile_id,
    executeNotBefore: at,
  });
  return { item_id: item.id, proposal_id: made.id, at };
}

const waiting = (b: ServiceBusiness, kind: string, detail: Record<string, unknown> = {}) =>
  createProposal({
    profile_id: b.profile_id,
    module: "diagnosis",
    action: { kind, summary: "One thing", detail },
    scenario: {} as never,
    reversibility: { level: "easy", if_you_change_your_mind: "n/a" },
    expires_at: new Date(Date.now() + 24 * HOUR).toISOString(),
  });

describe("when the rules change", () => {
  it("an approved post is put back days before it is due, once, and its time is kept", async () => {
    const b = await business();
    await device(b);
    const post = await approvedFor(b, 72);
    await db.delete(pushOutbox).where(eq(pushOutbox.proposal_id, post.proposal_id));
    const { limitLlm, read } = await typed(b, SISTER);
    await b.run({ limitLlm });

    const row = await stored(post.proposal_id);
    expect(row).toMatchObject({ status: "pending", decided_by: null, decided_at: null });
    expect(rulesToWeigh(row.action)).toEqual([SISTER]);
    expect(Date.parse(row.execute_not_before!)).toBe(Date.parse(post.at));
    // It can be answered until the post itself is too late.
    expect(Date.parse(row.expires_at)).toBeGreaterThan(Date.parse(post.at));
    const [told, ...more] = await toldOf(b);
    expect(more).toEqual([]);
    expect(told!.detail).toMatch(/^.+: your rule “Ask my sister first” wasn't on this when you/);
    expect(told!.meta).toMatchObject({
      proposal_id: post.proposal_id,
      approved_by: b.user_id,
      approved_at: expect.any(String),
    });
    // The phone is told, as for a new proposal.
    expect(
      await db.select().from(pushOutbox).where(eq(pushOutbox.proposal_id, post.proposal_id)),
    ).toHaveLength(1);

    await b.run({ limitLlm });
    expect(read.calls).toBe(1);
    expect(await toldOf(b)).toHaveLength(1);
  });

  it("the approval it takes away stays in the log, and the log says what took it", async () => {
    const b = await business();
    const post = await approvedFor(b, 72);
    const log = () =>
      db
        .select()
        .from(decisionLog)
        .where(and(eq(decisionLog.ref_id, post.proposal_id), eq(decisionLog.kind, "proposal")));
    const was = await log();
    const { limitLlm } = await typed(b, SISTER);
    await lookAtRules({ profileId: b.profile_id, limitLlm });
    const now = await log();
    expect(now).toHaveLength(was.length + 1);
    expect(now.filter((r) => was.some((w) => w.id === r.id))).toEqual(was);
  });

  it("put back after it was due, the new yes sends it once, now", async () => {
    const b = await business();
    // Due longer ago than a post may be late: held all that time, then put back.
    const post = await approvedFor(b, -40);
    const { limitLlm } = await typed(b, SISTER);
    await lookAtRules({ profileId: b.profile_id, limitLlm });
    expect((await stored(post.proposal_id)).status).toBe("pending");

    await approveProposal({
      proposalId: post.proposal_id,
      userId: b.user_id,
      profileId: b.profile_id,
    });
    await b.run({ limitLlm });
    expect(service.sent("POST", "/posts")).toHaveLength(1);
    expect((await stored(post.proposal_id)).status).toBe("executed");
  });

  it("one still waiting for its first yes gets the rule on its card, and is asked once", async () => {
    const b = await business();
    const p = await waiting(b, "operations_change");
    const { limitLlm } = await typed(b, SISTER);
    await lookAtRules({ profileId: b.profile_id, limitLlm });
    const row = await stored(p.id);
    expect(row.status).toBe("pending");
    expect(rulesToWeigh(row.action)).toEqual([SISTER]);
    expect(await toldOf(b)).toEqual([]);
    const yes = await approveProposal({ proposalId: p.id, userId: b.user_id });
    expect(yes.status).toBe("approved");
  });

  it("a yes given before the card had the rule doesn't count: it is put there, and the next one does", async () => {
    const b = await business();
    const p = await waiting(b, "operations_change");
    const { limitLlm } = await typed(b, SISTER);
    await ensureHardLimits(b.profile_id, limitLlm);
    const yes = () => approveProposal({ proposalId: p.id, userId: b.user_id });
    await expect(yes()).rejects.toMatchObject({ status: 409, key: "rule.shown" });
    expect(rulesToWeigh((await stored(p.id)).action)).toEqual([SISTER]);
    expect((await yes()).status).toBe("approved");
  });

  it("a yes to something a rule forbids is refused, and it is blocked", async () => {
    const b = await business();
    const p = await waiting(b, "discount_or_promotion", { percent_off: 10 });
    const { limitLlm } = await typed(b, "No discounts.", "no_discounts");
    await ensureHardLimits(b.profile_id, limitLlm);
    await expect(approveProposal({ proposalId: p.id, userId: b.user_id })).rejects.toMatchObject({
      status: 409,
      key: "rule.blocked",
    });
    expect(await stored(p.id)).toMatchObject({
      status: "blocked",
      blocked_by_limit: "13.5: No discounts.",
    });
  });

  it("one typed while a proposal was being made is on it from the start", async () => {
    const b = await business();
    const { limitLlm } = await typed(b, "No discounts.", "no_discounts");
    await ensureHardLimits(b.profile_id, limitLlm);
    // The caller had read the rules before that, and found none.
    const cut = await waiting(b, "discount_or_promotion", { manual_limits: [] });
    expect(cut).toMatchObject({ status: "blocked", blocked_by_limit: "13.5: No discounts." });
    const other = await waiting(b, "operations_change", { manual_limits: [] });
    expect(other.status).toBe("pending");

    // Typed and not read yet: it is looked at once it is.
    const next = await typed(b, SISTER);
    const unread = await waiting(b, "operations_change");
    expect((unread.action as { detail: unknown }).detail).toMatchObject({ rules_read: null });
    await lookAtRules({ profileId: b.profile_id, limitLlm: next.limitLlm });
    expect(rulesToWeigh((await stored(unread.id)).action)).toEqual([SISTER]);
  });

  it("one that doesn't touch a proposal changes nothing but what it was checked against", async () => {
    const b = await business();
    const post = await approvedFor(b, 72);
    const { limitLlm, read } = await typed(b, "No discounts.", "no_discounts");
    expect(await lookAtRules({ profileId: b.profile_id, limitLlm })).toBe(0);
    expect((await stored(post.proposal_id)).status).toBe("approved");
    expect(await toldOf(b)).toEqual([]);
    await lookAtRules({ profileId: b.profile_id, limitLlm });
    expect(read.calls).toBe(1);
  });

  it("a yes and a look at the same moment don't wait for each other for ever", async () => {
    const b = await business();
    const item = await b.draft("instagram");
    const made = (await b.propose(item.id)).created[0]!;
    const { limitLlm } = await typed(b, SISTER);
    await ensureHardLimits(b.profile_id, limitLlm);
    const both = await Promise.allSettled([
      approveProposal({ proposalId: made.id, userId: b.user_id, profileId: b.profile_id }),
      lookAtRules({ profileId: b.profile_id, limitLlm }),
      approveProposal({ proposalId: made.id, userId: b.user_id, profileId: b.profile_id }),
    ]);
    const errors = both.flatMap((r) => (r.status === "rejected" ? [String(r.reason)] : []));
    expect(errors.filter((e) => /deadlock/i.test(e))).toEqual([]);
    expect(rulesToWeigh((await stored(made.id)).action)).toEqual([SISTER]);
  });
});

describe("a post a rule forbids", () => {
  it("leaves the queue, and can be proposed again once the rule is gone", async () => {
    const b = await business();
    const post = await approvedFor(b, 72);
    const never = await typed(b, "Never on Instagram.", "no_new_platforms");
    await lookAtRules({ profileId: b.profile_id, limitLlm: never.limitLlm, through: through(b) });
    expect((await stored(post.proposal_id)).status).toBe("blocked");
    expect(await itemRow(post.item_id)).toMatchObject({
      status: "drafted",
      publish_proposal_id: null,
      publish_approved_sha256: null,
    });
    const [told] = await toldOf(b);
    expect(told!.detail).toMatch(/“Never on Instagram” rules this out\. I didn't do it/);

    // Proposed while the rule stands: kept in view as blocked, still not in the queue.
    const tried = await proposePublishing(b.profile_id, [post.item_id], never);
    expect(tried.created.map((p) => p.status)).toEqual(["blocked"]);
    expect((await itemRow(post.item_id)).publish_proposal_id).toBeNull();

    const gone = await typed(b, "No discounts.", "no_discounts");
    const again = await proposePublishing(b.profile_id, [post.item_id], gone);
    expect(again.created.map((p) => p.status)).toEqual(["pending"]);
    expect((await itemRow(post.item_id)).publish_proposal_id).toBe(again.created[0]!.id);
  });

  it("waiting at the posting service, is taken back there", async () => {
    const b = await business();
    const post = await approvedFor(b, -1);
    service.state.legs = [{ status: "pending" }];
    await b.run();
    expect((await itemRow(post.item_id)).status).toBe("publishing");
    await db
      .update(executions)
      .set({ started_at: new Date(Date.now() - HOUR).toISOString() })
      .where(eq(executions.proposal_id, post.proposal_id));
    const { limitLlm } = await typed(b, "Never on Instagram.", "no_new_platforms");
    await lookAtRules({ profileId: b.profile_id, limitLlm, through: through(b) });
    expect(service.posts[0]!.gone).toBe(true);
    expect((await stored(post.proposal_id)).status).toBe("blocked");
    expect((await itemRow(post.item_id)).publish_proposal_id).toBeNull();
    await expect(
      executeProposal({
        proposalId: post.proposal_id,
        provider: b.provider("instagram"),
        op: "publish_ig_media",
        params: {},
        sleep: noSleep,
      }),
    ).rejects.toThrow(/blocked/);
    expect(
      await db.select().from(contentItems).where(eq(contentItems.id, post.item_id)),
    ).toHaveLength(1);
  });
});

describe("underRules (pure)", () => {
  const rules = (limits: Parameters<typeof underRules>[1]["limits"]) => ({
    id: "00000000-0000-4000-8000-000000000001",
    text: "t",
    observed_at: "2027-01-01T00:00:00.000Z",
    recorded_at: "2027-01-01T00:00:00.000Z",
    limits,
  });
  const action = { kind: "operations_change", summary: "One thing", detail: { kept: 1 } };

  it("keeps which record it was checked against, and none while they aren't read", () => {
    expect(underRules(action, rules([])).action.detail).toEqual({
      kept: 1,
      manual_limits: [],
      rules_read: rules([]).id,
    });
    expect(underRules(action, rules(null)).action.detail).toEqual({ kept: 1, rules_read: null });
  });
});
