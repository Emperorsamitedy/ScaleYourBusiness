import { describe, expect, it } from "vitest";
import type { WantedPlatform } from "../connectors/wanted";
import {
  CHANGE_HREF,
  JOURNEY_STEPS,
  type JourneyFacts,
  QUESTIONS_LEFT,
  interviewWays,
  journeyOf,
  statusOf,
} from "./stage";

const NEW: JourneyFacts = {
  currency_chosen: false,
  facts: 0,
  core_done: false,
  open_questions: 60,
  has_report: false,
  connections: 0,
  mode_decided: false,
  wanted: [],
};

describe("journeyOf: where an owner stands in getting started", () => {
  it("a brand-new business starts at the language step and is not set up", () => {
    const j = journeyOf(NEW);
    expect(j.next).toBe("language");
    expect(j.set_up).toBe(false);
    expect(j.done).toBe(0);
    expect(j.interview_started).toBe(false);
  });

  it("once the currency is chosen, the interview is next", () => {
    expect(journeyOf({ ...NEW, currency_chosen: true }).next).toBe("interview");
  });

  it("an interview with answers but no finished core is started, not done", () => {
    const j = journeyOf({ ...NEW, currency_chosen: true, facts: 7 });
    expect(j.next).toBe("interview");
    expect(j.interview_started).toBe(true);
  });

  it("a finished core makes the diagnosis next, still not set up", () => {
    const j = journeyOf({
      ...NEW,
      currency_chosen: true,
      facts: 30,
      core_done: true,
      open_questions: 9,
    });
    expect(j.next).toBe("diagnosis");
    expect(j.set_up).toBe(false);
    expect(j.interview_started).toBe(false);
  });

  it("the first report sets the owner up; connecting is next", () => {
    const j = journeyOf({
      ...NEW,
      currency_chosen: true,
      facts: 30,
      core_done: true,
      has_report: true,
    });
    expect(j.set_up).toBe(true);
    expect(j.next).toBe("connect");
    expect(j.done).toBe(3);
  });

  it("a business set up before this screen existed is not sent back to the language step", () => {
    const j = journeyOf({ ...NEW, facts: 40, has_report: true });
    expect(j.steps.find((s) => s.step === "language")?.done).toBe(true);
    expect(j.steps.find((s) => s.step === "interview")?.done).toBe(true);
    expect(j.set_up).toBe(true);
  });

  it("all five done leaves nothing next", () => {
    const j = journeyOf({
      currency_chosen: true,
      facts: 50,
      core_done: true,
      open_questions: 3,
      has_report: true,
      connections: 2,
      mode_decided: true,
      wanted: [],
    });
    expect(j.next).toBeNull();
    expect(j.done).toBe(5);
  });

  it("a connection made early does not skip the steps before it", () => {
    const j = journeyOf({ ...NEW, connections: 1 });
    expect(j.next).toBe("language");
    expect(j.steps.find((s) => s.step === "connect")?.done).toBe(true);
  });
});

// TASKS-TEDI 140: one connection isn't all of them.
describe("connecting is done when every platform named that can be connected is", () => {
  const platform = (id: string, state: WantedPlatform["state"]): WantedPlatform => ({
    id,
    label: id,
    why: "sells",
    state,
  });
  const done = (connections: number, ...wanted: WantedPlatform[]) =>
    journeyOf({ ...NEW, has_report: true, connections, wanted }).steps.find(
      (s) => s.step === "connect",
    )?.done;

  it("waits for the second of two, and not for one that can't be connected yet", () => {
    const [shop, etsy] = [platform("shopify", "connected"), platform("etsy", "not_yet")];
    expect(done(1, shop, platform("instagram", "to_connect"), etsy)).toBe(false);
    expect(done(2, shop, platform("instagram", "connected"), etsy)).toBe(true);
    expect(done(1, shop, platform("instagram", "not_needed"), etsy)).toBe(true);
    expect(done(1, shop, platform("instagram", "needs_fixing"), etsy)).toBe(false);
  });

  it("holds nobody: with none named, or none that can be connected, one connection is enough", () => {
    expect(done(1)).toBe(true);
    expect(done(0)).toBe(false);
    expect(done(1, platform("etsy", "not_yet"))).toBe(true);
    expect(done(0, platform("etsy", "not_yet"))).toBe(false);
    expect(done(0, platform("shopify", "not_needed"))).toBe(true);
  });
});

