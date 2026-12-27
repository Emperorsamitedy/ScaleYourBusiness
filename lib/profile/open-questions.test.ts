// The number beside "Fact sheet" and the sheet's own "Still open" list are
// one definition. A question is open when it applies and holds no response:
// an "I don't know" closes it, a skip does not, and one the business's
// answers rule out is never counted (rules 4 and 5).

import "dotenv/config";
import { and, eq, isNull } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "../../db";
import {
  accounts,
  businessProfiles,
  connections,
  fieldRecords,
  profileSnapshots,
  snapshotRecords,
} from "../../db/schema";
import { loadBank } from "../bank/loader";
import { createField } from "../core/field";
import type { FieldStatus } from "../core/field-status";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import type { Standing } from "../intake/look-up/standing";
import { NO_LOOK_UPS } from "../intake/look-up/standing";
import { getIntakeState } from "../intake/service";
import { measuredMetricsFor } from "../interviewer/first-interview";
import { applicableQuestions, buildConditionContext } from "../resolver/applicability";
import { buildFactSheet } from "./factsheet";
import { writeField } from "./field-store";
import { countOpenQuestions, notSure, questionCounts, stillOpen } from "./open-questions";

const q = (writes_to: string) => ({ writes_to });
const NOTHING: ReadonlySet<string> = new Set();

describe("which questions are still open", () => {
  const open = (status: FieldStatus | undefined) =>
    stillOpen([q("identity.legal_name")], () => status, NOTHING, NO_LOOK_UPS).length;

  it("closes on an answer, a worked-out value and an explicit I don't know", () => {
    expect(open("answered")).toBe(0);
    expect(open("inferred")).toBe(0);
    expect(open("unknown")).toBe(0);
  });

  it("stays open when never asked, asked for nothing yet, or skipped", () => {
    expect(open(undefined)).toBe(1);
    expect(open("unasked")).toBe(1);
    expect(open("skipped")).toBe(1);
  });

  it("keeps the order and the questions it was given", () => {
    const status: Record<string, FieldStatus> = { b: "answered" };
    expect(stillOpen([q("a"), q("b"), q("c")], (k) => status[k], NOTHING, NO_LOOK_UPS)).toEqual([
      q("a"),
      q("c"),
    ]);
  });

  it("leaves out one a connection measures while it was never asked, and only then", () => {
    const sales = [q("revenue.monthly_revenue"), q("identity.legal_name")];
    const keys = (status: FieldStatus | undefined, measured: ReadonlySet<string>) =>
      stillOpen(sales, () => status, measured, NO_LOOK_UPS).map((x) => x.writes_to);
    const stripe = new Set(["revenue.daily"]);
    expect(keys(undefined, stripe)).toEqual(["identity.legal_name"]);
    expect(keys("unasked", stripe)).toEqual(["identity.legal_name"]);
    // Skipped, it was asked: the gap is the person's own, and stays (rule 5).
    expect(keys("skipped", stripe)).toHaveLength(2);
    // A connection that measures something else leaves it open.
    expect(keys(undefined, new Set(["ad_spend.daily"]))).toHaveLength(2);
    expect(questionCounts(sales, () => undefined, stripe, NO_LOOK_UPS)).toEqual({
      answered: 0,
      unknown: 0,
      open: 1,
    });
  });
});

describe("answered against still needed", () => {
  const status: Record<string, FieldStatus> = {
    a: "answered",
    b: "inferred",
    c: "unknown",
    d: "skipped",
  };
  const five = ["a", "b", "c", "d", "e"].map(q);

  it("counts a value, an I don't know and an open question each on its own (rule 5)", () => {
    const n = questionCounts(five, (k) => status[k], NOTHING, NO_LOOK_UPS);
    expect(n).toEqual({ answered: 2, unknown: 1, open: 2 });
    expect(n.open).toBe(stillOpen(five, (k) => status[k], NOTHING, NO_LOOK_UPS).length);
  });

  it("lists as not sure the I don't knows alone: never a skip, a value or one never asked", () => {
    const unsure = notSure(five, (k) => status[k], NO_LOOK_UPS);
    expect(unsure).toEqual([q("c")]);
    expect(unsure).toHaveLength(
      questionCounts(five, (k) => status[k], NOTHING, NO_LOOK_UPS).unknown,
    );
    // Answered since, it is off the list; skipped, it is open again and not here.
    expect(notSure(five, (k) => (k === "c" ? "answered" : status[k]), NO_LOOK_UPS)).toEqual([]);
    expect(notSure(five, (k) => (k === "c" ? "skipped" : status[k]), NO_LOOK_UPS)).toEqual([]);
  });

  it("shows a new business everything there is to answer, and nothing answered", () => {
    expect(questionCounts(five, () => undefined, NOTHING, NO_LOOK_UPS)).toEqual({
      answered: 0,
      unknown: 0,
      open: 5,
    });
  });
});

