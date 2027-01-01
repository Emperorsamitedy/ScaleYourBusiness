// Solving a finding from the pick to the last tick, over a real profile with a
// fixture report; the model and what ScaleX begins are faked and counted.

import "dotenv/config";
import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "../../db";
import { decisionLog, diagnosisReports, findingSolutions, profileSnapshots } from "../../db/schema";
import { loadBank } from "../bank/loader";
import { bootstrapIntake } from "../intake/service";
import { solutionLines, solvingLines } from "./lines";
import { solutionsOf } from "./read";
import {
  answerQuestions,
  dropSolution,
  pickWays,
  reportSolving,
  startSolution,
  tickStep,
  waysOf,
} from "./store";
import type { SolveAsk } from "./think";

let asked: SolveAsk[] = [];
let replies: unknown[] = [];
const llm = async (ask: SolveAsk): Promise<string> => {
  asked.push(ask);
  const next = replies.shift();
  if (next === undefined) throw new Error("no reply queued");
  return JSON.stringify(next);
};

const WAYS = {
  findings: [
    {
      finding: 0,
      ways: [
        { title: "Post short videos", how: "Film a cut every Monday." },
        { title: "Show before and after", how: "Two photos of each new style." },
      ],
    },
  ],
};
const QUESTIONS = { questions: [{ ask: "Who films?", options: ["I do", "A colleague"] }] };
const PLAN = {
  title: "Post a short video every week",
  steps: [
    { text: "ScaleX writes a plan of posts.", who: "scalex", start: "posts", place: null },
    { text: "Film one cut on Monday.", who: "you", start: null, place: "content" },
  ],
};
const SCENARIO = {
  assumptions: [],
  base_case: { case: "base", statement: "More.", formula: null },
  downside_case: { case: "downside", statement: "Less.", formula: null },
  upside_case: { case: "upside", statement: "Most.", formula: null },
  breakeven_condition: "none",
};

let who: { accountId: string; profileId: string; userId: null; locale: "en"; llm: typeof llm };
let reportId: string;

beforeAll(async () => {
  await loadBank("specs/question-bank-v1.json");
});

beforeEach(async () => {
  asked = [];
  replies = [];
  const s = await bootstrapIntake();
  who = { accountId: s.account_id, profileId: s.profile_id, userId: null, locale: "en", llm };
  const [snap] = await db
    .insert(profileSnapshots)
    .values({
      profile_id: s.profile_id,
      content_hash: "fixture",
      fact_count: 0,
      entity_count: 0,
      entities: [],
    })
    .returning({ id: profileSnapshots.id });
  const [report] = await db
    .insert(diagnosisReports)
    .values({
      profile_id: s.profile_id,
      snapshot_id: snap!.id,
      summary: "Fixture.",
      completeness: "0.8",
      cost_eur: "0",
      unit_economics: {},
      findings: [
        {
          area: "marketing",
          title: "Nobody sees your work",
          detail: "You don't post.",
          evidence: [],
          severity: "high",
          confidence: 0.8,
        },
      ],
      recommendations: [
        {
          addresses: [0],
          title: "Post on Mondays",
          rationale: "People plan their week then.",
          scenario: SCENARIO,
          effort: "low",
          reversibility: { level: "easy", if_you_change_your_mind: "Stop." },
          sensitivity_callouts: [],
          status: "proposed",
          rejection_reason: null,
        },
      ],
      data_gaps: [],
    })
    .returning({ id: diagnosisReports.id });
  reportId = report!.id;
});

const logged = () => db.select().from(decisionLog).where(eq(decisionLog.profile_id, who.profileId));

async function ready() {
  replies.push(WAYS, QUESTIONS, PLAN);
  await waysOf(who, reportId);
  const asking = await pickWays(who, {
    reportId,
    finding: 0,
    picked: ["w0"],
    words: "but no ads yet",
  });
  return answerQuestions(who, { id: asking.id, answers: [{ answer: "I do" }] });
}

describe("the ready-made ways", () => {
  it("are written once for a report and read from it after that", async () => {
    expect((await reportSolving(who.profileId, reportId)).ways).toBeNull();
    replies.push(WAYS);
    const first = await waysOf(who, reportId);
    expect(first[0]!.ways.map((w) => w.title)).toEqual([
      "Post short videos",
      "Show before and after",
    ]);
    expect(await waysOf(who, reportId)).toEqual(first);
    expect(asked).toHaveLength(1);
    expect(asked[0]!.user).toContain("advice it already has: Post on Mondays");
  });

  it("are not kept when the answer can't be used, and another business never reads them", async () => {
    replies.push({ findings: [] });
    await expect(waysOf(who, reportId)).rejects.toMatchObject({ code: "no_answer" });
    expect((await reportSolving(who.profileId, reportId)).ways).toBeNull();
    const other = await bootstrapIntake();
    await expect(waysOf({ ...who, profileId: other.profile_id }, reportId)).rejects.toMatchObject({
      code: "gone",
    });
  });
});

