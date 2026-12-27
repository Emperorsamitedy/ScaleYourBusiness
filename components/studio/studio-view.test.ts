import { describe, expect, it } from "vitest";
import { trFor } from "../../lib/i18n/server-tr";
import { WAITING_FOR_LABEL } from "../../lib/content/candidates";
import { adLibraryCoverage } from "../../lib/research/ad-library";
import { NICHE_CAVEATS } from "../../lib/research/niche";
import de from "../../messages/de-DE.json";
import en from "../../messages/en.json";
import es from "../../messages/es-ES.json";
import fr from "../../messages/fr-FR.json";
import hu from "../../messages/hu-HU.json";
import ru from "../../messages/ru-RU.json";
import zh from "../../messages/zh-Hans.json";
import {
  CANDIDATE_STATES,
  VIDEO_POLL,
  anyMaking,
  canPick,
  candidateStateWord,
  forBrief,
  parseTerms,
  researchNotice,
  runningWords,
  studioHeadline,
  timeText,
  setProgress,
  slotDay,
  slotLink,
  studioLink,
  videoSetupLine,
  videoTargets,
  caveatWord,
  citedWords,
  nicheWhy,
  videoWhy,
} from "./studio-view";

const group = {
  page_name: "Saltmarsh Pottery",
  format: "video" as const,
  running_days: 143,
  active: true,
};

describe("the creative studio's words", () => {
  it("asks what the next video is about until there are ads to name", () => {
    expect(studioHeadline({ last_read: null, groups: [] })).toBe(
      "What should your next video be about?",
    );
    const last_read = {
      id: "r",
      read_at: "2026-10-26T10:00:00.000Z",
      country: "IE",
      terms: ["mug"],
      ads_read: 6,
      requests: 7,
      refresh_from: "2026-10-27T10:00:00.000Z",
      refresh_allowed: false,
    };
    expect(studioHeadline({ last_read, groups: [] })).toBe("What should your next video be about?");
    expect(studioHeadline({ last_read, groups: [group as never] })).toBe(
      "Saltmarsh Pottery's video has run 143 days: the longest-running concept I found.",
    );
  });

  it("D110: names no model, key or token in any language, and Hungarian says szakma", () => {
    // The names a developer knows and an owner doesn't, in each language's own word.
    const inside = /sonnet|higgsfield_|media_provider|token|jeton\b|токен|令牌/i;
    expect(inside.test("Once ScaleX's token is set")).toBe(true);
    for (const [locale, messages] of Object.entries({ en, hu, de, es, fr, ru, zh })) {
      expect(JSON.stringify(messages.studio), locale).not.toMatch(inside);
    }
    expect(JSON.stringify(hu.studio)).not.toMatch(/piaci r[ée]s/i);
  });

  it("D110: opens on what /content linked: a subject, its slot, and a trend slot's own form", () => {
    const demo = slotLink({ id: "s-1", focus: "Mugs & bowls", angle: "demo" });
    expect(studioLink(demo.split("?")[1]!)).toEqual({
      about: "Mugs & bowls",
      slot: "s-1",
      trend: false,
    });
    const trend = slotLink({ id: "s-2", focus: "Mugs", angle: "trend_bridge" });
    expect(studioLink(trend.split("?")[1]!).trend).toBe(true);
    expect(studioLink("")).toEqual({ about: "", slot: null, trend: false });
    // The line above the form names the day.
    expect(slotDay("2026-12-28")).toBe("28 December");
    expect(slotDay("2026-12-28", "hu-HU")).toBe("december 28.");
  });

  it("words running time and state", () => {
    expect(runningWords({ running_days: 1, active: false })).toEqual({
      days: "1 day",
      word: "STOPPED",
    });
    expect(runningWords({ running_days: 143, active: true })).toEqual({
      days: "143 days",
      word: "LIVE",
    });
  });

  it("cites each kind of source once, by its number in the list, and never by a code", () => {
    const sources = [{ id: "F1" }, { id: "F2" }, { id: "D1" }];
    const cites = [
      { id: "F2", kind: "fact" },
      { id: "D1", kind: "finding" },
      { id: "F1", kind: "fact" },
    ];
    expect(citedWords(cites, sources)).toBe("Your profile (2, 1), Diagnosis (3)");
    // A source that is no longer in the list is named without a number.
    expect(citedWords([{ id: "A9", kind: "ad" }], sources)).toBe("Ad from your trade");
  });

  it("reads the Ad Library's caveats, and keeps a line it doesn't know", () => {
    const hu = trFor("hu-HU", "studio");
    for (const line of NICHE_CAVEATS) {
      expect(caveatWord(line)).toBe(line);
      expect(caveatWord(line, hu)).not.toBe(line);
    }
    expect(caveatWord("A line the server added", hu)).toBe("A line the server added");
  });

  it("reads why the Library wasn't read, and why no AI video is offered", () => {
    const hu = trFor("hu-HU", "studio");
    for (const country of ["US", null]) {
      const c = adLibraryCoverage(country);
      if (c.covered) throw new Error("not covered");
      expect(nicheWhy(c.why)).toBe(c.why);
      expect(nicheWhy(c.why, hu)).not.toBe(c.why);
    }
    expect(videoWhy(WAITING_FOR_LABEL)).toBe(WAITING_FOR_LABEL);
    expect(videoWhy(WAITING_FOR_LABEL, hu, "hu-HU")).not.toBe(WAITING_FOR_LABEL);
    expect(
      videoWhy("I'm still watching the business until 2026-12-30, and propose nothing before then"),
    ).toBe("I'm still watching the business until 30 Dec, and propose nothing before then");
    expect(videoWhy("A line the server added", hu, "hu-HU")).toBe("A line the server added");
  });

  it("numbers a source once however often it is cited", () => {
    const twice = [
      { id: "F1", kind: "fact" },
      { id: "F1", kind: "fact" },
    ];
    expect(citedWords(twice, [{ id: "F1" }])).toBe("Your profile (1)");
  });

  it("reads typed terms, at most two", () => {
    expect(parseTerms(" mug , pottery class, x, bowls ")).toEqual(["mug", "pottery class"]);
    expect(parseTerms("")).toEqual([]);
  });

  it("words the research outcome", () => {
    expect(researchNotice({ status: "read", why: null, fresh: false })).toMatch(/still fresh/);
    expect(researchNotice({ status: "cooldown", why: "once a day", fresh: false })).toBe(
      "once a day",
    );
    expect(timeText("2026-10-27T09:05:00.000Z")).toBe("27 Oct, 09:05 UTC");
  });
});

