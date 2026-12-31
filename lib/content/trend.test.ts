// D102 — the trend-bridge brief (the owner, 2026-12-01). What must hold:
//
//   · The trend is described in words, first seen within a week, with a
//     sound a brand may use; a link or an @handle is refused.
//   · The answer's shape is checked in code: 15–25 s, the product in frame
//     in the first 2 s, one turn at 35–50% by a named transition, product
//     beats after it with one filmed for real, and the product on screen at
//     the end; the bridge cites the trend and a fact about the product.
//   · It is stored as a brief whose variants are hooks with pattern
//     "trend_bridge", so "make this" and the winner rule take it unchanged.
//   · The calendar alternates demo and trend-bridge video slots.
// No model is called: the seam is injected.

import "dotenv/config";
import { eq, inArray } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { db } from "../../db";
import {
  accounts,
  businessProfiles,
  creativeBriefs,
  fieldRecords,
  intakeEvents,
  offers,
  proposals,
} from "../../db/schema";
import { confidence } from "../core/confidence";
import { createField } from "../core/field";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import { bootstrapIntake } from "../intake/service";
import { writeField } from "../profile/field-store";
import type { LimitLlm } from "../proposals/hard-limits";
import type { BriefLlm, BriefSource, BriefSpend, TrendMeta } from "./brief";
import { getBrief } from "./brief";
import { borrowedIndex } from "./overlap";
import { videoAngle } from "./plan";
import {
  checkTrendBrief,
  othersWords,
  checkTrendInput,
  trendSource,
  writeTrendBrief,
} from "./trend";
import { TREND_RULES } from "./trend-rules";

const NOW = new Date("2026-12-01T10:00:00Z");
const TREND: TrendMeta = {
  name: "Pinterest vs reality",
  format: "A perfect photo of a dish, then the messy real attempt beside it.",
  first_seen: "2026-11-28",
  sound: "business_library",
};

/* ── the trend as the team describes it ── */

describe("D102 — the trend the team picks", () => {
  it("takes a fresh trend described in words, with a sound a brand may use", () => {
    expect(checkTrendInput(TREND, NOW)).toEqual({ ok: true, trend: TREND });
  });

  it("refuses a trend first seen more than a week ago, or in the future", () => {
    const old = checkTrendInput({ ...TREND, first_seen: "2026-11-20" }, NOW);
    expect(old.ok).toBe(false);
    if (!old.ok)
      expect(old.reasons[0]).toMatch(/first seen 11 days ago: most are gone within a week/);
    const future = checkTrendInput({ ...TREND, first_seen: "2026-12-02" }, NOW);
    expect(future.ok).toBe(false);
    expect(TREND_RULES.max_age_days).toBe(7);
  });

  it("refuses a link or an account, so no creator's video, face or words are taken", () => {
    const out = checkTrendInput(
      {
        ...TREND,
        name: "@somecreator's salad",
        format: "Like the one at https://www.tiktok.com/@x/video/1, but ours",
      },
      NOW,
    );
    expect(out.ok).toBe(false);
    if (!out.ok) {
      expect(out.reasons).toContain(
        "the name names an account: describe the format, never a creator, so nobody's face or words are copied",
      );
      expect(out.reasons).toContain(
        "the description has a link: describe the trend in words, because ScaleX never uses another creator's video",
      );
    }
  });

  it("refuses a sound that isn't one a brand may use", () => {
    const out = checkTrendInput({ ...TREND, sound: "trending_song" }, NOW);
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.reasons[0]).toMatch(/^choose the sound/);
  });
});

/* ── the answer's shape ── */

const SOURCES: BriefSource[] = [
  { id: "F1", kind: "fact", ref: "offers.x.name", text: "offers.x.name = Veggie chopper" },
  { id: "F2", kind: "fact", ref: "customers.demographics", text: "customers.demographics = cooks" },
  trendSource(TREND),
];
const NONE = borrowedIndex([]);

