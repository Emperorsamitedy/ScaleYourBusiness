// TASKS-TEDI 160: is a question to Lex about marketing, and which rules answer
// it. The words are data, in the seven languages people write in; no model is
// asked. A question that isn't about marketing gets nothing, and its prompt is
// what it always was.

import { type MarketingFacts, type MarketingRule, type RuleUse, ruleLine } from "./knowledge";
import { rulesFor } from "./knowledge-load";

interface Area {
  uses: RuleUse[];
  /** Only these topics; every topic of those uses when left out. */
  topics?: string[];
  /** Beginnings of words; "=" before one that must stand alone. */
  words: string[];
}

/** What people ask about, most particular first. */
const AREAS: readonly Area[] = [
  {
    uses: ["ad"],
    topics: ["measure", "budget", "test", "wear", "return", "season", "creators", "goal"],
    // Bare "ad" is "gives" in Hungarian and bare "pub" a bar: each only beside the word that settles it.
    // prettier-ignore
    words: [
      "=ads", "=an ad", "=my ad", "=our ad", "=the ad", "=this ad", "=that ad", "=which ad", "=one ad",
      "=first ad", "=new ad", "=paid ad", "=video ad", "=tiktok ad", "=facebook ad", "=instagram ad",
      "=google ad", "=meta ad", "=ad spend", "=ad copy", "advert", "ad campaign", "ad budget", "werbung", "werbeanzeig", "werbekampagne",
      "anuncio", "publicidad", "publicité", "=la pub", "=une pub",
      "=ma pub", "=de pub", "=en pub", "=des pubs", "=mes pubs", "=les pubs", "hirdet", "reklám", "реклам", "广告", "投放",
    ],
  },
  {
    uses: ["idea", "hook", "script"],
    // prettier-ignore
    words: [
      "video", "vídeo", "vidéo", "videó", "видео", "ролик", "рилс", "=reel", "=reels", "=hook", "=hooks",
      "视频", "短片",
    ],
  },
  {
    uses: ["caption", "plan"],
    topics: ["caption", "pace", "ask", "idea", "words", "community", "trend", "format"],
    // prettier-ignore
    words: [
      "=post", "=posts", "=posting", "=ich posten", "=wir posten", "=oft posten", "=posten soll",
      "=gepostet", "caption", "hashtag", "follower", "social media",
      "publicaci", "redes sociales", "seguidores", "publication", "réseaux sociaux", "abonnés",
      "poszt", "bejegyzés", "közösségi média", "követő", "=пост", "=посты", "=постов", "соцсет",
      "публикац", "подписчик", "发帖", "帖子", "社交媒体", "粉丝",
    ],
  },
  {
    uses: ["email", "plan"],
    topics: ["email", "return"],
    // prettier-ignore
    words: [
      "newsletter", "email campaign", "marketing email", "subject line", "mailing", "betreffzeile",
      "boletín", "infolettre", "emailing", "hírlev", "tárgysor", "рассылк", "тема письма",
      "邮件营销", "群发邮件",
    ],
  },
  {
    uses: ["plan", "page"],
    topics: ["reviews"],
    // prettier-ignore
    words: [
      "reviews", "google review", "a review", "testimonial", "bewertung", "rezension", "reseña",
      "=avis", "értékelés", "vélemény", "отзыв", "评价", "点评", "好评",
    ],
  },
  {
    uses: ["offer"],
    topics: ["price", "offer", "trial", "delivery", "honesty", "choice"],
    // prettier-ignore
    words: [
      "discount", "coupon", "special offer", "guarantee", "free trial", "free delivery",
      "free shipping", "rabatt", "gutschein", "sonderangebot", "garantie", "versandkostenfrei",
      "descuento", "cupón", "promoci", "garantía", "envío gratis", "prueba gratis", "remise",
      "réduction", "livraison gratuite", "essai gratuit", "kedvezmény", "kupon", "akció", "garanci",
      "ingyenes szállítás", "скидк", "купон", "акци", "гаранти", "бесплатная доставк",
      "бесплатную доставк", "бесплатной доставк", "бесплатный пробн", "折扣", "优惠", "促销",
      "包邮", "免费试用",
    ],
  },
  {
    uses: ["page"],
    topics: ["page", "words", "proof", "ask", "search", "demo"],
    // prettier-ignore
    words: [
      "product page", "landing page", "product description", "abandoned", "produktseite",
      "página de producto", "fiche produit", "page produit", "termékoldal", "termékleírás",
      "страница товара", "страницу товара", "описание товара", "产品页", "商品页", "商品描述",
    ],
  },
  {
    uses: ["plan", "email"],
    topics: ["repeat", "referral", "return"],
    // prettier-ignore
    words: [
      "come back", "coming back", "win back", "repeat customer", "loyal", "referral",
      "word of mouth", "stammkunden", "wiederkommen", "weiterempfehl", "clientes habituales",
      "que vuelvan", "fideliz", "fidélis", "faire revenir", "reviennent", "visszatér", "törzsv",
      "постоянных клиентов", "постоянные клиенты", "возвращал", "回头客", "老客户", "复购",
    ],
  },
  {
    uses: ["plan", "idea"],
    // prettier-ignore
    topics: ["reviews", "referral", "repeat", "local", "idea", "offer", "budget", "email", "proof", "b2b"],
    // prettier-ignore
    words: [
      "marketing", "advertise", "promote", "more customers", "new customers", "more clients",
      "more members", "get noticed", "sell more", "more sales", "bewerben", "mehr kunden",
      "neue kunden", "neukunden", "mehr mitglieder", "mehr verkaufen", "promocionar", "más clientes",
      "nuevos clientes", "clientes nuevos", "más socios", "vender más", "promouvoir",
      "plus de clients", "nouveaux clients", "vendre plus", "több vendég", "több ügyf", "több vevő",
      "új vevő", "új ügyf", "új vendég", "több tag", "többet elad", "маркетинг", "продвиж",
      "продвиг", "больше клиентов", "новых клиентов", "больше продаж", "营销", "推广", "更多客户",
      "新客户", "更多顾客", "新顾客", "更多会员",
    ],
  },
];

