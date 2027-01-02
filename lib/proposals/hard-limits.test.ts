// P3-03 — rule 14's machinery, provable offline. The LLM seam is a
// fake with a call counter: the parse-once contract, the staleness
// re-parse, and the no-boundaries gap are all about WHEN the model is
// consulted, and the tests count it. The check itself is arithmetic.

import "dotenv/config";
import { eq, inArray } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { db } from "../../db";
import { accounts, businessProfiles, fieldRecords, intakeEvents } from "../../db/schema";
import { createField } from "../core/field";
import { confidence } from "../core/confidence";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import { readCurrentField, readFieldHistory, writeField } from "../profile/field-store";
import { bootstrapIntake } from "../intake/service";
import type { HardLimit, LimitLlm } from "./hard-limits";
import {
  BOUNDARIES_KEY,
  checkHardLimits,
  coerceLimits,
  ensureHardLimits,
  HARD_LIMITS_KEY,
  LIMIT_EXTRACTION_METHOD,
  limitCaption,
  percentCap,
} from "./hard-limits";

const created: { account_id: string; profile_id: string }[] = [];

async function fresh() {
  const s = await bootstrapIntake();
  created.push(s);
  return s;
}

async function writeBoundaries(profileId: string, text: string) {
  await writeField(
    profileId,
    createField<string>({
      id: fieldId(BOUNDARIES_KEY),
      value: text,
      status: "answered",
      confidence: confidence(0.75),
      source: { kind: "owner_input" },
      observed_at: isoDateTime(new Date().toISOString()),
      recorded_at: isoDateTime(new Date().toISOString()),
    }),
  );
}

/** A fake seam returning fixed extractions, counting invocations. */
function fakeLlm(limitsJson: string): { llm: LimitLlm; calls: () => number } {
  let n = 0;
  const llm: LimitLlm = async () => {
    n += 1;
    return { text: limitsJson, calls: [] };
  };
  return { llm, calls: () => n };
}

const NEVER_DISCOUNT = JSON.stringify({
  limits: [
    { code: "no_discounts", quote: "we never discount, full stop" },
    { code: "brand_tone_thing", quote: "never sound corporate" },
  ],
});

afterAll(async () => {
  const ids = created.map((s) => s.profile_id);
  if (ids.length > 0) {
    await db.delete(intakeEvents).where(inArray(intakeEvents.profile_id, ids));
    await db.delete(fieldRecords).where(inArray(fieldRecords.profile_id, ids));
    await db.delete(businessProfiles).where(inArray(businessProfiles.id, ids));
  }
  for (const s of created) {
    await db.delete(accounts).where(eq(accounts.id, s.account_id));
  }
});

describe("P3-03 — coercion", () => {
  it("maps known codes to auto, unknown codes to manual 'other' — never dropped", () => {
    const limits = coerceLimits(NEVER_DISCOUNT);
    expect(limits).toHaveLength(2);
    expect(limits[0]).toMatchObject({ code: "no_discounts", enforcement: "auto" });
    expect(limits[1]).toMatchObject({
      code: "other",
      enforcement: "manual",
      quote: "never sound corporate",
    });
  });

  it("an empty answer yields an empty list; junk quotes are refused", () => {
    expect(coerceLimits('{"limits": []}')).toEqual([]);
    expect(coerceLimits('{"limits": [{"code": "no_discounts", "quote": "  "}]}')).toEqual([]);
    expect(() => coerceLimits("not json")).toThrow(/non-JSON/);
  });
});

