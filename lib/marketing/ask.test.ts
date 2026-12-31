// TASKS-TEDI 160: which questions to Lex are about marketing, in the seven
// languages, and what goes with one. Pure.

import { describe, expect, it } from "vitest";
import { lexRulesBlock, marketingAreas, platformsNamed } from "./ask";
import { MARKETING_RULES } from "./knowledge";

describe("is it about marketing", () => {
  it("knows one in each language", () => {
    for (const q of [
      "How do I get more customers?",
      "Is my ad any good?",
      "Which ad should I stop?",
      "Combien mettre dans la pub ?",
      "Was soll ich posten?",
      "Стоит ли делать бесплатную доставку?",
      "Wie bekomme ich mehr Kunden?",
      "¿Cómo consigo más reseñas?",
      "Comment avoir plus de clients ?",
      "Hogyan szerezzek több vendéget?",
      "Mit posztoljak?",
      "Как получить больше отзывов?",
      "怎么写视频文案？",
    ])
      expect(marketingAreas(q), q).not.toEqual([]);
  });

  it("leaves every other question alone", () => {
    for (const q of [
      "What's my margin?",
      "How did last week go?",
      "Where do I add a supplier?",
      "Please postpone the meeting", // not a post
      "Which address did I give?", // not an ad
      "How is my pub doing?", // a bar, not a French ad
      "Mennyi hasznot ad ez a hónap?", // "gives", not an ad
      "Welcher Posten kostet am meisten?", // a cost, not a post
      "ScaleX бесплатный?", // free, not an offer
      "Кто мой главный поставщик?", // not a пост
      "Mennyi pénz van a számlán?",
      "我的利润是多少？",
    ])
      expect(marketingAreas(q), q).toEqual([]);
  });

  it("counts a platform the question names", () => {
    expect(platformsNamed("What should I post on TikTok?")).toEqual(["tiktok", "tiktok_ads"]);
    expect(platformsNamed("What should I post?")).toEqual([]);
  });
});

describe("what goes with it", () => {
  it("names each rule's source, and is nothing when no rule fits", () => {
    const block = lexRulesBlock(MARKETING_RULES.slice(0, 2))!;
    expect(block).toMatch(/not facts about this business/);
    expect(block).toContain("[Wharton, 2021]");
    expect(lexRulesBlock([])).toBeNull();
  });
});
