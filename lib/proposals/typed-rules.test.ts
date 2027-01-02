// TASKS-TEDI 187: what a rule the owner typed says of one action, in the seven
// languages. "nothing" is the one answer nobody sees, so it is given only where
// the whole text was understood; a gap in the words shows the rule instead.

import { describe, expect, it } from "vitest";
import type { LimitAbout, LimitCode, ProposalKind } from "./hard-limits";
import { checkHardLimits } from "./hard-limits";

type Says = "blocked" | "weigh" | "nothing";

const says = (code: LimitCode, quote: string, kind: ProposalKind, about: LimitAbout): Says => {
  const v = checkHardLimits([{ code, quote, enforcement: "auto" }], kind, about);
  return v.verdict === "blocked" ? "blocked" : v.manual.length > 0 ? "weigh" : "nothing";
};
const post = (quote: string, platform?: string): Says =>
  says(
    "no_new_platforms",
    quote,
    "content_publishing",
    platform === undefined ? {} : { platforms: [platform] },
  );
const cut = (quote: string, percent: number): Says =>
  says("no_discounts", quote, "discount_or_promotion", { percent });

describe("a channel rule is never silently passed over", () => {
  it.each([
    ...["Never on Snapchat", "No Threads please", "No channels my mother would not like"],
    ...["Nichts auf Xing", "Nur nicht auf Mastodon"],
    ...["Nada en Twitch", "Rien sur Twitch", "Не хочу в телеграм", "不要小红书"],
    "Semmi olyan felületet, amit a fiatalok használnak",
    ...["No new social media", "We don't post on social media at weekends"],
    "Social media only with my approval",
  ])("names no platform code knows, so it is shown on every post: %s", (quote) => {
    for (const platform of ["facebook", "instagram", "tiktok", "youtube", undefined]) {
      expect(post(quote, platform), platform).toBe("weigh");
    }
  });

  it.each([
    ...["No social media at all", "we don't want to be on social media", "Kein Social Media"],
    ...["Keine sozialen Medien", "Gar keine sozialen Netzwerke"],
    ...["Nada de redes sociales", "Nada en redes sociales"],
    ...["Pas de réseaux sociaux", "Aucun réseau social"],
    ...["Semmi közösségi média", "Semmilyen közösségi oldalra ne posztolj"],
    ...["Никаких соцсетей", "Никаких социальных сетей"],
    ...["不做社交媒体", "不要任何社交媒体"],
  ])("rules out every platform: %s", (quote) => {
    for (const platform of ["facebook", "instagram", "tiktok", undefined]) {
      expect(post(quote, platform), platform).toBe("blocked");
    }
  });

  it("leaves the one it makes an exception of for the owner to weigh", () => {
    expect(post("No social media except Instagram", "instagram")).toBe("weigh");
    expect(post("No social media except Instagram", "tiktok")).toBe("blocked");
  });

  it.each([
    ["Never on Tik-Tok", "tiktok"],
    ["Never TicToc", "tiktok"],
    ["no You Tube", "youtube"],
    ["no facebok", "facebook"],
    ["no Instragram", "instagram"],
    ["Nicht auf Tik-Tok", "tiktok"],
    ["nada en el feis", "facebook"],
    ["rien sur fesse-bouc", "facebook"],
    ["Nem akarok fészbukot", "facebook"],
    ["Az Instáról maradjunk távol", "instagram"],
    ["tiktakra soha", "tiktok"],
    ["ne legyen juttyúb", "youtube"],
    ["никакого фб", "facebook"],
    ["без инстика", "instagram"],
    ["никаких тик-токов", "tiktok"],
    ["不要上ins", "instagram"],
    ["不用照片墙", "instagram"],
  ])("a near spelling or a nickname is that platform: %s", (quote, platform) => {
    expect(post(quote, platform)).toBe("blocked");
    expect(post(quote, platform === "tiktok" ? "facebook" : "tiktok")).not.toBe("blocked");
  });

  it.each(["Ne titkoljunk el semmit", "Maradjon titok a recept", "nada para pintores"])(
    "an ordinary word is no platform: %s",
    (quote) => {
      for (const platform of ["tiktok", "pinterest"]) expect(post(quote, platform)).toBe("weigh");
    },
  );

  it.each([
    "Nowhere except Instagram",
    "Nirgends außer auf Instagram",
    "En ningún sitio salvo Instagram",
    "Nulle part sauf sur Instagram",
    "Az Instagramon kívül sehol",
    "Нигде кроме инстаграма",
    "除了Instagram哪里都不要",
  ])("lets Instagram through with the rule shown: %s", (quote) => {
    expect(post(quote, "instagram")).toBe("weigh");
    expect(post(quote, "tiktok")).not.toBe("nothing");
  });

  it.each([
    "Instagram yes, TikTok no",
    "Instagram ja, TikTok nein",
    "Instagram sí, TikTok no",
    "Instagram oui, TikTok non",
    "Instagram igen, TikTok nem",
    "Инстаграм да, ТикТок нет",
    "Instagram可以，TikTok不行",
  ])("blocks TikTok and not Instagram: %s", (quote) => {
    expect(post(quote, "tiktok")).toBe("blocked");
    expect(post(quote, "instagram")).toBe("weigh");
  });

  it.each([
    ["We have Instagram but never post there", "instagram"],
    ["Instagram works, but stay away from it", "instagram"],
    ["Facebook ist gut, aber nicht für uns", "facebook"],
  ])(
    "a 'no' that goes back to the platform before it takes it out again: %s",
    (quote, platform) => {
      expect(post(quote, platform)).toBe("blocked");
    },
  );
});

