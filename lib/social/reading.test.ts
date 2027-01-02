// How far an account is read, and when its silence means a setting is off
// (TASKS-TEDI 191). Pure.

import { describe, expect, it } from "vitest";
import { messagesQuiet, readingOf } from "./reading";

const NOW = new Date("2027-01-20T12:00:00Z");

describe("how far it is read", () => {
  const row = (over: object = {}) => ({
    history_state: "done",
    history_from: "2026-03-01",
    created_at: "2027-01-02T10:00:00Z",
    ...over,
  });

  it("names the first post's day once all are read, and the day followers are counted from", () => {
    expect(readingOf(row(), NOW)).toEqual({
      history: "done",
      posts_from: "2026-03-01",
      followers_from: "2027-01-02",
    });
  });

  it("names no day while older posts are still to come, nor followers after four weeks", () => {
    expect(readingOf(row({ history_state: "reading" }), NOW).posts_from).toBeNull();
    expect(readingOf(row({ history_state: "something" }), NOW).history).toBe("waiting");
    const old = row({ created_at: "2026-12-01T10:00:00Z" });
    expect(readingOf(old, NOW).followers_from).toBeNull();
  });
});

describe("no message came", () => {
  const i = {
    platform: "instagram",
    given: true,
    agreed_at: "2027-01-05T00:00:00Z",
    looked_at: "2027-01-20T11:00:00Z",
    came: false,
  };

  it("points at the setting after a week without one", () => {
    expect(messagesQuiet(i, NOW)).toBe(true);
  });

  it("says nothing when one came, sooner, when nobody looked, or elsewhere", () => {
    expect(messagesQuiet({ ...i, came: true }, NOW)).toBe(false);
    expect(messagesQuiet({ ...i, agreed_at: "2027-01-15T00:00:00Z" }, NOW)).toBe(false);
    expect(messagesQuiet({ ...i, agreed_at: null }, NOW)).toBe(false);
    expect(messagesQuiet({ ...i, looked_at: null }, NOW)).toBe(false);
    expect(messagesQuiet({ ...i, given: false }, NOW)).toBe(false);
    expect(messagesQuiet({ ...i, platform: "facebook" }, NOW)).toBe(false);
  });
});