describe("pick, answer, start, tick", () => {
  it("goes from a pick to a plan, and keeps what was picked, said and answered", async () => {
    const s = await ready();
    expect(s).toMatchObject({
      status: "ready",
      picked: [{ id: "w0", title: "Post short videos" }],
      own_words: "but no ads yet",
      questions: [{ ask: "Who films?", answer: "I do", unsure: false }],
      plan: { title: PLAN.title },
    });
    expect(asked[1]!.user).toContain("but no ads yet");
    expect(asked[2]!.user).toContain("I do");
    expect(await solvingLines(who.profileId)).toEqual([
      { id: s.id, title: PLAN.title, status: "ready" },
    ]);
  });

  it("needs a pick or a word, and an answer to each question", async () => {
    await expect(
      pickWays(who, { reportId, finding: 0, picked: [], words: " " }),
    ).rejects.toMatchObject({ code: "nothing" });
    replies.push(QUESTIONS);
    const s = await pickWays(who, { reportId, finding: 0, picked: [], words: "my own idea" });
    await expect(answerQuestions(who, { id: s.id, answers: [] })).rejects.toMatchObject({
      code: "unanswered",
    });
    expect((await solutionsOf(who.profileId))[0]!.status).toBe("asking");
  });

  it("takes the report's own advice as a way, and records the yes to it", async () => {
    replies.push(QUESTIONS);
    await pickWays(who, { reportId, finding: 0, picked: ["r0"], words: null });
    const [report] = await db
      .select()
      .from(diagnosisReports)
      .where(eq(diagnosisReports.id, reportId));
    expect((report!.recommendations as { status: string }[])[0]!.status).not.toBe("proposed");
  });

  it("starts once, on the record, and ScaleX's own step only leaves something waiting", async () => {
    const s = await ready();
    const begun: string[] = [];
    const begin = async (start: string) => {
      begun.push(start);
      return { href: "/proposals/1" };
    };
    const started = await startSolution({ ...who, begin }, s.id);
    expect(begun).toEqual(["posts"]);
    expect(started.status).toBe("started");
    expect(started.plan!.steps[0]).toMatchObject({ done: true, href: "/proposals/1" });
    await expect(startSolution({ ...who, begin }, s.id)).rejects.toMatchObject({ code: "gone" });
    expect(begun).toHaveLength(1);
    expect((await logged()).filter((d) => d.ref_id === `solution:${s.id}`)).toMatchObject([
      { kind: "approval", actor: "owner" },
    ]);
    const done = await tickStep(who.profileId, { id: s.id, step: 1, done: true });
    expect(done.status).toBe("done");
    expect(await solvingLines(who.profileId)).toEqual([]);
    expect((await tickStep(who.profileId, { id: s.id, step: 1, done: false })).status).toBe(
      "started",
    );
  });

  it("says why a step could not begin, and tries only that one again", async () => {
    const s = await ready();
    const refuse = async () => {
      throw Object.assign(new Error("Still watching."), { status: 409 });
    };
    const stuck = await startSolution({ ...who, begin: refuse }, s.id);
    expect(stuck.plan!.steps[0]).toMatchObject({ done: false, problem: "Still watching." });
    await tickStep(who.profileId, { id: s.id, step: 1, done: true });
    const again = await startSolution(
      { ...who, begin: async () => ({ href: "/proposals/2" }) },
      s.id,
    );
    expect(again.status).toBe("done");
    expect(again.plan!.steps.map((x) => x.done)).toEqual([true, true]);
    expect((await logged()).filter((d) => d.kind === "approval")).toHaveLength(1);
  });

  it("put aside leaves the list but stays in History, and a new pick puts the open one aside", async () => {
    const s = await ready();
    await dropSolution(who.profileId, null, s.id);
    expect(await solutionsOf(who.profileId)).toEqual([]);
    expect((await solutionLines(who.profileId)).map((x) => x.status)).toEqual(["dropped"]);
    await expect(dropSolution(who.profileId, null, s.id)).rejects.toMatchObject({ code: "gone" });

    replies.push(QUESTIONS, QUESTIONS);
    await pickWays(who, { reportId, finding: 0, picked: ["w0"], words: null });
    const second = await pickWays(who, { reportId, finding: 0, picked: ["w1"], words: null });
    const open = (
      await db.select().from(findingSolutions).where(eq(findingSolutions.profile_id, who.profileId))
    ).filter((r) => r.status === "asking");
    expect(open.map((r) => r.id)).toEqual([second.id]);
  });

  it("is never another business's to move", async () => {
    const s = await ready();
    const other = await bootstrapIntake();
    await expect(
      startSolution({ ...who, profileId: other.profile_id }, s.id),
    ).rejects.toMatchObject({ code: "gone" });
    await expect(
      tickStep(other.profile_id, { id: s.id, step: 1, done: true }),
    ).rejects.toMatchObject({ code: "gone" });
  });
});
