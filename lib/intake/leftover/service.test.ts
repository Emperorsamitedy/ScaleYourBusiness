// The check of the last open questions against a real profile (TASKS-TEDI
// 42): nothing recorded without a press, the same open count everywhere, a
// left-out question that comes back when its fact changes, and one paid
// call for one set of answers.

import "dotenv/config";
import { and, desc, eq, isNull } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "../../../db";
import {
  accounts,
  businessProfiles,
  decisionLog,
  fieldRecords,
  leftoverChecks,
  profileSnapshots,
  questionsLeftOut,
  rateLimits,
  snapshotRecords,
} from "../../../db/schema";
import { loadBank } from "../../bank/loader";
import { createField } from "../../core/field";
import type { FieldStatus } from "../../core/field-status";
import { fieldId } from "../../core/ids";
import { isoDateTime } from "../../core/iso";
import { measuredMetricsFor } from "../../interviewer/first-interview";
import { journeyFacts } from "../../journey/read";
import { buildFactSheet } from "../../profile/factsheet";
import { writeField } from "../../profile/field-store";
import { countOpenQuestions } from "../../profile/open-questions";
import { applicableQuestions, buildConditionContext } from "../../resolver/applicability";
import { getIntakeState } from "../service";
import { MAX_CHECKED } from "./findings";
import type { LeftoverLlm } from "./model";
import {
  checkLeftover,
  CHECKS_PER_DAY,
  leaveOut,
  LeftoverError,
  leftoverView,
  putBack,
  sayYes,
} from "./service";
import type { LeftoverItem } from "./types";

const PROBLEM = "customers.main_problem_solved";
const SAID = "They need a birthday cake. We write to 120 people by email.";
const LIST = { id: "6.4", key: "customers.has_contact_database" };
const LICENCES = { id: "11.1c", key: "legal.required_licences" };
const SOCIAL = { id: "8.1h", key: "marketing.social_accounts" };
const SIZE = { id: "1.6a", key: "identity.size_band" };

async function business(): Promise<{ accountId: string; profileId: string }> {
  const [a] = await db
    .insert(accounts)
    .values({ reporting_currency: "EUR", locale: "en" })
    .returning();
  const [p] = await db
    .insert(businessProfiles)
    .values({ account_id: a!.id, schema_version: "1.0.0" })
    .returning();
  return { accountId: a!.id, profileId: p!.id };
}

async function says(
  profileId: string,
  key: string,
  status: "answered" | "unknown" | "skipped",
  value: unknown = null,
) {
  const at = isoDateTime(new Date().toISOString());
  await writeField(
    profileId,
    createField<unknown>({
      id: fieldId(key),
      value,
      status,
      confidence: status === "answered" ? 0.8 : 0,
      source: { kind: "owner_input" },
      observed_at: at,
      recorded_at: at,
    }),
  );
}

const current = async (profileId: string, key: string) =>
  (
    await db
      .select()
      .from(fieldRecords)
      .where(
        and(
          eq(fieldRecords.profile_id, profileId),
          eq(fieldRecords.field_key, key),
          isNull(fieldRecords.superseded_at),
        ),
      )
  )[0];

/** A model that finds: the contact list answered, licences pointless, socials worth it. */
function finds(cite = SAID): LeftoverLlm {
  return async ({ user }) => {
    const id = (text: string, line = user.split("\n").find((l) => l.includes(text))) =>
      line?.split(" | ")[0] ?? "none";
    const none = {
      codes: [],
      yes_no: null,
      number: null,
      currency: null,
      text: null,
      reason: null,
    };
    const fact = id(cite);
    return {
      text: JSON.stringify({
        questions: [
          {
            ...none,
            question: id("list of customer contacts"),
            outcome: "already_answered",
            facts: [fact],
            yes_no: true,
          },
          { ...none, question: id("licences, permits"), outcome: "does_not_apply", facts: [fact] },
          {
            ...none,
            question: id("social media accounts"),
            outcome: "still_matters",
            facts: [],
            reason: "It shows where people already find you.",
          },
        ],
      }),
      calls: [],
    };
  };
}

