// Feature 33 — the assistant acts, end to end on a real database with
// fake model clients. The guardrails as tests:
//   · a drafted change writes NOTHING until the owner's click, then
//     exactly one superseding fact (or one setting), sourced to the
//     owner's message, with a decision-log entry (rules 3, 7, 12)
//   · a second click changes nothing; a value that moved since the draft
//     is refused, never overwritten unseen
//   · an ambiguous request is a question ("Which day?"), and the owner's
//     short answer completes it
//   · something customers would see becomes a PROPOSAL on the click,
//     never an action; a request out in the world stays a proposal
//   · link-only rows offer nothing to confirm (removing a rule is no longer one: LX-O5)

import "dotenv/config";
import { and, eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "../../db";
import {
  accounts,
  assistantChanges,
  businessProfiles,
  connections,
  decisionLog,
  executions,
  fieldRecords,
  goals,
  intakeEvents,
  knowledgeEntries,
  modeDecisions,
  profileSnapshots,
  proposals,
  snapshotRecords,
  supportSettings,
  utterances,
} from "../../db/schema";
import { confidence } from "../core/confidence";
import { createField } from "../core/field";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import { addGoal } from "../content/goals";
import { haltExecutions, haltState, resumeExecutions } from "../execution/engine";
import type { ScheduleLlm } from "../hours/schedule";
import { HOURS_KEY, SCHEDULE_KEY } from "../hours/schedule";
import { loadBank } from "../bank/loader";
import type * as Usage from "../billing/usage";
import { bootstrapIntake } from "../intake/service";
import { readFieldHistory, writeField } from "../profile/field-store";
import type { LimitLlm } from "../proposals/hard-limits";
import { BOUNDARIES_KEY } from "../proposals/hard-limits";
import type { ChatSeams, IntentLlm } from "../chat/service";
import { postMessage } from "../chat/service";
import { openFindings } from "../validation/engine";
import { saidBeside } from "../core/own-words";
import { confirmChange } from "./changes";

/** The plan's AI allowance, used up only where a test says so. */
const allowance = vi.hoisted(() => ({ used: false }));
vi.mock("../billing/usage", async (original) => {
  const real = await original<typeof Usage>();
  return {
    ...real,
    assertWithinQuota: async (...args: Parameters<typeof real.assertWithinQuota>) => {
      if (allowance.used) throw new real.QuotaError("llm_tokens");
      return real.assertWithinQuota(...args);
    },
  };
});

const created: { account_id: string; profile_id: string }[] = [];

async function fresh() {
  const s = await bootstrapIntake();
  created.push(s);
  await db.insert(modeDecisions).values({
    profile_id: s.profile_id,
    mode: "instant",
    watch_weeks: null,
    inputs: { reasons: ["fixture"] },
    reasoning: "fixture",
    confidence: "0.900",
    review_at: new Date(Date.now() + 30 * 86_400_000).toISOString(),
  });
  return s;
}

async function ownerFact(profileId: string, key: string, value: unknown) {
  const at = isoDateTime(new Date().toISOString());
  await writeField(
    profileId,
    createField<unknown>({
      id: fieldId(key),
      value,
      status: "answered",
      confidence: confidence(0.75),
      source: { kind: "owner_input" },
      observed_at: at,
      recorded_at: at,
    }),
  );
}

/** A model that is never supposed to be called. */
const noModel: IntentLlm = async () => {
  throw new Error("the rules should have been enough — no model call expected");
};

const modelSays =
  (intent: string, change: Record<string, unknown> | null): IntentLlm =>
  async () => ({
    text: JSON.stringify({
      intent,
      change: {
        kind: "none",
        count: 1,
        day: "",
        open: "",
        close: "",
        closed: false,
        reply_hours: 0,
        band: "",
        on: "",
        provider: "",
        subject: "",
        value: "",
        ...(change ?? {}),
      },
    }),
    calls: [],
  });

const noLimits: LimitLlm = async () => ({ text: JSON.stringify({ limits: [] }), calls: [] });

const schedule: ScheduleLlm = async () => ({
  text: JSON.stringify({
    days: [
      ...["mon", "tue", "wed", "thu", "fri"].map((day) => ({
        day,
        closed: false,
        periods: [{ open: "09:00", close: "17:00" }],
        quote: "Mon–Fri 9 to 5",
      })),
      { day: "sat", closed: false, periods: [{ open: "09:00", close: "14:00" }], quote: "Sat 9–2" },
      { day: "sun", closed: true, periods: [], quote: "Sun closed" },
    ],
    unparsed: [],
  }),
  calls: [],
});

async function changeLogEntries(profileId: string) {
  return db
    .select()
    .from(decisionLog)
    .where(and(eq(decisionLog.profile_id, profileId), eq(decisionLog.kind, "assistant_change")));
}

// The answers read the fact sheet, which needs a current bank. CI starts with an
// empty database and runs the largest files first, so each file loads its own.
beforeAll(async () => {
  await loadBank("specs/question-bank-v1.json");
});

afterAll(async () => {
  const ids = created.map((s) => s.profile_id);
  if (ids.length > 0) {
    const props = await db
      .select({ id: proposals.id })
      .from(proposals)
      .where(inArray(proposals.profile_id, ids));
    if (props.length > 0) {
      await db.delete(executions).where(
        inArray(
          executions.proposal_id,
          props.map((p) => p.id),
        ),
      );
    }
    await db.delete(assistantChanges).where(inArray(assistantChanges.profile_id, ids));
    await db.delete(knowledgeEntries).where(inArray(knowledgeEntries.profile_id, ids));
    await db.delete(proposals).where(inArray(proposals.profile_id, ids));
    await db.delete(supportSettings).where(inArray(supportSettings.profile_id, ids));
    await db.delete(utterances).where(inArray(utterances.profile_id, ids));
    await db.delete(modeDecisions).where(inArray(modeDecisions.profile_id, ids));
    await db.delete(intakeEvents).where(inArray(intakeEvents.profile_id, ids));
    const snaps = await db
      .select({ id: profileSnapshots.id })
      .from(profileSnapshots)
      .where(inArray(profileSnapshots.profile_id, ids));
    if (snaps.length > 0) {
      await db.delete(snapshotRecords).where(
        inArray(
          snapshotRecords.snapshot_id,
          snaps.map((x) => x.id),
        ),
      );
    }
    await db.delete(profileSnapshots).where(inArray(profileSnapshots.profile_id, ids));
    await db.delete(fieldRecords).where(inArray(fieldRecords.profile_id, ids));
    await db.delete(goals).where(inArray(goals.profile_id, ids));
    await db.delete(businessProfiles).where(inArray(businessProfiles.id, ids));
  }
  for (const s of created) {
    await resumeExecutions(s.account_id);
    await db.delete(accounts).where(eq(accounts.id, s.account_id));
  }
});

describe("opening hours — ambiguity, then one superseding fact on the click", () => {
  it("asks which day, reads the answer, quotes the current value, writes nothing until confirmed", async () => {
    const s = await fresh();
    await ownerFact(s.profile_id, HOURS_KEY, "Mon–Fri 9 to 5, Sat 9–2, Sun closed");
    const seams: ChatSeams = { intentLlm: noModel, scheduleLlm: schedule };

    const first = await postMessage(
      s.profile_id,
      s.account_id,
      "Change my opening hours to 10-4",
      seams,
    );
    expect(first.change?.status).toBe("asked");
    expect(first.reply.text).toBe("Which day?");

    const second = await postMessage(s.profile_id, s.account_id, "Saturday", seams);
    const card = second.change;
    expect(card?.status).toBe("prepared");
    expect(card?.kind).toBe("opening_hours");
    expect(card?.current_text).toBe("09:00 to 14:00");
    expect(card?.proposed_text).toBe("10:00 to 16:00");
    expect(second.reply.text).toContain("Your Saturday hours are 09:00 to 14:00 now");
    expect(second.reply.text).not.toMatch(/\bdone\b/i);
    expect(card?.link).toBe("/profile?focus=fact-presence.opening_hours");
    // The question is closed by its answer.
    const [question] = await db
      .select()
      .from(assistantChanges)
      .where(eq(assistantChanges.id, first.change?.id as string));
    expect(question?.status).toBe("superseded");

    // Drafting wrote nothing — not the answer, not even the parse cache.
    expect(await readFieldHistory(s.profile_id, HOURS_KEY)).toHaveLength(1);
    expect(await readFieldHistory(s.profile_id, SCHEDULE_KEY)).toHaveLength(0);
    expect(await changeLogEntries(s.profile_id)).toHaveLength(0);

    // Idea 52: the click asks for the role the screen's own route asks for —
    // a manager can't change the business's facts from the chat either.
    await expect(
      confirmChange({
        profileId: s.profile_id,
        accountId: s.account_id,
        changeId: card?.id as string,
        signedIn: true,
        role: "manager",
      }),
    ).rejects.toThrow("Only an owner can change the business's facts, goals or limits.");
    expect(await readFieldHistory(s.profile_id, HOURS_KEY)).toHaveLength(1);

    const done = await confirmChange({
      profileId: s.profile_id,
      accountId: s.account_id,
      changeId: card?.id as string,
      signedIn: false,
      role: "owner",
    });
    expect(done.status).toBe("applied");
    expect(done.result_text).toMatch(/^Changed\./);

    const history = await readFieldHistory<string>(s.profile_id, HOURS_KEY);
    expect(history).toHaveLength(2); // superseded, never overwritten
    expect(history[0]?.superseded_at).not.toBeNull();
    const now = history[1]?.field;
    expect(now?.value).toContain("Sat 10:00 to 16:00");
    expect(now?.value).toContain("Mon 09:00 to 17:00");
    expect(now?.value).toContain("Sun closed");
    expect(now?.source).toEqual({ kind: "conversation", utterance_id: second.owner.id });
    expect(now?.confidence).toBe(0.7);
    expect(await changeLogEntries(s.profile_id)).toHaveLength(1);

    // A second click changes nothing.
    const again = await confirmChange({
      profileId: s.profile_id,
      accountId: s.account_id,
      changeId: card?.id as string,
      signedIn: false,
    });
    expect(again.status).toBe("applied");
    expect(await readFieldHistory(s.profile_id, HOURS_KEY)).toHaveLength(2);
    expect(await changeLogEntries(s.profile_id)).toHaveLength(1);
  });

  it("two days in one message is a question, never two changes", async () => {
    const s = await fresh();
    const out = await postMessage(
      s.profile_id,
      s.account_id,
      "Set Saturday and Sunday hours to 10-4",
      { intentLlm: noModel, scheduleLlm: schedule },
    );
    expect(out.change?.status).toBe("asked");
    expect(out.reply.text).toContain("One day at a time");
    expect(out.reply.text).toContain("Saturday or Sunday");
  });

  it("more than one change named, as the model counts it, is asked about — no chaining", async () => {
    const s = await fresh();
    const out = await postMessage(
      s.profile_id,
      s.account_id,
      "Make the hours later and update the reply thing too",
      { intentLlm: modelSays("request", { kind: "opening_hours", count: 2 }) },
    );
    expect(out.change?.status).toBe("asked");
    expect(out.reply.text).toContain("more than one change");
  });
});

describe("a fact — prepared from 'change my X to Y', refused when it moved", () => {
  it("writes exactly one superseding fact on the click, sourced to the message", async () => {
    const s = await fresh();
    await ownerFact(s.profile_id, "identity.team_size", 3);
    const out = await postMessage(s.profile_id, s.account_id, "Change my team size to 5", {
      intentLlm: noModel,
    });
    expect(out.change?.status).toBe("prepared");
    expect(out.change?.current_text).toBe("3");
    expect(out.change?.proposed_text).toBe("5");
    expect(out.reply.text).toContain("Your team size is 3 now");
    expect(await readFieldHistory(s.profile_id, "identity.team_size")).toHaveLength(1);

    await confirmChange({
      profileId: s.profile_id,
      accountId: s.account_id,
      changeId: out.change?.id as string,
      signedIn: false,
    });
    const history = await readFieldHistory(s.profile_id, "identity.team_size");
    expect(history).toHaveLength(2);
    expect(history[1]?.field.value).toBe(5);
    expect(history[1]?.field.source.kind).toBe("conversation");
    const [owner] = await db.select().from(utterances).where(eq(utterances.id, out.owner.id));
    expect(owner?.confirmed).toBe(true);
    expect(owner?.extracted_fields).toEqual(["identity.team_size"]);
  });

  it("a value that moved between the draft and the click is not overwritten", async () => {
    const s = await fresh();
    await ownerFact(s.profile_id, "identity.team_size", 3);
    const out = await postMessage(s.profile_id, s.account_id, "Change my team size to 5", {
      intentLlm: noModel,
    });
    await ownerFact(s.profile_id, "identity.team_size", 4); // changed on the intake meanwhile
    const row = await confirmChange({
      profileId: s.profile_id,
      accountId: s.account_id,
      changeId: out.change?.id as string,
      signedIn: false,
    });
    expect(row.status).toBe("stale");
    expect(row.result_text).toContain("it's 4 now");
    const history = await readFieldHistory(s.profile_id, "identity.team_size");
    expect(history.map((h) => h.field.value)).toEqual([3, 4]);
    expect(await changeLogEntries(s.profile_id)).toHaveLength(0);
  });

  it("a range is asked about, and the figure given next is the one taken", async () => {
    const s = await fresh();
    await ownerFact(s.profile_id, "identity.team_size", 3);
    const say = (text: string) =>
      postMessage(s.profile_id, s.account_id, text, { intentLlm: noModel });
    const range = await say("Change my team size to between 4 and 6");
    expect(range.change?.status).toBe("asked");
    expect(range.reply.text).toContain("Which one figure is closest?");
    expect((await say("5")).change).toMatchObject({ status: "prepared", proposed_text: "5" });
  });

  it("a value that isn't one is a question, not a guess", async () => {
    const s = await fresh();
    await ownerFact(s.profile_id, "identity.team_size", 3);
    const out = await postMessage(s.profile_id, s.account_id, "Change my team size to lots", {
      intentLlm: noModel,
    });
    expect(out.change?.status).toBe("asked");
    expect(out.reply.text).toContain("I need a number");
  });

  it("holds a percent to the bank's 0–100 and asks back on a fraction (review 2026-10-23, #13)", async () => {
    const s = await fresh();
    await ownerFact(s.profile_id, "revenue.generates_revenue", { code: "yes", label_raw: null });
    await ownerFact(s.profile_id, "revenue.repeat_customer_rate", 20);
    const say = (text: string) =>
      postMessage(s.profile_id, s.account_id, text, { intentLlm: noModel });

    const fraction = await say("Change my repeat customer rate to 0.35");
    expect(fraction.change?.status).toBe("asked");
    expect(fraction.reply.text).toContain("Did you mean 35 %?");

    const huge = await say("Change my repeat customer rate to 4000");
    expect(huge.change?.status).toBe("asked");
    expect(huge.reply.text).toContain("a number from 0 to 100");

    const fine = await say("Change my repeat customer rate to 35");
    expect(fine.change?.status).toBe("prepared");
    expect(fine.change?.proposed_text).toBe("35");
    // Nothing was written by any of the three.
    expect(await readFieldHistory(s.profile_id, "revenue.repeat_customer_rate")).toHaveLength(1);
  });
});

describe("a choice changed in the owner's own words (data-model §3.4)", () => {
  const KIND = "identity.business_type";
  const NONE = { options: [], covers_all: false, nearest: [], how_near: "none" };
  /** Each reading in turn; the option is found by its words in the list the model is shown. */
  const reads = (...says: { outcome: string; option?: string; near?: string; more?: string }[]) => {
    const asked: string[] = [];
    const optionLlm: NonNullable<ChatSeams["optionLlm"]> = async ({ user }) => {
      const say = says[asked.length]!;
      asked.push(user);
      const at = (w: string) => Number(new RegExp(`^(\\d+)\\. "[^"]*${w}`, "im").exec(user)![1]);
      const more = say.more ? [at(say.more)] : [];
      const text = JSON.stringify({
        ...{ ...NONE, outcome: say.outcome },
        ...(say.option ? { options: [at(say.option), ...more], covers_all: true } : {}),
        ...(say.near ? { nearest: [at(say.near), ...more], how_near: "same_kind" } : {}),
      });
      return { text, calls: [] };
    };
    return { asked, seams: { intentLlm: noModel, optionLlm } as ChatSeams };
  };
  const confirm = (s: { profile_id: string; account_id: string }, changeId: string) =>
    confirmChange({
      ...{ profileId: s.profile_id, accountId: s.account_id, changeId, signedIn: false },
      role: "owner",
    });
  const current = async (profileId: string, key: string) =>
    (await readFieldHistory<unknown>(profileId, key)).find((h) => h.superseded_at === null)?.field;

  it("keeps the words as the answer, says what is nearest, and writes both on the click", async () => {
    const s = await fresh();
    await ownerFact(s.profile_id, KIND, { code: "cafe" });
    const { asked, seams } = reads({ outcome: "none_fits", near: "salon" });
    const out = await postMessage(
      s.profile_id,
      s.account_id,
      "Change my business type to mobile dog grooming with a bar",
      seams,
    );
    expect(asked).toHaveLength(1);
    expect(out.change).toMatchObject({ status: "prepared", kind: "fact_value" });
    expect(out.change?.proposed_text).toBe("mobile dog grooming with a bar");
    expect(out.reply.text).toContain("Closest on the list");
    expect(await readFieldHistory(s.profile_id, KIND)).toHaveLength(1);

    await confirm(s, out.change!.id);
    expect((await current(s.profile_id, KIND))?.value).toEqual({
      ...{ code: "other", label_raw: "mobile dog grooming with a bar" },
    });
    expect(await current(s.profile_id, `${KIND}_nearest`)).toMatchObject({ status: "inferred" });
  });

  it("has an open finding quote the new words, not the ones they replaced", async () => {
    const s = await fresh();
    const eur = (major: number) => ({ amount_minor: major * 100, currency: "EUR" });
    const cost = crypto.randomUUID();
    await ownerFact(s.profile_id, "revenue.generates_revenue", { code: "yes" });
    await ownerFact(s.profile_id, "revenue.trend", { code: "growing" });
    await ownerFact(s.profile_id, "revenue.monthly_revenue", eur(1_000));
    await ownerFact(s.profile_id, `costs.${cost}.amount`, eur(2_000));
    await ownerFact(s.profile_id, `costs.${cost}.cadence`, { code: "monthly" });
    const said = async () =>
      (await openFindings(s.profile_id))
        .filter((f) => f.rule_id === "costs_exceed_revenue")
        .map((f) => (f.message as { en: string }).en);
    expect(await said()).toHaveLength(1);
    const near = { outcome: "none_fits", near: "growing" };
    const { seams } = reads(near, near);
    for (const words of ["up a bit since spring", "climbing slowly"]) {
      const text = `Change my revenue trend to ${words}`;
      const out = await postMessage(s.profile_id, s.account_id, text, seams);
      expect(out.change?.status, out.reply.text).toBe("prepared");
      await confirm(s, out.change!.id);
      const open = await said();
      expect(open).toHaveLength(1);
      expect(open[0]).toContain(`“${words}”`);
    }
  });

  it("asks when the words read as an option that decides what comes next, and a yes takes it", async () => {
    const s = await fresh();
    const LEGAL = "legal.entity_type";
    await ownerFact(s.profile_id, LEGAL, { code: "sole_trader" });
    const { seams } = reads({ outcome: "read", option: "not registered" });
    const say = (text: string) => postMessage(s.profile_id, s.account_id, text, seams);
    const first = await say("Change my legal entity type to nothing filed yet");
    expect(first.change?.status).toBe("asked");
    expect(first.reply.text).toContain("how I read “nothing filed yet”");
    const second = await say("yes");
    expect(second.change?.status).toBe("prepared");
    await confirm(s, second.change!.id);
    expect((await current(s.profile_id, LEGAL))?.value).toMatchObject({ code: "not_registered" });
  });

  /** Lex has asked whether "nothing filed yet" is the option "Not registered". */
  const askedLegal = async (seams: ChatSeams, text = LEGAL_SAID) => {
    const s = await fresh();
    await ownerFact(s.profile_id, "legal.entity_type", { code: "sole_trader" });
    const say = (said: string) => postMessage(s.profile_id, s.account_id, said, seams);
    const first = await say(text);
    expect(first.change).toMatchObject({ status: "asked" });
    expect(first.reply.text).toContain("how I read “nothing filed yet”");
    return { s, say };
  };
  const LEGAL_SAID = "Change my legal entity type to nothing filed yet";
  const notRegistered = { outcome: "read", option: "not registered" };

  it("a yes or a no said in more words is never saved as the answer, and is read once", async () => {
    const yes = reads(notRegistered);
    const took = await (await askedLegal(yes.seams)).say("Yes, that's it");
    expect(took.change?.status).toBe("prepared");
    expect(took.change?.payload.value).toMatchObject({ code: "not_registered" });
    expect(yes.asked).toHaveLength(1);

    const no = reads(notRegistered);
    const kept = await (await askedLegal(no.seams)).say("No, keep my own words");
    expect(kept.change).toMatchObject({ status: "prepared", proposed_text: "nothing filed yet" });
    expect(no.asked).toHaveLength(1);
  });

  it("asks again when a reply says more than a yes or a no, and still knows what it asked", async () => {
    const { asked, seams } = reads(notRegistered);
    const { say } = await askedLegal(seams);
    const unclear = await say("Yes, but we start in May");
    expect(unclear.change?.status).toBe("asked");
    expect(unclear.reply.text).toContain("or stay “nothing filed yet”");
    const took = await say("yes it is");
    expect(took.change?.payload.value).toMatchObject({ code: "not_registered" });
    expect(asked).toHaveLength(1);
  });

  it("takes another option named after the no", async () => {
    const { seams } = reads(notRegistered);
    const { say } = await askedLegal(seams);
    const other = await say("No, it's a partnership");
    expect(other.change?.payload.value).toMatchObject({ code: "partnership" });
  });

  it("knows what it asked when the first message was the model's to read", async () => {
    let intents = 0;
    const byModel = modelSays("correct", {
      ...{ kind: "fact_value", subject: "legal entity type", value: "nothing filed yet" },
    });
    const { asked, seams } = reads(notRegistered);
    const { say } = await askedLegal(
      {
        ...seams,
        intentLlm: async (args) => {
          intents += 1;
          return byModel(args);
        },
      },
      "About our legal entity type, there is nothing filed yet",
    );
    const took = await say("Yes, that's it");
    expect(took.change).toMatchObject({ status: "prepared", kind: "fact_value" });
    expect(took.change?.payload.value).toMatchObject({ code: "not_registered" });
    expect([intents, asked.length]).toEqual([1, 1]);
  });

  it("never saves a reply about something else as the answer", async () => {
    const { seams } = reads(notRegistered);
    const quiet = {
      ...seams,
      intentLlm: modelSays("tell", null),
      answerLlm: async () => ({ text: "All right.", calls: [] }),
    };
    const { s, say } = await askedLegal(quiet);
    expect((await say("let me check with my accountant")).change).toBeNull();
    expect((await current(s.profile_id, "legal.entity_type"))?.value).toMatchObject({
      code: "sole_trader",
    });
  });

  it("asks when a bare yes is given as the answer itself", async () => {
    const s = await fresh();
    await ownerFact(s.profile_id, KIND, { code: "cafe" });
    const { asked, seams } = reads();
    const say = (text: string) => postMessage(s.profile_id, s.account_id, text, seams);
    expect((await say("Change my business type to yes")).change?.status).toBe("asked");
    expect(asked).toHaveLength(0);
  });

  it("a size said in other words is the owner's own, and a size by its name is that one", async () => {
    const s = await fresh();
    await ownerFact(s.profile_id, "identity.team_size", 4);
    await ownerFact(s.profile_id, "identity.size_band", { code: "medium" });
    const { seams } = reads({ outcome: "none_fits", near: "small" });
    const say = (text: string) => postMessage(s.profile_id, s.account_id, text, seams);
    const words = await say("Change my business size to a family business, four of us");
    expect(words.change).toMatchObject({
      ...{ status: "prepared", kind: "size_band" },
      proposed_text: "a family business, four of us",
    });
    const named = await say("Change my business size to a small team");
    expect(named.change).toMatchObject({ status: "prepared", proposed_text: "a small team" });
  });

  it("says what is nearest in the reply to a change made at once", async () => {
    const s = await fresh();
    await ownerFact(s.profile_id, KIND, { code: "cafe" });
    const made = async (text: string, seams: ChatSeams) => {
      const at = [s.profile_id, s.account_id, text, seams] as const;
      return postMessage(...at, "owner", "en", null, "00000000-0000-4000-8000-000000000001");
    };
    const on = { lexActsOn: async () => true, lexShowsOn: async () => false };
    const near = reads({ outcome: "none_fits", near: "salon" });
    const words = await made("Change my business type to mobile dog grooming", {
      ...{ ...near.seams, ...on },
    });
    expect(words.change?.status).toBe("applied");
    expect(words.reply.text).toMatch(/^Done\. Before: .*\. Your words stay as they are\. Closest/);
    const option = await made("Change my business type to restaurant", { ...reads().seams, ...on });
    expect(option.reply.text).toMatch(/^Done\. Before: /);
    expect(option.reply.text).not.toContain("Closest");
  });

  it("keeps the words on a no, and where the option decides nothing they are never swapped", async () => {
    const s = await fresh();
    await ownerFact(s.profile_id, "legal.entity_type", { code: "sole_trader" });
    await ownerFact(s.profile_id, KIND, { code: "cafe" });
    const none = { outcome: "read", option: "not registered" };
    const { seams } = reads(none, { outcome: "read", option: "salon" });
    const say = (text: string) => postMessage(s.profile_id, s.account_id, text, seams);
    await say("Change my legal entity type to nothing filed yet");
    const kept = await say("no");
    expect(kept.change).toMatchObject({ status: "prepared", proposed_text: "nothing filed yet" });
    const hair = await say("Change my business type to hair studio");
    expect(hair.change).toMatchObject({ status: "prepared", proposed_text: "hair studio" });
  });

  it("an option by its name needs no reading, and 'not sure' is never the answer", async () => {
    const s = await fresh();
    await ownerFact(s.profile_id, KIND, { code: "cafe" });
    const { asked, seams } = reads();
    const say = (text: string) => postMessage(s.profile_id, s.account_id, text, seams);
    expect((await say("Change my business type to restaurant")).change?.status).toBe("prepared");
    expect((await say("Change my business type to not sure")).change?.status).toBe("asked");
    const long = await say(`Change my business type to ${"dogs, cats, ".repeat(20)}`);
    expect(long.change?.status).toBe("asked");
    expect(long.reply.text).toContain("at most 200 characters");
    expect(asked).toHaveLength(0);
  });

  it("names the options of a list that can't hold words", async () => {
    const s = await fresh();
    await ownerFact(s.profile_id, "revenue.generates_revenue", { code: "yes" });
    const { asked, seams } = reads({ outcome: "none_fits" });
    const out = await postMessage(
      s.profile_id,
      s.account_id,
      "Change my generates revenue to every other summer",
      seams,
    );
    expect(out.change?.status).toBe("asked");
    expect(out.reply.text).toContain("is one of these:");
    expect(asked).toHaveLength(1);
  });

  it("names the closest options of such a list and why, and a yes takes the one", async () => {
    const s = await fresh();
    await ownerFact(s.profile_id, "revenue.generates_revenue", { code: "yes" });
    const { asked, seams } = reads({ outcome: "none_fits", near: "(?:previously|before)" });
    const say = (text: string) => postMessage(s.profile_id, s.account_id, text, seams);
    const out = await say("Change my generates revenue to we did until the move");
    expect(out.change?.status).toBe("asked");
    expect(out.reply.text).toContain("has to be one of its options, because");
    expect(out.reply.text).toContain("Closest to “we did until the move”");
    const took = await say("yes");
    expect(took.change).toMatchObject({ status: "prepared", kind: "fact_value" });
    expect(took.change?.payload).toMatchObject({ said: "we did until the move" });
    expect(asked).toHaveLength(1);
    await confirm(s, took.change!.id);
    const field = await current(s.profile_id, "revenue.generates_revenue");
    expect((field?.value as { code: string }).code).toBe("previously");
    expect(saidBeside(field?.note)).toEqual({
      said: "we did until the move",
      note: "confirmed in chat",
    });
  });

  it("puts one thing on a list and takes one off it, and leaves the rest (TASKS-TEDI 183)", async () => {
    const s = await fresh();
    const SELLS = "identity.sells";
    await ownerFact(s.profile_id, SELLS, [{ code: "services" }]);
    const { seams } = reads({ outcome: "none_fits", near: "physical" });
    const say = (text: string) => postMessage(s.profile_id, s.account_id, text, seams);
    const add = await say("We also sell gift boxes, add that");
    expect(add.change).toMatchObject({ status: "prepared", kind: "fact_value" });
    expect(await readFieldHistory(s.profile_id, SELLS)).toHaveLength(1);
    await confirm(s, add.change!.id);
    const both = [{ code: "services" }, { code: "other", label_raw: "gift boxes" }];
    expect((await current(s.profile_id, SELLS))?.value).toEqual(both);
    expect((await current(s.profile_id, `${SELLS}_nearest`))?.value).toEqual([
      { code: "physical_products" },
    ]);

    const gone = await say("Remove candles from what we sell");
    expect(gone.reply.text).toContain("can't find “candles”");
    const off = await say("Remove gift boxes from what we sell");
    await confirm(s, off.change!.id);
    expect((await current(s.profile_id, SELLS))?.value).toEqual([{ code: "services" }]);
    expect((await current(s.profile_id, `${SELLS}_nearest`))?.value ?? null).toBeNull();
    // The last one stays: an empty list is no answer.
    const last = await say("Remove services from what we sell");
    expect(last.change?.status).not.toBe("prepared");
    expect((await current(s.profile_id, SELLS))?.value).toEqual([{ code: "services" }]);
  });

  describe("one thing for a list that reads as an option (TASKS-TEDI 183)", () => {
    const SELLS = "identity.sells";
    const physical = { outcome: "read", option: "physical" };
    const selling = async (codes: string[], seams: ChatSeams) => {
      const s = await fresh();
      await ownerFact(
        s.profile_id,
        SELLS,
        codes.map((code) => ({ code })),
      );
      return {
        s,
        say: (text: string) => postMessage(s.profile_id, s.account_id, text, seams),
      };
    };
    const gifts = { code: "other", label_raw: "gift boxes" };

    it("goes on as it is where that option is there, and is asked about where it isn't", async () => {
      const there = await selling(["physical_products"], reads(physical).seams);
      const on = await there.say("We also sell gift boxes, add that");
      expect(on.change).toMatchObject({ status: "prepared" });
      expect(on.change?.payload.value).toEqual([{ code: "physical_products" }, gifts]);

      const not = await selling(["services"], reads(physical).seams);
      const ask = await not.say("We also sell gift boxes, add that");
      expect(ask.change?.status).toBe("asked");
      const yes = await not.say("yes");
      expect(yes.change?.payload.value).toEqual([
        { code: "services" },
        { code: "physical_products" },
      ]);
    });

    it("keeps an option named beside it, on a yes and on a no", async () => {
      for (const [reply, last] of [
        ["yes", { code: "physical_products" }],
        ["no", gifts],
      ] as const) {
        const { say } = await selling(["services"], reads(physical).seams);
        const ask = await say("Add subscriptions and gift boxes to what we sell");
        expect(ask.change?.status).toBe("asked");
        expect(ask.reply.text).toContain("Either way I add “Subscriptions");
        const value = (await say(reply)).change?.payload.value as { code: string }[];
        expect(value, reply).toHaveLength(3);
        expect(value, reply).toEqual(expect.arrayContaining([{ code: "subscriptions" }, last]));
      }
    });

    it("takes every option it was read as, and only the ones not there are asked about", async () => {
      const both = { ...physical, more: "subscriptions" };
      const { say } = await selling(["services"], reads(both).seams);
      const ask = await say("Add a monthly candle box to what we sell");
      expect(ask.reply.text).toMatch(/“Physical[^”]*” and “Subscriptions/);
      expect((await say("yes")).change?.payload.value).toEqual([
        { code: "services" },
        { code: "physical_products" },
        { code: "subscriptions" },
      ]);

      const one = await selling(["physical_products"], reads(both).seams);
      const less = await one.say("Add a monthly candle box to what we sell");
      expect(less.reply.text).not.toContain("“Physical");
      expect((await one.say("yes")).change?.payload.value).toEqual([
        { code: "physical_products" },
        { code: "subscriptions" },
      ]);
    });

    it("goes on beside longer words kept from before, which stay as they are", async () => {
      const long = { code: "other", label_raw: "wooden toy ".repeat(25).trim() };
      const s = await fresh();
      await ownerFact(s.profile_id, SELLS, [{ code: "services" }, long]);
      const text = "Add subscriptions to what we sell";
      const out = await postMessage(s.profile_id, s.account_id, text, reads().seams);
      expect(out.change).toMatchObject({ status: "prepared" });
      expect(out.change?.payload.value).toEqual(
        expect.arrayContaining([{ code: "services" }, { code: "subscriptions" }, long]),
      );
    });

    it("adds what was named when the rest can't be kept, and says so", async () => {
      const value = `subscriptions and ${"wooden toy ".repeat(25).trim()}`;
      const change = { kind: "fact_value", subject: "what we sell", value, list: "add" };
      const { say } = await selling(["services"], {
        ...reads().seams,
        intentLlm: modelSays("correct", change),
      });
      const out = await say(`Add ${value} to what we sell`);
      expect(out.change?.payload.value).toEqual([{ code: "services" }, { code: "subscriptions" }]);
      expect(out.reply.text).toContain("The rest isn't on it yet");
    });
  });

  it("keeps the words beside whichever option is named, where the list can't hold them", async () => {
    const said = "we did until the move";
    const ask = async (near: string, more?: string) => {
      const s = await fresh();
      await ownerFact(s.profile_id, "revenue.generates_revenue", { code: "yes" });
      const { asked, seams } = reads({ outcome: "none_fits", near, ...(more ? { more } : {}) });
      const say = (text: string) => postMessage(s.profile_id, s.account_id, text, seams);
      const first = await say(`Change my generates revenue to ${said}`);
      expect(first.change?.status).toBe("asked");
      return { asked, first, say };
    };
    const names = (text: string) => [...text.matchAll(/“([^”]+)”/g)].map((m) => m[1]!);

    // Two named: a yes picks neither, a name does.
    const two = await ask("(?:previously|before)", "not launched");
    const closest = names(two.first.reply.text.split("Closest to")[1]!).slice(1);
    expect(closest).toHaveLength(2);
    expect((await two.say("yes")).change?.status).toBe("asked");
    const took = await two.say(closest[1]!);
    expect(took.change).toMatchObject({ status: "prepared", payload: { said } });
    expect(two.asked).toHaveLength(1);

    // An option of the list that is itself called "No" is one that can be named.
    const no = await (await ask("(?:previously|before)", '(?<=")no"')).say("No");
    expect(no.change).toMatchObject({
      status: "prepared",
      payload: { value: { code: "no" }, said },
    });

    // One named, and another taken instead; after a no as well.
    for (const refused of [false, true]) {
      const one = await ask("(?:previously|before)");
      if (refused) expect((await one.say("no")).reply.text).toContain("is one of these:");
      const other = await one.say(closest[1]!);
      expect(other.change, String(refused)).toMatchObject({
        status: "prepared",
        payload: { said },
      });
      expect(other.change?.payload.value).not.toMatchObject({ code: "previously" });
    }
  });

  it("never offers the record the words of an older answer were kept in", async () => {
    const s = await fresh();
    await ownerFact(s.profile_id, KIND, { code: "other" });
    await ownerFact(s.profile_id, `${KIND}_other`, "dog hotel");
    const { seams } = reads({ outcome: "none_fits" });
    const out = await postMessage(
      s.profile_id,
      s.account_id,
      "Change my business type other to cat hotel",
      seams,
    );
    expect(out.change).toMatchObject({ status: "prepared", current_text: "dog hotel" });
    await confirm(s, out.change!.id);
    expect((await current(s.profile_id, KIND))?.value).toMatchObject({ label_raw: "cat hotel" });
  });
});

describe("a standing rule and a goal", () => {
  it("a limit is drafted, and only the click appends it", async () => {
    const s = await fresh();
    const out = await postMessage(s.profile_id, s.account_id, "We never discount", {
      intentLlm: noModel,
    });
    expect(out.intent).toBe("limit");
    expect(out.change?.status).toBe("prepared");
    expect(out.reply.text).toContain("held against it until you remove it"); // LX-O5
    expect(await readFieldHistory(s.profile_id, BOUNDARIES_KEY)).toHaveLength(0);
    await confirmChange({
      profileId: s.profile_id,
      accountId: s.account_id,
      changeId: out.change?.id as string,
      signedIn: false,
    });
    const history = await readFieldHistory<string>(s.profile_id, BOUNDARIES_KEY);
    expect(history).toHaveLength(1);
    expect(history[0]?.field.value).toBe("We never discount");
  });

  it("removing a rule is drafted, and the click supersedes it (LX-O5, the owner 2026-11-29)", async () => {
    const s = await fresh();
    await ownerFact(s.profile_id, BOUNDARIES_KEY, "We never discount\nNo cold calls");
    const out = await postMessage(s.profile_id, s.account_id, "Remove the discount rule", {
      intentLlm: noModel,
    });
    expect(out.change?.status).toBe("prepared");
    expect(out.change?.current_text).toContain("We never discount");
    expect(out.change?.proposed_text).toBe("No cold calls");
    await confirmChange({
      profileId: s.profile_id,
      accountId: s.account_id,
      changeId: out.change?.id as string,
      signedIn: true,
    });
    const history = await readFieldHistory<string>(s.profile_id, BOUNDARIES_KEY);
    expect(history.map((h) => h.field.value)).toContain("No cold calls");
    expect(history).toHaveLength(2); // the old rules stay in the history (rule 3)
  });

  it("rewording the one goal supersedes its statement on the click", async () => {
    const s = await fresh();
    const goal = await addGoal(s.profile_id, { statement: "30 new customers a month" });
    const out = await postMessage(
      s.profile_id,
      s.account_id,
      "Change my goal to 40 new customers a month",
      { intentLlm: noModel },
    );
    expect(out.change?.status).toBe("prepared");
    expect(out.change?.current_text).toBe("30 new customers a month");
    expect(out.change?.link).toBe(`/progress?focus=goal-${goal.goal_id}`);
    const key = `goals.${goal.goal_id}.statement`;
    expect(await readFieldHistory(s.profile_id, key)).toHaveLength(1);
    await confirmChange({
      profileId: s.profile_id,
      accountId: s.account_id,
      changeId: out.change?.id as string,
      signedIn: false,
    });
    const history = await readFieldHistory(s.profile_id, key);
    expect(history).toHaveLength(2);
    expect(history[1]?.field.value).toBe("40 new customers a month");
  });
});

describe("settings and the stop", () => {
  it("a change made on the owner's words says it is done, not that it waits for a press", async () => {
    const s = await fresh();
    const out = await postMessage(
      s.profile_id,
      s.account_id,
      "Change our reply time to 4 hours",
      { intentLlm: noModel, lexActsOn: async () => true },
      "owner",
      "en",
      null,
      crypto.randomUUID(),
    );
    expect(out.change?.status).toBe("applied");
    expect(out.reply.text).toBe("Done. Before: no reply time set.");
    const [kept] = await db.select().from(utterances).where(eq(utterances.id, out.reply.id));
    expect(kept?.text).toBe(out.reply.text);
  });

  it("the reply time needs a signed-in owner, as the Support page does, then sets one setting", async () => {
    const s = await fresh();
    const out = await postMessage(s.profile_id, s.account_id, "Change our reply time to 4 hours", {
      intentLlm: noModel,
    });
    expect(out.change?.status).toBe("prepared");
    expect(out.change?.current_text).toBe("no reply time set");
    const id = out.change?.id as string;
    await expect(
      confirmChange({
        profileId: s.profile_id,
        accountId: s.account_id,
        changeId: id,
        signedIn: false,
      }),
    ).rejects.toThrow(/signed in/);
    const before = await db
      .select()
      .from(supportSettings)
      .where(eq(supportSettings.profile_id, s.profile_id));
    expect(before[0]?.reply_hours ?? null).toBeNull();
    const done = await confirmChange({
      profileId: s.profile_id,
      accountId: s.account_id,
      changeId: id,
      signedIn: true,
    });
    expect(done.status).toBe("applied");
    const [after] = await db
      .select()
      .from(supportSettings)
      .where(eq(supportSettings.profile_id, s.profile_id));
    expect(after?.reply_hours).toBe(4);
    expect(await changeLogEntries(s.profile_id)).toHaveLength(1);
  });

  // TASKS-TEDI 150 (the owner, 29 December 2026): the typed words are the yes the button asks for.
  it("'pause everything' stops at once, for anybody and with no switch asked", async () => {
    const s = await fresh();
    const out = await postMessage(
      s.profile_id,
      s.account_id,
      "Pause everything",
      { intentLlm: noModel, lexActsOn: async () => false },
      "viewer",
    );
    expect(out.change?.status).toBe("applied");
    expect(out.change?.link).toBe("/proposals?focus=emergency-stop");
    expect((await haltState(s.account_id)).halted).toBe(true);
  });

  it("'stop everything' stops with the AI allowance used up; a question is still refused", async () => {
    const s = await fresh();
    allowance.used = true;
    try {
      const ask = (text: string) =>
        postMessage(s.profile_id, s.account_id, text, {
          intentLlm: noModel,
          lexActsOn: async () => false,
        });
      await expect(ask("How is this month going?")).rejects.toMatchObject({ status: 429 });
      expect((await ask("Stop everything")).change?.status).toBe("applied");
      expect((await haltState(s.account_id)).halted).toBe(true);
    } finally {
      allowance.used = false;
    }
  });

  it("'don't stop everything' stops nothing, even when Lex acts on the word", async () => {
    const s = await fresh();
    const out = await say(s, "Don’t stop everything", "owner", crypto.randomUUID());
    expect(out.change?.status).toBe("prepared");
    expect((await haltState(s.account_id)).halted).toBe(false);
  });

  it("words that don't plainly mean everything wait for one press", async () => {
    const s = await fresh();
    const out = await postMessage(s.profile_id, s.account_id, "Stop all my ads", {
      intentLlm: noModel,
      lexActsOn: async () => false,
    });
    expect(out.change?.status).toBe("prepared");
    expect((await haltState(s.account_id)).halted).toBe(false);
    await confirmChange({
      profileId: s.profile_id,
      accountId: s.account_id,
      changeId: out.change?.id as string,
      signedIn: false,
    });
    expect((await haltState(s.account_id)).halted).toBe(true);
  });

  const say = (
    s: { profile_id: string; account_id: string },
    text: string,
    role: "owner" | "manager",
    userId: string,
  ) =>
    postMessage(
      s.profile_id,
      s.account_id,
      text,
      { intentLlm: noModel, lexActsOn: async () => true },
      role,
      "en",
      null,
      userId,
    );

  it("an owner's 'start everything again' starts it, and the log says who", async () => {
    const s = await fresh();
    const owner = crypto.randomUUID();
    await haltExecutions({ accountId: s.account_id, reason: "test" });
    const out = await say(s, "Start everything again", "owner", owner);
    expect(out.change?.status).toBe("applied");
    expect((await haltState(s.account_id)).halted).toBe(false);
    const log = await db
      .select()
      .from(decisionLog)
      .where(and(eq(decisionLog.profile_id, s.profile_id), eq(decisionLog.kind, "stop_release")));
    expect(log.map((r) => r.user_id)).toEqual([owner]);
  });

  it("'resume the campaign' starts nothing by itself: one press, for an owner signed in", async () => {
    const s = await fresh();
    await haltExecutions({ accountId: s.account_id, reason: "test" });
    const manager = await say(s, "Start everything again", "manager", crypto.randomUUID());
    expect(manager.change).toBeNull();
    const out = await say(s, "Resume the campaign", "owner", crypto.randomUUID());
    expect(out.change?.status).toBe("prepared");
    expect((await haltState(s.account_id)).halted).toBe(true);
    const press = {
      profileId: s.profile_id,
      accountId: s.account_id,
      changeId: out.change?.id as string,
    };
    await expect(confirmChange({ ...press, signedIn: false })).rejects.toThrow(/signed in/);
    // Stopped again since: that yes was for the earlier stop.
    await resumeExecutions(s.account_id);
    await haltExecutions({ accountId: s.account_id, reason: "again" });
    expect((await confirmChange({ ...press, signedIn: true })).status).toBe("stale");
    expect((await haltState(s.account_id)).halted).toBe(true);
    await resumeExecutions(s.account_id);
  });

  it("connecting an account is link-only, quoting what is connected now", async () => {
    const s = await fresh();
    const out = await postMessage(s.profile_id, s.account_id, "Connect Stripe", {
      intentLlm: noModel,
    });
    expect(out.change?.status).toBe("link_only");
    expect(out.change?.current_text).toBe("Not connected");
    expect(out.change?.link).toBe("/connections?focus=cn-src-stripe");
    expect(out.reply.text).toContain("your own login");
  });

  it("says where each platform stands as the page does, and only calls a working one connected", async () => {
    const s = await fresh();
    const ask = async (text: string, locale: "en" | "de-DE" = "en") =>
      (await postMessage(s.profile_id, s.account_id, text, { intentLlm: noModel }, "owner", locale))
        .change;
    await db.insert(connections).values([
      { account_id: s.account_id, provider: "stripe", status: "connected" },
      { account_id: s.account_id, provider: "square", status: "failed" },
      {
        account_id: s.account_id,
        provider: "google_ads",
        purpose: "execute",
        status: "connected",
      },
      {
        account_id: s.account_id,
        provider: "shopify_write",
        purpose: "execute",
        status: "connected",
      },
    ]);
    expect((await ask("Connect Stripe"))?.summary).toBe("Stripe is connected.");
    expect((await ask("Connect Square"))?.summary).toBe("Square needs fixing.");
    // Google Ads is its own row, not Google's reviews or analytics.
    expect(await ask("Connect Google Ads")).toMatchObject({
      summary: "Google Ads is connected.",
      link: "/connections?focus=cn-src-google_ads",
    });
    expect((await ask("Connect Shopify"))?.current_text).toBe("Not reading yet");
    const all = (await ask("Connect my account"))?.summary;
    expect(all).toContain("Connected: Stripe, Google Ads.");
    expect(all).toContain("Needs fixing: Square.");
    expect(all).toContain("Not reading yet: Shopify.");
    expect((await ask("Connect Square", "de-DE"))?.summary).toBe(
      "Bei Square ist etwas zu beheben.",
    );
    await db.delete(connections).where(eq(connections.account_id, s.account_id));
  });
});

describe("what customers would see becomes a proposal — never an action", () => {
  it("a knowledge answer is drafted, and the click queues a proposal, not an entry", async () => {
    const s = await fresh();
    const out = await postMessage(
      s.profile_id,
      s.account_id,
      "Change what the customer assistant says about parking to: free parking behind the shop",
      {
        intentLlm: modelSays("request", {
          kind: "knowledge_answer",
          subject: "Is there parking?",
          value: "Free parking behind the shop.",
        }),
        limitLlm: noLimits,
      },
    );
    expect(out.change?.status).toBe("prepared");
    const queued = () => db.select().from(proposals).where(eq(proposals.profile_id, s.profile_id));
    expect(await queued()).toHaveLength(0);
    const done = await confirmChange({
      profileId: s.profile_id,
      accountId: s.account_id,
      changeId: out.change?.id as string,
      signedIn: true,
      seams: { limitLlm: noLimits },
    });
    expect(done.status).toBe("queued");
    expect(done.result_text).toContain("approval queue");
    const rows = await queued();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.status).toBe("pending");
    const entries = await db
      .select()
      .from(knowledgeEntries)
      .where(eq(knowledgeEntries.profile_id, s.profile_id));
    expect(entries).toHaveLength(0); // nothing public until approved in the queue
  });

  it("an action out in the world stays the request tier's proposal, with no execution", async () => {
    const s = await fresh();
    const out = await postMessage(
      s.profile_id,
      s.account_id,
      "Post on Instagram about the autumn sale",
      {
        intentLlm: modelSays("request", null),
        classifyLlm: async () => ({ text: JSON.stringify({ kind: "content_publishing" }) }),
        limitLlm: noLimits,
      },
    );
    expect(out.change).toBeNull();
    expect(out.proposal_id).not.toBeNull();
    const [p] = await db
      .select()
      .from(proposals)
      .where(eq(proposals.id, out.proposal_id as string));
    expect(p?.status).toBe("pending");
    const ran = await db
      .select()
      .from(executions)
      .where(eq(executions.proposal_id, out.proposal_id as string));
    expect(ran).toHaveLength(0);
  });
});
