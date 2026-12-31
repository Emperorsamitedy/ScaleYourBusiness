// A finished interview still offers what was left out of its lists
// (TASKS-TEDI 46, 54, 55), against the database: counted on the closing card,
// asked once each by its button, and counted the same on the report.

import "dotenv/config";
import { and, eq, isNull } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) as string } : undefined),
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
    has: (name: string) => jar.has(name),
    set: () => undefined,
    delete: () => undefined,
  }),
  headers: async () => new Headers(),
}));

const { db } = await import("../../db");
const { accounts, businessProfiles, costItems, fieldRecords, intakeEvents, offers } =
  await import("../../db/schema");
const { answerName, closingOf } = await import("../../components/intake/record");
const { INTAKE_COOKIE, signProfileCookie } = await import("../auth/access");
const { loadBank } = await import("../bank/loader");
const { createField } = await import("../core/field");
const { fieldId } = await import("../core/ids");
const { isoDateTime } = await import("../core/iso");
const { writeField } = await import("../profile/field-store");
const { applicableQuestions } = await import("../resolver/applicability");
const { gapCell } = await import("./basis");
const { bootstrapIntake, getIntakeState, leftOpenOf, parseAgain, submitAnswer, submitEntities } =
  await import("./service");
const { GET } = await import("../../app/api/report/route");

const created: { account_id: string; profile_id: string }[] = [];

beforeAll(async () => {
  process.env.INTERVIEWER_MODE = "deterministic";
  await loadBank("specs/question-bank-v1.json");
});
afterAll(async () => {
  for (const s of created) {
    await db.delete(fieldRecords).where(eq(fieldRecords.profile_id, s.profile_id));
    await db.delete(offers).where(eq(offers.profile_id, s.profile_id));
    await db.delete(costItems).where(eq(costItems.profile_id, s.profile_id));
    await db.delete(intakeEvents).where(eq(intakeEvents.profile_id, s.profile_id));
    await db.delete(businessProfiles).where(eq(businessProfiles.id, s.profile_id));
    await db.delete(accounts).where(eq(accounts.id, s.account_id));
  }
});

type Session = { account_id: string; profile_id: string };
const HOUR_AGO = () => isoDateTime(new Date(Date.now() - 3_600_000).toISOString());

const put = (s: Session, key: string, status: "answered" | "skipped") => {
  const at = HOUR_AGO();
  return writeField(
    s.profile_id,
    createField<unknown>({
      id: fieldId(key),
      value: status === "answered" ? "given" : null,
      status,
      confidence: status === "answered" ? 0.75 : 0,
      source: { kind: "owner_input" },
      observed_at: at,
      recorded_at: at,
    }),
  );
};
const statusOf = async (s: Session, key: string) =>
  (
    await db
      .select({ status: fieldRecords.status })
      .from(fieldRecords)
      .where(
        and(
          eq(fieldRecords.profile_id, s.profile_id),
          eq(fieldRecords.field_key, key),
          isNull(fieldRecords.superseded_at),
        ),
      )
  )[0]?.status;

/** One product with three details not given, one monthly cost, every other question answered but `skipped`. */
async function finished(skipped: readonly string[] = []) {
  const s = await bootstrapIntake({ currency: "EUR" });
  created.push(s);
  const saved = await submitEntities(s.account_id, s.profile_id, "3.1", [
    {
      name: "Mug",
      kind: gapCell("skipped"),
      price: { amount_major: 24 },
      cost_to_deliver: gapCell("skipped"),
      volume_period: gapCell("unknown"),
    },
  ]);
  await submitEntities(s.account_id, s.profile_id, "5.1", [
    {
      category: "rent",
      amount: { amount_major: 400 },
      cadence: "monthly",
      share_of_sale: gapCell("skipped"),
    },
  ]);
  const had = new Set(["3.1", "5.1"]);
  for (;;) {
    const next = (await applicableQuestions(s.profile_id)).filter((q) => !had.has(q.id));
    if (next.length === 0) break;
    for (const q of next) {
      had.add(q.id);
      await put(s, q.writes_to, skipped.includes(q.id) ? "skipped" : "answered");
    }
  }
  const fields = Object.fromEntries(saved.left_out!.map((f) => [f.id.split(".")[2]!, f.id]));
  return { ...s, kept_list: saved.kept_list, fields };
}
const read = (s: Session, since?: string, section?: "offers") =>
  getIntakeState(s.account_id, s.profile_id, undefined, section, "en", { since });

