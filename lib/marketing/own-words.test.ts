// TASKS-TEDI 187: the marketing plan and the marketing rules, when the answers
// they rest on are in the owner's own words. Each rule passes and fails.

import "dotenv/config";
import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import { aboutOf } from "../content/voice";
import { numberedAnswers, renderAnswers } from "../content/marketing-answers";
import { pickedOff, saleInWords } from "../content/offer-choice-load";
import { factInWords } from "../content/video-prompt";
import { ownChoice, renderBriefPrompt } from "../content/brief";
import { money } from "../core/money";
import { OWN_WORDS_RULE } from "../llm/own-words";
import { chose, ownWords, said as fact } from "../profile/choices.fixtures";
import { MARKETING_RULES, ruleFits } from "./knowledge";
import { factsIn } from "./knowledge-load";
import type { ChannelInput, Known, OfferInput, PlanInputs } from "./plan";
import {
  accountStart,
  chooseAudience,
  chooseChannels,
  chooseOffer,
  choosePlan,
  paceOf,
} from "./plan";
import { channelName } from "./plan-inputs";
import {
  adsRuledOut,
  bansOnlyPlatforms,
  channelMeant,
  foundAt,
  pagesNamed,
  platformsBanned,
  platformsRuledOut,
  postsAtAPace,
  saysNoPosts,
} from "./plan-words";
import { whoBuysIn } from "./who-buys";

const said = <T>(value: T, key = "k"): Known<T> => ({ value, key, measured: false });
const offer = (id: string, o: Partial<OfferInput> = {}): OfferInput => ({
  id,
  name: `Offer ${id}`,
  kind: "physical",
  lifecycle: "active",
  price: said(money(5_000, "EUR")),
  cost: said(money(3_000, "EUR")),
  margin_stated: null,
  sale_costs_minor: 0,
  volume: said(10),
  main_customer: null,
  ...o,
});
const channel = (id: string, c: Partial<ChannelInput> = {}): ChannelInput => ({
  channel_id: id,
  type: "social_organic",
  platform: id,
  name: id,
  monthly_sales: null,
  posts_did_well: false,
  ...c,
});
const own = (id: string, words: string, c: Partial<ChannelInput> = {}) =>
  channel(id, { platform: "other", name: words, words, ...c });
const inputs = (p: Partial<PlanInputs> = {}): PlanInputs => ({
  today: "2026-12-27",
  goals: [{ id: "g1", statement: "Sell more mugs", area: "increase_revenue" }],
  segments: [],
  sells_to: "b2c",
  typical_customer: null,
  customers_visit: false,
  offers: [offer("a")],
  best_seller_id: null,
  refund_policy: null,
  channels: [channel("instagram"), channel("facebook")],
  discovery: null,
  best_post: null,
  primary_id: null,
  underperforming_id: null,
  hours_per_week: null,
  posts_now: null,
  business_margin: null,
  ceiling: null,
  advertising: "no",
  do_not_repeat: null,
  orders_monthly: null,
  has_sales: true,
  last: null,
  ...p,
});
const whys = (c: { because: readonly { say: string }[] } | null) => c?.because.map((b) => b.say);

