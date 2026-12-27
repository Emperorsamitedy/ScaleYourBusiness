// D101 — hook patterns in every brief, and the winner rule that feeds them
// (the owner, 2026-11-30). Pure checks first, then one business end to end:
// measured videos → their calls → what the next brief must build on.

import "dotenv/config";
import { inArray, sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { db } from "../../db";
import { contentItems, creativeBriefs } from "../../db/schema";
import { eq } from "drizzle-orm";
import type { BriefSource } from "./brief";
import { checkBrief, gatherBriefSources, renderBriefPrompt, usableAvoid } from "./brief";
import type { LimitLlm } from "../proposals/hard-limits";
import { POTTERY, POTTERY_HOOKS, answerFrom } from "./brief-fixture";
import { HOOK_PATTERN_IDS } from "./hooks";
import { borrowedIndex } from "./overlap";
import {
  fxBusiness,
  fxCleanup,
  fxExecuteConnection,
  fxPublishedItem,
  fxSnapshots,
} from "./readback-fixture";
import type { VideoFigures, VideoVerdict } from "./winners";
import {
  WINNER_RULE,
  judgeVideo,
  lessonsFrom,
  quantile,
  recentCalls,
  videoVerdicts,
} from "./winners";

const noLimits: LimitLlm = async () => ({ text: JSON.stringify({ limits: [] }), calls: [] });
const briefIds: string[] = [];
afterAll(async () => {
  if (briefIds.length > 0)
    await db.delete(creativeBriefs).where(inArray(creativeBriefs.id, briefIds));
  await fxCleanup();
});

/* ── the brief's patterns ── */

const SOURCES: BriefSource[] = [
  { id: "F1", kind: "fact", ref: "offers.x.name", text: "offers.x.name = Mug" },
  { id: "F2", kind: "fact", ref: "customers.demographics", text: "customers.demographics = cooks" },
];
const NONE = borrowedIndex([]);
const brief = (patterns: (string | undefined)[]) => {
  const answer = answerFrom(POTTERY_HOOKS.slice(0, patterns.length), POTTERY, {
    audience: "F2",
    offer: "F1",
    hook: ["F1"],
  });
  return { ...answer, hooks: answer.hooks.map((h, i) => ({ ...h, pattern: patterns[i] })) };
};
const reasonsOf = (out: ReturnType<typeof checkBrief>) => (out.ok ? [] : out.reasons);

describe("D101 — every hook names a different opening", () => {
  it("passes three hooks with three patterns, and keeps each hook's pattern", () => {
    const out = checkBrief(brief(["problem", "pov", "silent_demo"]), SOURCES, NONE, []);
    expect(out.ok).toBe(true);
    if (out.ok)
      expect(out.brief.hooks.map((h) => h.pattern)).toEqual(["problem", "pov", "silent_demo"]);
  });

  it("refuses a hook with no pattern or one not on the list", () => {
    const reasons = reasonsOf(checkBrief(brief([undefined, "viral", "pov"]), SOURCES, NONE, []));
    expect(reasons).toContain(
      `hook 1 names no opening pattern: use one of ${HOOK_PATTERN_IDS.join(", ")}`,
    );
    expect(reasons.some((r) => r.startsWith("hook 2 names no opening pattern"))).toBe(true);
  });

  it("refuses two hooks with the same opening", () => {
    expect(reasonsOf(checkBrief(brief(["pov", "problem", "pov"]), SOURCES, NONE, []))).toEqual([
      'hooks 1 and 3 both open with "pov": each hook tests a different opening',
    ]);
  });

  it("makes a brief build on a pattern that won, and leave out one that was dropped", () => {
    const lessons = { prefer: ["pov" as const], avoid: ["contrarian" as const], lines: [] };
    expect(
      reasonsOf(
        checkBrief(brief(["problem", "contrarian", "silent_demo"]), SOURCES, NONE, [], lessons),
      ),
    ).toEqual([
      'no hook builds on what won before: at least one opens with "pov"',
      'hook 2 opens with "contrarian", which your own videos dropped: use another pattern',
    ]);
    expect(
      checkBrief(brief(["problem", "pov", "silent_demo"]), SOURCES, NONE, [], lessons).ok,
    ).toBe(true);
  });

  it("never drops so many patterns that a brief can't be written", () => {
    // D110: eight openings now; dropping six would leave two, fewer than a brief's three hooks.
    const lessons = {
      prefer: [],
      avoid: ["problem", "pov", "contrarian", "silent_demo", "tension", "cold_open"] as const,
      lines: [],
    };
    expect(usableAvoid({ ...lessons, avoid: [...lessons.avoid] })).toEqual([]);
    expect(usableAvoid({ prefer: [], avoid: ["pov"], lines: [] })).toEqual(["pov"]);
  });

  it("tells the model what won and what was dropped", () => {
    const text = renderBriefPrompt({
      sources: SOURCES,
      boundaries: [],
      campaign: "Launch",
      lessons: { prefer: ["pov"], avoid: ["contrarian"], lines: [] },
    });
    expect(text).toContain("At least one hook uses one of these patterns, which won: pov");
    expect(text).toContain("No hook uses these patterns, which were dropped: contrarian");
  });
});

/* ── the winner rule ── */

const fx = (audience: number, interactions: number): VideoFigures => ({ audience, interactions });
// Six earlier videos: reach 100..600, 5 interactions per 100 reached.
const SIX = [100, 200, 300, 400, 500, 600].map((r) => fx(r, r / 20));
const judge = (figures: VideoFigures, final = false, baseline = SIX) =>
  judgeVideo({ figures, baseline, age_days: final ? 7 : 2, final, audience_word: "reach" }).call;

describe("D101 — the winner rule, against the business's own earlier videos", () => {
  it("interpolates the top quarter", () => {
    expect(quantile([100, 200, 300, 400, 500, 600], 0.75)).toBe(475);
    expect(quantile([], 0.75)).toBeNull();
  });

  it("is too early with fewer than six earlier videos measured at that age", () => {
    expect(judge(fx(900, 90), false, SIX.slice(0, 5))).toBe("too_early");
    expect(WINNER_RULE.min_baseline).toBe(6);
  });

  it("calls a winner when it travelled and people reacted, both in the top quarter", () => {
    expect(judge(fx(500, 50))).toBe("winner");
  });

  it("says which half to rework when only one is strong", () => {
    expect(judge(fx(500, 10))).toBe("rework_body"); // travelled, 2% reacted
    expect(judge(fx(150, 15))).toBe("rework_hook"); // 10% reacted, didn't travel
  });

  it("drops an angle only on the day-7 read, below the median on both", () => {
    expect(judge(fx(150, 3), false)).toBe("ordinary");
    expect(judge(fx(150, 3), true)).toBe("drop");
    expect(judge(fx(150, 9), true)).toBe("rework_hook"); // 6% reacted: strong, so reworked, not dropped
  });

  it("shows its arithmetic", () => {
    const out = judgeVideo({
      figures: fx(500, 50),
      baseline: SIX,
      age_days: 2,
      final: false,
      audience_word: "reach",
    });
    expect(out.arithmetic).toBe(
      "day 2, 6 earlier videos: reach 500 against a top quarter from 475 and a median of 350; interactions per person reached 10.0% against a top quarter from 5.0% and a median of 5.0%",
    );
  });

  it("HW-4: ranks on shares per person reached once enough videos have them", () => {
    // Six earlier videos with 1 share per 100 reached; this one 5 per 100 but few interactions.
    const withShares = SIX.map((b) => ({ ...b, shares: (b.audience ?? 0) / 100 }));
    const out = judgeVideo({
      figures: { audience: 500, interactions: 5, shares: 25 },
      baseline: withShares,
      age_days: 2,
      final: false,
      audience_word: "reach",
    });
    expect(out.call).toBe("winner");
    expect(out.arithmetic).toContain("shares per person reached 5.0%");
    // Without shares on enough earlier videos, interactions decide, and say so.
    const fallback = judgeVideo({
      figures: { audience: 500, interactions: 5, shares: 25 },
      baseline: SIX,
      age_days: 2,
      final: false,
      audience_word: "reach",
    });
    expect(fallback.call).toBe("rework_body");
    expect(fallback.arithmetic).toContain("interactions per person reached 1.0%");
  });

  const NOW = new Date("2026-12-20T09:00:00.000Z");
  const v = (
    pattern: VideoVerdict["pattern"],
    call: VideoVerdict["call"],
    over: Partial<VideoVerdict> = {},
  ): VideoVerdict => ({
    item_id: crypto.randomUUID(),
    platform: "instagram",
    published_at: "2026-12-01T10:00:00.000Z",
    age_days: 7,
    call,
    arithmetic: "",
    pattern,
    ...over,
  });

  it("D110: enforces a pattern from two winners, and only while it wins more than it is dropped", () => {
    const of = (...calls: VideoVerdict["call"][]) =>
      lessonsFrom(
        calls.map((c) => v("pov", c)),
        NOW,
      ).prefer;
    expect(of("winner")).toEqual([]);
    expect(of("winner", "winner")).toEqual(["pov"]);
    expect(of("winner", "winner", "drop", "drop")).toEqual([]);
  });

  it("D110: says one winner is one result, and names no figure as interactions", () => {
    const lines = lessonsFrom([v("pov", "winner"), v("pov", "ordinary")], NOW).lines;
    expect(lines.map((l) => l.text)).toEqual([
      'Your videos that opened with a "POV" hook: 2 judged, 1 winner (each against your own earlier videos at the same age, on how far it travelled and how people reacted). One result so far, worth another try',
    ]);
    expect(lessonsFrom([v("pov", "winner"), v("pov", "winner")], NOW).lines[0]!.text).not.toMatch(
      /worth another try/,
    );
    // Beside a drop it would argue against the rule that leaves the pattern out.
    expect(
      lessonsFrom([v("pov", "winner"), v("pov", "drop"), v("pov", "drop")], NOW).lines[0]!.text,
    ).toMatch(/1 winner, 2 dropped .*reacted\)$/);
  });

  it("D110: leaves a pattern out while two of its last three were dropped, and lets it back after 60 days", () => {
    const of = (list: VideoVerdict[]) => lessonsFrom(list, NOW).avoid;
    const at = (day: string) => ({ published_at: `${day}T10:00:00.000Z` });
    expect(of([v("contrarian", "drop"), v("contrarian", "drop")])).toEqual(["contrarian"]);
    expect(of([v("contrarian", "drop")])).toEqual([]);
    // Judged on day 7: 14 October + 7 is 60 days before 20 December; the day before it is not.
    expect(
      of([v("contrarian", "drop", at("2026-10-14")), v("contrarian", "drop", at("2026-10-14"))]),
    ).toEqual(["contrarian"]);
    expect(
      of([v("contrarian", "drop", at("2026-10-13")), v("contrarian", "drop", at("2026-10-13"))]),
    ).toEqual([]);
    // A winner among the last three keeps it; two older drops behind three newer ones don't count.
    expect(
      of([
        v("contrarian", "drop", at("2026-12-01")),
        v("contrarian", "drop", at("2026-12-02")),
        v("contrarian", "winner", at("2026-12-03")),
      ]),
    ).toEqual([]);
    expect(
      of([
        v("contrarian", "drop", at("2026-12-01")),
        v("contrarian", "drop", at("2026-12-02")),
        v("contrarian", "ordinary", at("2026-12-03")),
        v("contrarian", "ordinary", at("2026-12-04")),
        v("contrarian", "ordinary", at("2026-12-05")),
      ]),
    ).toEqual([]);
  });

  it("D110: names the latest videos with a call to act on, newest first, three at most", () => {
    const made = (hook: string, day: string) => ({
      made_from: { brief_id: "b", hook_index: 0, hook },
      published_at: `${day}T10:00:00.000Z`,
    });
    const list = [
      v("pov", "winner", made("old", "2026-09-01")),
      v("pov", "winner", made("one", "2026-12-01")),
      v("pov", "drop", made("two", "2026-12-02")),
      v("pov", "ordinary", made("usual", "2026-12-03")),
      v("pov", "rework_hook", made("three", "2026-12-04")),
      v("pov", "rework_body", made("four", "2026-12-05")),
      v("pov", "winner"), // made without a brief: no hook line to name
    ];
    expect(recentCalls(list, NOW).map((x) => x.made_from!.hook)).toEqual(["four", "three", "two"]);
    expect(recentCalls([v("pov", "too_early", made("x", "2026-12-05"))], NOW)).toEqual([]);
  });
});

