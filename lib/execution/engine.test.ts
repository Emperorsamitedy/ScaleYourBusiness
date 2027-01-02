// Session B's done-when, as tests: the fixture provider executes an
// approved proposal exactly once under concurrent retries; unapproved,
// expired and watching-mode executions are refused; a reversible action
// undoes cleanly from its stored payload; the emergency stop kills a
// queued execution mid-flight. No real platform anywhere.

import "dotenv/config";
import { and, asc, eq, inArray } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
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
  modeDecisions,
  proposals,
  users,
  watchActivity,
} from "../../db/schema";
import { confidence } from "../core/confidence";
import { createField } from "../core/field";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import { bootstrapIntake } from "../intake/service";
import { connectForExecution, expectedExecutionScopes } from "./connections";
import { markTestStores, unmarkTestStore } from "../ladder/test-store";
import { approveProposal, createProposal } from "../proposals/service";
import type { ProposalRow } from "../proposals/service";
import { BOUNDARIES_KEY, cutPercent, ensureHardLimits } from "../proposals/hard-limits";
import type { LimitLlm } from "../proposals/hard-limits";
import { heldByNewRule } from "../proposals/new-rule";
import { rulesToWeigh } from "../proposals/rules-to-weigh";
import { writeField } from "../profile/field-store";
import type { ExecutionRefused } from "./engine";
import {
  executeProposal,
  haltExecutions,
  haltState,
  resumeExecutions,
  undoExecution,
} from "./engine";
import {
  fixtureExecuteCalls,
  fixtureExecutor,
  fixtureFailNextAttempts,
  fixtureNotes,
  fixtureRead,
  fixtureReset,
} from "./providers/fixture";

const created: { account_id: string; profile_id: string }[] = [];
const noSleep = async () => undefined;