describe("channels in own words", () => {
  it("plans one like its nearest and says so, with the answer to change", () => {
    const c = chooseChannels(
      inputs({ channels: [own("t", "my Telegram group", { near: "my Telegram group" })] }),
    );
    expect(c?.value.main.name).toBe("my Telegram group");
    expect(c?.because[1]).toMatchObject({
      say: "channel_near_social_organic",
      key: "channels.t.type",
      values: { words: "my Telegram group" },
    });
    // A picked channel says nothing of the kind.
    expect(whys(chooseChannels(inputs({ channels: [channel("instagram")] })))).not.toContain(
      "channel_near_social_organic",
    );
  });

  it("asks for the one channel's own answer when nothing is near, not for the list again", () => {
    const body = choosePlan(inputs({ channels: [own("f", "church fairs", { type: "other" })] }));
    expect(body.channels).toBeNull();
    expect(body.missing.find((m) => m.part === "channels")?.field_key).toBe("channels.f.type");
    const none = choosePlan(inputs({ channels: [] }));
    expect(none.missing.find((m) => m.part === "channels")?.field_key).toBe("channels");
  });

  it("finds it where the owner names it again, by its own words or the place they name", () => {
    const next = { type: "social_organic", platform: "other", words: "Nextdoor posts" };
    expect(foundAt("Most people find me on Nextdoor", next)).not.toBeNull();
    expect(foundAt("Not on Nextdoor, mostly by word of mouth", next)).toBeNull();
    expect(foundAt("Most people find me on Snapchat", next)).toBeNull();
    expect(
      foundAt("大多来自朋友圈", { type: null, platform: null, words: "朋友圈" }),
    ).not.toBeNull();
  });

  it("never takes one 'other' for another", () => {
    const telegram = own("t", "Telegram");
    const both = [telegram, channel("instagram")];
    const at = (p: Partial<PlanInputs>) => whys(chooseChannels(inputs({ channels: both, ...p })));
    const named = chooseChannels(inputs({ channels: both, markets_on_words: "Insta" }));
    expect(named?.value.main.channel).toBe("instagram");
    expect(at({ markets_on: ["other"], markets_on_words: "Snapchat" }) ?? []).not.toContain(
      "channel_chosen",
    );
    expect(
      chooseChannels(inputs({ channels: both, markets_on_words: "telegram" }))?.value.main.channel,
    ).toBe("t");
  });

  it("reads which one sells most or too little from words that name one of them (7.3a, 7.3b)", () => {
    const both = { discovery: "Word of mouth", primary_id: "other" };
    const named = choosePlan(inputs({ ...both, primary_words: "Instagram, through messages" }));
    expect(named.channels?.value.main.channel).toBe("instagram");
    expect(whys(named.channels)).toContain("channel_sells_most");
    expect(whys(named.channels)).not.toContain("channel_most_unread");
    const weak = chooseChannels(
      inputs({
        discovery: "Instagram and Facebook",
        underperforming_id: "other",
        underperforming_words: "Facebook doesn't bring anything",
      }),
    );
    expect(weak?.value.leave[0]).toMatchObject({
      channel: "facebook",
      because: { say: "leave_sells_too_little" },
    });
  });

  it("quotes those words and asks about that answer when they name two of them, or none", () => {
    for (const primary_words of [
      "Instagram and Facebook",
      "word of mouth",
      "our shop, Instagram",
    ]) {
      const plan = choosePlan(
        inputs({ discovery: "Word of mouth", primary_id: "other", primary_words }),
      );
      expect(plan.channels, primary_words).toBeNull();
      expect(plan.missing.find((m) => m.part === "channels")).toEqual({
        part: "channels",
        question_id: "7.3a",
        field_key: "channels.primary_id",
        answered: true,
        because: [
          {
            kind: "answer",
            key: "channels.primary_id",
            say: "channel_most_unread",
            values: { words: primary_words },
          },
        ],
      });
    }
    // Chosen on other grounds, the plan still says what it couldn't use.
    const less = chooseChannels(
      inputs({
        discovery: "On Instagram",
        underperforming_id: "other",
        underperforming_words: "both of them",
      }),
    );
    expect(less?.value.main.channel).toBe("instagram");
    expect(less?.because).toContainEqual(
      expect.objectContaining({ say: "channel_less_unread", values: { words: "both of them" } }),
    );
  });

  it("takes no ad, group or other place on a platform for their page there", () => {
    const mine = [channel("instagram"), channel("facebook")];
    for (const words of ["Facebook ads", "a Facebook group", "Etsy, then Instagram"])
      expect(channelMeant(words, mine), words).toBeNull();
    expect(channelMeant("not Facebook, Instagram", mine)).toBe("instagram");
    expect(channelMeant("not Facebook", mine, { sellsLess: true })).toBeNull();
    const site = channel("w", { type: "website", platform: "own_website" });
    expect(channelMeant("our web shop", [site, ...mine])).toBe("w");
  });

  const five = [
    ...[channel("instagram"), channel("facebook"), channel("tiktok")],
    channel("site", { type: "website", platform: "own_website" }),
    channel("mail", { type: "email", platform: null }),
  ];
  it.each<[words: string, meant: string | null]>([
    // An exception speaks of all the others.
    ["Everything except Instagram", null],
    ["All but Instagram", null],
    ["Any channel other than Instagram", null],
    ["Alles außer Instagram", null],
    ["Alle bis auf Instagram", null],
    ["Minden, kivéve az Instagramot", null],
    ["Az Instagram kivételével mind", null],
    ["Todo menos Instagram", null],
    ["Todos excepto Instagram", null],
    ["Todos salvo Instagram", null],
    ["Tout sauf Instagram", null],
    ["Tous, à part Instagram", null],
    ["Всё, кроме Инстаграма", null],
    ["除了Instagram都行", null],
    ["除Instagram外", null],
    // What is over is not what is so.
    ["Instagram is dead", null],
    ["Instagram used to, now nothing", null],
    ["Instagram no longer", null],
    ["Früher Instagram, jetzt nichts", null],
    ["Régen az Instagram, most semmi", null],
    ["Antes Instagram, ahora nada", null],
    ["Avant Instagram, maintenant rien", null],
    ["Раньше Инстаграм, сейчас ничего", null],
    ["以前是Instagram，现在没有了", null],
    ["Avant tout Instagram", "instagram"],
    ["Mostly Instagram", "instagram"],
    // No doubt about it.
    ["No doubt Instagram", "instagram"],
    ["Kein Zweifel, Instagram", "instagram"],
    ["Nem kérdés, Instagram", "instagram"],
    ["Sin duda Instagram", "instagram"],
    ["Sans aucun doute Instagram", "instagram"],
    ["Без сомнений Инстаграм", "instagram"],
    ["毫无疑问是Instagram", "instagram"],
    ["инста", "instagram"],
    ["our online shop", "site"],
    ["Unser Onlineshop", "site"],
    ["a webáruház", "site"],
    ["la tienda online", "site"],
    ["la boutique en ligne", "site"],
    ["notre site", "site"],
    ["интернет-магазин", "site"],
    ["网店", "site"],
    ["hírlevél", "mail"],
  ])("sells most: %s", (words, meant) => {
    expect(channelMeant(words, five)).toBe(meant);
  });

  it.each<[words: string, meant: string | null]>([
    ["Nobody buys from Facebook", "facebook"],
    ["No sales from TikTok", "tiktok"],
    ["Niemand kauft über Facebook", "facebook"],
    ["Keine Verkäufe über TikTok", "tiktok"],
    ["Senki nem vesz a Facebookon", "facebook"],
    ["Nincs eladás a TikTokon", "tiktok"],
    ["Nadie compra por Facebook", "facebook"],
    ["Ninguna venta por TikTok", "tiktok"],
    ["Personne n'achète sur Facebook", "facebook"],
    ["Aucune vente via TikTok", "tiktok"],
    ["Никто не покупает через Фейсбук", "facebook"],
    ["Нет продаж из ТикТока", "tiktok"],
    ["没有人从Facebook买", "facebook"],
    ["抖音上没人买", "tiktok"],
    ["Everything except Instagram", null],
    ["除了Instagram都不行", null],
    ["Nobody complains about Facebook", null],
    ["We don't sell less on Facebook", null],
    ["No, Instagram is fine", null],
    ["Nobody buys from Facebook or TikTok", null],
    ["No sales from our Facebook ads", null],
    ["not Facebook", null],
  ])("sells too little: %s", (words, meant) => {
    expect(channelMeant(words, five, { sellsLess: true })).toBe(meant);
  });

  it("takes an online shop for the website only when it can be nothing else of theirs", () => {
    const stall = channel("etsy", { type: "marketplace", platform: "etsy" });
    expect(channelMeant("our online shop", [...five, stall])).toBeNull();
    expect(channelMeant("our website", [...five, stall])).toBe("site");
    const second = channel("site2", { type: "website", platform: "own_website" });
    expect(channelMeant("our online shop", [...five, second])).toBeNull();
  });

  it("is called what the owner calls it", () => {
    const reels = { type: "social_organic", platform: "instagram", label: "Insta reels" };
    expect(channelName({ ...reels, words: "Insta reels" }, null)).toBe("Insta reels");
    expect(channelName({ ...reels, label: "instagram" }, null)).toBe("Instagram");
  });
});