describe("a question handed to Lex", () => {
  const five = ["a", "b", "c", "d", "e"].map(q);
  const status: Record<string, FieldStatus> = { a: "answered", b: "unknown", c: "unknown" };
  const at = (standing: Standing, measured = NOTHING) => {
    const lookUps = new Map([["b", standing]]);
    const statusOf = (k: string) => status[k];
    const n = questionCounts(five, statusOf, measured, lookUps);
    return {
      open: stillOpen(five, statusOf, measured, lookUps).some((x) => x.writes_to === "b"),
      unsure: notSure(five, statusOf, lookUps).some((x) => x.writes_to === "b"),
      total: n.answered + n.unknown + n.open,
    };
  };

  it("is in no list and no count while Lex looks, and once both have given up", () => {
    expect(at("looking")).toEqual({ open: false, unsure: false, total: 4 });
    expect(at("given_up")).toEqual({ open: false, unsure: false, total: 4 });
  });

  it("is one thing open, never a not sure, while it waits for the person", () => {
    for (const s of ["found", "back", "passed"] as const) {
      expect(at(s)).toEqual({ open: true, unsure: false, total: 5 });
    }
  });

  it("is not asked again once a connection measures it", () => {
    const sales = [q("revenue.monthly_revenue")];
    const open = (standing: Standing, measured: ReadonlySet<string>) =>
      stillOpen(sales, () => "unknown", measured, new Map([["revenue.monthly_revenue", standing]]))
        .length;
    expect(open("back", new Set(["revenue.daily"]))).toBe(0);
    expect(open("back", NOTHING)).toBe(1);
  });
});

