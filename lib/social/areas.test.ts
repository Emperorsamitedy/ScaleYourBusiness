// What a sign-in asks for, and that nothing counts as given without a line of
// the consent for it (TASKS-TEDI 189, rule 13). Pure.

import { describe, expect, it } from "vitest";
import {
  TIKTOK_COMMENTS,
  areaOfScope,
  areasAfterSignIn,
  areasFor,
  areasWithin,
  linesForAreas,
  moreAreas,
  scopesForAreas,
  storedAreas,
} from "./areas";

const ALL = ["posting", "analytics", "comments", "messaging"];
const who = { country: "HU", testStore: false, more: false };

describe("what is asked", () => {
  it("Instagram and Facebook: everything, at the first sign-in", () => {
    expect(areasFor("instagram", who)).toEqual(ALL);
    expect(areasFor("facebook", who)).toEqual(ALL);
  });

  it("TikTok: posting and figures; more only on a team test store", () => {
    expect(TIKTOK_COMMENTS).toBe("test_stores");
    expect(areasFor("tiktok", who)).toEqual(["posting", "analytics"]);
    expect(areasFor("tiktok", { ...who, more: true })).toEqual(["posting", "analytics"]);
    expect(areasFor("tiktok", { ...who, testStore: true })).toEqual(["posting", "analytics"]);
    expect(areasFor("tiktok", { ...who, testStore: true, more: true })).toContain("comments");
  });

  it("TikTok messages: never in the EEA, Switzerland or the UK, or where the country isn't known", () => {
    const asked = (country: string | null) =>
      areasFor("tiktok", { country, testStore: true, more: true });
    for (const c of ["HU", "DE", "NO", "IS", "LI", "CH", "GB", null]) {
      expect(asked(c), String(c)).not.toContain("messaging");
    }
    expect(asked("US")).toContain("messaging");
  });

  it("Give more access offers only what isn't there", () => {
    const given = areasAfterSignIn({
      asked: ALL,
      opened: ALL,
      refused: ["messaging"],
    });
    expect(moreAreas("instagram", who, given)).toEqual(["messaging"]);
    const full = areasAfterSignIn({ asked: ALL, opened: ALL, refused: [] });
    expect(moreAreas("instagram", who, full)).toEqual([]);
  });
});

describe("what was given", () => {
  it("named as refused, or not opened, is missing; not asked for keeps what was known", () => {
    const first = areasAfterSignIn({
      asked: ALL,
      opened: ["posting", "analytics", "comments"],
      refused: ["comments"],
    });
    expect(first).toEqual({
      posting: "granted",
      analytics: "granted",
      comments: "missing",
      messaging: "missing",
    });
    expect(
      areasAfterSignIn({
        asked: ["posting", "analytics"],
        opened: ["posting", "analytics"],
        refused: [],
        before: { ...first, comments: "granted" },
      }).comments,
    ).toBe("granted");
    expect(
      areasAfterSignIn({ asked: ["posting"], opened: ["posting"], refused: [] }).comments,
    ).toBe("not_requested");
  });

  it("the service saying a part is given isn't enough: a line of the consent has to cover it", () => {
    const all = areasAfterSignIn({ asked: ALL, opened: ALL, refused: [] });
    const held = scopesForAreas("instagram", ["posting", "analytics"]);
    expect(areasWithin(all, all, held)).toEqual({
      posting: "granted",
      analytics: "granted",
      comments: "not_requested",
      messaging: "not_requested",
    });
    expect(areasWithin(all, all, scopesForAreas("instagram", ALL))).toEqual(all);
    // Asked for and refused stays refused; it doesn't turn into never asked.
    expect(areasWithin(all, { ...all, comments: "missing" }, held)).toMatchObject({
      comments: "missing",
      messaging: "not_requested",
    });
  });

  it("the service saying nothing is never read as given", () => {
    const unknown = storedAreas({});
    expect(unknown).toEqual({
      posting: "unknown",
      analytics: "unknown",
      comments: "unknown",
      messaging: "unknown",
    });
    const held = scopesForAreas("facebook", ALL);
    expect(areasWithin(null, unknown, held)).toEqual(unknown);
    expect(storedAreas("granted")).toEqual(unknown);
    expect(storedAreas(null)).toEqual(unknown);
  });
});

describe("each part has its own lines", () => {
  it("reading and answering comments are two lines, and neither is about messages", () => {
    expect(scopesForAreas("facebook", ["comments"]).sort()).toEqual([
      "posting_service.answer_facebook_comments",
      "posting_service.read_facebook_comments",
    ]);
    expect(linesForAreas("facebook", ["comments"])).toHaveLength(2);
    expect(linesForAreas("facebook", [])).toEqual([]);
  });

  it("a scope of something else is about no part", () => {
    expect(areaOfScope("posting_service.publish_tiktok")).toBe("posting");
    expect(areaOfScope("instagram_manage_comments")).toBeNull();
    expect(areaOfScope("service_inbox.answer")).toBeNull();
  });
});
