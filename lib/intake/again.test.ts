// Going back through what was left open (item 62). A finished interview with
// thirty "I don't know"s was a dead end: nothing asked them again. The person's
// own press now does, each question once, and it always ends. In "llm" mode
// with the interviewer mocked, because no model may be asked which is next.

import "dotenv/config";
import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const pickNextQuestion = vi.hoisted(() => vi.fn());
vi.mock("../interviewer/interviewer", () => ({ pickNextQuestion }));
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
const { accounts, businessProfiles, costItems, fieldRecords, intakeEvents, rateLimits } =
  await import("../../db/schema");
const { loadBank } = await import("../bank/loader");
const { createField } = await import("../core/field");
const { fieldId } = await import("../core/ids");
const { isoDateTime } = await import("../core/iso");
const { writeField } = await import("../profile/field-store");
const { applicableQuestions } = await import("../resolver/applicability");
const { INTAKE_COOKIE, signProfileCookie } = await import("../auth/access");
const {
  bootstrapIntake,
  getIntakeState,
  parseAgain,
  PICKS_PER_DAY,
  submitAnswer,
  submitEntities,
  wakeInterviewer,
} = await import("./service");
const { GET, PUT } = await import("../../app/api/intake/route");

const created: { account_id: string; profile_id: string }[] = [];

beforeAll(async () => {
  await loadBank("specs/question-bank-v1.json");
});
beforeEach(() => {
  vi.stubEnv("INTERVIEWER_MODE", "llm");
  wakeInterviewer();
  pickNextQuestion.mockReset();
  pickNextQuestion.mockResolvedValue(null);
});
afterAll(async () => {
  vi.unstubAllEnvs();
  for (const s of created) {
    await db.delete(fieldRecords).where(eq(fieldRecords.profile_id, s.profile_id));
    await db.delete(costItems).where(eq(costItems.profile_id, s.profile_id));
    await db.delete(intakeEvents).where(eq(intakeEvents.profile_id, s.profile_id));
    await db.delete(businessProfiles).where(eq(businessProfiles.id, s.profile_id));
    await db.delete(accounts).where(eq(accounts.id, s.account_id));
  }
});

/** A finished interview: 1.1 answered, the rest "I don't know" with every third one skipped. */
async function finished() {
  const s = await bootstrapIntake();
  created.push(s);
  const at = isoDateTime(new Date(Date.now() - 3_600_000).toISOString());
  const gaps: { id: string; key: string; status: "unknown" | "skipped" }[] = [];
  // Answering nothing opens no branch, so one pass over the applicable questions meets them all.
  for (const [i, q] of (await applicableQuestions(s.profile_id)).entries()) {
    const status = q.id === "1.1" ? "answered" : i % 3 === 0 ? "skipped" : "unknown";
    if (status !== "answered") gaps.push({ id: q.id, key: q.writes_to, status });
    await writeField(
      s.profile_id,
      createField<unknown>({
        id: fieldId(q.writes_to),
        value: status === "answered" ? "Fernhill Ceramics" : null,
        status,
        confidence: status === "answered" ? 0.75 : 0,
        source: { kind: "owner_input" },
        observed_at: at,
        recorded_at: at,
      }),
    );
  }
  // It can close one, though: what sets a business apart left unknown leaves no proof of it to ask for.
  const open = new Set((await applicableQuestions(s.profile_id)).map((q) => q.id));
  return { ...s, gaps: gaps.filter((g) => open.has(g.id)) };
}

describe("what the interviewer may cost in a day", () => {
  it("asks the list's next question past a business's own limit, and pays for nothing", async () => {
    const s = await begun();
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    const day = 86_400_000;
    const key = `interviewer:${s.profile_id}:${day}`;
    await db
      .insert(rateLimits)
      .values({ key, window_start: Math.floor(Date.now() / day) * day, count: PICKS_PER_DAY });
    const state = await getIntakeState(s.account_id, s.profile_id);
    await db.delete(rateLimits).where(eq(rateLimits.key, key));
    expect(state.question).not.toBeNull();
    expect(pickNextQuestion).not.toHaveBeenCalled();
    expect(warned.mock.calls.flat().join()).toContain("interviewer_capped");
    warned.mockRestore();
  });
});