describe("a finished interview with details left out of its lists", () => {
  it("counts them on the closing card, and the button goes through every one, once", async () => {
    const s = await finished();
    const card = await read(s);
    expect(card.done).toBe(true);
    // A rent given as an amount needs no share of each sale: that one isn't wanted.
    expect(card.readout).toMatchObject({
      skipped: 0,
      unknown: 0,
      not_asked: 0,
      details: { skipped: 2, unknown: 1 },
      interview_done: true,
      keep_answering: null,
    });
    const closing = closingOf(card.readout!);
    expect(closing).toMatchObject({ enough: true, count: 3, kind: "skippedUnsure" });
    expect(closing.acts[0]).toBe("questions");

    const since = parseAgain("start");
    let state = await read(s, since);
    const met: string[] = [];
    while (state.question && met.length < 10) {
      const { id } = state.question;
      met.push(id);
      expect(state.again?.left).toBe(4 - met.length);
      const action =
        id === s.fields.kind
          ? ({ kind: "value", wire: "service" } as const)
          : ({ kind: "skip" } as const);
      state = (
        await submitAnswer(s.account_id, s.profile_id, id, action, undefined, "en", { since })
      ).state;
    }
    expect(met).toEqual([s.fields.kind, s.fields.cost_to_deliver, s.fields.volume_period]);
    expect(state.done).toBe(true);
    // Passing over "not sure" again leaves it one; the answered one is gone from the count.
    expect(state.readout!.details).toEqual({ skipped: 1, unknown: 1 });
  });

  it("stops offering them once each was come back to and is still not sure", async () => {
    const s = await finished();
    const unsure = async (fields: readonly string[]) => {
      for (const f of fields) {
        await submitAnswer(s.account_id, s.profile_id, s.fields[f]!, { kind: "unknown" });
      }
      return (await read(s)).readout!;
    };
    // The first "not sure" for two of them: they may still be thought about.
    const once = await unsure(["kind", "cost_to_deliver"]);
    expect([once.details.unknown, once.settled]).toEqual([3, false]);
    expect(closingOf(once).acts[0]).toBe("questions");
    const again = await unsure(["kind", "cost_to_deliver", "volume_period"]);
    expect([again.details.unknown, again.settled]).toEqual([3, true]);
    expect(closingOf(again).acts).not.toContain("questions");
    expect((await leftOpenOf(s.account_id, s.profile_id)).settled).toBe(true);
    // Fails: one of them skipped again is open again.
    await submitAnswer(s.account_id, s.profile_id, s.fields.kind!, {
      kind: "value",
      wire: "service",
    });
    expect((await read(s)).readout!.settled).toBe(true);
  });

  it("is the same count on the report's button, by the same name", async () => {
    const s = await finished(["1.3"]);
    const { readout } = await read(s);
    const open = await leftOpenOf(s.account_id, s.profile_id);
    expect(answerName(open)).toEqual(answerName(readout!));
    expect(answerName(open).count).toBe(4);
    jar.clear();
    jar.set(INTAKE_COOKIE, signProfileCookie(s.profile_id));
    const res = await GET();
    expect(res.status).toBe(404);
    expect(((await res.json()) as { open: unknown }).open).toEqual(open);
  });

  it("keeps the part open to be chosen while one is skipped, and asks it there", async () => {
    const s = await finished();
    const offersOf = (state: Awaited<ReturnType<typeof read>>) =>
      state.areas.find((a) => a.section === "offers");
    expect(offersOf(await read(s))).toMatchObject({
      status: "in_progress",
      skipped: 2,
      open: 0,
    });
    const chosen = await read(s, undefined, "offers");
    expect(chosen.question?.id).toBe(s.fields.kind);
    expect(offersOf(chosen)?.bars.filter((b) => b === "current")).toHaveLength(1);
    // Fails: with only a "not sure" left the part is done, as with any question.
    for (const f of ["kind", "cost_to_deliver"]) {
      await submitAnswer(s.account_id, s.profile_id, s.fields[f]!, { kind: "unknown" });
    }
    expect(offersOf(await read(s))).toMatchObject({ status: "completed", skipped: 0 });
  });

  it("in a part the person chose, one just left out is passed over, as a skipped question is", async () => {
    const s = await bootstrapIntake({ currency: "EUR" });
    created.push(s);
    expect((await read(s, undefined, "offers")).question?.id).toBe("3.1");
    const send = (
      s: Session,
      list: string,
      row: Record<string, unknown>,
      part: "offers" | "costs",
    ) => submitEntities(s.account_id, s.profile_id, list, [row], part);
    const mug = { name: "Mug", cost_to_deliver: gapCell("skipped") };
    const saved = await send(s, "3.1", mug, "offers");
    const cost = saved.left_out![0]!.id;
    expect(cost).toMatch(/\.cost_to_deliver$/);
    expect(saved.state.question?.id).toBeTruthy();
    expect(saved.state.question?.id).not.toBe(cost);
    // Choosing the part again later asks it.
    expect((await read(s, undefined, "offers")).question?.id).toBe(cost);

    // With everything else answered the interview is done, not back at the field.
    const other = "5.3c";
    const f = await finished(["5.2", other]);
    const pots = { category: "packaging", cadence: gapCell("skipped") };
    expect((await send(f, "5.2", pots, "costs")).state.done).toBe(true);
    // Fails: "not sure" is an answer, so the part goes on to what was skipped in it earlier.
    const g = await finished(["5.2", other]);
    const unsure = { category: "packaging", cadence: gapCell("unknown") };
    expect((await send(g, "5.2", unsure, "costs")).state.question?.id).toBe(other);
  });

  it("an answer taken back and not given again is asked next, not lost", async () => {
    const s = await finished();
    const cost = s.fields.cost_to_deliver!;
    await submitAnswer(s.account_id, s.profile_id, cost, {
      kind: "value",
      wire: { amount_major: 9.5 },
    });
    await submitAnswer(s.account_id, s.profile_id, cost, { kind: "reopen", reason: "it rose" });
    // The page is closed here, and opened again.
    const back = await read(s);
    expect(back.done).toBe(false);
    expect(back.question?.id).toBe(cost);
    const after = await submitAnswer(s.account_id, s.profile_id, cost, { kind: "skip" });
    expect(after.state.done).toBe(true);
    expect(after.state.readout!.details.skipped).toBe(2);
  });

  it("the list itself can't be taken back, so its rows and left-out fields stay", async () => {
    const s = await finished();
    expect(s.kept_list).toBe(true);
    await expect(
      submitAnswer(s.account_id, s.profile_id, "3.1", { kind: "reopen", reason: "one is wrong" }),
    ).rejects.toMatchObject({ status: 409, code: "no_answer_to_reopen" });
    expect(await statusOf(s, "offers")).toBe("answered");
    const asked = await getIntakeState(s.account_id, s.profile_id, s.fields.kind);
    expect(asked.question?.id).toBe(s.fields.kind);
    // Passes: a cost list comes back when it is taken back, so that one may be.
    const again = await submitAnswer(s.account_id, s.profile_id, "5.1", {
      kind: "reopen",
      reason: "the rent went up",
    });
    expect(again.state.question?.id).toBe("5.1");
  });
});