describe("P3-03 — the deterministic check (rule 14)", () => {
  const limits: HardLimit[] = [
    { code: "no_discounts", quote: "we never discount", enforcement: "auto" },
    { code: "other", quote: "never sound corporate", enforcement: "manual" },
  ];

  it("blocks a forbidden action kind and names the limit in the owner's words", () => {
    const verdict = checkHardLimits(limits, "discount_or_promotion");
    expect(verdict.verdict).toBe("blocked");
    if (verdict.verdict === "blocked") {
      expect(limitCaption(verdict.limit)).toBe("13.5: we never discount");
      expect(verdict.manual).toHaveLength(1);
    }
  });

  it("passes an unforbidden kind — and the manual limit still rides along", () => {
    const verdict = checkHardLimits(limits, "price_increase");
    expect(verdict.verdict).toBe("pass");
    expect(verdict.manual.map((l) => l.quote)).toEqual(["never sound corporate"]);
  });

  it("a manual limit alone never auto-blocks anything", () => {
    const manualOnly: HardLimit[] = [
      { code: "other", quote: "never sound corporate", enforcement: "manual" },
    ];
    for (const kind of ["discount_or_promotion", "cold_outreach"] as const) {
      expect(checkHardLimits(manualOnly, kind).verdict).toBe("pass");
    }
  });
});