type Beat = {
  from: number;
  to: number;
  part: string;
  shot: string;
  why: string;
  product_in_frame: boolean;
  film_for_real: boolean;
  cites: string[];
};
const beat = (from: number, to: number, part: string, over: Partial<Beat> = {}): Beat => ({
  from,
  to,
  part,
  shot: `Shot ${from}`,
  why: "It moves the story on.",
  product_in_frame: false,
  film_for_real: false,
  cites: ["T1"],
  ...over,
});
const goodBeats = (): Beat[] => [
  beat(0, 3, "trend", { product_in_frame: true }),
  beat(3, 7, "trend"),
  beat(7, 8, "turn", { cites: ["T1", "F1"] }),
  beat(8, 13, "product", { product_in_frame: true, film_for_real: true, cites: ["F1"] }),
  beat(13, 18, "product", { product_in_frame: true, cites: ["F1"] }),
];
const variant = (transition: string, beats = goodBeats()) => ({
  transition,
  hook: "Pinterest salad vs mine",
  bridge: "Pinterest cooks have a secret for the chopping",
  bridge_cites: ["T1", "F1"],
  script: "Pinterest salad versus mine. The secret is the chopper. Three presses, done.",
  cites: ["T1", "F1"],
  beats,
});
const answer = (variants: unknown[]) => ({
  audience: { text: "Home cooks.", cites: ["F2"] },
  offer: { text: "The veggie chopper.", cites: ["F1"] },
  variants,
});
const check = (raw: unknown) => checkTrendBrief(raw, SOURCES, NONE, ["IE"], TREND);
const reasons = (raw: unknown) => {
  const out = check(raw);
  return out.ok ? [] : out.reasons;
};