/** A platform named in the question is the one it is about, whatever the profile lists. */
const PLATFORMS: Readonly<Record<string, string[]>> = {
  instagram: ["instagram"],
  tiktok: ["tiktok", "抖音"],
  tiktok_ads: ["tiktok", "抖音"],
  facebook: ["facebook"],
  meta_ads: ["facebook", "instagram"],
  youtube: ["youtube"],
  linkedin: ["linkedin"],
  google_ads: ["google ads"],
};

const CJK = /[\u3400-\u9fff]/;

/** Pure: does the text use this word, from the start of a word? */
function says(text: string, word: string): boolean {
  if (CJK.test(word)) return text.includes(word);
  const alone = word.startsWith("=");
  const bare = (alone ? word.slice(1) : word).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![\\p{L}\\p{N}])${bare}${alone ? "(?![\\p{L}\\p{N}])" : ""}`, "u").test(
    text,
  );
}

const plain = (text: string) => text.normalize("NFC").toLowerCase().replaceAll("’", "'");

/** Pure: the areas a question touches; empty when it isn't about marketing. */
export function marketingAreas(question: string): readonly Area[] {
  const text = plain(question);
  return AREAS.filter((a) => a.words.some((w) => says(text, w)));
}

/** Pure: the platforms a question names. */
export function platformsNamed(question: string): string[] {
  const text = plain(question);
  return Object.entries(PLATFORMS).flatMap(([p, words]) =>
    words.some((w) => says(text, w)) ? [p] : [],
  );
}

/** One or two of these reach the answer: enough to choose from, few enough to pay for. */
const MAX_FOR_LEX = 8;

/** Pure: what goes with the question, to be read before it; null when no rule fits. */
export function lexRulesBlock(rules: readonly MarketingRule[]): string | null {
  if (rules.length === 0) return null;
  return [
    "MARKETING RULES (known to work, each with where it is from; not facts about this business):",
    ...rules.map((r) => ruleLine(r, true)),
  ].join("\n");
}

/** The marketing rules a question to Lex is answered with; null when it isn't about marketing. */
export async function rulesForQuestion(
  profileId: string,
  question: string,
): Promise<string | null> {
  const areas = marketingAreas(question).slice(0, 3);
  if (areas.length === 0) return null;
  const named = platformsNamed(question);
  const facts: MarketingFacts = named.length > 0 ? { platforms: named } : {};
  const picked: MarketingRule[] = [];
  for (const a of areas) {
    const rules = await rulesFor(profileId, {
      uses: a.uses,
      ...(a.topics ? { topics: a.topics } : {}),
      facts,
      max: MAX_FOR_LEX,
      withSource: true,
    });
    const share = Math.ceil(MAX_FOR_LEX / areas.length);
    picked.push(...rules.filter((r) => !picked.includes(r)).slice(0, share));
  }
  return lexRulesBlock(picked);
}