describe("who first, and how often they buy", () => {
  const group = (id: string, spend: number, often: string) => ({
    id,
    key: `customers.${id}.name`,
    text: id,
    spend: said(money(spend, "EUR")),
    frequency: said(often),
  });
  it("counts an interval in plain words, and never makes one up", () => {
    const who = (often: string) =>
      chooseAudience(
        inputs({ segments: [group("monthly", 1_000, "monthly"), group("own", 2_000, often)] }),
        null,
      );
    expect(whys(who("every 6 weeks"))).toContain("audience_worth_most"); // 8.7 × 20 over 12 × 10
    expect(who("every 6 weeks")?.value.text).toBe("own");
    expect(whys(who("when they feel like it"))).not.toContain("audience_worth_most");
  });
});

describe("how much they post now", () => {
  it("reads a pace in their own words, and takes none from words that give none", () => {
    expect(paceOf({ hours_per_week: null, posts_now: "twice a week" })).toMatchObject({
      per_week: 2,
      because: { say: "pace_now" },
    });
    expect(paceOf({ hours_per_week: null, posts_now: "when something happens" }).because.say).toBe(
      "pace_modest",
    );
  });

  it("takes no weekly pace from less than about once a month", () => {
    const why = (posts_now: string) => paceOf({ hours_per_week: null, posts_now }).because.say;
    expect(why("once a year")).toBe("pace_modest");
    expect(why("twice a year")).toBe("pace_modest");
    expect(why("once a month")).toBe("pace_now");
  });

  it("calls the page empty when they say they don't post, and running only on a pace", () => {
    const pages = { creates: null, published: 0 };
    const start = (posts_now: string) => accountStart(inputs({ pages, posts_now })).start;
    for (const none of [
      "I stopped posting last year",
      "we haven't started yet",
      "nem posztolok",
      "wir posten nichts",
      "no publico nada",
      "je ne publie rien",
      "я не публикую",
      "我不发帖",
      "not yet",
    ]) {
      expect(saysNoPosts(none), none).toBe(true);
      expect(start(none), none).toBe("empty");
    }
    for (const unsure of ["I don't post every day", "we never stopped", "when something happens"]) {
      expect(saysNoPosts(unsure), unsure).toBe(false);
      expect(start(unsure), unsure).toBeNull();
    }
    // One kind left out, or a pace beside the "not", is posting.
    for (const some of [
      "I don't post videos, photos twice a week",
      "Wir posten keine Videos, nur Fotos zweimal pro Woche",
      "nem posztolok videót, csak képet hetente kétszer",
      "no publico vídeos, fotos dos veces por semana",
      "Je ne publie pas de vidéos, des photos deux fois par semaine",
      "я не публикую видео, фото два раза в неделю",
      "我不发视频，图片每周两次",
      "I don't post on Facebook, Instagram twice a week",
    ]) {
      expect(saysNoPosts(some), some).toBe(false);
      expect(start(some), some).toBe("running");
    }
    for (const none of [
      "We don't post at the moment, we used to post daily",
      "We don't post, we are open every day",
    ])
      expect(start(none), none).toBe("empty");
    expect(start("I don't post videos")).toBeNull();
    expect(start("twice a week")).toBe("running");
    expect(start("irregular")).toBe("running");
    const creates = { value: true, key: "marketing.creates_content" } as never;
    const known = inputs({ pages: { creates, published: 0 }, posts_now: "when something happens" });
    expect(accountStart(known).start).toBe("running");
  });
});

