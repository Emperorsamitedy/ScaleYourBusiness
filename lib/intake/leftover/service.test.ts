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
  offers,
  profileSnapshots,
  questionsLeftOut,
  rateLimits,
  snapshotRecords,
} from "../../../db/schema";
import { monthlyAdCeiling } from "../../ads/proposals";
import { loadBank } from "../../bank/loader";
import { createField } from "../../core/field";
import type { FieldStatus } from "../../core/field-status";
import { fieldId } from "../../core/ids";
import { prepareChange } from "../../assistant/changes";
import { isoDateTime } from "../../core/iso";
import { computeEconomics } from "../../economics/unit-economics";
import { measuredMetricsFor } from "../../interviewer/first-interview";
import { journeyFacts } from "../../journey/read";
import { buildFactSheet } from "../../profile/factsheet";
import { writeField } from "../../profile/field-store";
import { countOpenQuestions } from "../../profile/open-questions";
import { ensureSnapshot, readSnapshot } from "../../profile/snapshot";
import { applicableQuestions, buildConditionContext } from "../../resolver/applicability";
import { openFindings } from "../../validation/engine";
import { getIntakeState, recordAnswer } from "../service";
import { MAX_CHECKED, SHORT_LIST } from "./findings";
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
const MARGIN = { id: "5.3a", key: "costs.gross_margin" };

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
      await db.delete(offers).where(eq(offers.profile_id, b.profileId));
      await db.delete(businessProfiles).where(eq(businessProfiles.id, b.profileId));
      await db.delete(accounts).where(eq(accounts.id, b.accountId));
      await db.delete(rateLimits).where(eq(rateLimits.key, `leftover:${b.profileId}:86400000`));
    }
  });

  /** "I don't know" to every question that applies and was never asked. */
  async function restUnknown() {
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
  }

  /** A business with everything said or "I don't know", and four questions skipped. */
  beforeEach(async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await db.delete(rateLimits).where(eq(rateLimits.key, "leftover:all:86400000"));
    me = await business();
    made.push(me);
    await says(me.profileId, "identity.team_size", "answered", 4);
    await says(me.profileId, PROBLEM, "answered", SAID);
    for (const { key } of [LIST, LICENCES, SOCIAL, SIZE]) await says(me.profileId, key, "skipped");
    await restUnknown();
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
    expect((await view()).items.length).toBeGreaterThan(MAX_CHECKED);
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

  /* ── what the review found ── */

  const money = (major: number, currency = "EUR") => ({ amount_minor: major * 100, currency });

  /** Products on the list, each with a name, a price, a cost and its monthly sales. */
  async function sells(
    products: readonly { name: string; price: unknown; cost: unknown; volume: number }[],
  ): Promise<string[]> {
    const rows = await db
      .insert(offers)
      .values(products.map(() => ({ profile_id: me.profileId, kind: "physical" as const })))
      .returning({ id: offers.id });
    const ids = rows.map((r) => r.id);
    await says(me.profileId, "offers", "answered", { entity_ids: ids });
    for (const [i, p] of products.entries()) {
      const at = `offers.${ids[i]}`;
      await says(me.profileId, `${at}.name`, "answered", p.name);
      await says(me.profileId, `${at}.price`, "answered", p.price);
      await says(me.profileId, `${at}.cost_to_deliver`, "answered", p.cost);
      await says(me.profileId, `${at}.volume_period`, "answered", p.volume);
    }
    return ids;
  }

  /** Skips questions never asked until this many are open. */
  async function openUpTo(target: number) {
    const rows = await db
      .select({ id: fieldRecords.id, key: fieldRecords.field_key })
      .from(fieldRecords)
      .where(and(eq(fieldRecords.profile_id, me.profileId), eq(fieldRecords.status, "unknown")));
    // Ones no other question hangs on, so the count moves by exactly one each.
    const loose = rows.filter((r) => r.key.startsWith("legal.") || r.key.startsWith("goals."));
    for (const r of loose) {
      if ((await expectOpen()) >= target) break;
      await db.update(fieldRecords).set({ status: "skipped" }).where(eq(fieldRecords.id, r.id));
    }
    expect(await expectOpen()).toBe(target);
  }

  it("brings a left-out question back when the product its fact stands on is off the list", async () => {
    const [course, bread] = await sells([
      { name: "Online course", price: money(90), cost: money(5), volume: 3 },
      { name: "Bread", price: money(10), cost: money(1), volume: 10 },
    ]);
    await check(finds("Online course: "));
    await leaveOut(me.accountId, me.profileId, LICENCES.id, await token(LICENCES.id));
    const leftOut = async () => [...((await buildConditionContext(me.profileId)).left_out ?? [])];
    expect(await leftOut()).toEqual([LICENCES.key]);
    // The same list again changes nothing.
    await says(me.profileId, "offers", "answered", { entity_ids: [bread, course] });
    expect(await leftOut()).toEqual([LICENCES.key]);
    await says(me.profileId, "offers", "answered", { entity_ids: [bread] });
    expect(await leftOut()).toEqual([]);
  });

  it("brings a left-out question back when the question its fact answers no longer applies", async () => {
    await says(me.profileId, "identity.sells", "answered", [
      { vocabulary_id: "sells_type", code: "services" },
    ]);
    await says(me.profileId, "service.uses_booking", "answered", true);
    await says(me.profileId, "service.booking_tool", "answered", "Calendly for everything");
    await check(finds("Calendly"));
    await leaveOut(me.accountId, me.profileId, LICENCES.id, await token(LICENCES.id));
    const leftOut = async () => [...((await buildConditionContext(me.profileId)).left_out ?? [])];
    expect(await leftOut()).toEqual([LICENCES.key]);
    await says(me.profileId, "service.uses_booking", "answered", false);
    expect(await leftOut()).toEqual([]);
  });

  it("offers a worked-out margin only while every product is in it, and says what it is from", async () => {
    await says(me.profileId, "revenue.generates_revenue", "answered", {
      vocabulary_id: "revenue_status",
      code: "yes",
    });
    await restUnknown();
    const bread = { name: "Bread", price: money(10), cost: money(1), volume: 10 };
    const cake = { name: "Cake", price: money(20), cost: money(12), volume: 10 };
    await sells([bread, { ...cake, price: money(9000, "HUF"), cost: money(8000, "HUF") }]);
    expect(await item(MARGIN.id)).toMatchObject({ status: "unknown", finding: null });

    // (9 x 10 + 8 x 10) / (10 x 10 + 20 x 10) = 56.7 %: neither product's own.
    await sells([bread, cake]);
    expect((await item(MARGIN.id))?.finding).toMatchObject({
      kind: "answered",
      answer: "56.7%",
      products: 2,
      said: [],
      more: 0,
    });
    // One product's figures are few enough to show, and the share follows from them.
    await sells([bread]);
    const one = (await item(MARGIN.id))?.finding;
    expect(one).toMatchObject({ kind: "answered", answer: "90%", more: 0 });
    expect(one).not.toHaveProperty("products");
    expect(one?.kind === "answered" && one.said.map((s) => s.answer)).toEqual(["€10.00", "€1.00"]);
  });

  it("works with an amount said yes to as with one typed", async () => {
    const said = "We spend 500 euros a month on ads, never above 800 a month.";
    await says(me.profileId, PROBLEM, "answered", said);
    const yes = (vocabulary_id: string) => ({ vocabulary_id, code: "yes" });
    await says(me.profileId, "marketing.advertising_status", "answered", yes("advertising_status"));
    await says(me.profileId, "revenue.generates_revenue", "answered", yes("revenue_status"));
    await says(me.profileId, "revenue.monthly_revenue", "answered", money(5000));
    await says(me.profileId, "marketing.monthly_ad_spend", "skipped");
    await says(me.profileId, "marketing.monthly_ad_ceiling", "skipped");
    await restUnknown();
    const roas = async () =>
      computeEconomics(await readSnapshot((await ensureSnapshot(me.profileId)).id), "EUR")
        .return_on_ad_spend;
    expect(await roas()).toBeNull();
    expect(await monthlyAdCeiling(me.profileId)).toBeNull();

    await check(async ({ user }) => {
      const id = (text: string) =>
        user
          .split("\n")
          .find((l) => l.includes(text))
          ?.split(" | ")[0] ?? "none";
      const amount = (question: string, number: number) => ({
        question: id(question),
        outcome: "already_answered",
        facts: [id(said)],
        codes: [],
        yes_no: null,
        number,
        currency: "EUR",
        text: null,
        reason: null,
      });
      return {
        text: JSON.stringify({
          questions: [
            amount("spend on ads per month", 500),
            amount("want to spend on ads in a month", 800),
          ],
        }),
        calls: [],
      };
    });
    for (const id of ["8.1a", "8.1i"])
      await sayYes(me.accountId, me.profileId, id, await token(id), "en");
    expect((await roas())?.value).toBe(10);
    expect(await monthlyAdCeiling(me.profileId)).toEqual(money(800));
  });

  it("holds a margin said yes to against the prices and costs, as it does a typed one", async () => {
    await says(me.profileId, "revenue.generates_revenue", "answered", {
      vocabulary_id: "revenue_status",
      code: "yes",
    });
    await restUnknown();
    // 10.8% of the takings: the plain average of the two margins would be 50%.
    const [big] = await sells([
      { name: "Kitchen", price: money(1000), cost: money(900), volume: 10 },
      { name: "Handle", price: money(10), cost: money(1), volume: 10 },
    ]);
    const mismatch = async () =>
      (await openFindings(me.profileId)).filter((f) => f.rule_id === "margin_mismatch");
    await sayYes(me.accountId, me.profileId, MARGIN.id, await token(MARGIN.id), "en");
    expect((await current(me.profileId, MARGIN.key))?.value).toBe(10.8);
    expect(await mismatch()).toEqual([]);

    await says(me.profileId, `offers.${big}.cost_to_deliver`, "answered", money(500));
    expect((await current(me.profileId, MARGIN.key))?.value).toBe(10.8);
    expect(await mismatch()).toMatchObject([{ message: { args: { stated: 11, computed: 50 } } }]);
  });

  it("lets Lex change an answer that was said yes to, and not one that follows by itself", async () => {
    const setSize = () =>
      prepareChange(
        {
          profileId: me.profileId,
          accountId: me.accountId,
          ownerUtteranceId: "none",
          ownerText: "set our size to medium",
        },
        { kind: "size_band", params: { band: "medium" }, count: 1, via: "rules" },
      );
    expect((await setSize()).status).toBe("prepared");
    await sayYes(me.accountId, me.profileId, SIZE.id, await token(SIZE.id), "en");
    expect((await current(me.profileId, SIZE.key))?.source).toMatchObject({ confirmed: true });
    expect((await setSize()).status).toBe("prepared");

    // What the person said yes to is theirs: it stays when the headcount moves.
    await says(me.profileId, "identity.team_size", "answered", 60);
    const sheet = await buildFactSheet(me.profileId);
    const size = sheet.sections.flatMap((s) => s.facts).find((f) => f.key === SIZE.key);
    expect(size?.value).toBe("A small team");

    // The same record without the yes is ScaleX's own working, and follows its inputs.
    const row = await current(me.profileId, SIZE.key);
    const source = { ...(row!.source as Record<string, unknown>) };
    delete source.confirmed;
    await db.update(fieldRecords).set({ source }).where(eq(fieldRecords.id, row!.id));
    expect((await setSize()).status).toBe("link_only");
  });

  it("reads a newly skipped question again a day after a check that failed", async () => {
    const unread = "legal.biggest_risk";
    await db
      .delete(fieldRecords)
      .where(and(eq(fieldRecords.profile_id, me.profileId), eq(fieldRecords.field_key, unread)));
    expect(await check(finds())).toBe("checked");
    const before = (await item(LICENCES.id))?.finding;
    expect(before).toMatchObject({ kind: "settled" });
    // A skip changes no answer, only the list.
    await says(me.profileId, unread, "skipped");
    expect(await check(async () => ({ text: "not json", calls: [] }))).toBe("failed");
    expect(await check(finds())).toBe("not_due");
    // What the first check found is still there.
    expect((await item(LICENCES.id))?.finding).toEqual(before);
    await db
      .update(leftoverChecks)
      .set({ claimed_at: new Date(Date.now() - 2 * 86_400_000).toISOString() })
      .where(eq(leftoverChecks.profile_id, me.profileId));
    expect(await check(finds())).toBe("checked");
    expect(await check(finds())).toBe("not_due");
  });

  it("takes two presses of Leave it out at once as one", async () => {
    await check(finds());
    const shown = await token(LICENCES.id);
    const both = await Promise.allSettled(
      [1, 2].map(() => leaveOut(me.accountId, me.profileId, LICENCES.id, shown)),
    );
    for (const r of both) {
      if (r.status === "rejected") expect(r.reason).toBeInstanceOf(LeftoverError);
    }
    expect((await view()).left_out.map((q) => q.question_id)).toEqual([LICENCES.id]);
    const live = await db
      .select()
      .from(questionsLeftOut)
      .where(
        and(eq(questionsLeftOut.profile_id, me.profileId), isNull(questionsLeftOut.taken_back_at)),
      );
    expect(live).toHaveLength(1);
  });

  it("keeps what it found when a yes opens more questions, and checks nothing new till few are open", async () => {
    await check(finds());
    await openUpTo(SHORT_LIST - 1);
    const llm = vi.fn(finds());
    await sayYes(me.accountId, me.profileId, LIST.id, await token(LIST.id), "en");
    expect(await expectOpen()).toBeGreaterThanOrEqual(SHORT_LIST);
    expect((await item(LICENCES.id))?.finding).toMatchObject({ kind: "settled" });
    expect((await item(SIZE.id))?.finding).toMatchObject({ kind: "answered" });
    expect((await view()).due).toBe(false);
    expect(await check(llm)).toBe("not_due");
    expect(llm).not.toHaveBeenCalled();
    // And a press on one of them still counts.
    await leaveOut(me.accountId, me.profileId, LICENCES.id, await token(LICENCES.id));
    expect((await view()).left_out.map((q) => q.question_id)).toEqual([LICENCES.id]);
  });

  it("says a date known only by its year as a year, on the page and to the model", async () => {
    await recordAnswer(me.accountId, me.profileId, "1.5b", { kind: "value", wire: "2018" });
    let sent = "";
    await check(async (args) => {
      sent = args.user;
      return finds("When did the business start")(args);
    });
    expect(sent).toContain('"2018"');
    expect(sent).not.toContain("2,018");
    for (const locale of ["en", "de-DE"] as const) {
      const all = await leftoverView(me.accountId, me.profileId, locale);
      const f = all.items.find((i) => i.question_id === LICENCES.id)?.finding;
      expect(f?.kind === "settled" && f.said.map((s) => s.answer)).toEqual(["2018"]);
    }
  });

  it("lists every question, and marks the ones the check did not read", async () => {
    await check(finds());
    const { items } = await view();
    const left = (await applicableQuestions(me.profileId)).length;
    const held = await db
      .select({ key: fieldRecords.field_key, status: fieldRecords.status })
      .from(fieldRecords)
      .where(and(eq(fieldRecords.profile_id, me.profileId), eq(fieldRecords.status, "answered")));
    expect(items).toHaveLength(left - held.length);
    // The model's twenty, and the size, which plain code reads.
    expect(items.filter((i) => i.compared)).toHaveLength(MAX_CHECKED + 1);
    expect(items.find((i) => i.question_id === SOCIAL.id)?.compared).toBe(true);
    expect(items.at(-1)?.compared).toBe(false);
  });

  it("marks a left-out gap on the fact sheet, so its figures count what the line above counts", async () => {
    const gap = async () => {
      const sheet = await buildFactSheet(me.profileId);
      return sheet.sections.flatMap((s) => s.facts).find((f) => f.key === LICENCES.key);
    };
    await check(finds());
    expect((await gap())?.left_out).toBeUndefined();
    await leaveOut(me.accountId, me.profileId, LICENCES.id, await token(LICENCES.id));
    expect(await gap()).toMatchObject({ status: "skipped", left_out: true });
  });
});