describe("D102 — the trend-bridge answer, checked in code", () => {
  it("passes a good one, stored as hooks with pattern trend_bridge and timed shots", () => {
    const out = check(answer([variant("whip_pan"), variant("object_match")]));
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.brief.kind).toBe("trend_bridge");
    expect(out.brief.trend).toEqual(TREND);
    expect(out.brief.hooks.map((h) => h.pattern)).toEqual(["trend_bridge", "trend_bridge"]);
    expect(out.brief.hooks[0]!.seconds).toBe(18);
    expect(out.brief.hooks[0]!.shots[3]!.shot).toBe("8-13 s [film for real]: Shot 8");
    expect(out.brief.variants!.map((v) => v.transition)).toEqual(["whip_pan", "object_match"]);
  });

  it("refuses one variant, two with the same transition, or an unknown one", () => {
    expect(reasons(answer([variant("whip_pan")]))).toContain(
      "there must be 2 to 3 variants, not 1",
    );
    expect(reasons(answer([variant("whip_pan"), variant("whip_pan")]))).toContain(
      'variants 1 and 2 both use "whip_pan": each variant tries a different transition',
    );
    expect(reasons(answer([variant("whip_pan"), variant("stitch")]))[0]).toMatch(
      /^variant 2 names no transition/,
    );
  });

  it("TEDI 160: refuses a variant that builds on what is fading in the market", () => {
    const raw = answer([
      { ...variant("whip_pan"), cites: ["T1", "F1", "M1"] },
      variant("object_match"),
    ]);
    const on = (state: string): BriefSource[] => [
      ...SOURCES,
      { id: "M1", kind: "market", ref: "market:x", text: `${state}, read 2026-12-28: salad clips` },
    ];
    expect(checkTrendBrief(raw, on("Rising"), NONE, ["IE"], TREND).ok).toBe(true);
    expect(checkTrendBrief(raw, on("Fading"), NONE, ["IE"], TREND)).toEqual({
      ok: false,
      reasons: ["variant 1 builds on M1, which is fading: find another idea"],
    });
  });

  it("TEDI 160: may use the words of the market item it was asked to make, and of no other", () => {
    const how = "Hands pour the coffee over ice in slow motion";
    const borrowed = [
      { ref: "market:r:0", text: `Slow pour. ${how}`, name: "Slow pour" },
      {
        ref: "market:r:1",
        text: "Slow pour in the dark. Hands pour the coffee over the shelf at closing time",
        name: "Slow pour in the dark",
      },
      { ref: "ad:1", text: `${how} and stop` },
    ];
    const left = (name: string, format: string) =>
      othersWords(borrowed, { name, format }).map((b) => b.ref);
    expect(left("Slow pour", how)).toEqual(["market:r:1", "ad:1"]);
    // Renamed by the person, or described in their own words: still that one.
    expect(left("My pour", how)).toEqual(["market:r:1", "ad:1"]);
    expect(left("Slow pour", "Somebody makes an iced coffee")).toEqual(["market:r:1", "ad:1"]);
    expect(left("Desk reset", "A messy desk is cleared")).toHaveLength(3);
  });

  it("refuses a turn too early, and a bridge that doesn't rest on the product's facts", () => {
    const early = goodBeats();
    early[1] = beat(3, 4, "trend");
    early[2] = beat(4, 8, "turn");
    const v = { ...variant("palm_cover", early), bridge_cites: ["T1"] };
    const r = reasons(answer([variant("whip_pan"), v]));
    expect(r).toContain(
      "the turn in variant 2 starts at 4 of 18 seconds; it must start between 35% and 50% of the way through",
    );
    expect(r).toContain(
      "the bridge of variant 2 must cite the trend (T) and a fact about the product (F): the product answers what the trend sets up",
    );
  });

  it("refuses no product early, none filmed for real, and an ending off the product", () => {
    const beats = goodBeats().map((b) => ({ ...b, product_in_frame: false, film_for_real: false }));
    const r = reasons(answer([variant("whip_pan"), variant("beat_drop", beats)]));
    expect(r).toContain(
      "variant 2 needs at least one product beat filmed for real: AI never shows what the product does",
    );
    expect(r).toContain("variant 2 must end with the product on screen");
    expect(r).toContain(
      "variant 2 must have the product in frame in the first 2 seconds, even in the background",
    );
  });

  it("refuses the wrong order, a gap between beats, and a video too long", () => {
    const r = reasons(
      answer([
        variant("whip_pan"),
        variant("throw_catch", [
          beat(0, 3, "trend", { product_in_frame: true }),
          beat(3, 10, "turn"),
          beat(10, 12, "trend"),
          beat(14, 30, "product", { product_in_frame: true, film_for_real: true }),
        ]),
      ]),
    );
    expect(r).toContain("beat 4 of variant 2 must start where beat 3 ends");
    expect(r).toContain("variant 2 runs 30 seconds; it must run 15 to 25");
    expect(
      r.some((x) => x.startsWith("variant 2 must go trend beats, then exactly one turn")),
    ).toBe(true);
  });

  it("refuses an @handle or a link in what it writes", () => {
    const v = { ...variant("freeze_fakeout"), hook: "Like @chefname does it" };
    expect(reasons(answer([variant("whip_pan"), v]))).toContain(
      "the hook of variant 2 has a link or an @handle: name no account, creator or site",
    );
  });
});

describe("D110 — a trend bridge invents no figures either", () => {
  const priced = (hook: string, script = "Three presses, done.") => ({
    ...variant("whip_pan"),
    hook,
    script,
  });
  const other = variant("palm_cover");

  it("refuses a price or a stock count none of its sources states", () => {
    const r = reasons(answer([priced("Hurry, 3 left!", "It is 1990,- Ft today."), other]));
    expect(r).toEqual([
      'the hook of variant 1 says "3 left", which no source it cites states: leave it out',
      'the script of variant 1 says "1990,- Ft", which no source it cites states: leave it out',
    ]);
  });

  it("lets through the business's own price, and the figures of the trend itself", () => {
    const trend = { ...TREND, format: "A $50 dish, then the $5 version made at home beside it." };
    const sources: BriefSource[] = [
      { ...SOURCES[0]!, text: "offers.x.price = 1 990 HUF" },
      SOURCES[1]!,
      trendSource(trend),
    ];
    const raw = answer([priced("$50 salad vs my $5 one", "It is 1990,- Ft."), other]);
    expect(checkTrendBrief(raw, sources, NONE, ["HU"], trend).ok).toBe(true);
  });
});

/* ── the calendar ── */