describe("whose posts a pace is about", () => {
  it.each<[words: string, none: boolean, paced: boolean]>([
    ["We don't post videos or photos", true, false],
    ["Wir posten keine Videos oder Fotos", true, false],
    ["Nem posztolunk videót vagy fotót", true, false],
    ["No publicamos vídeos ni fotos", true, false],
    ["Nous ne publions pas de vidéos ni de photos", true, false],
    ["Мы не публикуем видео и фото", true, false],
    ["我们不发视频和照片", true, false],
    ["I don't post, customers tag us on Instagram twice a week", true, false],
    ["We don't post but our Facebook ads run every week", true, false],
    ["Once a month we take photos, but we never post them", true, false],
    ["Wir posten nichts, Kunden machen jede Woche Fotos", true, false],
    ["Nem posztolunk, a vevők hetente kétszer posztolnak rólunk", true, false],
    ["No publicamos, los clientes suben fotos cada semana", true, false],
    ["On ne publie rien, les clients postent chaque semaine", true, false],
    ["Мы не публикуем, клиенты публикуют каждую неделю", true, false],
    ["我们不发，顾客每周发两次", true, false],
    ["Customers post about us every week", false, false],
    ["Our ads run every week", false, false],
    ["No videos or photos, just stories", false, false],
    ["No videos or photos every day", false, false],
    ["We don't post anything but photos", false, false],
    ["We film and post twice a week", false, true],
    ["We don't post, our agency posts three times a week", false, true],
    ["Hetente háromszor posztolunk", false, true],
    ["Nous publions deux fois par semaine", false, true],
    ["我们每周发两次", false, true],
  ])("%s", (words, none, paced) => {
    expect([saysNoPosts(words), postsAtAPace(words)]).toEqual([none, paced]);
  });
});

describe("an offer whose 'do you sell it now' is in own words", () => {
  it("waits behind one plainly on sale, and is said when it is all there is", () => {
    const unclear = offer("b", {
      lifecycle: null,
      sale_words: "only at Christmas",
      volume: said(99),
    });
    expect(chooseOffer(inputs({ offers: [offer("a"), unclear] }))?.value.offer_id).toBe("a");
    const alone = chooseOffer(inputs({ offers: [unclear] }));
    expect(alone?.value.offer_id).toBe("b");
    expect(whys(alone)).toContain("offer_sale_words");
    // Picked from the list, nothing is said and the sum decides.
    const plain = chooseOffer(inputs({ offers: [offer("a"), offer("b", { volume: said(99) })] }));
    expect(plain?.value.offer_id).toBe("b");
    expect(whys(plain)).not.toContain("offer_sale_words");
  });

  it("is held back when the words are near planned or discontinued, and says why", () => {
    const stopped = offer("b", {
      lifecycle: "discontinued",
      sale_words: "stopped, just selling the last ones",
    });
    const pick = chooseOffer(inputs({ offers: [offer("a"), stopped], best_seller_id: "b" }));
    expect(pick?.value.offer_id).toBe("a");
    expect(whys(pick)).toContain("offer_held");
  });

  it("says the same to the calendar and the videos", () => {
    const key = "offers.o.lifecycle";
    expect(saleInWords(key, chose(key, "only from March", "planned"))).toBe("off");
    expect(saleInWords(key, chose(key, "only from March"))).toBe("unclear");
    expect(saleInWords(key, chose(key, "all year", "active", { confirmed: true }))).toBeUndefined();
    expect(saleInWords(key, { [key]: fact({ code: "discontinued" }) })).toBeUndefined();
    expect(pickedOff(key, { [key]: fact({ code: "discontinued" }) })).toBe(true);
    expect(pickedOff(key, { [key]: fact({ code: "active" }) })).toBe(false);
    expect(pickedOff(key, chose(key, "only from March", "planned"))).toBe(false);
  });
});