/** An interview with one answer given: from there the interviewer picks. */
async function begun() {
  const s = await bootstrapIntake();
  created.push(s);
  const at = isoDateTime(new Date().toISOString());
  await writeField(
    s.profile_id,
    createField<unknown>({
      id: fieldId("identity.legal_name"),
      value: "Fernhill Ceramics",
      status: "answered",
      confidence: 0.75,
      source: { kind: "owner_input" },
      observed_at: at,
      recorded_at: at,
    }),
  );
  return s;
}

describe("when the interviewer can't be reached", () => {
  it("asks the next question on the list, says so in the log, and doesn't call again for it", async () => {
    const s = await begun();
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    pickNextQuestion.mockRejectedValue(new Error("Request timed out."));
    const state = await getIntakeState(s.account_id, s.profile_id);
    expect(state.done).toBe(false);
    expect(state.question).not.toBeNull();
    // Somebody waits at the screen: one call, and not for long.
    expect(pickNextQuestion).toHaveBeenCalledTimes(1);
    expect(pickNextQuestion.mock.calls[0]![0].patience_ms).toBeLessThanOrEqual(15_000);
    expect(logged.mock.calls.flat().join()).toContain("interviewer_unavailable");
    logged.mockRestore();
    const again = await getIntakeState(s.account_id, s.profile_id);
    expect(again.question!.id).toBe(state.question!.id);
    expect(pickNextQuestion).toHaveBeenCalledTimes(1);
    // Nobody waits on a model that just failed somebody else; a minute later it is asked again.
    const other = await begun();
    expect((await getIntakeState(other.account_id, other.profile_id)).question).not.toBeNull();
    expect(pickNextQuestion).toHaveBeenCalledTimes(1);
    wakeInterviewer();
    const third = await begun();
    await getIntakeState(third.account_id, third.profile_id);
    expect(pickNextQuestion).toHaveBeenCalledTimes(2);
  });
});

describe("the finished card", () => {
  it('counts answers, skips and "I don\'t know"s apart, and asks none of them by itself', async () => {
    const s = await finished();
    const state = await getIntakeState(s.account_id, s.profile_id);
    expect(state.done).toBe(true);
    expect(state.question).toBeNull();
    expect(state.again).toBeNull();
    expect(state.readout).toMatchObject({
      answered: 1,
      skipped: s.gaps.filter((g) => g.status === "skipped").length,
      unknown: s.gaps.filter((g) => g.status === "unknown").length,
      not_asked: 0,
    });
    expect(pickNextQuestion).not.toHaveBeenCalled();
  });
});

