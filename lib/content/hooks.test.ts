// D110: the first second of every hook (specs/hook-playbook-v1.md).
// Pure — no database, no model.
import { describe, expect, it } from "vitest";
import {
  HOOK_PATTERN_IDS,
  HOOK_PATTERNS,
  OPENING_RULES,
  VIDEO_PATTERN_NAMES,
  checkOpening,
  hookPatternLines,
  openingRuleLines,
} from "./hooks";

const good = {
  first_frame: "A knot of cables tumbles out of a backpack onto the gate seat.",
  question: "How did it get this bad?",
  payoff_at: 2.5,
  on_screen_text: "2% battery. Boarding in 5.",
  cta: "Tap the link before your next trip",
};

describe("D110 — the opening of a hook", () => {
  it("passes a first second that moves, asks, and pays off by second 3", () => {
    const out = checkOpening(good, "hook 1");
    expect(out).toEqual({ ok: true, opening: good });
  });

  it("refuses a missing opening", () => {
    const out = checkOpening(undefined, "hook 2");
    expect(out.ok).toBe(false);
    if (out.ok) return;
    expect(out.reasons).toEqual(["hook 2 has no opening: say what moves in frame one"]);
  });

  it("refuses a frame one that stands still: a logo, an intro, a title card", () => {
    for (const first_frame of [
      "Our logo on a cream background.",
      "Brand intro, then the product.",
      "A title card reading Tech Pouch",
      "Static shot of the pouch on a bed.",
    ]) {
      const out = checkOpening({ ...good, first_frame }, "hook 1");
      expect(out.ok, first_frame).toBe(false);
      if (out.ok) continue;
      expect(out.reasons[0]).toMatch(/^hook 1 opens on ".+": frame one must already be moving/);
    }
  });

  it("does not mistake a word that merely contains a still word", () => {
    // "logos" in a sentence about the product is not a logo intro; "introduces" is not an intro.
    const out = checkOpening(
      { ...good, first_frame: "A hand slams down a mug that introduces its own steam." },
      "hook 1",
    );
    expect(out.ok).toBe(true);
  });

  it("refuses a still opening in every language, accents and all", () => {
    for (const first_frame of [
      "A logónk krémszínű háttéren.",
      "Állókép a táskáról.",
      "Statische Aufnahme der Tasche.",
      "Écran noir, puis la pochette.",
      "Pantalla en negro y luego el bolso.",
      "Чёрный экран, затем сумка.",
      "Black screen fades to the pouch.",
      "Black screen.",
      "Black screen with white text",
      "Black screen with our logo",
      "Fekete képernyő fehér szöveggel.",
      "Fekete képernyőn fehér felirat jelenik meg.",
      "Schwarzer Bildschirm mit weißem Text.",
      "Auf schwarzem Bildschirm erscheint weißer Text.",
      "Pantalla negra con texto blanco.",
      "Écran noir avec un texte blanc",
      "Чёрный экран с белым текстом.",
      "На чёрном экране белый текст.",
      "黑屏上出现白字",
      "黑屏白字",
      "Fekete képernyő, majd a táska.",
      "Un générique de début défile.",
      "黑屏，然后是包。",
      "我们的标志出现在米色背景上。",
    ]) {
      const out = checkOpening({ ...good, first_frame }, "hook 1");
      expect(out.ok, first_frame).toBe(false);
    }
  });

  it("passes a moving frame that says a still word elsewhere, or only 'static'", () => {
    for (const first_frame of [
      "A balloon crackles with static electricity against a jumper.",
      "A thumb peels the backing off a sticker with our logo on it.",
      "Egy kéz lerántja a ponyvát a logónkról.",
      "一只手把茶倒进杯子，杯上有标志。",
      "A fekete képernyő felvillan, és a telefon leesik.",
      "Black screen protector peels off with a snap",
      "Un flacon générique bascule du comptoir.",
      "黑屏手机从桌上掉下来。",
    ]) {
      expect(checkOpening({ ...good, first_frame }, "hook 1").ok, first_frame).toBe(true);
    }
  });

  it("reads a Chinese question, and counts a Chinese line by how long it takes to say", () => {
    const zh = {
      first_frame: "一团充电线从背包里滚出来。",
      question: "怎么会乱成这样？",
      payoff_at: 2,
      on_screen_text: "电量只剩百分之二",
      cta: "点击链接选一个",
    };
    expect(checkOpening(zh, "hook 1").ok).toBe(true);
    const long = checkOpening({ ...zh, on_screen_text: "这是".repeat(10) }, "hook 1");
    expect(long.ok).toBe(false);
    if (!long.ok) expect(long.reasons[0]).toContain("the on-screen line is 13 words");
  });

  it("lets a cold open turn at half way, with its bridge, and no later than 60%", () => {
    const cold = { ...good, payoff_at: 10, bridge: "The drone's lens closes on the zip." };
    const video = { pattern: "cold_open" as const, total_seconds: 20 };
    expect(checkOpening(cold, "hook 1", video)).toEqual({ ok: true, opening: cold });
    const late = checkOpening({ ...cold, payoff_at: 13 }, "hook 1", video);
    expect(late).toEqual({
      ok: false,
      reasons: [
        "hook 1 turns into the product at 13 s of 20: a cold open turns by 60% of the video",
      ],
    });
    const bare = checkOpening({ ...cold, bridge: "" }, "hook 1", video);
    expect(bare).toEqual({
      ok: false,
      reasons: ["hook 1: the opening's bridge into the product is missing"],
    });
    // Any other pattern keeps second 3, and no bridge is kept for it.
    expect(checkOpening(cold, "hook 1", { pattern: "pov", total_seconds: 20 }).ok).toBe(false);
  });

  it("refuses a payoff after second 3, and accepts exactly second 3", () => {
    const late = checkOpening({ ...good, payoff_at: 5 }, "hook 3");
    expect(late.ok).toBe(false);
    if (!late.ok)
      expect(late.reasons).toEqual([
        `hook 3 pays off at 5 s: show the product, change or result by second ${OPENING_RULES.max_payoff_seconds}`,
      ]);
    expect(checkOpening({ ...good, payoff_at: 3 }, "hook 3").ok).toBe(true);
    const none = checkOpening({ ...good, payoff_at: "soon" }, "hook 3");
    expect(none.ok).toBe(false);
  });

  it("refuses a question that is not one, and an on-screen line too long to read on mute", () => {
    const out = checkOpening(
      {
        ...good,
        question: "The viewer wonders",
        on_screen_text: "This is the only travel pouch you will ever need to buy",
      },
      "hook 1",
    );
    expect(out.ok).toBe(false);
    if (out.ok) return;
    expect(out.reasons).toEqual([
      "hook 1: the opening's question must be a question the viewer asks",
      `hook 1: the on-screen line is 12 words; at most ${OPENING_RULES.max_on_screen_words}, readable on mute`,
    ]);
  });

  it("refuses an opening with no closing action", () => {
    const out = checkOpening({ ...good, cta: "  " }, "hook 1");
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.reasons).toEqual(["hook 1: the opening's closing action is missing"]);
  });
});

describe("D110 — the three openings from the owner's reels", () => {
  it("joins the closed list, each with a name and a line for the prompt", () => {
    for (const id of ["transformation", "tension", "cold_open"] as const) {
      expect(HOOK_PATTERN_IDS).toContain(id);
      expect(HOOK_PATTERNS[id].id).toBe(id);
      expect(VIDEO_PATTERN_NAMES[id]).toBe(HOOK_PATTERNS[id].name);
    }
    expect(hookPatternLines()).toHaveLength(HOOK_PATTERN_IDS.length);
  });

  it("states the payoff second and word cap the check enforces", () => {
    const lines = openingRuleLines().join("\n");
    expect(lines).toContain(`(0 to ${OPENING_RULES.max_payoff_seconds})`);
    expect(lines).toContain(`at most ${OPENING_RULES.max_on_screen_words} words`);
  });
});