describe("what was ruled out", () => {
  it("reads each part by itself: ads spoken well of are not ruled out", () => {
    for (const no of ["ads", "Facebook ads, they were a waste", "Keine Werbung mehr", "hirdetés"])
      expect(adsRuledOut(no), no).toBe(true);
    for (const yes of [
      "Flyers. Google ads were fine",
      "Flyers. Google ads, they worked",
      "Szórólap. A hirdetés bevált",
      "传单。广告效果不错",
      "Flyers",
    ])
      expect(adsRuledOut(yes), yes).toBe(false);
    expect(adsRuledOut("Google ads were not good")).toBe(true);
  });

  it("keeps ads ruled out when anything bad stands beside the praise", () => {
    for (const no of [
      "Google ads worked badly",
      "Facebook ads. It was a great waste of money",
      "Paid ads cost a good deal and brought nothing",
      "Google ads worked, but cost too much",
      "Google-Anzeigen haben schlecht funktioniert",
      "Los anuncios funcionaron mal",
      "La publicité a mal marché",
      "A Facebook hirdetés rosszul működött",
      "Реклама плохо сработала",
      "广告效果很差",
    ])
      expect(adsRuledOut(no), no).toBe(true);
    for (const yes of [
      "Flyers. Google ads were good",
      "Flyer. Die Anzeigen haben funktioniert",
      "Folletos. Los anuncios funcionaron bien",
      "Des flyers. La publicité a bien marché",
      "Листовки. Реклама хорошо сработала",
      "Google ads were fine. Flyers brought nothing",
    ])
      expect(adsRuledOut(yes), yes).toBe(false);
  });

  it("takes a ban for one on the platform alone only when nothing else is said", () => {
    expect(bansOnlyPlatforms("never advertise on TikTok")).toBe(true);
    expect(bansOnlyPlatforms("no Facebook or Google ads")).toBe(true);
    for (const more of [
      "no ads no Facebook",
      "never advertise, TikTok is a scam",
      "never advertise",
    ])
      expect(bansOnlyPlatforms(more), more).toBe(false);
  });

  it("tells a platform that is ruled out from one that is only mentioned", () => {
    for (const mentioned of [
      "No new platforms, Instagram is enough",
      "Nem akarok új platformot, elég az Instagram",
      "No new platforms because we have Instagram",
      "No new platforms – Instagram is enough",
      "Instagram is enough and we don't want others",
    ])
      expect(platformsBanned(mentioned), mentioned).toEqual([]);
    expect(platformsBanned("No TikTok, Instagram is where we belong")).toEqual(["tiktok"]);
    for (const banned of [
      "I never want to be on TikTok",
      "TikTok? Never.",
      "TikTok",
      "No new platforms like TikTok",
      "Basta de TikTok, nunca más",
      "Ya no queremos TikTok",
    ])
      expect(platformsBanned(banned), banned).toEqual(["tiktok"]);
  });

  // A platform a rule names is ruled out, unless the words are plainly content with it.
  it.each<[rule: string, banned: string[]]>([
    ["Never open a TikTok channel", ["tiktok"]],
    ["No TikTok channel", ["tiktok"]],
    ["Never start a YouTube channel", ["youtube"]],
    ["Kein YouTube-Kanal", ["youtube"]],
    ["Nie auf der Plattform TikTok", ["tiktok"]],
    ["Soha ne legyen YouTube csatornánk", ["youtube"]],
    ["Nunca un canal de YouTube", ["youtube"]],
    ["Никакого канала на YouTube", ["youtube"]],
    ["No Facebook or other networks", ["facebook"]],
    ["No TikTok or other new platforms", ["tiktok"]],
    ["No new networks and no Facebook", ["facebook"]],
    ["No social media like TikTok or Facebook", ["facebook", "tiktok"]],
    ["No social networks (Facebook, Instagram)", ["facebook", "instagram"]],
    ["不做抖音这样的平台", ["tiktok"]],
    ["不要新平台，比如TikTok", ["tiktok"]],
    ["TikTok? No way.", ["tiktok"]],
    ["TikTok: absolutely not", ["tiktok"]],
    ["TikTok is enough trouble, never go there", ["tiktok"]],
    ["No new platforms, Instagram is enough", []],
    ["No new platforms, we stay with Instagram", []],
    ["Nem akarok új platformot, elég az Instagram", []],
    ["Keine neuen Plattformen, Instagram reicht", []],
    ["Nunca más redes, con Instagram basta", []],
    ["Pas d'autre réseau, Instagram nous suffit", []],
    ["Никаких новых платформ, нам хватает Instagram", []],
    ["不要新平台，有Instagram就够了", []],
    ["No TikTok, Instagram is where we belong", ["tiktok"]],
    ["We never want more channels: we already have Instagram", []],
    ["No new platforms because we have Instagram", []],
    ["No new platforms – Instagram is enough", []],
    ["Instagram is enough and we don't want others", []],
    ["nothing but Instagram, ever", []],
    ["No new platforms, only Instagram", []],
    ["No new platforms, except Instagram", []],
    ["No platforms except Instagram", []],
    ["No platforms except Instagram and Facebook", []],
    ["No new platforms, Facebook and Instagram are enough", []],
    ["No new platforms, TikTok, Instagram is enough", ["tiktok"]],
    ["No TikTok and Facebook", ["facebook", "tiktok"]],
    ["No TikTok and Instagram is enough", ["tiktok"]],
    ["Only Instagram and Facebook, never TikTok", ["tiktok"]],
    ["Anything but TikTok", ["tiktok"]],
    ["Everywhere except TikTok", ["tiktok"]],
    ["Post anywhere, except TikTok", ["tiktok"]],
    ["Anywhere, except TikTok, no exceptions", ["tiktok"]],
    ["Alle Plattformen außer TikTok", ["tiktok"]],
    ["Keine anderen Plattformen als Instagram", []],
    ["Keine Plattform außer Instagram", []],
    ["Semmi más az Instagramon kívül", []],
    ["Az Instagramot kivéve semmi", []],
    ["Sehol, csak az Instagramon", []],
    ["Nada excepto Instagram", []],
    ["Ninguna red salvo Instagram", []],
    ["Todo menos TikTok", ["tiktok"]],
    ["Aucun réseau sauf Instagram", []],
    ["Tout sauf TikTok", ["tiktok"]],
    ["Rien d'autre qu'Instagram", []],
    ["Никаких соцсетей, кроме Инстаграма", []],
    ["Всё, кроме Тиктока", ["tiktok"]],
    ["除了Instagram，不要其他平台", []],
    ["除了抖音都可以", ["tiktok"]],
    ["不要新平台，除了Instagram", []],
    ["除了Instagram都不要", []],
    ["除了抖音，哪里都可以", ["tiktok"]],
    ["Только не TikTok", ["tiktok"]],
    ["I hate Facebook, never again", ["facebook"]],
    ["TikTok is already on my nerves, never", ["tiktok"]],
    ["Already on Facebook, never on TikTok", ["tiktok"]],
    ["I'm sick of TikTok already", ["tiktok"]],
    ["Avoid TikTok at all costs", ["tiktok"]],
    ["Keep us off TikTok", ["tiktok"]],
    ["Finger weg von TikTok", ["tiktok"]],
    ["A TikTokot kerüljük", ["tiktok"]],
    ["Elég a TikTokból", ["tiktok"]],
    ["Basta de TikTok, nunca más", ["tiktok"]],
    ["Assez de TikTok", ["tiktok"]],
    ["受够了TikTok", ["tiktok"]],
    ["Хватит TikTok", ["tiktok"]],
    ["Ya no queremos TikTok", ["tiktok"]],
    ["I'd never go on TikTok because Instagram works", ["tiktok"]],
    ["We don't want TikTok since we have Facebook", ["tiktok"]],
    ["Don't put us on Facebook, Instagram is plenty", ["facebook"]],
    ["Wir wollen nicht auf TikTok, Instagram reicht uns", ["tiktok"]],
    ["Facebook haben wir schon, sonst nichts", []],
    ["Nem kell TikTok, van Instagramunk", ["tiktok"]],
    ["Ne legyen új felület, az Instagram elég nekünk", []],
    ["Ne használjuk a TikTokot", ["tiktok"]],
    ["Nunca TikTok, con Instagram tenemos bastante", ["tiktok"]],
    ["Jamais TikTok, on a déjà Instagram", ["tiktok"]],
    ["Jamais sur TikTok, Instagram suffit", ["tiktok"]],
    ["Не хочу в Фейсбук, хватает Инстаграма", ["facebook"]],
    ["不想用Facebook，Instagram够了", ["facebook"]],
    ["不要TikTok，我们有Instagram", ["tiktok"]],
    ["不要别的，只用Instagram", []],
    ["Ni TikTok ni Facebook", ["facebook", "tiktok"]],
    ["Ни TikTok, ни Facebook", ["facebook", "tiktok"]],
    ["No platforms owned by Meta", ["facebook", "instagram"]],
    ["No new platforms because Facebook burned us", ["facebook"]],
    ["No Google ads, Facebook ads are fine", ["google"]],
    ["No ads, organic Instagram is enough", []],
    ["Never buy ads, especially on Facebook", ["facebook"]],
    ["Keine Facebook-Werbung, Google reicht", ["facebook"]],
    ["Soha ne hirdessünk Facebookon, a Google elég", ["facebook"]],
    ["We don't do ads – Instagram posts bring enough", []],
    ["No ads on TikTok, we already have Google ads", ["tiktok"]],
    ["TikTok is not a platform for us", ["tiktok"]],
    ["TikTok", ["tiktok"]],
    ["No new platforms, Instagram is more than enough", []],
    ["Keine neuen Plattformen, Instagram ist mehr als genug", []],
    ["Instagram is enough", []],
    ["No TikTok. We love Instagram", ["tiktok"]],
    ["Kids belong on TikTok, never us", ["tiktok"]],
    ["Никакого TikTok, мы уже в Instagram", ["tiktok"]],
    ["Jamais TikTok, toujours Instagram", ["tiktok"]],
    ["We have a TikTok problem, no more", ["tiktok"]],
    ["No new platforms, Instagram is good enough for us", []],
    ["Nunca TikTok, ya estamos en Instagram", ["tiktok"]],
    ["Pas de chaîne YouTube", ["youtube"]],
    ["不要开YouTube频道", ["youtube"]],
    ["A TikTok platformra soha", ["tiktok"]],
    ["Facebook? Over my dead body", ["facebook"]],
    ["Facebook and other social media never", ["facebook"]],
    ["No Facebook, no Instagram, TikTok only", ["facebook", "instagram"]],
    ["Nem akarok új platformot, főleg nem Facebookot", ["facebook"]],
    ["Keine sozialen Netzwerke, auch nicht Facebook", ["facebook"]],
    ["Stay away from Facebook", ["facebook"]],
    ["Leave Facebook alone", ["facebook"]],
    ["No se puede estar en TikTok, sólo en Instagram", ["tiktok"]],
    ["Enough with TikTok", ["tiktok"]],
    ["We're too good for TikTok", ["tiktok"]],
    ["Ça suffit TikTok", ["tiktok"]],
    ["TikTok ya basta", ["tiktok"]],
    ["No TikTok, Instagram and Facebook are plenty", ["tiktok"]],
    ["Keine neuen Kanäle, wir bleiben bei Instagram", []],
    ["Solo Instagram, nada más", []],
    ["Uniquement Instagram, pas de TikTok", ["tiktok"]],
    ["Никаких новых, у нас уже есть Инстаграм", []],
    ["只用Instagram，不要TikTok", ["tiktok"]],
  ])("%s", (rule, banned) => {
    expect(platformsBanned(rule).sort()).toEqual(banned);
  });

  it("names the platforms some words are about", () => {
    expect(pagesNamed("Insta reels")).toEqual(["instagram"]);
    expect(pagesNamed("Facebook Marketplace")).toEqual([]);
    expect(pagesNamed("我们的Instagram")).toEqual(["instagram"]);
    expect(platformsRuledOut("no Facebook ads")).toEqual(["facebook"]);
    expect(platformsRuledOut("never on Google or Meta")).toEqual([
      "google",
      "facebook",
      "instagram",
    ]);
    expect(platformsRuledOut("never spam people")).toEqual([]);
  });
});