async function fresh(mode: "instant" | "watching" | "none" = "instant") {
  const s = await bootstrapIntake();
  created.push(s);
  if (mode !== "none") {
    await db.insert(modeDecisions).values({
      profile_id: s.profile_id,
      mode,
      watch_weeks: mode === "watching" ? 6 : null,
      inputs: { reasons: ["test fixture"] },
      reasoning: "test fixture",
      confidence: "0.900",
      review_at: new Date(Date.now() + 42 * 86_400_000).toISOString(),
    });
  }
  const [u] = await db
    .insert(users)
    .values({
      account_id: s.account_id,
      email: `p3-b-${crypto.randomUUID()}@test.local`,
      display_name: "Session B decider",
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
  breakeven_condition: "none — fixture",
} as never;

async function approved(
  s: { profile_id: string; user_id: string },
  args: { level?: "easy" | "moderate" | "hard"; executeNotBefore?: string } = {},
): Promise<ProposalRow> {
  const row = await createProposal({
    profile_id: s.profile_id,
    module: "diagnosis",
    action: { kind: "operations_change", summary: "fixture action" },
    scenario,
    reversibility: {
      level: args.level ?? "easy",
      if_you_change_your_mind: "undo restores the previous value",
    },
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
  });
  return approveProposal({
    proposalId: row.id,
    userId: s.user_id,
    executeNotBefore: args.executeNotBefore ?? null,
  });
}

beforeEach(() => fixtureReset());

afterAll(async () => {
  const ids = created.map((s) => s.profile_id);
  if (ids.length > 0) {
    const rows = await db
      .select({ id: executions.id })
      .from(executions)
      .where(inArray(executions.profile_id, ids));
    const eids = rows.map((r) => r.id);
    if (eids.length > 0)
      await db.delete(executionAttempts).where(inArray(executionAttempts.execution_id, eids));
    await db.delete(executions).where(inArray(executions.profile_id, ids));
    await db.delete(watchActivity).where(inArray(watchActivity.profile_id, ids));
    await db.delete(proposals).where(inArray(proposals.profile_id, ids));
    await db.delete(modeDecisions).where(inArray(modeDecisions.profile_id, ids));
    await db.delete(intakeEvents).where(inArray(intakeEvents.profile_id, ids));
    await db.delete(fieldRecords).where(inArray(fieldRecords.profile_id, ids));
  }
  for (const s of created) {
    await db.delete(connections).where(eq(connections.account_id, s.account_id));
    await db.delete(executionHalts).where(eq(executionHalts.account_id, s.account_id));
    await db.delete(users).where(eq(users.account_id, s.account_id));
  }
  if (ids.length > 0) await db.delete(businessProfiles).where(inArray(businessProfiles.id, ids));
  for (const s of created) {
    await db.delete(accounts).where(eq(accounts.id, s.account_id));
  }
});

const run = (proposalId: string, params: Record<string, unknown> = { key: "k", value: "new" }) =>
  executeProposal({
    proposalId,
    provider: fixtureExecutor,
    op: "set_value",
    params,
    sleep: noSleep,
  });

describe("P3-09 — the watching block (step 67)", () => {
  it("a profile in watching mode cannot be written for", async () => {
    const s = await fresh("watching");
    const p = await approved(s);
    await expect(run(p.id)).rejects.toMatchObject({ code: "watching" });
    expect(fixtureExecuteCalls()).toBe(0);
  });

  it("a profile with NO mode decision is blocked too — never cleared, never written", async () => {
    const s = await fresh("none");
    const p = await approved(s);
    await expect(run(p.id)).rejects.toMatchObject({ code: "no_mode_decision" });
    expect(fixtureExecuteCalls()).toBe(0);
  });

  // TS-4 (the owner, 2026-12-12): the team's own marked test stores skip the watch.
  const mark = async (s: { user_id: string }) => {
    const [u] = await db.select({ email: users.email }).from(users).where(eq(users.id, s.user_id));
    return markTestStores({ email: u!.email, actor: "Sam", reason: "the dropshipping test" });
  };

  it("a marked test store runs an approved action and its undo during the watch", async () => {
    const s = await fresh("watching");
    await mark(s);
    const p = await approved(s);
    const done = await run(p.id);
    expect(done.status).toBe("succeeded");
    const undone = await undoExecution({
      executionId: done.id,
      provider: fixtureExecutor,
      userId: s.user_id,
    });
    expect(undone.status).toBe("undone");
  });

  it("the mark never stands in for the owner's yes, and removing it brings the watch back", async () => {
    const s = await fresh("watching");
    await mark(s);
    const pending = await createProposal({
      profile_id: s.profile_id,
      module: "diagnosis",
      action: { kind: "operations_change", summary: "pending" },
      scenario,
      reversibility: { level: "easy", if_you_change_your_mind: "undo it" },
      expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    });
    await expect(run(pending.id)).rejects.toMatchObject({ code: "not_approved" });
    const p = await approved(s);
    await unmarkTestStore({ profileId: s.profile_id, actor: "Sam" });
    await expect(run(p.id)).rejects.toMatchObject({ code: "watching" });
    expect(fixtureExecuteCalls()).toBe(0);
  });
});

describe("P3-10 — approved-only, exactly once", () => {
  it("refuses every non-approved status distinctly, executing nothing", async () => {
    const s = await fresh();
    const pending = await createProposal({
      profile_id: s.profile_id,
      module: "diagnosis",
      action: { kind: "operations_change", summary: "pending" },
      scenario,
      reversibility: { level: "easy", if_you_change_your_mind: "n/a" },
      expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    });
    await expect(run(pending.id)).rejects.toMatchObject({ code: "not_approved" });

    const blocked = await createProposal({
      profile_id: s.profile_id,
      module: "diagnosis",
      action: { kind: "discount_or_promotion", summary: "blocked" },
      scenario,
      reversibility: { level: "easy", if_you_change_your_mind: "n/a" },
      expires_at: new Date(Date.now() + 86_400_000).toISOString(),
      blocked_by_limit: "13.5: never discount",
    });
    await expect(run(blocked.id)).rejects.toThrow(/blocked/);
    expect(fixtureExecuteCalls()).toBe(0);
  });

  it("honours the schedule floor the owner picked", async () => {
    const s = await fresh();
    const p = await approved(s, {
      executeNotBefore: new Date(Date.now() + 7 * 86_400_000).toISOString(),
    });
    await expect(run(p.id)).rejects.toMatchObject({ code: "scheduled_later" });
  });

  it("honours a floor later the same day (instants compared, not Postgres' strings)", async () => {
    // Review 2026-10-23: "2026-10-23 10:00:00+00" sorts below "2026-10-23T09:…"
    // as text, so a same-day floor used to pass. Five minutes ahead stays the
    // same day except in the day's last five minutes, when it still must refuse.
    const s = await fresh();
    const p = await approved(s, {
      executeNotBefore: new Date(Date.now() + 5 * 60_000).toISOString(),
    });
    await expect(run(p.id)).rejects.toMatchObject({ code: "scheduled_later" });
    expect(fixtureExecuteCalls()).toBe(0);
  });

  it("executes an approved proposal, flips it to executed, and a second call changes nothing", async () => {
    const s = await fresh();
    const p = await approved(s);
    const done = await run(p.id);
    expect(done.status).toBe("succeeded");
    expect(fixtureRead(s.profile_id, "k")).toBe("new");
    const [prop] = await db.select().from(proposals).where(eq(proposals.id, p.id));
    expect(prop?.status).toBe("executed");

    const again = await run(p.id);
    expect(again.id).toBe(done.id);
    expect(fixtureExecuteCalls()).toBe(1);
  });

  it("EXACTLY ONCE under a concurrent race — the unique index arbitrates", async () => {
    const s = await fresh();
    const p = await approved(s);
    const results = await Promise.allSettled([run(p.id), run(p.id)]);
    expect(fixtureExecuteCalls()).toBe(1);
    const fulfilled = results.filter((r) => r.status === "fulfilled");
    expect(fulfilled.length).toBeGreaterThanOrEqual(1);
    for (const r of results) {
      if (r.status === "rejected") {
        expect((r.reason as ExecutionRefused).code).toBe("in_flight");
      }
    }
  });

  it("an unregistered op does not run, whatever the caller says", async () => {
    const s = await fresh();
    const p = await approved(s);
    await expect(
      executeProposal({
        proposalId: p.id,
        provider: fixtureExecutor,
        op: "drop_all_tables",
        params: {},
        sleep: noSleep,
      }),
    ).rejects.toMatchObject({ code: "unregistered_op" });
  });
});

describe("P3-10/13 — retries, caps, and the attempt journal", () => {
  it("retries under the cap and journals every attempt with its duration", async () => {
    const s = await fresh();
    const p = await approved(s);
    fixtureFailNextAttempts(2);
    const done = await run(p.id);
    expect(done.status).toBe("succeeded");
    expect(done.attempts).toBe(3);
    const rows = await db
      .select()
      .from(executionAttempts)
      .where(eq(executionAttempts.execution_id, done.id));
    expect(rows.map((r) => r.ok).sort()).toEqual([false, false, true]);
    for (const r of rows) {
      expect(r.duration_ms).toBeGreaterThanOrEqual(0);
      expect(r.account_id).toBe(s.account_id);
    }
  });

  it("exhausting the cap fails honestly, and a later re-run resumes and succeeds", async () => {
    const s = await fresh();
    const p = await approved(s);
    fixtureFailNextAttempts(3);
    const failed = await run(p.id);
    expect(failed.status).toBe("failed");
    expect(failed.error).toContain("injected failure");
    const [prop] = await db.select().from(proposals).where(eq(proposals.id, p.id));
    expect(prop?.status).toBe("approved"); // still approved — resumable, not lost

    const resumed = await run(p.id);
    expect(resumed.status).toBe("succeeded");
  });

  it("P3-21d: an error marked retryable:false stops the loop at once; an unmarked one spends the cap", async () => {
    const s = await fresh();
    let calls = 0;
    const final = {
      ...fixtureExecutor,
      execute: async () => {
        calls += 1;
        throw Object.assign(new Error("a refusal another attempt would only repeat"), {
          retryable: false,
        });
      },
    };
    const p = await approved(s);
    const stopped = await executeProposal({
      proposalId: p.id,
      provider: final,
      op: "set_value",
      params: { key: "k", value: 1 },
      sleep: noSleep,
    });
    expect(stopped).toMatchObject({ status: "failed", attempts: 1 });
    expect(calls).toBe(1);

    calls = 0;
    const plain = {
      ...final,
      execute: async () => {
        calls += 1;
        throw new Error("transient");
      },
    };
    const q = await approved(s);
    const spent = await executeProposal({
      proposalId: q.id,
      provider: plain,
      op: "set_value",
      params: { key: "k", value: 1 },
      sleep: noSleep,
    });
    expect(spent).toMatchObject({ status: "failed", attempts: 3 });
    expect(calls).toBe(3);
  });
});

describe("Session D — the real-write gate (guard 6a) and the provider's pre-flight (6b)", () => {
  const gateBefore = process.env.SESSION_D_REAL_WRITES;
  afterAll(() => {
    if (gateBefore === undefined) delete process.env.SESSION_D_REAL_WRITES;
    else process.env.SESSION_D_REAL_WRITES = gateBefore;
  });

  it("an external provider is refused unclaimed while the gate is off; the fixtures are not external", async () => {
    delete process.env.SESSION_D_REAL_WRITES;
    const s = await fresh();
    let touched = 0;
    const external = {
      ...fixtureExecutor,
      external: true,
      captureUndo: async () => {
        touched += 1;
        return { k: 1 };
      },
      execute: async () => {
        touched += 1;
        return { ok: true };
      },
    };
    const p = await approved(s);
    const refused = await executeProposal({
      proposalId: p.id,
      provider: external,
      op: "set_value",
      params: { key: "k", value: 1 },
      sleep: noSleep,
    }).catch((e: unknown) => e as ExecutionRefused);
    expect(refused).toMatchObject({ code: "real_writes_off" });
    expect((refused as Error).message).toMatch(
      /is switched off for now\. Nothing was sent; this stays approved/,
    );
    expect(touched).toBe(0);
    expect(await db.select().from(executions).where(eq(executions.proposal_id, p.id))).toEqual([]);
    const [prop] = await db.select().from(proposals).where(eq(proposals.id, p.id));
    expect(prop?.status).toBe("approved");

    // The fixture, gate off, runs as it always has.
    expect((await run(p.id)).status).toBe("succeeded");

    process.env.SESSION_D_REAL_WRITES = "on";
    // Architecture-v2 D5: an external capability also needs a live write
    // consent (ComplianceGate) — the platform's own yes, recorded.
    await connectForExecution({
      accountId: s.account_id,
      provider: "fixture",
      secret: "fixture-write-token",
      verify: async () => ({ granted_scopes: expectedExecutionScopes("fixture") }),
    });
    const q = await approved(s);
    const done = await executeProposal({
      proposalId: q.id,
      provider: external,
      op: "set_value",
      params: { key: "k", value: 1 },
      sleep: noSleep,
    });
    expect(done.status).toBe("succeeded");
  });

  it("a pre-flight refusal leaves no execution row and the proposal approved; null goes ahead", async () => {
    const s = await fresh();
    const deferring = {
      ...fixtureExecutor,
      preflight: async () => ({ code: "deferred" as const, message: "not now" }),
    };
    const p = await approved(s);
    await expect(
      executeProposal({
        proposalId: p.id,
        provider: deferring,
        op: "set_value",
        params: { key: "k", value: 1 },
        sleep: noSleep,
      }),
    ).rejects.toMatchObject({ code: "deferred", message: "not now" });
    expect(await db.select().from(executions).where(eq(executions.proposal_id, p.id))).toEqual([]);
    const ahead = { ...fixtureExecutor, preflight: async () => null };
    const done = await executeProposal({
      proposalId: p.id,
      provider: ahead,
      op: "set_value",
      params: { key: "k", value: 2 },
      sleep: noSleep,
    });
    expect(done.status).toBe("succeeded");
  });
});

describe("P3-11 — the rollback store (rule 16)", () => {
  it("captures the undo BEFORE executing and restores the previous value months later", async () => {
    const s = await fresh();
    const seed = await approved(s);
    await run(seed.id, { key: "price", value: "old" });

    const p = await approved(s);
    const done = await run(p.id, { key: "price", value: "new" });
    expect(fixtureRead(s.profile_id, "price")).toBe("new");
    expect(done.undo_payload).toMatchObject({ key: "price", previous: "old" });

    const undone = await undoExecution({
      executionId: done.id,
      provider: fixtureExecutor,
      userId: s.user_id,
    });
    expect(undone.status).toBe("undone");
    expect(fixtureRead(s.profile_id, "price")).toBe("old");

    await expect(
      undoExecution({ executionId: done.id, provider: fixtureExecutor, userId: s.user_id }),
    ).rejects.toThrow(/already undone/);
  });

  it("P3-20a: undo resolves the provider from the execution row itself, and refuses a mismatched one", async () => {
    const s = await fresh();
    const p = await approved(s);
    const done = await run(p.id, { key: "colour", value: "ember" });
    expect(done.provider).toBe("fixture");

    // The wrong provider is refused by name — never trusted over the row.
    await expect(
      undoExecution({
        executionId: done.id,
        provider: { ...fixtureExecutor, id: "fixture_site" },
        userId: s.user_id,
      }),
    ).rejects.toMatchObject({ code: "not_undoable", status: 422 });
    expect(fixtureRead(s.profile_id, "colour")).toBe("ember");

    // No provider passed: resolved from executions.provider.
    const undone = await undoExecution({ executionId: done.id, userId: s.user_id });
    expect(undone.status).toBe("undone");
    expect(fixtureRead(s.profile_id, "colour")).toBeUndefined();
  });

  it("an op with no undo must have been labelled 'hard' before approval — else it never runs", async () => {
    const s = await fresh();
    const lied = await approved(s, { level: "easy" });
    await expect(
      executeProposal({
        proposalId: lied.id,
        provider: fixtureExecutor,
        op: "append_note",
        params: { note: "x" },
        sleep: noSleep,
      }),
    ).rejects.toMatchObject({ code: "reversibility_lie" });
    expect(fixtureNotes(s.profile_id)).toEqual([]);

    const honest = await approved(s, { level: "hard" });
    const done = await executeProposal({
      proposalId: honest.id,
      provider: fixtureExecutor,
      op: "append_note",
      params: { note: "x" },
      sleep: noSleep,
    });
    expect(done.status).toBe("succeeded");
    await expect(
      undoExecution({ executionId: done.id, provider: fixtureExecutor, userId: s.user_id }),
    ).rejects.toMatchObject({ code: "not_undoable" });
  });
});

describe("P3-12 — the emergency stop (rule 15)", () => {
  it("halted before start: nothing moves until resume", async () => {
    const s = await fresh();
    const p = await approved(s);
    await haltExecutions({ accountId: s.account_id, userId: s.user_id, reason: "test" });
    await expect(run(p.id)).rejects.toMatchObject({ code: "halted" });
    expect(fixtureExecuteCalls()).toBe(0);

    await resumeExecutions(s.account_id);
    const done = await run(p.id);
    expect(done.status).toBe("succeeded");
  });

  it("the stop reports its own state — who stopped it, when, and why", async () => {
    const s = await fresh();
    expect(await haltState(s.account_id)).toMatchObject({ halted: false, halted_at: null });

    await haltExecutions({
      accountId: s.account_id,
      userId: s.user_id,
      reason: "prices look wrong",
    });
    const halted = await haltState(s.account_id);
    expect(halted.halted).toBe(true);
    expect(halted.halted_by).toBe(s.user_id);
    expect(halted.reason).toBe("prices look wrong");
    expect(halted.halted_at).not.toBeNull();

    // Stopping twice keeps the FIRST stop's record — the original
    // reason and moment survive a panicked second click.
    await haltExecutions({ accountId: s.account_id, userId: null, reason: "again" });
    const again = await haltState(s.account_id);
    expect(again.reason).toBe("prices look wrong");
    expect(again.halted_at).toBe(halted.halted_at);

    await resumeExecutions(s.account_id);
    expect(await haltState(s.account_id)).toMatchObject({ halted: false, reason: null });
  });

  // I-52d (owner, 2026-11-01): who stopped and who started again, on the append-only log.
  it("the stop and its release go on the decision log with the person, once each", async () => {
    const s = await fresh();
    const stops = () =>
      db
        .select()
        .from(decisionLog)
        .where(
          and(
            eq(decisionLog.profile_id, s.profile_id),
            inArray(decisionLog.kind, ["stop", "stop_release"]),
          ),
        )
        .orderBy(asc(decisionLog.at));
    await haltExecutions({
      accountId: s.account_id,
      userId: s.user_id,
      reason: "prices look wrong",
    });
    // A second press while stopped changes nothing, so it logs nothing.
    await haltExecutions({ accountId: s.account_id, userId: null, reason: "again" });
    let rows = await stops();
    expect(rows.map((r) => [r.kind, r.user_id, r.actor])).toEqual([["stop", s.user_id, "owner"]]);
    expect(rows[0]!.ref_id.startsWith(`${s.account_id}@`)).toBe(true);
    expect(rows[0]!.payload_hash).toMatch(/^[0-9a-f]{64}$/);

    await resumeExecutions(s.account_id, s.user_id);
    rows = await stops();
    expect(rows.map((r) => [r.kind, r.user_id])).toEqual([
      ["stop", s.user_id],
      ["stop_release", s.user_id],
    ]);
    // The release names the very stop it ended.
    expect(rows[1]!.ref_id).toBe(rows[0]!.ref_id);
    // Releasing with nothing stopped logs nothing.
    await resumeExecutions(s.account_id, s.user_id);
    expect(await stops()).toHaveLength(2);

    // A browser with no sign-in may always stop: logged as the system, no person.
    await haltExecutions({ accountId: s.account_id, reason: "unsigned" });
    rows = await stops();
    expect(rows[2]).toMatchObject({ kind: "stop", user_id: null, actor: "system" });
    await resumeExecutions(s.account_id, s.user_id);
  });

  it("halted MID-FLIGHT: the stop lands between attempts and the loop dies", async () => {
    const s = await fresh();
    const p = await approved(s);
    fixtureFailNextAttempts(1);
    // The injectable backoff is where the halt lands "while in flight".
    const haltDuringBackoff = async () => {
      await haltExecutions({ accountId: s.account_id, reason: "mid-flight test" });
    };
    await expect(
      executeProposal({
        proposalId: p.id,
        provider: fixtureExecutor,
        op: "set_value",
        params: { key: "k", value: "v" },
        sleep: haltDuringBackoff,
      }),
    ).rejects.toMatchObject({ code: "halted" });
    expect(fixtureExecuteCalls()).toBe(1); // attempt two never ran
    const [row] = await db.select().from(executions).where(eq(executions.proposal_id, p.id));
    expect(row?.status).toBe("failed");
    expect(row?.error).toContain("halted");
    await resumeExecutions(s.account_id);
  });
});

describe("TASKS-TEDI 187 — a rule typed after the yes (guard 2a)", () => {
  const says = (limits: { code: string; quote: string }[]) => {
    let calls = 0;
    const llm = async () => {
      calls += 1;
      return { text: JSON.stringify({ limits }), calls: [] };
    };
    return { llm, calls: () => calls };
  };
  const rule = async (profileId: string, text: string, at = Date.now()) => {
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
  const go = (proposalId: string, limitLlm?: LimitLlm) =>
    executeProposal({
      proposalId,
      provider: fixtureExecutor,
      op: "set_value",
      params: { key: "k", value: "new" },
      sleep: noSleep,
      ...(limitLlm ? { limitLlm } : {}),
    });
  const discount = async (s: { profile_id: string; user_id: string }) => {
    const row = await createProposal({
      profile_id: s.profile_id,
      module: "diagnosis",
      action: { kind: "discount_or_promotion", summary: "10% off for a week" },
      scenario,
      reversibility: { level: "easy", if_you_change_your_mind: "n/a" },
      expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    });
    return approveProposal({ proposalId: row.id, userId: s.user_id });
  };
  const stored = async (id: string) =>
    (await db.select().from(proposals).where(eq(proposals.id, id)))[0]!;

  it("one that rules the action out blocks it, and nothing is sent", async () => {
    const s = await fresh();
    const p = await discount(s);
    await rule(s.profile_id, "No discounts any more.");
    const read = says([{ code: "no_discounts", quote: "No discounts any more." }]);
    await expect(go(p.id, read.llm)).rejects.toThrow(
      /No discounts any more” rules this out\. I didn't do it/,
    );
    expect(fixtureExecuteCalls()).toBe(0);
    const row = await stored(p.id);
    expect(row.status).toBe("blocked");
    expect(row.decided_by).toBeNull();
    const told = await db
      .select()
      .from(watchActivity)
      .where(eq(watchActivity.profile_id, s.profile_id));
    expect(told.map((t) => t.kind)).toEqual(["held_by_rule"]);
    // Blocked for good: the next run says so, and reads nothing again.
    await expect(go(p.id, read.llm)).rejects.toThrow(/blocked/);
    expect(read.calls()).toBe(1);
  });

  it("a price cut is held against a new limit by how deep it is", async () => {
    const s = await fresh();
    const cut = (after: number) => ({
      kind: "discount_or_promotion" as const,
      detail: {
        before: { amount_minor: 1_000, currency: "EUR" },
        after: { amount_minor: after, currency: "EUR" },
      },
    });
    expect(cutPercent(cut(800))).toBe(20);
    expect(cutPercent({ kind: "operations_change" })).toBeUndefined();
    const make = async (after: number) => {
      const row = await createProposal({
        profile_id: s.profile_id,
        module: "diagnosis",
        action: { ...cut(after), summary: "a price cut" },
        scenario,
        reversibility: { level: "easy", if_you_change_your_mind: "n/a" },
        expires_at: new Date(Date.now() + 86_400_000).toISOString(),
      });
      return approveProposal({ proposalId: row.id, userId: s.user_id });
    };
    const [small, deep] = [await make(900), await make(600)];
    await rule(s.profile_id, "Never more than 20% off.");
    const read = says([{ code: "no_discounts", quote: "Never more than 20% off." }]);
    await expect(go(deep.id, read.llm)).rejects.toThrow(/rules this out/);
    expect(await heldByNewRule(await stored(small.id), new Date(), read.llm)).toBeNull();
  });

  it("one only the owner can weigh goes onto the card; their new yes lets it run", async () => {
    const s = await fresh();
    const p = await approved(s);
    await rule(s.profile_id, "Ask my sister first.");
    const read = says([{ code: "other", quote: "Ask my sister first." }]);
    await expect(go(p.id, read.llm)).rejects.toThrow(/it waits for your yes again/);
    const row = await stored(p.id);
    expect(row.status).toBe("pending");
    expect(rulesToWeigh(row.action)).toEqual(["Ask my sister first."]);
    expect(fixtureExecuteCalls()).toBe(0);

    await approveProposal({ proposalId: p.id, userId: s.user_id });
    expect((await go(p.id, read.llm)).status).toBe("succeeded");
    expect(fixtureExecuteCalls()).toBe(1);
  });

  it("a rule already there when it was proposed asks nothing again", async () => {
    const s = await fresh();
    await rule(s.profile_id, "Never sound corporate.", Date.now() - 60_000);
    const read = says([{ code: "other", quote: "Never sound corporate." }]);
    await ensureHardLimits(s.profile_id, read.llm);
    const p = await approved(s);
    expect(rulesToWeigh(p.action)).toEqual(["Never sound corporate."]);
    expect((await go(p.id, read.llm)).status).toBe("succeeded");
    expect(read.calls()).toBe(1);
  });

  it("the old rule kept in the new answer is not asked again; only what is new counts", async () => {
    const s = await fresh();
    await rule(s.profile_id, "Never sound corporate.", Date.now() - 60_000);
    await ensureHardLimits(
      s.profile_id,
      says([{ code: "other", quote: "Never sound corporate." }]).llm,
    );
    const p = await approved(s);
    await rule(s.profile_id, "Never sound corporate. No discounts.");
    const read = says([
      { code: "other", quote: "Never sound corporate." },
      { code: "no_discounts", quote: "No discounts." },
    ]);
    // The new half is about discounts, and this changes none.
    expect((await go(p.id, read.llm)).status).toBe("succeeded");
  });

  it("a new rule that can't be read sends nothing and leaves the yes as it was", async () => {
    const s = await fresh();
    const p = await approved(s);
    await rule(s.profile_id, "No discounts any more.");
    const down = async () => {
      throw new Error("no answer");
    };
    await expect(go(p.id, down)).rejects.toMatchObject({ code: "deferred" });
    expect(fixtureExecuteCalls()).toBe(0);
    expect((await stored(p.id)).status).toBe("approved");
  });

  it("a rule whose words are part of a longer one they saw is still news", async () => {
    const s = await fresh();
    const [seen, now] = ["Ask my sister first about Mondays.", "Ask my sister first."];
    await rule(s.profile_id, seen, Date.now() - 60_000);
    await ensureHardLimits(s.profile_id, says([{ code: "other", quote: seen }]).llm);
    const p = await approved(s);
    await rule(s.profile_id, now);
    await expect(go(p.id, says([{ code: "other", quote: now }]).llm)).rejects.toThrow(
      /Ask my sister first” wasn't on this/,
    );
    expect(rulesToWeigh((await stored(p.id)).action)).toEqual([now]);
  });

  it("so is the same rule with another number in it", async () => {
    const s = await fresh();
    await rule(s.profile_id, "Ask me above 50%.", Date.now() - 60_000);
    await ensureHardLimits(s.profile_id, says([{ code: "other", quote: "Ask me above 50%." }]).llm);
    const p = await approved(s);
    await rule(s.profile_id, "Ask me above 5%.");
    await expect(
      go(p.id, says([{ code: "other", quote: "Ask me above 5%." }]).llm),
    ).rejects.toThrow(/Ask me above 5%” wasn't on this/);
  });

  it("two runs at once: neither goes out, and the owner is told once", async () => {
    const s = await fresh();
    const p = await approved(s);
    await rule(s.profile_id, "Ask my sister first.");
    const { llm } = says([{ code: "other", quote: "Ask my sister first." }]);
    await ensureHardLimits(s.profile_id, llm);
    const ran = await Promise.allSettled([go(p.id, llm), go(p.id, llm), go(p.id, llm)]);
    expect(ran.map((r) => r.status)).toEqual(["rejected", "rejected", "rejected"]);
    expect(fixtureExecuteCalls()).toBe(0);
    expect((await stored(p.id)).status).toBe("pending");
    const told = await db
      .select()
      .from(watchActivity)
      .where(eq(watchActivity.profile_id, s.profile_id));
    expect(told.map((t) => t.kind)).toEqual(["held_by_rule"]);
  });

  it("after a run that began, it never says nothing went out", async () => {
    const s = await fresh();
    const p = await approved(s);
    fixtureFailNextAttempts(99);
    await go(p.id).catch(() => undefined);
    expect(fixtureExecuteCalls()).toBeGreaterThan(0);
    await rule(s.profile_id, "Ask my sister first.");
    const held = await heldByNewRule(
      await stored(p.id),
      new Date(),
      says([{ code: "other", quote: "Ask my sister first." }]).llm,
    );
    expect(held).toMatch(/so I stopped\. Anything that had already gone out stays as it is/);
    expect(held).not.toMatch(/didn't do it|nothing/i);
  });

  it("an undo that starts an ad again is refused by 'no ads', and runs without that rule", async () => {
    const raising = { ...fixtureExecutor, undoRaisesSpend: () => true };
    for (const ruled of [true, false]) {
      const s = await fresh();
      const done = await run((await approved(s)).id);
      if (ruled) {
        await rule(s.profile_id, "No ads.");
        await ensureHardLimits(s.profile_id, says([{ code: "no_paid_ads", quote: "No ads." }]).llm);
      }
      const undo = undoExecution({ executionId: done.id, provider: raising, userId: s.user_id });
      if (ruled)
        await expect(undo).rejects.toThrow(/Your rule “No ads” rules out putting this ad back/);
      else expect((await undo).status).toBe("undone");
    }
  });
});