describe("going back through what is open", () => {
  it(
    "asks every one once, never returns to the card between them, and ends, across a reload",
    { timeout: 180_000 },
    async () => {
      const s = await finished();
      const since = parseAgain("start");
      let state = await getIntakeState(s.account_id, s.profile_id, undefined, undefined, "en", {
        since,
      });
      const met: string[] = [];
      while (state.question) {
        expect(state.done).toBe(false);
        expect(state.again?.since).toBe(since);
        expect(state.again?.left).toBeGreaterThan(0);
        met.push(state.question.id);
        if (met.length > s.gaps.length) break;
        const kind =
          met.length % 2 === 0 || !state.question.allow_unknown
            ? ("skip" as const)
            : ("unknown" as const);
        state = (
          await submitAnswer(
            s.account_id,
            s.profile_id,
            state.question.id,
            { kind },
            undefined,
            "en",
            { since },
          )
        ).state;
        if (met.length === 5) {
          // A reload reads the same moment from the address and carries on.
          const next = state.question?.id;
          state = await getIntakeState(s.account_id, s.profile_id, undefined, undefined, "en", {
            since: parseAgain(since),
          });
          expect(state.question?.id).toBe(next);
        }
      }
      expect(state.done).toBe(true);
      expect(new Set(met).size).toBe(met.length);
      // An "I don't know" on the way can close a question that hung on it: that one need not be met.
      const open = new Set((await applicableQuestions(s.profile_id)).map((q) => q.id));
      const stillOpen = s.gaps.filter((g) => open.has(g.id));
      expect(s.gaps.length - stillOpen.length).toBeLessThan(5);
      expect(stillOpen.map((g) => g.id).filter((id) => !met.includes(id))).toEqual([]);
      expect(met.filter((id) => !s.gaps.some((g) => g.id === id))).toEqual([]);
      // No model was asked, and the two kinds of gap are still two kinds (rule 5).
      expect(pickNextQuestion).not.toHaveBeenCalled();
      expect(state.readout!.skipped + state.readout!.unknown).toBe(stillOpen.length);
      expect(state.readout!.skipped).toBeGreaterThan(0);
      expect(state.readout!.unknown).toBeGreaterThan(0);
      // The same moment again finds nothing: it does not start over by itself.
      const reloaded = await getIntakeState(
        s.account_id,
        s.profile_id,
        undefined,
        undefined,
        "en",
        { since },
      );
      expect(reloaded.done).toBe(true);
    },
  );

  it(
    'skipping past an "I don\'t know" again leaves it one: the profile loses nothing (rule 5)',
    { timeout: 180_000 },
    async () => {
      const s = await finished();
      const measure = async () => {
        const state = await getIntakeState(s.account_id, s.profile_id);
        return {
          completeness: state.readout!.completeness,
          skipped: state.readout!.skipped,
          unknown: state.readout!.unknown,
          core_done: state.progress.core_done,
        };
      };
      const before = await measure();
      const since = parseAgain("start");
      const opts = { since };
      let state = await getIntakeState(
        s.account_id,
        s.profile_id,
        undefined,
        undefined,
        "en",
        opts,
      );
      let met = 0;
      while (state.question && met <= s.gaps.length) {
        met += 1;
        state = (
          await submitAnswer(
            s.account_id,
            s.profile_id,
            state.question.id,
            { kind: "skip" },
            undefined,
            "en",
            opts,
          )
        ).state;
      }
      expect(met).toBe(s.gaps.length);
      expect(before.unknown).toBeGreaterThan(0);
      expect(await measure()).toEqual(before);
    },
  );

  it('an answer on the second pass supersedes the "I don\'t know", which stays in history', async () => {
    const s = await finished();
    const gap = s.gaps.find((g) => g.id === "13.5")!; // a plain text question
    // "Answer now" on a gap reaches an unknown too, and the answer is taken.
    const asked = await getIntakeState(s.account_id, s.profile_id, gap.id);
    expect(asked.question?.id).toBe(gap.id);
    await submitAnswer(s.account_id, s.profile_id, gap.id, {
      kind: "value",
      wire: "We never misstate what is in a product.",
    });
    const rows = (current: boolean) =>
      db
        .select({ status: fieldRecords.status })
        .from(fieldRecords)
        .where(
          and(
            eq(fieldRecords.profile_id, s.profile_id),
            eq(fieldRecords.field_key, gap.key),
            current ? isNull(fieldRecords.superseded_at) : isNotNull(fieldRecords.superseded_at),
          ),
        );
    expect(await rows(true)).toEqual([{ status: "answered" }]);
    expect(await rows(false)).toEqual([{ status: gap.status }]);
    // Fails: once answered it is neither asked again nor overwritten without a reason.
    const again = await getIntakeState(s.account_id, s.profile_id, gap.id, undefined, "en", {
      since: parseAgain("start"),
    });
    expect(again.question?.id).not.toBe(gap.id);
    await expect(
      submitAnswer(s.account_id, s.profile_id, gap.id, { kind: "unknown" }),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('rows for a list first answered "I don\'t know" are taken, and it is not asked again', async () => {
    const s = await finished();
    const since = parseAgain("start");
    await submitEntities(
      s.account_id,
      s.profile_id,
      "5.1",
      [{ category: "rent", label: "Rent", amount: { amount_major: 400 }, cadence: "monthly" }],
      undefined,
      "en",
      { since },
    );
    const [row] = await db
      .select({ status: fieldRecords.status })
      .from(fieldRecords)
      .where(
        and(
          eq(fieldRecords.profile_id, s.profile_id),
          eq(fieldRecords.field_key, "costs.fixed_monthly"),
          isNull(fieldRecords.superseded_at),
        ),
      );
    expect(row?.status).toBe("answered");
    const after = await getIntakeState(s.account_id, s.profile_id, "5.1", undefined, "en", {
      since,
    });
    expect(after.question?.id).not.toBe("5.1");
  });

  it("the route starts it, hands back the moment, and carries it from answer to answer", async () => {
    const s = await finished();
    jar.clear();
    jar.set(INTAKE_COOKIE, signProfileCookie(s.profile_id));
    const read = async (query: string) =>
      (await (
        await GET(new NextRequest(`http://localhost/api/intake?${query}`))
      ).json()) as Awaited<ReturnType<typeof getIntakeState>>;
    const put = async (body: Record<string, unknown>) =>
      (
        (await (
          await PUT(
            new NextRequest("http://localhost/api/intake", {
              method: "PUT",
              body: JSON.stringify(body),
            }),
          )
        ).json()) as { state: Awaited<ReturnType<typeof getIntakeState>> }
      ).state;
    expect((await read("")).done).toBe(true);
    const first = await read("again=start");
    expect(first.question).not.toBeNull();
    const again = first.again!.since;
    const second = await put({ question_id: first.question!.id, action: { kind: "skip" }, again });
    expect(second.question?.id).not.toBe(first.question!.id);
    expect(second.again?.since).toBe(again);
    // Without the moment there is no walk: the card stands.
    const third = await put({ question_id: second.question!.id, action: { kind: "skip" } });
    expect(third.done).toBe(true);
  });

  it("a first interview is untouched: the usual question comes first, with or without it", async () => {
    const s = await bootstrapIntake();
    created.push(s);
    const usual = await getIntakeState(s.account_id, s.profile_id);
    const walking = await getIntakeState(s.account_id, s.profile_id, undefined, undefined, "en", {
      since: parseAgain("start"),
    });
    expect(usual.question?.id).toBe("1.1");
    expect(walking.question?.id).toBe("1.1");
    expect(usual.again).toBeNull();
  });

  it("skipping the last question of a chosen part leaves the part, not the same question again", async () => {
    vi.stubEnv("INTERVIEWER_MODE", "deterministic");
    const s = await bootstrapIntake();
    created.push(s);
    let state = await getIntakeState(s.account_id, s.profile_id, undefined, "channels");
    const met: string[] = [];
    while (state.question?.section === "channels" && met.length < 20) {
      met.push(state.question.id);
      state = (
        await submitAnswer(
          s.account_id,
          s.profile_id,
          state.question.id,
          { kind: "skip" },
          "channels",
        )
      ).state;
    }
    expect(met.length).toBeGreaterThan(0);
    expect(new Set(met).size).toBe(met.length);
  });
});

describe("parseAgain", () => {
  const now = new Date("2026-12-25T12:00:00.000Z");
  it("reads start as now, and a past moment as itself", () => {
    expect(parseAgain("start", now)).toBe("2026-12-25T12:00:00.000Z");
    expect(parseAgain("2026-12-25T11:00:00.000Z", now)).toBe("2026-12-25T11:00:00.000Z");
    expect(parseAgain("2026-12-25T12:00:05.000Z", now)).toBe("2026-12-25T12:00:00.000Z");
  });
  it("fails: nothing, words, a number and a future date are no walk", () => {
    for (const raw of [undefined, null, "", "soon", 7, "2027-12-25T12:00:00.000Z"]) {
      expect(parseAgain(raw, now)).toBeUndefined();
    }
  });
});
