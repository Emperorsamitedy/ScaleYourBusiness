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

  it("says nothing of Google's own posts and a website, which aren't social media", () => {
    expect(post("No social media", "google")).toBe("nothing");
    const page = (platform: string) =>
      says("no_new_platforms", "No social media", "channel_expansion", { platforms: [platform] });
    expect([page("website"), page("facebook")]).toEqual(["nothing", "blocked"]);
    expect(
      says("no_new_platforms", "No new platforms", "channel_expansion", { platforms: ["website"] }),
    ).toBe("weigh");
    // Facebook and Instagram proposed together, and only one of them ruled out.
    expect(
      says("no_new_platforms", "Never on Instagram", "channel_expansion", {
        platforms: ["facebook", "instagram"],
      }),
    ).toBe("weigh");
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
    ...["No social media except Instagram", "We use Instagram not Facebook"],
    ...["Instát igen Facebookot nem", "No Facebook, please use Instagram instead"],
    ...["Facebookra mehet minden", "No problem with TikTok", "Don't forget Instagram"],
    ...["Ne csak Facebookra posztoljunk", "Instagram is fine if I see it first"],
    ...["No hashtags on Instagram", "Facebookra csak jóváhagyással"],
  ])("names one they want or a condition, so it is shown on every platform: %s", (quote) => {
    for (const platform of ["facebook", "instagram", "tiktok"]) {
      expect(post(quote, platform), platform).toBe("weigh");
    }
  });

  it.each([
    ["We have Instagram but never post there", "instagram"],
    ["Instagram works, but stay away from it", "instagram"],
    ["Facebook ist gut, aber nicht für uns", "facebook"],
  ])(
    "a 'no' that goes back to the platform before it is the owner's to weigh: %s",
    (quote, platform) => {
      expect(post(quote, platform)).toBe("weigh");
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
    ...["Our competitors give max 50%, we never discount", "Keep margin under 30%"],
    ...["Never discount, our margin limit is 30%", "20% discount", "Discounts no less than 20%"],
    ...["20%, no more", "max 20% nem több", "ne adj többet mint 20%", "csak 20%"],
    ...["anything under 20% is fine", "dont go over 20", "Discounts are fine up to 20%"],
  ])("something more is said, so the owner weighs it: %s", (quote) => {
    expect(cut(quote, 15)).not.toBe("blocked");
    expect(cut(quote, 35)).not.toBe("nothing");
  });

  it.each([
    ...[
      "No discounts",
      "No coupons",
      "Ne legyen akció",
      "Kupon ne legyen",
      "Keine Rabatte",
      "Sin descuentos",
      "Jamais de remise",
      "Soha semmi akció",
    ],
    ...["Никаких скидок", "从不打折"],
  ])("a plain ban, every discount is out: %s", (quote) => {
    expect(cut(quote, 5)).toBe("blocked");
  });
});

describe("two rules in one sentence", () => {
  it.each([
    ...["No discounts over 20% and no sales", "Max 20% off, no sales"],
    ...["No sales and no discounts above 20%", "20% fölé ne menjünk és ne legyen akció"],
  ])("the ceiling doesn't hide the ban beside it: %s", (quote) => {
    for (const percent of [15, 30]) expect(cut(quote, percent)).toBe("weigh");
  });

  it.each(["Never more than 20% off", "20% fölé soha ne menjünk", "20% at most, never more"])(
    "a ceiling said alone stays one: %s",
    (quote) => expect(cut(quote, 15)).toBe("nothing"),
  );
});

describe("every code's words are read, not only the channels' and the discounts'", () => {
  const META = { platforms: ["facebook", "instagram"] };
  const ad = (quote: string, platform: string) =>
    says("no_paid_ads", quote, "paid_ads_start_or_increase", {
      platforms: platform === "meta" ? META.platforms : [platform],
    });

  it.each([
    ["no_price_increase", "Never touch my prices", "price_decrease"],
    ["no_price_increase", "Az áraimhoz ne nyúlj", "price_decrease"],
    ["no_cold_outreach", "Never email my customers", "customer_email"],
    ["no_cold_outreach", "Ne írj a vevőimnek", "deal_followup"],
    ["no_discounts", "No discounts, no bundles", "offer_change"],
    ["no_discounts", "Never email people about sales", "customer_email"],
    ["no_discounts", "Ne posztoljunk akciókról", "content_publishing"],
  ] as const)("%s, %s: shown on a %s", (code, quote, kind) => {
    expect(says(code, quote, kind, { platforms: ["facebook"] })).toBe("weigh");
  });

  it("a plain one blocks its own kind and is silent on the rest", () => {
    expect(says("no_price_increase", "Never raise prices", "price_increase", {})).toBe("blocked");
    expect(says("no_price_increase", "Never raise prices", "price_decrease", {})).toBe("nothing");
    expect(says("no_cold_outreach", "No cold emails", "cold_outreach", {})).toBe("blocked");
    expect(says("no_cold_outreach", "No cold emails", "customer_email", {})).toBe("nothing");
    expect(says("no_paid_ads", "No ads", "content_publishing", {})).toBe("nothing");
    const both = (platform: string) =>
      says("no_paid_ads", "No ads or posts on Facebook", "content_publishing", {
        platforms: [platform],
      });
    expect([both("facebook"), both("instagram")]).toEqual(["blocked", "weigh"]);
  });

  it.each(["No ads", "Never advertise", "Semmilyen hirdetést ne indíts"])(
    "no ads anywhere: %s",
    (quote) => {
      for (const platform of ["meta", "google", "tiktok"])
        expect(ad(quote, platform), platform).toBe("blocked");
    },
  );

  it.each(["Stop Google ads", "No ads on tiktok please"])("only the one it names: %s", (quote) => {
    expect(ad(quote, "meta")).toBe("nothing");
    expect(ad(quote, quote.includes("Google") ? "google" : "tiktok")).toBe("blocked");
  });

  it.each([
    "Csak Facebookon hirdessünk",
    "Ads only on Facebook",
    "No TikTok ads, Meta ads are fine",
  ])("names one they allow, so it is shown: %s", (quote) => {
    for (const platform of ["meta", "google", "tiktok"]) expect(ad(quote, platform)).toBe("weigh");
  });

  it.each(["Never raise prices by more than 5%", "Legfeljebb 5%-os áremelés"])(
    "a ceiling on a rise doesn't rule out every rise: %s",
    (quote) => expect(says("no_price_increase", quote, "price_increase", {})).toBe("weigh"),
  );
});

describe("plain short rules", () => {
  it.each([
    "Never on TikTok",
    "Soha ne legyünk TikTokon",
    "TikTokra ne posztolj",
    "No TikTok, no Facebook",
  ])("blocks TikTok and leaves Instagram alone: %s", (quote) => {
    expect(post(quote, "tiktok")).toBe("blocked");
    expect(post(quote, "instagram")).toBe("nothing");
  });
});