describe("TEDI 187 — a limit's own number or platform", () => {
  const one = (code: HardLimit["code"], quote: string): HardLimit[] => [
    { code, quote, enforcement: "auto" },
  ];

  it("reads the most they allow, and no figure that isn't plainly that", () => {
    const atMostPercent = (quote: string) => percentCap(quote)?.most ?? null;
    expect(atMostPercent("Never discount more than 20%")).toBe(20);
    expect(atMostPercent("Soha ne adjunk 20%-nál több kedvezményt")).toBe(20);
    expect(atMostPercent("Nie mehr als 12,5 Prozent Rabatt")).toBe(12.5);
    expect(atMostPercent("折扣不要超过20%")).toBe(20);
    for (const unclear of ["never discount below 20%", "never over 10% or 20%", "never discount"])
      expect(atMostPercent(unclear), unclear).toBeNull();
  });

  it("blocks a deeper cut, lets a smaller one by, and shows the rule when it isn't known", () => {
    const limits = one("no_discounts", "Never discount more than 20%");
    const at = (percent?: number) =>
      checkHardLimits(limits, "discount_or_promotion", percent === undefined ? {} : { percent });
    expect(at(25).verdict).toBe("blocked");
    expect(at(20)).toEqual({ verdict: "pass", manual: [] });
    expect(at()).toEqual({ verdict: "pass", manual: limits });
    // With no number in it, never means never.
    const never = one("no_discounts", "we never discount");
    expect(checkHardLimits(never, "discount_or_promotion", { percent: 5 }).verdict).toBe("blocked");
  });

  it("never takes a discount they rule out for the most they allow", () => {
    for (const quote of [
      "Soha többé ne adjunk 25%-os kedvezményt",
      "Soha többé ne adjunk 50%-os kedvezményt",
      "Больше никаких скидок 25%",
      "Plus de remises de 30 %, jamais",
      "Nunca más un 25% de descuento",
      "Nie wieder 20 % Rabatt über Weihnachten",
      "Never do up to 50% off sales",
      "Never again a 25% discount",
      "No discounts ever. Competitors do more than 20%",
      "never a discount of 25% or more",
    ]) {
      expect(percentCap(quote), quote).toBeNull();
      for (const percent of [15, 20, 25])
        expect(
          checkHardLimits(one("no_discounts", quote), "discount_or_promotion", { percent }).verdict,
          `${quote}: ${percent}`,
        ).toBe("blocked");
    }
    for (const quote of [
      "больше 20% скидку никогда",
      "Jamais plus de 20 % de remise",
      "Nie über 20 % Rabatt",
      "Nunca más del 20% de descuento",
      "Soha többé 20%-nál nagyobb kedvezményt",
      "20% fölötti kedvezményt soha",
      "Max 20% discount",
    ])
      expect(percentCap(quote), quote).toEqual({ most: 20, plain: true });
    // "No more than" or "no more of those": a smaller cut goes by with the rule in sight.
    for (const quote of ["Plus de 20 % de remise", "Больше 20% не давать"])
      expect(percentCap(quote), quote).toEqual({ most: 20, plain: false });
    // With more said beside the cap, a smaller cut goes by with the rule in sight.
    const more = one("no_discounts", "Never big discounts, 20% at most");
    const at = (percent: number) => checkHardLimits(more, "discount_or_promotion", { percent });
    expect(at(25).verdict).toBe("blocked");
    expect(at(15)).toEqual({ verdict: "pass", manual: more });
  });

  const cut = (quote: string, percent: number) => {
    const v = checkHardLimits(one("no_discounts", quote), "discount_or_promotion", { percent });
    return v.verdict === "blocked" ? "blocked" : v.manual.length > 0 ? "shown" : "pass";
  };
  it.each([
    "15% is the maximum discount",
    "Maximum discount is 15%",
    "Max discount: 15%",
    "15% off at most, never more",
    "Maximal 15 % Rabatt, nie mehr",
    "15 % Rabatt ist das Maximum",
    "Legfeljebb 15%, soha többet",
    "Maximum 15%, többet soha",
    "15% a maximum",
    "A kedvezmény ne legyen több 15%-nál",
    "Como máximo 15%, nunca más",
    "El 15% es el máximo",
    "15 % de remise maximum",
    "Maximum 15 %, jamais plus",
    "Pas au-delà des 15 %",
    "Максимум 15%, никогда больше",
    "15% — это максимум",
    "Скидка до 15%, не больше",
    "最多15%，绝不更多",
    "最多15%，绝不再多",
    "15%是最高折扣",
    "折扣上限15%",
    "折扣不超过15%",
    "Discounts up to 15% are fine, never more",
    "The most we give is 15%",
    "Max. 15% discount",
    "Höchstens 15 %, niemals mehr",
    "Máximo 15%, jamás más",
    "15 % maximum, jamais plus",
    "Не более 15%, больше никогда",
    "Скидка не должна быть больше 15%",
    "Soha ne legyen a kedvezmény nagyobb 15%-nál",
    "Rabatte nur bis 15 %",
    "Jusqu'à 15 %, jamais plus",
    "Hasta 15%, nunca más",
    "At most 15%, never more",
    "Maximálisan 15% kedvezmény",
    "Максимальная скидка 15%",
    "Our maximum is 15%",
    "15% max, no more",
  ])("is a maximum of 15: %s", (quote) => {
    expect([10, 15, 20].map((p) => cut(quote, p))).toEqual(["pass", "pass", "blocked"]);
  });

  it.each([
    "Never again a 25% discount",
    "Nie wieder 25 % Rabatt",
    "Soha többé 25% kedvezményt",
    "Nunca más un 25% de descuento",
    "Plus jamais 25 % de remise",
    "Больше никогда 25% скидки",
    "再也不打25%的折扣",
    "25% off, never again",
    "25% discount, never more",
    "25 % Rabatt, nie mehr",
    "25% kedvezmény, soha többet",
    "25% de descuento, nunca más",
    "25 % de remise, plus jamais",
    "Скидка 25%, никогда больше",
    "25%的折扣，绝不再做",
    "Never do up to 50% off",
    "Никогда скидок до 50%",
    "No 30% max sale events",
    "Maximise profit, no 25% sales",
    "never a discount of 25% or more",
    "Jamais 25 % de remise maximum",
    "Never discount, our maximum margin is 25%",
  ])("is no maximum: %s", (quote) => {
    expect([10, 25, 60].map((p) => cut(quote, p))).toEqual(["blocked", "blocked", "blocked"]);
  });

  it("shows the rule where its words can mean a maximum or a ban", () => {
    for (const quote of [
      "Никогда больше 30% скидок",
      "Max 2 sales a year at 30%",
      "We did up to 30% off, never more",
      "Max 30% for regulars",
      "Nie mehr als 30 % Rabatt, wenn es neu ist",
    ])
      expect(
        [20, 30, 40].map((p) => cut(quote, p)),
        quote,
      ).toEqual(["shown", "shown", "blocked"]);
  });

  it("holds posts and ads on a platform the rule names, and shows the rule where it is content with it", () => {
    const at = (quote: string, platform: string) =>
      (["content_publishing", "paid_ads_start_or_increase"] as const).map((kind) => {
        const v = checkHardLimits(one("no_new_platforms", quote), kind, { platforms: [platform] });
        return v.verdict === "blocked" ? "blocked" : v.manual.length > 0 ? "shown" : "pass";
      });
    expect(at("Never open a TikTok channel", "tiktok")).toEqual(["blocked", "blocked"]);
    expect(at("No Facebook or other networks", "facebook")).toEqual(["blocked", "blocked"]);
    expect(at("Anything but TikTok", "tiktok")).toEqual(["blocked", "blocked"]);
    expect(at("No TikTok but Instagram is fine", "tiktok")).toEqual(["blocked", "blocked"]);
    expect(at("No new platforms, Instagram is enough", "instagram")).toEqual(["shown", "shown"]);
    expect(at("No platforms except Instagram", "instagram")).toEqual(["shown", "shown"]);
  });

  it("never holds back posts on a platform the rule only mentions", () => {
    for (const quote of [
      "No new platforms, Instagram is enough",
      "No new platforms, we stay with Instagram",
      "Nem akarok új platformot, elég az Instagram",
      "Keine neuen Plattformen, Instagram reicht",
      "Nunca más redes, con Instagram basta",
      "Pas d'autre réseau, Instagram nous suffit",
      "Никаких новых платформ, нам хватает Instagram",
      "不要新平台，有Instagram就够了",
      "No TikTok, Instagram is where we belong",
      "We never want more channels: we already have Instagram",
    ]) {
      const rule = one("no_new_platforms", quote);
      expect(
        checkHardLimits(rule, "content_publishing", { platforms: ["instagram"] }),
        quote,
      ).toEqual({ verdict: "pass", manual: rule });
      expect(checkHardLimits(rule, "channel_expansion").verdict, quote).toBe("blocked");
    }
    const tiktok = one("no_new_platforms", "No TikTok, Instagram is where we belong");
    expect(checkHardLimits(tiktok, "content_publishing", { platforms: ["tiktok"] }).verdict).toBe(
      "blocked",
    );
  });

  it("holds a ruled-out platform to posts and ads there, and leaves the others alone", () => {
    const tiktok = one("no_new_platforms", "I never want to be on TikTok");
    const post = (platform: string) =>
      checkHardLimits(tiktok, "content_publishing", { platforms: [platform] }).verdict;
    expect([post("tiktok"), post("instagram")]).toEqual(["blocked", "pass"]);
    const facebook = one("no_paid_ads", "no Facebook ads");
    const ad = (...platforms: string[]) =>
      checkHardLimits(facebook, "paid_ads_start_or_increase", { platforms }).verdict;
    expect([ad("facebook", "instagram"), ad("google")]).toEqual(["blocked", "pass"]);
    expect(checkHardLimits(facebook, "paid_ads_start_or_increase")).toEqual({
      verdict: "pass",
      manual: facebook,
    });
  });

  it("blocks every ad when the platform is only an example, a reason or a second thought", () => {
    const start = "paid_ads_start_or_increase" as const;
    for (const quote of [
      "We never pay for ads, not even on Facebook",
      "We never pay for ads not even on Facebook",
      "No ads ever. Facebook took our money",
      "Never run paid ads, I lost money on Google",
      "No ads at all on Facebook",
      "no ads or Facebook",
      "Keine Werbung, auch nicht auf Facebook",
      "Nunca anuncios, ni siquiera en Facebook",
      "Jamais de publicité, même pas sur Facebook",
      "Soha semmilyen hirdetés, még a Facebookon sem",
      "Никакой рекламы, даже в Facebook",
      "我们从不打广告，连抖音也不",
    ]) {
      const limits = one("no_paid_ads", quote);
      for (const platforms of [["google"], ["tiktok"], ["facebook"], undefined])
        expect(
          checkHardLimits(limits, start, platforms ? { platforms } : {}).verdict,
          `${quote}: ${String(platforms)}`,
        ).toBe("blocked");
    }
    for (const quote of [
      "no Facebook ads",
      "We never pay for ads on Facebook.",
      "I don't want ads on Facebook or Instagram",
      "Keine Werbung auf Facebook",
      "No quiero anuncios en Facebook",
      "Pas de publicité sur Facebook",
      "Soha ne hirdessünk a Facebookon",
      "Никакой рекламы в Facebook",
      "不要在Facebook上做广告",
    ])
      expect(
        checkHardLimits(one("no_paid_ads", quote), start, { platforms: ["google"] }),
        quote,
      ).toEqual({ verdict: "pass", manual: [] });
  });

  it("shows a ruled-out platform with more said about it beside posts elsewhere", () => {
    const more = one("no_new_platforms", "Never TikTok, or anything like it");
    const post = (platform: string) =>
      checkHardLimits(more, "content_publishing", { platforms: [platform] });
    expect(post("tiktok").verdict).toBe("blocked");
    expect(post("instagram")).toEqual({ verdict: "pass", manual: more });
    expect(checkHardLimits(more, "channel_expansion", { platforms: ["pinterest"] }).verdict).toBe(
      "blocked",
    );
  });

  it("does not take the platform they do want for the one they ruled out", () => {
    const only = one("no_new_platforms", "nothing but Instagram, ever");
    expect(checkHardLimits(only, "channel_expansion").verdict).toBe("blocked");
    expect(checkHardLimits(only, "content_publishing", { platforms: ["instagram"] })).toEqual({
      verdict: "pass",
      manual: only,
    });
  });
});

