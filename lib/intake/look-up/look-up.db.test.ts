// A question handed to Lex, against the database (TASKS-TEDI 101, 102):
// asked by the tile or after five times "not sure", looked for, found and
// said yes or no to, or asked once more in other words and then left alone.
// The same count everywhere at each step, and nothing recorded without a yes.

import "dotenv/config";
import { randomUUID } from "node:crypto";
import { and, asc, eq, isNull, like } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "../../../db";
import {
  accounts,
  businessProfiles,
  connections,
  fieldRecords,
  intakeEvents,
  offers,
  profileSnapshots,
  questionLookups,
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
import { changeAnswer, openChange } from "../change";
import type { ReconReader } from "../recon";
import {
  bootstrapIntake,
  getIntakeState,
  leftOpenOf,
  submitAnswer,
  submitEntities,
} from "../service";
import { runDailyLookUps } from "./daily";
import type { LookLlm } from "./run";
import { LOOK_UPS_PER_DAY, MAX_ATTEMPTS, STALE_MS, runLookUps } from "./run";
import { decideFound, foundChecks } from "./view";

const BEST = { id: "3.3", key: "offers.most_profitable_id" };
const SITE = "presence.website_url";
const PAGE = "https://fernhill-look-up.example/";

let me: { accountId: string; profileId: string };
const made: (typeof me)[] = [];

const records = (key: string) =>
  db
    .select()
    .from(fieldRecords)
    .where(and(eq(fieldRecords.profile_id, me.profileId), eq(fieldRecords.field_key, key)))
    .orderBy(asc(fieldRecords.recorded_at));
const current = async (key: string) => (await records(key)).find((r) => r.superseded_at === null);
const lookUps = () =>
  db
    .select()
    .from(questionLookups)
    .where(eq(questionLookups.profile_id, me.profileId))
    .orderBy(asc(questionLookups.created_at));
const live = async () => (await lookUps()).find((r) => r.closed_at === null);
const act = (kind: "unknown" | "skip" | "look_up", id = BEST.id) =>
  submitAnswer(me.accountId, me.profileId, id, { kind });
const ask = (id: string) => getIntakeState(me.accountId, me.profileId, id);
const decide = (id: string, choice: "yes" | "no") =>
  decideFound({ ...me, id, choice, locale: "en" });

async function says(key: string, status: FieldStatus, value: unknown = null, source?: object) {
  const at = isoDateTime(new Date().toISOString());
  await writeField(
    me.profileId,
    createField<unknown>({
      id: fieldId(key),
      value,
      status,
      confidence: value === null ? 0 : 0.8,
      source: (source ?? { kind: "owner_input" }) as never,
      observed_at: at,
      recorded_at: at,
    }),
  );
}

/** Answer everything open but the question under test, so it is all that is left. */
async function finish(but: string) {
  for (const q of await applicableQuestions(me.profileId)) {
    if (q.writes_to !== but && !(await current(q.writes_to))) await says(q.writes_to, "unknown");
  }
}

/** What is open, as the menu and bell, the fact sheet, Getting started, the report and the closing card say. */
async function open(): Promise<number> {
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
  const checks = await foundChecks(me.profileId, "en");
  const left = await leftOpenOf(me.accountId, me.profileId);
  expect(sheet.questions.open).toBe(nav);
  expect(sheet.gaps.length + checks.length).toBe(nav);
  expect((await journeyFacts(me.accountId, me.profileId)).open_questions).toBe(nav);
  expect(left.skipped + left.not_asked).toBe(nav);
  expect(left.unknown).toBe(sheet.questions.unknown);
  expect(sheet.not_sure).toHaveLength(sheet.questions.unknown);
  const { readout } = await getIntakeState(me.accountId, me.profileId);
  if (readout) {
    // The closing card adds up to every question there is for the person now.
    const n = sheet.questions;
    expect(readout.answered + readout.skipped + readout.unknown + readout.not_asked).toBe(
      n.answered + n.unknown + n.open,
    );
  }
  return nav!;
}

/** Two products with everything known of them: the bowl has the better margin. */
async function products(costs = true) {
  await says("offers.physical.holds_inventory", "answered", { code: "yes" });
  await submitEntities(me.accountId, me.profileId, "3.1", [
    {
      name: "Speckled Mug",
      price: { amount_major: 24 },
      ...(costs ? { cost_to_deliver: { amount_major: 12 }, volume_period: 10 } : {}),
    },
    {
      name: "Bowl",
      price: { amount_major: 40 },
      ...(costs ? { cost_to_deliver: { amount_major: 10 }, volume_period: 30 } : {}),
    },
  ]);
  const rows = await db.select().from(offers).where(eq(offers.profile_id, me.profileId));
  return rows.length;
}

const reads = vi.fn<ReconReader>();
const llm = vi.fn<LookLlm>();
const run = (now?: Date) =>
  runLookUps({ ...me, locale: "en" }, { reader: reads, llm, ...(now ? { now } : {}) });
const page = (text: string) =>
  reads.mockResolvedValue({ pages: [{ url: PAGE, text }], outcomes: [], structured: [] });
/** The model: these answers for the page, and this other wording. */
function answers(found: object[], wording = "Which one product would you sell more of first?") {
  llm.mockImplementation(async ({ user }) => ({
    text: JSON.stringify(user.startsWith("QUESTIONS") ? { answers: found } : { question: wording }),
  }));
}

beforeAll(async () => {
  process.env.INTERVIEWER_MODE = "deterministic";
  await loadBank("specs/question-bank-v1.json");
});
beforeEach(async () => {
  const s = await bootstrapIntake({ currency: "EUR" });
  me = { accountId: s.account_id, profileId: s.profile_id };
  made.push(me);
  reads.mockReset();
  llm.mockReset();
  answers([]);
});
afterEach(async () => {
  await db.delete(rateLimits).where(like(rateLimits.key, `look_up:${me.profileId}%`));
});
afterAll(async () => {
  for (const { accountId, profileId } of made) {
    const snaps = await db
      .select({ id: profileSnapshots.id })
      .from(profileSnapshots)
      .where(eq(profileSnapshots.profile_id, profileId));
    for (const s of snaps)
      await db.delete(snapshotRecords).where(eq(snapshotRecords.snapshot_id, s.id));
    await db.delete(profileSnapshots).where(eq(profileSnapshots.profile_id, profileId));
    await db.delete(fieldRecords).where(eq(fieldRecords.profile_id, profileId));
    await db.delete(offers).where(eq(offers.profile_id, profileId));
    await db.delete(intakeEvents).where(eq(intakeEvents.profile_id, profileId));
    await db.delete(connections).where(eq(connections.account_id, accountId));
    await db.delete(businessProfiles).where(eq(businessProfiles.id, profileId));
    await db.delete(accounts).where(eq(accounts.id, accountId));
  }
});

describe("handing a question over", () => {
  it("records not known, moves on, and takes the question off every list and count", async () => {
    await products();
    await finish(BEST.key);
    expect(await open()).toBe(1);
    expect((await ask(BEST.id)).question).toMatchObject({ id: BEST.id, can_look_up: true });

    const after = await act("look_up");
    expect(after.state.question?.id).not.toBe(BEST.id);
    expect(await current(BEST.key)).toMatchObject({
      status: "unknown",
      note: "handed to ScaleX to look up",
    });
    expect(await live()).toMatchObject({ why: "asked", state: "looking", attempts: 0 });
    expect(await open()).toBe(0);
    const sheet = await buildFactSheet(me.profileId);
    expect(sheet.with_lex).toMatchObject([{ question_id: BEST.id, state: "looking" }]);
    expect(sheet.not_sure.map((q) => q.question_id)).not.toContain(BEST.id);
  });

  it("is not offered, nor taken, where not sure is no answer or a file is asked for", async () => {
    expect((await ask("1.1")).question?.can_look_up).toBeUndefined();
    await expect(act("look_up", "1.1")).rejects.toMatchObject({ status: 422 });
    expect(await lookUps()).toHaveLength(0);
  });

  it("starts by itself at the fifth not sure, and not at the fourth or for passing over", async () => {
    await products();
    for (let i = 0; i < 4; i += 1) await act("unknown");
    await act("skip"); // Passed over: still not known, and not a choice of "not sure".
    expect(await records(BEST.key)).toHaveLength(5);
    expect(await lookUps()).toHaveLength(0);
    // The fifth, from the fact sheet's own way in.
    await changeAnswer(me.accountId, me.profileId, BEST.key, { kind: "unknown" }, {
      locale: "en",
    } as never);
    expect(await live()).toMatchObject({ why: "five_times", state: "looking" });
  });

  it("is offered beside a list's own Not sure, and never on the consent question", async () => {
    expect((await ask("12.3a")).question).toMatchObject({
      allow_unknown: false,
      can_look_up: true,
    });
    await act("look_up", "12.3a");
    expect(await live()).toMatchObject({ question_id: "12.3a", state: "looking" });
    await says("customers.has_contact_database", "answered", true);
    const consent = (await ask("6.4b")).question!;
    expect(consent.id).toBe("6.4b");
    expect(consent.can_look_up).toBeUndefined();
    await expect(act("look_up", "6.4b")).rejects.toMatchObject({ status: 422 });
  });

  it("at the fifth not sure takes consent and files off the lists as they are, and only rewords a wish", async () => {
    await products();
    await says("customers.has_contact_database", "answered", true);
    for (const id of ["6.4b", "14.1"]) {
      const bank = (await ask(id)).question!.prompt;
      for (let i = 0; i < 5; i += 1) await act("unknown", id);
      const row = (await lookUps()).find((r) => r.question_id === id)!;
      expect(row).toMatchObject({ state: "not_found", looked_with: "never", wording: null });
      expect(row.given_up_at).not.toBeNull();
      expect((await ask(id)).question!.prompt).toBe(bank);
    }
    // Lex never looked, so nothing says it didn't find them.
    expect((await buildFactSheet(me.profileId)).with_lex.map((q) => q.looks)).toEqual([
      false,
      false,
    ]);

    for (let i = 0; i < 5; i += 1) await act("unknown", "3.4");
    expect(await run()).toMatchObject({ found: 0, not_found: 1 });
    expect(reads).not.toHaveBeenCalled();
    expect((await ask("3.4")).question!.prompt).toBe(
      "Which one product would you sell more of first?",
    );
  });

  it("leaves a row's detail out of what is open at the fifth not sure, not before", async () => {
    await products(false);
    const [mug] = await db.select().from(offers).where(eq(offers.profile_id, me.profileId));
    const unknown = async () => (await leftOpenOf(me.accountId, me.profileId)).details.unknown;
    const cost = `offers.${mug!.id}.cost_to_deliver`;
    for (let i = 0; i < 4; i += 1) await act("unknown", cost);
    expect(await unknown()).toBe(1);
    await act("unknown", cost);
    expect(await unknown()).toBe(0);
    expect((await ask(cost)).question?.id).toBe(cost);
  });

  it("closes the moment the person answers", async () => {
    await products();
    await act("look_up");
    const [first] = await db.select().from(offers).where(eq(offers.profile_id, me.profileId));
    await submitAnswer(me.accountId, me.profileId, BEST.id, { kind: "value", wire: first!.id });
    expect(await live()).toBeUndefined();
    expect(await run()).toEqual({ found: 0, not_found: 0, waiting: 0 });
    expect((await current(BEST.key))?.status).toBe("answered");
  });
});

describe("found", () => {
  it("in the facts on record, without a model: one thing open until the yes", async () => {
    await products();
    await finish(BEST.key);
    await act("look_up");
    expect(await run()).toMatchObject({ found: 1 });
    expect(llm).not.toHaveBeenCalled();
    expect(await open()).toBe(1);
    // Not a fact yet.
    expect((await current(BEST.key))?.status).toBe("unknown");

    const { check } = await getIntakeState(me.accountId, me.profileId);
    expect(check).toMatchObject({
      question_id: BEST.id,
      answer: "Bowl",
      from: { kind: "facts", where: "Best margin, by your figures" },
    });
    expect(check!.from).toHaveProperty("figures", ["Bowl: 75%", "Speckled Mug: 50%"]);

    const state = await decide(check!.id, "yes");
    expect(state.check).toBeNull();
    const now = await current(BEST.key);
    expect(now).toMatchObject({
      status: "inferred",
      note: "found by ScaleX in the facts on record and confirmed by the owner",
      source: { kind: "inferred", confirmed: true },
    });
    expect((now!.source as { derived_from: string[] }).derived_from.length).toBeGreaterThan(3);
    expect((await lookUps())[0]).toMatchObject({ state: "confirmed" });
    expect(await open()).toBe(0);
  });

  it("a yes can be opened again and changed, and what nobody said yes to can't", async () => {
    await products();
    await act("look_up");
    await run();
    const [check] = await foundChecks(me.profileId, "en");
    await decide(check!.id, "yes");
    const { now, question } = await openChange(me.profileId, BEST.key);
    const held = (await current(BEST.key))!.value as { code: string };
    expect(now).toMatchObject({ kind: "value", wire: held.code });
    const other = question.options.find((o) => o.code !== held.code)!.code;
    await changeAnswer(me.accountId, me.profileId, BEST.key, { kind: "value", wire: other });
    expect(await current(BEST.key)).toMatchObject({
      status: "answered",
      value: { code: other },
      source: { kind: "owner_input" },
    });

    await says(BEST.key, "inferred", held, { kind: "inferred", derived_from: ["x"], method: "m" });
    await expect(openChange(me.profileId, BEST.key)).rejects.toMatchObject({ code: "not_askable" });
  });

  it("a no opens the question itself, and the same answer is not offered again", async () => {
    await products();
    await act("look_up");
    await run();
    const [check] = await foundChecks(me.profileId, "en");
    const state = await decide(check!.id, "no");
    expect(state.question?.id).toBe(BEST.id);
    expect(state.check).toBeNull();
    expect((await current(BEST.key))?.status).toBe("unknown");
    await expect(decide(check!.id, "yes")).rejects.toMatchObject({ status: 409 });

    await act("look_up");
    expect(await run()).toMatchObject({ found: 0, not_found: 1 });
  });

  it("a no, then not sure once more, asks in other words without looking at the same again", async () => {
    await products();
    for (let i = 0; i < 5; i += 1) await act("unknown");
    await run();
    const [check] = await foundChecks(me.profileId, "en");
    await decide(check!.id, "no");
    await act("unknown");
    expect(await live()).toMatchObject({ state: "not_found", given_up_at: null });
    expect((await ask(BEST.id)).question!.prompt).toContain("Pick whatever comes closest");
    expect(await run()).toEqual({ found: 0, not_found: 0, waiting: 0 });
    expect(llm).not.toHaveBeenCalled();
  });

  it("a yes and a no at once: one counts, the other is told it changed", async () => {
    await products();
    await act("look_up");
    await run();
    const [check] = await foundChecks(me.profileId, "en");
    const both = await Promise.allSettled([decide(check!.id, "yes"), decide(check!.id, "no")]);
    expect(both.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const yes = both[0]!.status === "fulfilled";
    expect((await current(BEST.key))?.status).toBe(yes ? "inferred" : "unknown");
    expect((await lookUps())[0]).toMatchObject({ state: yes ? "confirmed" : "declined" });
  });

  it("a yes to facts that say something else by now records nothing", async () => {
    await products();
    await act("look_up");
    await run();
    const [check] = await foundChecks(me.profileId, "en");
    const costs = await db
      .select()
      .from(fieldRecords)
      .where(
        and(
          eq(fieldRecords.profile_id, me.profileId),
          like(fieldRecords.field_key, "offers.%.cost_to_deliver"),
          isNull(fieldRecords.superseded_at),
        ),
      );
    const bowl = costs.find((r) => (r.value as { amount_minor: number }).amount_minor === 1000)!;
    await says(bowl.field_key, "answered", { amount_minor: 3900, currency: "EUR" });
    await expect(decide(check!.id, "yes")).rejects.toMatchObject({ code: "changed_since" });
    expect((await current(BEST.key))?.status).toBe("unknown");
    expect(await live()).toMatchObject({ state: "looking" });
  });

  it("on the website, in words that are there, and recorded as the owner's with the page", async () => {
    const PURPOSE = { id: "2.1.2.2", key: "presence.sells_on_website" };
    await says("presence.type", "answered", { code: "online_only" });
    await says(SITE, "answered", PAGE);
    await act("look_up", PURPOSE.id);
    page("Buy directly on our website. Pay by card at our checkout.");
    answers([
      { question: PURPOSE.id, value: "yes", currency: "", quote: "Buy directly on our website" },
    ]);
    expect(await run()).toMatchObject({ found: 1 });
    const [check] = await foundChecks(me.profileId, "en");
    expect(check).toMatchObject({ from: { kind: "page", quote: "Buy directly on our website" } });
    await decide(check!.id, "yes");
    expect(await current(PURPOSE.key)).toMatchObject({
      status: "answered",
      value: true,
      source: { kind: "owner_input" },
      note: expect.stringContaining(`found by ScaleX on ${PAGE}`),
    });
  });

  it("not when the quoted words are not on the page", async () => {
    await says("presence.type", "answered", { code: "online_only" });
    await says(SITE, "answered", PAGE);
    await act("look_up", "2.1.2.2");
    page("Handmade mugs.");
    answers([{ question: "2.1.2.2", value: "yes", currency: "", quote: "Pay by card here" }]);
    expect(await run()).toMatchObject({ found: 0, not_found: 1 });
  });
});

describe("not found", () => {
  const OTHER = "If you could sell more of just one of your products, which would it be?";

  it("comes back once in other words, and not sure again leaves every list for good", async () => {
    await products(false);
    await finish(BEST.key);
    await act("look_up");
    answers([], OTHER);
    expect(await run()).toMatchObject({ not_found: 1 });
    expect(await open()).toBe(1);

    const back = await getIntakeState(me.accountId, me.profileId);
    expect(back.question).toMatchObject({ id: BEST.id, prompt: OTHER });
    expect(back.question!.help).toContain(
      "Which of your products or services has the best profit margin",
    );
    expect(back.question!.can_look_up).toBeUndefined();
    expect(back.question!.options.map((o) => o.label)).toEqual([
      ...["Speckled Mug", "Bowl", "All of them equally"],
    ]);

    await act("unknown");
    expect(await open()).toBe(0);
    expect((await getIntakeState(me.accountId, me.profileId)).done).toBe(true);
    const sheet = await buildFactSheet(me.profileId);
    expect(sheet.with_lex).toMatchObject([
      { question_id: BEST.id, state: "not_found", looks: true },
    ]);
    // Theirs to open at any time, and never looked for in a loop.
    expect((await ask(BEST.id)).question).toMatchObject({ id: BEST.id });
    llm.mockClear();
    expect(await run()).toEqual({ found: 0, not_found: 0, waiting: 0 });
    expect(llm).not.toHaveBeenCalled();
  });

  it("a core question comes back after every question never asked", async () => {
    // Not from the person, so the first interview's minutes are not used up.
    const known = { kind: "system_default" };
    const CORE = "tooling.has_automations";
    const rest = async (priorities: readonly string[]) => {
      for (const q of await applicableQuestions(me.profileId)) {
        if (!priorities.includes(q.priority) || q.writes_to === CORE) continue;
        if (!(await current(q.writes_to))) await says(q.writes_to, "unknown", null, known);
      }
    };
    await rest(["core"]);
    expect((await getIntakeState(me.accountId, me.profileId)).question?.id).toBe("10.1c");
    await act("look_up", "10.1c");
    expect(await run()).toMatchObject({ not_found: 1 });
    const next = await getIntakeState(me.accountId, me.profileId);
    expect(next.question?.priority).toBe("important");
    await rest(["core", "important", "deep"]);
    expect((await getIntakeState(me.accountId, me.profileId)).question?.id).toBe("10.1c");
  });

  it("asks in words made from the bank's own when the model strays, and stays open when passed over", async () => {
    await products(false);
    await finish(BEST.key);
    await act("look_up");
    answers([], "Is it 500 pieces?");
    await run();
    expect((await ask(BEST.id)).question!.prompt).toMatch(/best profit margin\? Pick whatever/);
    await act("skip");
    expect((await live())!.passed_at).not.toBeNull();
    expect(await open()).toBe(1);
  });

  it("is looked at again when a website or an account appears", async () => {
    await products(false);
    await act("look_up");
    await run();
    await act("unknown");
    await db.insert(connections).values({
      account_id: me.accountId,
      provider: "shopify",
      purpose: "measure",
      status: "connected",
    });
    reads.mockClear();
    const day = await runDailyLookUps(new Date(), {
      profileIds: [me.profileId],
      reader: reads,
      llm,
    });
    expect(day).toMatchObject({ businesses: 1, not_found: 1, failed: 0 });
    // Still given up on: Lex found nothing, and the person was asked twice.
    expect(await live()).toMatchObject({ state: "not_found" });
    expect((await live())!.given_up_at).not.toBeNull();
  });
});

describe("the bounds", () => {
  it("tries a reading that failed once more, later, then asks again", async () => {
    await says("presence.type", "answered", { code: "online_only" });
    await says(SITE, "answered", PAGE);
    await act("look_up", "2.1.2.2");
    reads.mockRejectedValue(new Error("down"));
    expect(await run()).toMatchObject({ waiting: 1, not_found: 0 });
    // Not again at once: the run that took it may still be going.
    expect(await run()).toEqual({ found: 0, not_found: 0, waiting: 0 });
    const later = new Date(Date.now() + STALE_MS + 1000);
    expect(await run(later)).toMatchObject({ waiting: 0, not_found: 1 });
    expect(await live()).toMatchObject({ attempts: MAX_ATTEMPTS, state: "not_found" });
  });

  /** Every paid look-up of the day is used up. */
  async function dayUsedUp() {
    const window = 86_400_000;
    await db.insert(rateLimits).values({
      key: `look_up:${me.profileId}:${window}`,
      window_start: Math.floor(Date.now() / window) * window,
      count: LOOK_UPS_PER_DAY,
    });
  }

  it("past a business's day with no website to read, asks in the code's own words at once", async () => {
    await products(false);
    await act("look_up");
    await dayUsedUp();
    expect(await run()).toMatchObject({ waiting: 0, not_found: 1 });
    expect(llm).not.toHaveBeenCalled();
    expect((await live())!.wording!.text).toContain("Pick whatever comes closest");
  });

  it("past a business's day, waits for the next without using up an attempt", async () => {
    await says("presence.type", "answered", { code: "online_only" });
    await says(SITE, "answered", PAGE);
    await act("look_up", "2.1.2.2");
    await dayUsedUp();
    expect(await run()).toMatchObject({ waiting: 1, not_found: 0 });
    expect(llm).not.toHaveBeenCalled();
    expect(await live()).toMatchObject({ state: "looking", attempts: 0 });
  });

  it("decides nothing of another business", async () => {
    await products();
    await act("look_up");
    await run();
    const [check] = await foundChecks(me.profileId, "en");
    await expect(
      decideFound({
        accountId: me.accountId,
        profileId: randomUUID(),
        id: check!.id,
        choice: "yes",
        locale: "en",
      }),
    ).rejects.toMatchObject({ status: 409 });
  });
});