describe("a discount ceiling lets a smaller one by only when it is the whole rule", () => {
  it.each([
    ...["Never more than 30% off", "Keep discounts under 30%", "Discounts capped at 30%"],
    ...[
      "30% is the limit",
      "Discount limit 30%",
      "Nothing above 30%",
      "30% max and not a cent more",
    ],
    ...["Bei 30% ist Schluss", "30% Rabatt ist die Obergrenze", "Höchstens 30 Prozent Rabatt"],
    ...["El límite es 30%", "30% c'est le plafond", "Jusqu'à 30% de réduction, pas plus"],
    ...["30% a plafon", "Nincs akció 30% felett", "ne menjünk 30% fölé"],
    ...["Предел скидки 30%", "30% это предел", "Скидки не выше 30 процентов"],
    ...["折扣封顶30%", "折扣不超过30%"],
  ])("plain: %s", (quote) => {
    expect(cut(quote, 25)).toBe("nothing");
    expect(cut(quote, 35)).toBe("blocked");
    expect(says("no_discounts", quote, "discount_or_promotion", {})).toBe("weigh");
  });

  it("'under 30%' stops short of 30%, and 'at most 30%' doesn't", () => {
    expect(cut("Keep discounts under 30%", 30)).toBe("blocked");
    expect(cut("Discounts capped at 30%", 30)).toBe("nothing");
  });

  it.each([
    ...["Never more than 30% off without asking me", "Max 30% off only with my permission"],
    ...["Only loyal customers get up to 30% off", "Never discount bestsellers by more than 30%"],
    ...["No discounts on products with more than 30% margin", "no discounts over the 30% VAT"],
    ...["Never more than 30% of the range on sale", "No more than 30% off at Christmas"],
    ...["Discounts capped at 30% for members", "Discount limit 30% unless I agree"],
    ...["Kein Rabatt auf Produkte mit über 30% Marge", "Maximal 30% nur nach Absprache"],
    ...["Solo clientes fijos hasta 30%", "Seulement les fidèles jusqu'à 30%"],
    ...["Csak törzsvásárlóknak max 30%", "Csak januárban legfeljebb 30%"],
    "a 30% feletti árrésű termékekre nincs kedvezmény",
    ...["Только постоянным клиентам до 30%", "Нет скидок на товары с маржой выше 30%"],
    ...["只有老客户最多30%折扣", "利润超过30%的产品不打折", "只在周末折扣不超过30%"],
  ])("something more is said, so the owner weighs it: %s", (quote) => {
    expect(cut(quote, 25)).toBe("weigh");
    expect(cut(quote, 35)).toBe("blocked");
  });

  it.each([
    ...["Our competitors give max 50%, we never discount", "Keep margin under 30%"],
    ...["Never discount, our margin limit is 30%", "20% discount", "Discounts no less than 20%"],
    ...["Keine Rabatte", "Sin descuentos", "Jamais de remise", "Soha semmi akció"],
    ...["Никаких скидок", "从不打折"],
  ])("with no ceiling of theirs in it, every discount is out: %s", (quote) => {
    expect(cut(quote, 5)).toBe("blocked");
  });
});

describe("two rules in one sentence", () => {
  it.each([
    ...["No discounts over 20% and no sales", "Max 20% off, no sales"],
    ...["No sales and no discounts above 20%", "20% fölé ne menjünk és ne legyen akció"],
  ])("the ceiling doesn't hide the ban beside it: %s", (quote) => {
    expect(cut(quote, 15)).toBe("weigh");
    expect(cut(quote, 30)).toBe("blocked");
  });

  it.each(["Never more than 20% off", "20% fölé soha ne menjünk", "20% at most, never more"])(
    "a ceiling said alone stays one: %s",
    (quote) => expect(cut(quote, 15)).toBe("nothing"),
  );
});