describe("D102 — the 50/50 split in the calendar", () => {
  it("alternates a channel's video slots, a straight demo first", () => {
    expect([0, 1, 2, 3].map(videoAngle)).toEqual(["demo", "trend_bridge", "demo", "trend_bridge"]);
  });
});

/* ── end to end ── */

const created: { account_id: string; profile_id: string }[] = [];
afterAll(async () => {
  const ids = created.map((s) => s.profile_id);
  if (ids.length === 0) return;
  await db.delete(creativeBriefs).where(inArray(creativeBriefs.profile_id, ids));
  await db.delete(proposals).where(inArray(proposals.profile_id, ids));
  await db.delete(offers).where(inArray(offers.profile_id, ids));
  await db.delete(intakeEvents).where(inArray(intakeEvents.profile_id, ids));
  await db.delete(fieldRecords).where(inArray(fieldRecords.profile_id, ids));
  await db.delete(businessProfiles).where(inArray(businessProfiles.id, ids));
  for (const s of created) await db.delete(accounts).where(eq(accounts.id, s.account_id));
});

const noLimits: LimitLlm = async () => ({ text: JSON.stringify({ limits: [] }), calls: [] });
const freeUsage = async (): Promise<BriefSpend> => ({
  account_calls: 0,
  account_eur: 0,
  total_eur: 0,
});

describe("D102 — writing one", () => {
  it("sends the trend as a T source, checks the answer, and stores it for make-this", async () => {
    const s = await bootstrapIntake();
    created.push(s);
    const at = isoDateTime(new Date().toISOString());
    const [offer] = await db
      .insert(offers)
      .values({ profile_id: s.profile_id, kind: "physical" })
      .returning({ id: offers.id });
    for (const [key, value] of [
      ["customers.demographics", "Home cooks who hate chopping"],
      [`offers.${offer!.id}.name`, "Veggie chopper"],
    ] as const) {
      await writeField(
        s.profile_id,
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
    const seen: string[] = [];
    const llm: BriefLlm = async ({ user }) => {
      seen.push(user);
      const id = (needle: string) => user.match(new RegExp(`^\\[(F\\d+)\\] ${needle}`, "m"))![1]!;
      const offerId = id("offers\\.");
      const who = id("customers\\.demographics");
      const swap = (x: unknown): unknown =>
        JSON.parse(
          JSON.stringify(x).replaceAll('"F1"', `"${offerId}"`).replaceAll('"F2"', `"${who}"`),
        );
      return {
        text: JSON.stringify(swap(answer([variant("whip_pan"), variant("palm_cover")]))),
        cost_eur: 0.02,
        model: "claude-sonnet-5",
      };
    };
    const today = new Date().toISOString().slice(0, 10);
    const row = await writeTrendBrief({
      profileId: s.profile_id,
      accountId: s.account_id,
      trend: { ...TREND, first_seen: today },
      llm,
      usage: freeUsage,
      limitLlm: noLimits,
    });
    expect(seen[0]).toContain("T — THE TREND THE TEAM PICKED");
    expect(seen[0]).toMatch(/^\[T1\] "Pinterest vs reality", first seen/m);
    expect(row.campaign).toBe("Trend: Pinterest vs reality");
    const read = await getBrief(s.account_id, row.id);
    expect(read!.trend).toEqual({ name: TREND.name, first_seen: today, sound: TREND.sound });
    expect(read!.hooks[1]).toMatchObject({
      pattern: "trend_bridge",
      pattern_name: "Trend bridge",
      transition: "palm_cover",
      bridge: "Pinterest cooks have a secret for the chopping",
    });
  });

  it("refuses a stale trend before any model call", async () => {
    let calls = 0;
    await expect(
      writeTrendBrief({
        profileId: crypto.randomUUID(),
        accountId: crypto.randomUUID(),
        trend: { ...TREND, first_seen: "2026-01-01" },
        llm: async () => {
          calls += 1;
          return { text: "{}", cost_eur: 0, model: "x" };
        },
        usage: freeUsage,
      }),
    ).rejects.toThrow(/most are gone within a week/);
    expect(calls).toBe(0);
  });
});