// TASKS-TEDI item 63: fewer than ten questions open before the steps after the interview.
describe("a new business keeps answering until few questions are left", () => {
  const cored = { ...NEW, currency_chosen: true, facts: 40, core_done: true };

  it("stays at the questions with ten open, and moves on with nine", () => {
    const ten = journeyOf({ ...cored, open_questions: QUESTIONS_LEFT });
    expect(ten.next).toBe("interview");
    expect(ten.interview_started).toBe(true);
    expect(ten.keep_answering).toBe(QUESTIONS_LEFT);
    expect(statusOf(ten, "diagnosis")).toBe("afterInterview");

    const nine = journeyOf({ ...cored, open_questions: QUESTIONS_LEFT - 1 });
    expect(nine.next).toBe("diagnosis");
    expect(nine.keep_answering).toBeNull();
  });

  it("never holds anyone back on a count that is not known", () => {
    expect(journeyOf({ ...cored, open_questions: null }).next).toBe("diagnosis");
  });

  it("does not take few open questions for a finished core", () => {
    expect(journeyOf({ ...cored, core_done: false, open_questions: 2 }).next).toBe("interview");
  });

  it("does not send a business with a report back, but says its questions come first", () => {
    const j = journeyOf({ ...cored, has_report: true, open_questions: 25 });
    expect(j.set_up).toBe(true);
    expect(j.next).toBe("connect");
    expect(j.keep_answering).toBe(25);
  });
});

describe("interviewWays: the interview's two ways in", () => {
  it("go on through what is open once it has begun, the core finished or not", () => {
    for (const core_done of [false, true]) {
      const j = journeyOf({ ...NEW, currency_chosen: true, facts: 32, core_done });
      expect(interviewWays(j)).toEqual({
        withLex: "/chat?interview=1&again=start",
        withForm: "/intake?again=start",
      });
    }
  });

  it("start from the beginning when nothing was told yet", () => {
    expect(interviewWays(journeyOf({ ...NEW, currency_chosen: true }))).toEqual({
      withLex: "/chat?interview=1",
      withForm: "/intake",
    });
  });
});

// TASKS-TEDI item 64: a finished step can still be opened and changed.
describe("CHANGE_HREF: where a finished step is opened again", () => {
  it("has a screen for every step, never Getting started itself", () => {
    for (const step of JOURNEY_STEPS) {
      expect(CHANGE_HREF[step]).toMatch(/^\//);
      expect(CHANGE_HREF[step].startsWith("/start")).toBe(false);
    }
  });
});

describe("statusOf: the word beside each step", () => {
  it("a new business: language next, the diagnosis after the questions, the mode after the diagnosis", () => {
    const j = journeyOf(NEW);
    expect(statusOf(j, "language")).toBe("next");
    expect(statusOf(j, "interview")).toBe("later");
    expect(statusOf(j, "diagnosis")).toBe("afterInterview");
    expect(statusOf(j, "connect")).toBe("later");
    expect(statusOf(j, "mode")).toBe("afterDiagnosis");
  });

  it("a set-up business: the first three done, connecting next, the mode open", () => {
    const j = journeyOf({ ...NEW, currency_chosen: true, core_done: true, has_report: true });
    expect(statusOf(j, "diagnosis")).toBe("done");
    expect(statusOf(j, "connect")).toBe("next");
    expect(statusOf(j, "mode")).toBe("later");
  });
});