describe("D102 — the 50/50 split", () => {
  it("compares the trend-bridge videos with every other judged video", () => {
    const v = (pattern: VideoVerdict["pattern"], call: VideoVerdict["call"]): VideoVerdict => ({
      item_id: crypto.randomUUID(),
      platform: "instagram",
      published_at: "2026-12-01",
      age_days: 2,
      call,
      arithmetic: "",
      pattern,
    });
    const lessons = lessonsFrom([
      v("trend_bridge", "winner"),
      v("trend_bridge", "ordinary"),
      v(null, "ordinary"),
      v("problem", "drop"),
      v(null, "too_early"),
    ]);
    expect(lessons.prefer).toEqual([]); // one winner is one result
    expect(lessons.lines.at(-1)).toEqual({
      pattern: null,
      text: "The split so far: 1 winner(s) from 2 judged trend-bridge video(s), against 0 from 2 judged other video(s)",
    });
  });
});

/* ── end to end ── */

describe("D101 — measured videos reach the next brief", () => {
  it("judges each published video at 48 hours, finds the pattern it opened with, and says what won", async () => {
    const b = await fxBusiness();
    const conn = await fxExecuteConnection(b.account_id);
    const [row] = await db
      .insert(creativeBriefs)
      .values({
        profile_id: b.profile_id,
        campaign: "Launch",
        brief: {
          audience: { text: "x", cites: [], countries: [] },
          offer: { text: "x", cites: [] },
          hooks: [
            {
              pattern: "problem",
              hook: "The handle comes off first",
              script: "s",
              seconds: 20,
              cites: [],
              shots: [],
            },
            {
              pattern: "pov",
              hook: "You are the mug",
              script: "s",
              seconds: 20,
              cites: [],
              shots: [],
            },
          ],
        },
        sources: [],
        model: "fixture",
        attempts: 1,
        rejections: [],
        cost_eur: "0",
      })
      .returning({ id: creativeBriefs.id });
    briefIds.push(row!.id);

    // Six ordinary "problem" videos, one "pov" video that travelled and was reacted to, and
    // one "problem" video that travelled and wasn't.
    const reach = [100, 200, 300, 400, 500, 600, 900, 950];
    for (const [i, r] of reach.entries()) {
      const day = `2026-11-${String(10 + i * 2).padStart(2, "0")}`;
      const postId = `wr-${b.profile_id.slice(0, 8)}-${i}`;
      const { item } = await fxPublishedItem(b, {
        platform: "instagram",
        post_id: postId,
        published_at: `${day}T10:00:00.000Z`,
        kind: "video",
      });
      await db
        .update(contentItems)
        .set({ provenance: { brief_id: row!.id, hook_index: i === 6 ? 1 : 0 } })
        .where(eq(contentItems.id, item.id));
      await fxSnapshots(conn.id, "instagram", postId, day, [
        { age: 2, reach: r, interactions: i === 6 ? 90 : i === 7 ? 5 : r / 20 },
      ]);
    }

    const verdicts = await videoVerdicts(b.profile_id);
    expect(verdicts).toHaveLength(8);
    expect(verdicts.slice(0, 6).every((v) => v.call === "too_early")).toBe(true);
    expect(verdicts[6]).toMatchObject({ call: "winner", age_days: 2, pattern: "pov" });
    expect(verdicts[7]).toMatchObject({ call: "rework_body", pattern: "problem" });

    const lessons = lessonsFrom(verdicts, new Date("2026-11-25T00:00:00.000Z"));
    expect(lessons.prefer).toEqual([]);
    expect(lessons.lines[0]!.text).toMatch(/"POV" hook: 1 judged, 1 winner/);

    // D110: the next brief is told which video, by its hook line, and to continue the latest.
    const asked = async (now: string) =>
      renderBriefPrompt(
        await gatherBriefSources(b.profile_id, {}, { limitLlm: noLimits, now: new Date(now) }),
      );
    const soon = await asked("2026-11-28T00:00:00.000Z");
    expect(soon).toMatch(
      /\[P\d+\] Your video "The handle comes off first" \(opened with "[^"]+"\): it travelled but people didn't react/,
    );
    expect(soon).toMatch(/One hook continues "The handle comes off first" \(P\d+\)/);
    // Its own line carries the call, never a figure.
    expect(soon.split("\n").find((l) => l.includes("Your video"))).not.toMatch(/950|0\.5%/);
    expect(await asked("2027-03-01T00:00:00.000Z")).not.toContain('The handle comes off first" (');

    // A video that bridged a trend can't be continued by an ordinary hook: the next one down is.
    await db
      .update(creativeBriefs)
      .set({
        brief: sql`jsonb_set(${creativeBriefs.brief}, '{hooks,0,pattern}', '"trend_bridge"')`,
      })
      .where(eq(creativeBriefs.id, row!.id));
    expect(await asked("2026-11-28T00:00:00.000Z")).toMatch(
      /One hook continues "You are the mug" \(P\d+\)/,
    );
  });
});