describe("what holds them back", () => {
  it("is shown in their words and moves no choice", () => {
    const blocker = said("I'm fully booked", "goals.growth_blocker");
    const { holds_back, ...rest } = choosePlan(inputs({ holds_back: blocker }));
    expect(holds_back).toEqual({ field_key: "goals.growth_blocker", text: "I'm fully booked" });
    expect(rest).toEqual(choosePlan(inputs()));
  });
});

describe("which marketing rules a business gets", () => {
  const TRADE = "identity.business_type";
  const clinicNever = MARKETING_RULES.filter((r) => r.never_for?.trades?.includes("clinic_health"));
  const clinicOnly = MARKETING_RULES.filter((r) => r.when.trades?.includes("clinic_health"));
  const facts = (f: ReturnType<typeof factsIn>) => ({
    trades: f.known,
    platforms: ["instagram", "google_search"],
    goals: ["build_trust"],
    ...(f.near ? { near: { trades: f.near } } : {}),
  });

  it("own words near a trade bring its rules in and clear none that forbid one", () => {
    const read = factsIn([TRADE], chose(TRADE, "home-visit physiotherapist", "clinic_health"));
    expect(read).toEqual({ known: [], near: ["clinic_health"] });
    expect(clinicNever.length).toBeGreaterThan(0);
    for (const r of clinicNever) expect(ruleFits(r, facts(read)), r.id).toBe(false);
    const near = clinicOnly.filter((r) => ruleFits(r, facts(read)));
    const known = clinicOnly.filter((r) =>
      ruleFits(r, { ...facts(read), trades: ["clinic_health"] }),
    );
    expect(near.map((r) => r.id)).toEqual(known.map((r) => r.id));
  });

  it("clears none for words near a trade the rule is fine with, until the owner places them", () => {
    const rule = { ...clinicNever[0]!, when: {} };
    const words = ["beauty for dogs", "hair_beauty"] as const;
    expect(ruleFits(rule, facts(factsIn([TRADE], chose(TRADE, ...words))))).toBe(false);
    const placed = factsIn([TRADE], chose(TRADE, ...words, { confirmed: true }));
    expect(placed).toEqual({ known: ["hair_beauty"], near: undefined });
    expect(ruleFits(rule, facts(placed))).toBe(true);
    expect(factsIn([TRADE], { [TRADE]: fact(ownWords("x")) }).known).toEqual([]);
  });
});