describe("the menu's count and the fact sheet's list", () => {
  let accountId: string;
  let profileId: string;

  async function says(key: string, status: "answered" | "unknown" | "skipped", value: unknown) {
    const at = isoDateTime(new Date().toISOString());
    await writeField(
      profileId,
      createField<unknown>({
        id: fieldId(key),
        value: status === "answered" ? value : null,
        status,
        confidence: 0.75,
        source: { kind: "owner_input" },
        observed_at: at,
        recorded_at: at,
      }),
    );
  }

  /** The count as /api/nav takes it, and the list as /api/profile gives it. */
  async function both(): Promise<{ count: number | null; keys: string[] }> {
    const rows = await db
      .select({ key: fieldRecords.field_key, status: fieldRecords.status })
      .from(fieldRecords)
      .where(and(eq(fieldRecords.profile_id, profileId), isNull(fieldRecords.superseded_at)));
    const count = await countOpenQuestions(
      await buildConditionContext(profileId),
      new Map(rows.map((r) => [r.key, r.status as FieldStatus])),
      await measuredMetricsFor(accountId),
    );
    const sheet = await buildFactSheet(profileId);
    const fieldOf = new Map(
      (await applicableQuestions(profileId)).map((x) => [x.id, x.writes_to] as const),
    );
    return { count, keys: sheet.gaps.map((g) => fieldOf.get(g.question_id) ?? "") };
  }

  const applies = async (keys: string[]) => {
    const asked = new Set((await applicableQuestions(profileId)).map((x) => x.writes_to));
    return keys.every((k) => asked.has(k));
  };

  beforeAll(async () => {
    await loadBank("specs/question-bank-v1.json");
    const [account] = await db
      .insert(accounts)
      .values({ reporting_currency: "EUR", locale: "en" })
      .returning();
    const [profile] = await db
      .insert(businessProfiles)
      .values({ account_id: account!.id, schema_version: "1.0.0" })
      .returning();
    accountId = account!.id;
    profileId = profile!.id;
  });

  afterAll(async () => {
    const snaps = await db
      .select({ id: profileSnapshots.id })
      .from(profileSnapshots)
      .where(eq(profileSnapshots.profile_id, profileId));
    for (const s of snaps)
      await db.delete(snapshotRecords).where(eq(snapshotRecords.snapshot_id, s.id));
    await db.delete(profileSnapshots).where(eq(profileSnapshots.profile_id, profileId));
    await db.delete(fieldRecords).where(eq(fieldRecords.profile_id, profileId));
    await db.delete(connections).where(eq(connections.account_id, accountId));
    await db.delete(businessProfiles).where(eq(businessProfiles.id, profileId));
    await db.delete(accounts).where(eq(accounts.id, accountId));
  });

  it("are the same number, before any answer and after each kind of one", async () => {
    const before = await both();
    expect(before.count).toBe(before.keys.length);
    expect(before.count).toBeGreaterThan(2);
    const [first, second, third] = before.keys;

    await says(first!, "skipped", null);
    const skipped = await both();
    expect(skipped.count).toBe(skipped.keys.length);
    expect(skipped.keys).toContain(first); // a skip is still open

    await says(second!, "unknown", null);
    await says(third!, "unknown", null);
    const after = await both();
    expect(after.count).toBe(after.keys.length);
    expect(after.keys).not.toContain(second); // "I don't know" is an answer
    expect(after.keys).not.toContain(third);
  });

  it("lists the ones answered not sure, each until it is answered", async () => {
    const listed = async () => {
      const { not_sure, gaps } = await buildFactSheet(profileId);
      const open = new Set(gaps.map((g) => g.question_id));
      expect(not_sure.filter((g) => open.has(g.question_id))).toEqual([]);
      // Answered, so the diagnosis runs without it; an open core question holds it back.
      expect(not_sure.filter((g) => /will not run/.test(g.buys) || g.blocking)).toEqual([]);
      expect(gaps.some((g) => /will not run/.test(g.buys) && g.blocking)).toBe(true);
      return not_sure.map((g) => g.field_key);
    };
    const before = await listed();
    expect(before.length).toBeGreaterThan(1); // the two said above
    // A page that did not say is a competitor's detail, not a question of the person's.
    await says("competitors.00000000-0000-4000-8000-000000000001.founded_year", "unknown", null);
    expect(await listed()).toEqual(before);

    await says(before[0]!, "answered", "known now");
    expect(await listed()).toEqual(before.slice(1));
    await says(before[1]!, "skipped", null);
    expect(await listed()).toEqual(before.slice(2)); // a skip is open again
    await says(before[1]!, "unknown", null);
  });

  /** Answers what opens nothing and skips the rest, until no question is new. */
  async function skipToTheEnd() {
    for (let round = 0; round < 12; round++) {
      const { keys } = await both();
      const held = new Set(
        (
          await db
            .select({ key: fieldRecords.field_key })
            .from(fieldRecords)
            .where(eq(fieldRecords.profile_id, profileId))
        ).map((r) => r.key),
      );
      const fresh = keys.filter((k) => !held.has(k));
      if (fresh.length === 0) break;
      for (const [i, key] of fresh.entries()) {
        await says(key, i % 9 === 0 ? "unknown" : "skipped", null);
      }
    }
  }

  /** The closing card, the fact sheet and the menu, on the same counts; the open ones' keys. */
  async function allAgree(): Promise<string[]> {
    const readout = (await getIntakeState(accountId, profileId)).readout;
    const { questions, gaps, not_sure } = await buildFactSheet(profileId);
    expect(readout).toBeTruthy();
    expect(questions.answered).toBe(readout!.answered);
    expect(questions.answered).toBeGreaterThan(0);
    expect(questions.unknown).toBe(readout!.unknown);
    expect(questions.open).toBe(readout!.skipped + readout!.not_asked);
    expect(questions.open).toBe(gaps.length);
    expect(questions.unknown).toBe(not_sure.length);
    const { count, keys } = await both();
    expect(questions.open).toBe(count);
    return keys;
  }

  it("agree with the interview's own closing count once it has nothing left to ask", async () => {
    await skipToTheEnd();
    await says("identity.legal_name", "answered", "Fernhill Ceramics");
    await allAgree();
  });

  it("agree while a connection measures questions nobody was asked, and once it is gone", async () => {
    const measured = ["revenue.monthly_revenue", "revenue.order_count_monthly"];
    await db.insert(connections).values({ account_id: accountId, provider: "stripe" });
    // Money coming in is what makes the two apply; neither has a record.
    await says("revenue.generates_revenue", "answered", { code: "yes" });
    expect(await applies(measured)).toBe(true);
    await skipToTheEnd();
    const during = await allAgree();
    for (const key of measured) expect(during).not.toContain(key);

    await db
      .update(connections)
      .set({ status: "disconnected" })
      .where(eq(connections.account_id, accountId));
    const after = await both();
    expect(after.count).toBe(after.keys.length);
    for (const key of measured) expect(after.keys).toContain(key);
  });
});
