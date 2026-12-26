// D101 — hook patterns in every brief, and the winner rule that feeds them
// (the owner, 2026-11-30). Pure checks first, then one business end to end:
// measured videos → their calls → what the next brief must build on.

import "dotenv/config";
import { inArray } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { db } from "../../db";
import { contentItems, creativeBriefs } from "../../db/schema";
import { eq } from "drizzle-orm";
import type { BriefSource } from "./brief";
import { checkBrief, renderBriefPrompt, usableAvoid } from "./brief";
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
  hookLessons,
  judgeVideo,
  lessonsFrom,
  quantile,
  videoVerdicts,
} from "./winners";

const briefIds: string[] = [];
afterAll(async () => {
  if (briefIds.length > 0)
    await db.delete(creativeBriefs).where(inArray(creativeBriefs.id, briefIds));
  await fxCleanup();
});

/* ── the brief's patterns ── */

const SCRIPT =
  "This is the mug I reach for every morning, and I made it. Watch the handle go on by thumb, the glaze go in, the kiln door open. Each one comes out a little different, which is the point. Pick yours from the studio this week.";
const SOURCES: BriefSource[] = [
  { id: "F1", kind: "fact", ref: "offers.x.name", text: "offers.x.name = Mug" },
  { id: "F2", kind: "fact", ref: "customers.demographics", text: "customers.demographics = cooks" },
];
const NONE = borrowedIndex([]);
const shots = [
  { shot: "Hands on clay.", seconds: 3, why: "Process.", cites: ["F1"] },
  { shot: "Kiln door.", seconds: 6, why: "Reveal.", cites: ["F1"] },
  { shot: "Mug on a table.", seconds: 9, why: "Use.", cites: ["F1"] },
];
const brief = (patterns: (string | undefined)[]) => ({
  audience: { text: "Cooks.", cites: ["F2"] },
  offer: { text: "The mug.", cites: ["F1"] },
  hooks: patterns.map((pattern, n) => ({
    ...(pattern === undefined ? {} : { pattern }),
    hook: `Hook ${n + 1}`,
    opening: {
      first_frame: "A thumb presses into wet clay as the wheel spins.",
      question: "What is she making?",
      payoff_at: 2,
      on_screen_text: "Every mug has my thumbprint",
      cta: "Tap the link to pick yours",
    },
    script: SCRIPT,
    cites: ["F1"],
    shots,
  })),
});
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
      'hook 2 opens with "contrarian", which your own videos dropped: use another pattern',
      'no hook builds on what won before: at least one opens with "pov"',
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

  it("turns calls into lessons per pattern: a winner to build on, a pattern dropped twice to leave out", () => {
    const v = (pattern: VideoVerdict["pattern"], call: VideoVerdict["call"]): VideoVerdict => ({
      item_id: crypto.randomUUID(),
      platform: "instagram",
      published_at: "2026-12-01",
      age_days: 7,
      call,
      arithmetic: "",
      pattern,
    });
    const lessons = lessonsFrom([
      v("pov", "winner"),
      v("pov", "drop"),
      v("contrarian", "drop"),
      v("contrarian", "drop"),
      v("problem", "drop"),
      v("silent_demo", "too_early"),
      v(null, "winner"),
    ]);
    expect(lessons.prefer).toEqual(["pov"]);
    expect(lessons.avoid).toEqual(["contrarian"]);
    expect(lessons.lines.map((l) => l.pattern).sort()).toEqual(["contrarian", "pov", "problem"]);
    expect(lessons.lines.find((l) => l.pattern === "pov")!.text).toBe(
      'Your videos that opened with a "POV" hook: 2 judged, 1 winner, 1 dropped (each against your own earlier videos at the same age, on reach and on interactions per person reached)',
    );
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
    expect(lessons.prefer).toEqual(["trend_bridge"]);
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
            { pattern: "problem", hook: "a", script: "s", seconds: 20, cites: [], shots: [] },
            { pattern: "pov", hook: "b", script: "s", seconds: 20, cites: [], shots: [] },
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

    // Six ordinary "problem" videos, then one "pov" video that travelled and was reacted to.
    const reach = [100, 200, 300, 400, 500, 600, 900];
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
        { age: 2, reach: r, interactions: i === 6 ? 90 : r / 20 },
      ]);
    }

    const verdicts = await videoVerdicts(b.profile_id);
    expect(verdicts).toHaveLength(7);
    expect(verdicts.slice(0, 6).every((v) => v.call === "too_early")).toBe(true);
    expect(verdicts[6]).toMatchObject({ call: "winner", age_days: 2, pattern: "pov" });

    const lessons = await hookLessons(b.profile_id);
    expect(lessons.prefer).toEqual(["pov"]);
    expect(lessons.lines[0]!.text).toMatch(/"POV" hook: 1 judged, 1 winner/);
  });
});