describe("what the writers are told", () => {
  const facts = {
    ...chose("identity.business_type", "mobile dog grooming"),
    "identity.sells": fact([{ code: "services" }]),
    "customers.demographics": fact("busy people with old dogs"),
    "marketing.brand.desired_feeling": fact("calm and a bit funny"),
    "customers.g1.name": fact("Regulars"),
    ...chose("customers.g1.purchase_frequency", "every 6 weeks"),
  };
  it("gives the owner's words in quotes, and no picked option", () => {
    const about = aboutOf(facts, ["g1", "g2"]);
    const text = about.map((a) => a.statement).join("\n");
    expect(text).toContain('The people who buy: "busy people with old dogs"');
    expect(text).toContain('The look and feeling they want: "calm and a bit funny"');
    expect(text).toMatch(/Kind of business: "mobile dog grooming" \(in quotes: the owner's own/);
    expect(text).toContain('How often "Regulars" buy: "every 6 weeks"');
    expect(about.map((a) => a.source)).not.toContain("identity.sells");
    expect(aboutOf({ "identity.sells": fact([{ code: "services" }]) }, [])).toEqual([]);
  });

  it("gives what holds them back as background, never to be said", () => {
    const answers = numberedAnswers([
      { key: "goals.growth_blocker", text: '"fully booked"', own: true },
    ]);
    expect(answers[0]).toMatchObject({ background: true, own: true });
    expect(renderAnswers(answers)).toContain(OWN_WORDS_RULE);
    const plain = numberedAnswers([{ key: "marketing.past_ad_result", text: "no orders" }]);
    expect(renderAnswers(plain)).not.toContain(OWN_WORDS_RULE);
  });

  it("marks own words in a video brief for the model, and leaves the screen's text plain", () => {
    expect(ownChoice("identity.business_type", facts)).toBe('"mobile dog grooming"');
    expect(ownChoice("identity.sells", facts)).toBeNull();
    const source = (own: boolean) => ({
      id: "F1",
      kind: "fact" as const,
      ref: "identity.business_type",
      text: 'identity.business_type = "mobile dog grooming"',
      ...(own ? { own: true as const } : {}),
    });
    const prompt = (own: boolean) =>
      renderBriefPrompt({ sources: [source(own)], boundaries: [], campaign: "spring" });
    expect(prompt(true)).toContain("(in quotes: the owner's own words)");
    expect(prompt(true)).toContain(OWN_WORDS_RULE);
    expect(prompt(false)).not.toContain("own words");
  });

  it("gives a clip the owner's words as theirs, and nothing for a bare other", () => {
    expect(factInWords("identity.business_type", facts)).toContain('"mobile dog grooming"');
    expect(
      factInWords("identity.sells", { "identity.sells": fact([{ code: "other" }]) }),
    ).toBeNull();
    const old = {
      "identity.sells": fact([{ code: "other" }]),
      "identity.sells_other": fact("walks for old dogs"),
    };
    expect(factInWords("identity.sells", old)).toContain('"walks for old dogs"');
  });

  it("shows an ad's buyers in the owner's words, and none for a picked option", () => {
    const read = (f: Record<string, ReturnType<typeof fact>>) => whoBuysIn((key) => f[key]);
    expect(read({ "customers.demographics": fact("busy people with old dogs") })).toBe(
      "busy people with old dogs",
    );
    expect(read({ "customers.type": fact(ownWords("mostly schools")) })).toBe("mostly schools");
    expect(read({ "customers.type": fact({ code: "b2c" }) })).toBeNull();
  });
});

describe("the words on the plan", () => {
  it("has a line for every reason own words give, with its values", () => {
    const words = (en as unknown as { marketingPlan: { because: Record<string, string> } })
      .marketingPlan.because;
    const plans = [
      ...["social_organic", "email", "website", "direct_message"].map((type) =>
        inputs({ channels: [own("t", "x", { type, near: "my own way" })] }),
      ),
      inputs({ offers: [offer("b", { lifecycle: null, sale_words: "sometimes" })] }),
      inputs({
        offers: [offer("a"), offer("b", { lifecycle: "planned", sale_words: "from March" })],
        best_seller_id: "b",
      }),
      inputs({ discovery: "Instagram", primary_words: "fairs", underperforming_words: "fairs" }),
    ].map(choosePlan);
    const seen = plans.flatMap((b) => [
      ...(b.channels?.because ?? []),
      ...(b.offer?.because ?? []),
    ]);
    expect(seen.some((b) => b.say === "offer_held")).toBe(true);
    expect(seen.some((b) => b.say === "channel_less_unread")).toBe(true);
    for (const b of seen) {
      expect(words[b.say], b.say).toBeTypeOf("string");
      for (const [, name] of words[b.say]!.matchAll(/\{(\w+)/g))
        expect(Object.keys(b.values ?? {}), b.say).toContain(name);
    }
  });
});
