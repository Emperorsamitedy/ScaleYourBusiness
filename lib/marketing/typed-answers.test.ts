// TASKS-TEDI 187: what the plan takes a typed answer to say, in the seven
// languages: that they post already, that ads are ruled out, where they sell
// too little, and which platform a near spelling means.

import { describe, expect, it } from "vitest";
import { adsRuledOut, channelMeant, postsAtAPace, saysNoPosts } from "./plan-words";
import { namesSpelledOut } from "./platform-names";

describe("'you already post' is said only of a present habit of their own", () => {
  it.each([
    ...["We film and post twice a week", "We post every other day", "2-3 times a week"],
    ...["3 posts a week", "Instagram twice a week, TikTok daily", "every Monday"],
    ...["Wir posten zweimal pro Woche", "Publicamos dos veces por semana"],
    ...["Nous publions deux fois par semaine", "Hetente kétszer posztolunk", "heti 3 poszt"],
    ...["Публикуем два раза в неделю", "我们每周发两次"],
  ])("their habit: %s", (words) => {
    expect(postsAtAPace(words)).toBe(true);
  });

  it.each([
    // Somebody else's.
    ...["my rival posts every day", "others post daily, we don't", "customers tag us every week"],
    // A wish, a plan, a maybe.
    ...["We want to post three times a week", "We plan two posts a week", "maybe twice a week"],
    ...["twice a week if I have time", "I should post daily but I don't"],
    ...["Wir möchten zweimal pro Woche posten", "Queremos publicar dos veces por semana"],
    ...["On voudrait publier deux fois par semaine", "Szeretnénk hetente kétszer posztolni"],
    ...["Мы хотим публиковать два раза в неделю", "我们想每周发两次"],
    // What was.
    ...["We used to post twice a week", "used to post daily, now nothing"],
  ])("not said: %s", (words) => {
    expect(postsAtAPace(words)).toBe(false);
  });

  it.each(["never", "gar nicht", "soha", "nunca", "jamais", "никогда", "从不"])(
    "and '%s' is no posts at all",
    (words) => {
      expect(saysNoPosts(words)).toBe(true);
    },
  );
});

describe("paying for a post to be seen is an ad", () => {
  it.each([
    ...["No more boosting posts, ever again", "Never again sponsored posts"],
    ...["Nie wieder gesponserte Beiträge", "Nunca más publicaciones patrocinadas"],
    ...["Plus jamais de posts sponsorisés", "Soha többé szponzorált poszt"],
    ...["Soha többé Facebook kampány", "Никогда больше таргет", "再也不做付费推广"],
  ])("ruled out by: %s", (words) => {
    expect(adsRuledOut(words)).toBe(true);
  });
  it.each(["Never again email campaigns", "Soha többé hírlevél kampány", "I will never stop ads"])(
    "not ruled out by: %s",
    (words) => {
      expect(adsRuledOut(words)).toBe(false);
    },
  );
});

describe("the channel that sells too little", () => {
  const mine = ["instagram", "facebook"].map((platform) => ({
    channel_id: platform,
    type: "social",
    platform,
  }));
  it.each([
    "Instagram sells everything, nothing else does",
    "Instagram verkauft alles, sonst nichts",
    "Instagram vende todo, nada más vende",
    "Instagram vend tout, rien d'autre ne vend",
    "Az Instagram mindent elad, semmi más",
    "Инстаграм продаёт всё, остальное нет",
    "全靠Instagram",
  ])("is not the one that sells it all: %s", (words) => {
    expect(channelMeant(words, mine, { sellsLess: true })).toBeNull();
  });
  it("and one they only hope for isn't where they sell most", () => {
    expect(channelMeant("most hopefully Instagram soon", mine)).toBeNull();
    expect(channelMeant("Instagram", mine)).toBe("instagram");
  });
});

describe("a platform's name, nearly spelled", () => {
  it.each([
    ["Tik-Tok", "tiktok"],
    ["TicToc", "tiktok"],
    ["what's app", "whatsapp"],
    ["linked in", "linkedin"],
    ["Instragram", "instagram"],
    ["facebok", "facebook"],
    ["тик-ток", "tiktok"],
  ])("%s is %s", (typed, name) => {
    expect(namesSpelledOut(typed)).toContain(name);
  });
  it.each([
    ...["titok", "tiltok", "titkok", "igen", "the big 5", "ticket", "pintores", "instalamos"],
    ...["you too", "face to face", "link in bio", "instant", "facet", "gesichtsbuch"],
    ...["пост", "контакт", "照片", "联系"],
  ])("an ordinary word stays itself: %s", (word) => {
    expect(namesSpelledOut(word)).toBe(word);
  });
});