describe("P3-03 — parse once, at capture (fake LLM, call-counted)", () => {
  it("parses on first call, writes the inferred fact with provenance, then reuses", async () => {
    const s = await fresh();
    await writeBoundaries(s.profile_id, "We never discount, full stop. And never sound corporate.");
    const { llm, calls } = fakeLlm(NEVER_DISCOUNT);

    const first = await ensureHardLimits(s.profile_id, llm);
    expect(first.via).toBe("parsed");
    expect(first.limits).toHaveLength(2);
    expect(calls()).toBe(1);

    const fact = await readCurrentField<HardLimit[]>(s.profile_id, HARD_LIMITS_KEY);
    expect(fact?.status).toBe("inferred");
    expect(fact?.source).toMatchObject({
      kind: "inferred",
      derived_from: [BOUNDARIES_KEY],
      method: LIMIT_EXTRACTION_METHOD,
    });

    const second = await ensureHardLimits(s.profile_id, llm);
    expect(second.via).toBe("reused");
    expect(calls()).toBe(1); // the whole point: no second model call
  });

  it("changed boundaries re-parse once, superseding the old limits (rule 3)", async () => {
    const s = await fresh();
    await writeBoundaries(s.profile_id, "Never discount.");
    const { llm, calls } = fakeLlm(NEVER_DISCOUNT);
    await ensureHardLimits(s.profile_id, llm);

    await writeBoundaries(s.profile_id, "Actually discounts are fine now. But never cold email.");
    const rerun = await ensureHardLimits(s.profile_id, llm);
    expect(rerun.via).toBe("parsed");
    expect(calls()).toBe(2);

    const history = await readFieldHistory<HardLimit[]>(s.profile_id, HARD_LIMITS_KEY);
    expect(history).toHaveLength(2);
    expect(history[0]?.superseded_at).not.toBeNull(); // old parse kept, marked
    expect(history[1]?.superseded_at).toBeNull();
  });

  it("no boundaries answered → no limits, no fact, no model call (rule 5)", async () => {
    const s = await fresh();
    const { llm, calls } = fakeLlm(NEVER_DISCOUNT);
    const out = await ensureHardLimits(s.profile_id, llm);
    expect(out).toEqual({ limits: [], via: "no_boundaries" });
    expect(calls()).toBe(0);
    expect(await readCurrentField(s.profile_id, HARD_LIMITS_KEY)).toBeNull();
  });
});
