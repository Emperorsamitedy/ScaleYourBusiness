// The rules for answering a comment or a message (TASKS-TEDI 190), each with a
// passing and a failing case.

import { describe, expect, it } from "vitest";
import type { ThreadState } from "./social-rules";
import {
  ANSWER_HELD,
  ANSWER_MAX,
  COMMENT_ANSWER_MAX,
  NO_CONTACTS,
  NO_NAMES,
  OTHER_APP_HAS_IT,
  THREAD_GONE,
  TIKTOK_MESSAGES,
  answerUntil,
  hiddenSeenBy,
  moreAccess,
  namesSomeone,
  notConnected,
  socialReplyProblem,
  threadProblem,
  tooLong,
  tooManyMessages,
  waitsOnly,
  windowOver,
  wordsProblem,
} from "./social-rules";

const NOW = new Date("2027-01-02T12:00:00.000Z");
const ago = (hours: number) => new Date(NOW.getTime() - hours * 3_600_000).toISOString();
const thread = (over: Partial<ThreadState> = {}): ThreadState => ({
  kind: "message",
  platform: "instagram",
  last_in_at: ago(1),
  set_aside: null,
  gone_at: null,
  sent_since: 0,
  names: ["Anna Kiss", "anna.kiss"],
  ...over,
});

describe("until when", () => {
  it("a message: a day on Instagram and Facebook, two on TikTok", () => {
    expect(threadProblem(thread({ last_in_at: ago(23.9) }), "granted", NOW)).toBeNull();
    expect(threadProblem(thread({ last_in_at: ago(24) }), "granted", NOW)).toBe(
      windowOver("instagram"),
    );
    const tiktok = { platform: "tiktok" } as const;
    expect(threadProblem(thread({ ...tiktok, last_in_at: ago(47) }), "granted", NOW)).toBeNull();
    expect(threadProblem(thread({ ...tiktok, last_in_at: ago(48) }), "granted", NOW)).toBe(
      windowOver("tiktok"),
    );
  });

  it("a comment has no end; a conversation nobody of theirs wrote in has no start", () => {
    expect(answerUntil("comment", "instagram", ago(500))).toBeNull();
    expect(threadProblem(thread({ kind: "comment", last_in_at: ago(500) }), "granted", NOW)).toBe(
      null,
    );
    expect(threadProblem(thread({ last_in_at: null }), "granted", NOW)).toBe(
      windowOver("instagram"),
    );
  });

  it("TikTok also counts, and the others don't", () => {
    const t = { platform: "tiktok", sent_since: TIKTOK_MESSAGES } as const;
    expect(threadProblem(thread(t), "granted", NOW)).toBe(tooManyMessages());
    expect(
      threadProblem(thread({ ...t, sent_since: TIKTOK_MESSAGES - 1 }), "granted", NOW),
    ).toBeNull();
    expect(threadProblem(thread({ sent_since: 50 }), "granted", NOW)).toBeNull();
  });
});

describe("whether it can go at all", () => {
  it("gone, not connected, not given, held by another app", () => {
    expect(threadProblem(thread({ gone_at: ago(1) }), "granted", NOW)).toBe(THREAD_GONE);
    expect(threadProblem(thread(), null, NOW)).toBe(notConnected("instagram"));
    expect(threadProblem(thread(), "not_asked", NOW)).toBe(moreAccess("instagram"));
    expect(threadProblem(thread({ set_aside: "other_app" }), "granted", NOW)).toBe(
      OTHER_APP_HAS_IT,
    );
    // Set aside as needing no answer doesn't stop an answer.
    expect(threadProblem(thread({ set_aside: "link" }), "granted", NOW)).toBeNull();
  });

  it("a hold comes first; the stop and the switch only make it wait", () => {
    const ask = (reason: "first_month" | "stopped" | "switched_off" | "watching") =>
      socialReplyProblem({
        thread: thread(),
        area: "granted",
        hold:
          reason === "first_month"
            ? { reason, until: "2027-02-01T00:00:00.000Z" }
            : { reason, until: null },
        words: "Yes, until five.",
        full: "Yes, until five.",
        now: NOW,
      });
    expect(ask("first_month")).toBe(ANSWER_HELD);
    expect(ask("watching")).toBe(ANSWER_HELD);
    expect(ask("stopped")).toBeNull();
    expect(ask("switched_off")).toBeNull();
    expect(waitsOnly({ reason: "sole_trader", until: null })).toBe(false);
  });
});

describe("who still sees a hidden comment", () => {
  it("on Facebook the writer's friends too; for the others only the writer is known", () => {
    expect(hiddenSeenBy("facebook")).toContain("friends");
    for (const p of ["instagram", "tiktok"] as const) {
      expect(hiddenSeenBy(p)).not.toContain("friends");
      expect(hiddenSeenBy(p)).not.toMatch(/\bonly\b/i);
      expect(hiddenSeenBy(p)).toContain("The person who wrote it still sees it");
    }
  });
});

describe("the words", () => {
  const comment = { kind: "comment", platform: "facebook", names: ["Anna Kiss"] } as const;
  const message = { kind: "message", platform: "instagram", names: ["Anna Kiss"] } as const;
  const say = (at: Parameters<typeof wordsProblem>[0], words: string) =>
    wordsProblem(at, words, words);

  it("a public answer carries no address, no number and no name", () => {
    expect(say(comment, "Yes, until five.")).toBeNull();
    expect(say(comment, "Write to hello@example.com")).toBe(NO_CONTACTS);
    expect(say(comment, "Thanks, Anna!")).toBe(NO_NAMES);
    // In a conversation only that person reads it.
    expect(say(message, "Thanks, Anna! Write to hello@example.com")).toBeNull();
  });

  it("the length counts the line about AI, and letters as people count them", () => {
    const at = "😀".repeat(COMMENT_ANSWER_MAX);
    expect(wordsProblem(comment, "Hi", at)).toBeNull();
    expect(wordsProblem(comment, "Hi", `${at}a`)).toBe(tooLong(COMMENT_ANSWER_MAX));
    expect(wordsProblem(message, "Hi", "a".repeat(ANSWER_MAX.instagram + 1))).toBe(
      tooLong(ANSWER_MAX.instagram),
    );
  });

  it("an ordinary word isn't a name because somebody calls themselves that", () => {
    expect(namesSomeone("The coffee is back on Monday.", "coffee.lover")).toBe(false);
    expect(namesSomeone("Thanks, coffee.lover!", "coffee.lover")).toBe(true);
    expect(namesSomeone("Köszönjük, Ágnes!", "Ágnes Nagy")).toBe(true);
    expect(namesSomeone("Annabel's cake is ready.", "Anna")).toBe(false);
    expect(namesSomeone("Anything", null)).toBe(false);
  });
});