describe("P6-03 — the studio's AI video words", () => {
  it("says only that AI video isn't on yet, and nothing when it is", () => {
    expect(videoSetupLine({ available: true })).toBeNull();
    expect(videoSetupLine({ available: false })).toBe(
      "AI video isn’t switched on yet. Film it yourself: real footage comes first anyway.",
    );
  });

  it("offers no shot list for AI video while it is off, only one already being made", () => {
    const targets = [
      { item_id: "a", making_generation_id: null },
      { item_id: "b", making_generation_id: "g-1" },
    ];
    expect(videoTargets(targets, { available: true })).toEqual(targets);
    expect(videoTargets(targets, { available: false }).map((t) => t.item_id)).toEqual(["b"]);
  });

  it("names every candidate state, and lets only a ready one in an unpicked set be picked", () => {
    expect(CANDIDATE_STATES.map((s) => candidateStateWord(s))).toEqual([
      "Generating",
      "Ready",
      "Failed",
      "Chosen",
      "Not chosen, kept",
    ]);
    expect(candidateStateWord("something_new")).toBe("something_new");
    const ready = { status: "ready", url: "https://blob.test/x.mp4" };
    expect(canPick({ chosen_id: null }, ready)).toBe(true);
    expect(canPick({ chosen_id: "c1" }, ready)).toBe(false);
    expect(canPick({ chosen_id: null }, { status: "failed", url: null })).toBe(false);
    expect(canPick({ chosen_id: null }, { status: "ready", url: null })).toBe(false);
    expect(canPick({ chosen_id: null }, { status: "not_chosen", url: "u" })).toBe(false);
  });

  it("shows a brief only its own shot lists and sets", () => {
    const rows = [
      { brief_id: "b1", n: 1 },
      { brief_id: "b2", n: 2 },
      { brief_id: null, n: 3 },
      { brief_id: "b1", n: 4 },
    ];
    expect(forBrief(rows, "b1").map((r) => r.n)).toEqual([1, 4]);
  });

  it("polls only while a set is being made, a capped number of times, and counts what arrived", () => {
    expect(anyMaking([{ status: "generated" }, { status: "failed" }])).toBe(false);
    expect(anyMaking([{ status: "generated" }, { status: "generating" }])).toBe(true);
    expect(anyMaking([])).toBe(false);
    // An hour at most, never faster than every 10 s (the server's own gap between checks).
    expect(VIDEO_POLL.every_ms * VIDEO_POLL.max_polls).toBeLessThanOrEqual(3_600_000);
    expect(VIDEO_POLL.every_ms).toBeGreaterThanOrEqual(10_000);
    expect(setProgress({ ready: 2, candidates: [1, 2, 3] })).toEqual({ ready: 2, total: 3 });
  });
});