describe("the last open questions", () => {
  let me: { accountId: string; profileId: string };
  let other: { accountId: string; profileId: string };
  const made: { accountId: string; profileId: string }[] = [];

  const view = () => leftoverView(me.accountId, me.profileId, "en");
  const item = async (id: string): Promise<LeftoverItem | undefined> =>
    (await view()).items.find((i) => i.question_id === id);
  const token = async (id: string): Promise<string> => {
    const f = (await item(id))?.finding;
    return f && f.kind !== "matters" ? f.token : "none";
  };
  const check = (llm: LeftoverLlm) => checkLeftover({ ...me, locale: "en", llm });

  /** The open count as the bell and menu, Getting started, the fact sheet and the interview give it. */
  async function counts(): Promise<number> {
    const rows = await db
      .select({ key: fieldRecords.field_key, status: fieldRecords.status })
      .from(fieldRecords)
      .where(and(eq(fieldRecords.profile_id, me.profileId), isNull(fieldRecords.superseded_at)));
    const nav = await countOpenQuestions(
      await buildConditionContext(me.profileId),
      new Map(rows.map((r) => [r.key, r.status as FieldStatus])),
      await measuredMetricsFor(me.accountId),
    );
    const sheet = await buildFactSheet(me.profileId);
    const journey = await journeyFacts(me.accountId, me.profileId);
    const readout = (await getIntakeState(me.accountId, me.profileId)).readout;
    expect(sheet.questions.open).toBe(nav);
    expect(sheet.gaps).toHaveLength(nav ?? -1);
    expect(journey.open_questions).toBe(nav);
    expect(readout!.skipped + readout!.not_asked).toBe(nav);
    return nav!;
  }

  beforeAll(async () => {
    await loadBank("specs/question-bank-v1.json");
  });
  afterAll(async () => {
    for (const b of made) {
      const snaps = await db
        .select({ id: profileSnapshots.id })
        .from(profileSnapshots)
        .where(eq(profileSnapshots.profile_id, b.profileId));
      for (const s of snaps)
        await db.delete(snapshotRecords).where(eq(snapshotRecords.snapshot_id, s.id));
      await db.delete(profileSnapshots).where(eq(profileSnapshots.profile_id, b.profileId));
      await db.delete(fieldRecords).where(eq(fieldRecords.profile_id, b.profileId));
      await db.delete(businessProfiles).where(eq(businessProfiles.id, b.profileId));
      await db.delete(accounts).where(eq(accounts.id, b.accountId));
      await db.delete(rateLimits).where(eq(rateLimits.key, `leftover:${b.profileId}:86400000`));
    }
  });

  /** A business with everything said or "I don't know", and four questions skipped. */
  beforeEach(async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await db.delete(rateLimits).where(eq(rateLimits.key, "leftover:all:86400000"));
    me = await business();
    made.push(me);
    await says(me.profileId, "identity.team_size", "answered", 4);
    await says(me.profileId, PROBLEM, "answered", SAID);
    for (const { key } of [LIST, LICENCES, SOCIAL, SIZE]) await says(me.profileId, key, "skipped");
    for (let round = 0; round < 8; round++) {
      const held = new Set(
        (
          await db
            .select({ key: fieldRecords.field_key })
            .from(fieldRecords)
            .where(eq(fieldRecords.profile_id, me.profileId))
        ).map((r) => r.key),
      );
      const fresh = (await applicableQuestions(me.profileId)).filter((q) => !held.has(q.writes_to));
      if (fresh.length === 0) break;
      const at = new Date().toISOString();
      await db.insert(fieldRecords).values(
        [...new Set(fresh.map((q) => q.writes_to))].map((field_key) => ({
          profile_id: me.profileId,
          section: fresh.find((q) => q.writes_to === field_key)!.section,
          field_key,
          value: null,
          status: "unknown" as const,
          confidence: "0",
          source: { kind: "owner_input" },
          observed_at: at,
          recorded_at: at,
        })),
      );
    }
  }, 120_000);

  it("shows what the facts say, and records nothing by checking", async () => {
    const before = await db
      .select()
      .from(fieldRecords)
      .where(eq(fieldRecords.profile_id, me.profileId));
    // Plain code's own answer needs no check at all.
    expect((await item(SIZE.id))?.finding).toMatchObject({
      kind: "answered",
      answer: "A small team",
    });
    expect((await item(LIST.id))?.finding).toBeNull();

    expect(await check(finds())).toBe("checked");
    expect((await item(LIST.id))?.finding).toMatchObject({
      kind: "answered",
      answer: "Yes",
      said: [{ answer: SAID }],
    });
    expect((await item(LICENCES.id))?.finding).toMatchObject({ kind: "settled" });
    expect((await item(SOCIAL.id))?.finding).toEqual({
      kind: "matters",
      reason: "It shows where people already find you.",
    });
    // A reason is only shown in the language it was written in.
    const hu = await leftoverView(me.accountId, me.profileId, "hu-HU");
    expect(JSON.stringify(hu)).not.toContain("It shows where");

    const after = await db
      .select()
      .from(fieldRecords)
      .where(eq(fieldRecords.profile_id, me.profileId));
    expect(after).toHaveLength(before.length);
    expect(await counts()).toBe(4);
  });

  it("records a yes as inferred from the facts it rests on, by the owner", async () => {
    await check(finds());
    await sayYes(me.accountId, me.profileId, LIST.id, await token(LIST.id), "en");
    const row = await current(me.profileId, LIST.key);
    expect(row).toMatchObject({
      status: "inferred",
      value: true,
      source: { kind: "inferred", derived_from: [PROBLEM] },
    });
    // §8.1: the weakest input, less a tenth.
    expect(Number(row!.confidence)).toBeCloseTo(0.72, 5);
    const [log] = await db
      .select()
      .from(decisionLog)
      .where(eq(decisionLog.profile_id, me.profileId))
      .orderBy(desc(decisionLog.at))
      .limit(1);
    expect(log?.actor).toBe("owner");
    expect(await counts()).toBe(await expectOpen());
  });

  /** Skipped or never asked, straight from the records of the questions that apply. */
  async function expectOpen(): Promise<number> {
    const rows = await applicableQuestions(me.profileId);
    let open = 0;
    for (const q of rows) {
      const status = (await current(me.profileId, q.writes_to))?.status;
      if (status === undefined || status === "skipped" || status === "unasked") open++;
    }
    return open;
  }

  it("leaves a question out everywhere at once, keeps the skip, and puts it back", async () => {
    await check(finds());
    await leaveOut(me.accountId, me.profileId, LICENCES.id, await token(LICENCES.id));
    expect(await counts()).toBe(3);
    expect((await current(me.profileId, LICENCES.key))?.status).toBe("skipped");
    const left = await view();
    expect(left.left_out.map((q) => q.question_id)).toEqual([LICENCES.id]);
    expect(left.items.map((i) => i.question_id)).not.toContain(LICENCES.id);

    await putBack(me.profileId, LICENCES.id);
    expect(await counts()).toBe(4);
    expect((await view()).left_out).toEqual([]);
    await expect(putBack(me.profileId, LICENCES.id)).rejects.toBeInstanceOf(LeftoverError);
  });

  it("brings a left-out question back when its fact changes, not when it is said again", async () => {
    await check(finds());
    await leaveOut(me.accountId, me.profileId, LICENCES.id, await token(LICENCES.id));
    await says(me.profileId, PROBLEM, "answered", SAID);
    expect(await counts()).toBe(3);
    await says(me.profileId, PROBLEM, "answered", "They want bread.");
    expect(await counts()).toBe(4);
    // And what the check found is gone with it, until the next one.
    expect((await item(LIST.id))?.finding).toBeNull();
    await expect(check(finds("They want bread."))).resolves.toBe("checked");
  });

  it("refuses a press on something that no longer stands", async () => {
    await check(finds());
    const shown = await token(LIST.id);
    await says(me.profileId, PROBLEM, "answered", "They want bread.");
    await expect(sayYes(me.accountId, me.profileId, LIST.id, shown, "en")).rejects.toMatchObject({
      status: 409,
    });
    await expect(leaveOut(me.accountId, me.profileId, LIST.id, "made-up")).rejects.toMatchObject({
      status: 409,
    });
    expect((await current(me.profileId, LIST.key))?.status).toBe("skipped");
  });

  it("keeps I don't know and a skip apart, left out or put back", async () => {
    expect((await item(LIST.id))?.status).toBe("skipped");
    expect((await view()).items.some((i) => i.status === "unknown")).toBe(true);
    await check(finds());
    await leaveOut(me.accountId, me.profileId, LICENCES.id, await token(LICENCES.id));
    await says(me.profileId, LICENCES.key, "unknown");
    expect(await counts()).toBe(3);
    await putBack(me.profileId, LICENCES.id);
    // What it holds is what the person last said, and that "I don't know" closes it.
    expect((await current(me.profileId, LICENCES.key))?.status).toBe("unknown");
    expect(await counts()).toBe(3);
  });

  it("never rests on another business's fact, or on one ScaleX measured or guessed", async () => {
    other = await business();
    made.push(other);
    await says(other.profileId, "legal.biggest_risk", "answered", "OTHER-BUSINESS");
    await db
      .update(fieldRecords)
      .set({ source: { kind: "web_research", url: "https://example.com" } })
      .where(and(eq(fieldRecords.profile_id, me.profileId), eq(fieldRecords.field_key, PROBLEM)));
    let sent = "";
    await check(async (args) => {
      sent = args.user;
      return finds()(args);
    });
    expect(sent).not.toContain("OTHER-BUSINESS");
    expect(sent).not.toContain(SAID);
    expect((await item(LIST.id))?.finding).toBeNull();
    // A finding planted with another business's fact does not stand either.
    await db
      .update(leftoverChecks)
      .set({
        findings: [
          {
            question_id: LICENCES.id,
            kind: "settled",
            rests_on: [{ key: "legal.biggest_risk", hash: "x" }],
          },
        ],
      })
      .where(eq(leftoverChecks.profile_id, me.profileId));
    expect((await item(LICENCES.id))?.finding).toBeNull();
  });

  it("pays once for one set of answers, and again only after a change, up to the day's cap", async () => {
    const llm = vi.fn(finds());
    const both = await Promise.all([check(llm), check(llm)]);
    expect(both.sort()).toEqual(["checked", "not_due"]);
    expect(await check(llm)).toBe("not_due");
    expect(llm).toHaveBeenCalledTimes(1);
    expect((await view()).items).toHaveLength(MAX_CHECKED);
    // A question that leaves the list is no reason to ask again.
    await leaveOut(me.accountId, me.profileId, LICENCES.id, await token(LICENCES.id));
    expect(await check(llm)).toBe("not_due");

    for (let i = 0; i < CHECKS_PER_DAY + 3; i++) {
      await says(me.profileId, PROBLEM, "answered", `${SAID} ${i}`);
      await check(llm);
    }
    expect(llm.mock.calls.length).toBeLessThanOrEqual(CHECKS_PER_DAY);
    expect(await check(llm)).toBe("capped");
  });

  it("does not ask again about the same answers after a failure, and shows the list as it is", async () => {
    const llm = vi.fn(async () => ({ text: "not json", calls: [] }));
    expect(await check(llm)).toBe("failed");
    const calls = llm.mock.calls.length;
    expect(await check(llm)).toBe("not_due");
    expect(llm).toHaveBeenCalledTimes(calls);
    expect((await item(SOCIAL.id))?.finding).toBeNull();
    expect((await item(SOCIAL.id))?.status).toBe("skipped");
  });

  it("is empty while many questions are open", async () => {
    const rows = await db
      .select({ id: fieldRecords.id })
      .from(fieldRecords)
      .where(and(eq(fieldRecords.profile_id, me.profileId), eq(fieldRecords.status, "unknown")))
      .limit(12);
    for (const r of rows)
      await db.update(fieldRecords).set({ status: "skipped" }).where(eq(fieldRecords.id, r.id));
    const llm = vi.fn(finds());
    expect((await view()).items).toEqual([]);
    expect(await check(llm)).toBe("not_due");
    expect(llm).not.toHaveBeenCalled();
    expect(
      await db.select().from(questionsLeftOut).where(eq(questionsLeftOut.profile_id, me.profileId)),
    ).toEqual([]);
  });
});