describe("a core question skipped with little else open", () => {
  it("is not a complete interview, as Getting started says too", async () => {
    const core = "1.3";
    const s = await finished([core]);
    const q = (await applicableQuestions(s.profile_id)).find((x) => x.id === core)!;
    expect(q.priority).toBe("core");
    const { readout } = await read(s);
    expect(readout).toMatchObject({
      keep_answering: null,
      interview_done: false,
      core_open: 1,
      next: "interview",
    });
    expect(closingOf(readout!)).toMatchObject({ enough: false, coreOpen: 1 });
    // Answered, it is complete on both.
    const after = await submitAnswer(s.account_id, s.profile_id, core, {
      kind: "value",
      wire: "Handmade mugs, sold online",
    });
    expect(closingOf(after.state.readout!)).toMatchObject({ enough: true, coreOpen: null });
    expect(after.state.readout!.next).toBe("diagnosis");
  });
});

describe("“not sure” typed in a row's text box", () => {
  it("is recorded as not known; the row's first field keeps its words", async () => {
    const s = await bootstrapIntake({ currency: "EUR" });
    created.push(s);
    await submitEntities(s.account_id, s.profile_id, "3.1", [
      { name: "Unknown", description: "nem tudom" },
      { name: "Mug", description: "A mug, not sure which glaze" },
    ]);
    const rows = await db
      .select({ key: fieldRecords.field_key, status: fieldRecords.status })
      .from(fieldRecords)
      .where(eq(fieldRecords.profile_id, s.profile_id));
    const of = (field: string) =>
      rows
        .filter((r) => r.key.endsWith(`.${field}`))
        .map((r) => r.status)
        .sort();
    expect(of("description")).toEqual(["answered", "unknown"]);
    expect(of("name")).toEqual(["answered", "answered"]);
  });
});
