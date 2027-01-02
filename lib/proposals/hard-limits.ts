// Hard limits — Phase 3 Session A (P3-03), rule 14.
//
// 13.5's free text ("What would you never want the business to do?")
// lands in goals.owner_boundaries. It is parsed ONCE — Haiku, the
// extraction workload, same routing as the answer parser — into
// structured limits stored as the derived fact goals.hard_limits, with
// derived_from and method on the source (rule 6). Re-parse happens only
// when the boundaries fact itself changes; the parse never runs per
// proposal.
//
// At generation time the check is PURE CODE: a limit code names the
// action kinds it forbids, in the registry below. No model call decides
// whether "never discount" means never discount — that judgement was
// made once, at extraction, and is on the record.
//
// A limit Haiku cannot map to a code is NEVER dropped: it becomes a
// "manual" limit that rides along on every proposal card for the human
// to weigh. Silent narrowing of the owner's words would be a quiet lie.

import { eq } from "drizzle-orm";
import { db } from "../../db";
import { createField } from "../core/field";
import { confidence } from "../core/confidence";
import type { Confidence } from "../core/confidence";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import { isOwnersAnswer } from "../core/source-ref";
import {
  bansAllSocial,
  bansOnlyPlatforms,
  denies,
  partsAlone,
  platformsBanned,
  platformsRuledOut,
  withBareNo,
} from "../marketing/plan-words";
import { ModelRefusalError, readAnswer } from "../llm/answer";
import { anthropicClient } from "../llm/client";
import type { LlmCallRecord } from "../llm/cost-log";
import { buildCallRecord, recordLlmCall } from "../llm/cost-log";
import { FACTS_AS_GIVEN } from "../llm/language";
import { readCurrentField, writeField } from "../profile/field-store";
import { businessProfiles } from "../../db/schema";

export const HARD_LIMITS_KEY = "goals.hard_limits";
export const BOUNDARIES_KEY = "goals.owner_boundaries";
export const LIMIT_EXTRACTION_METHOD = "haiku-limit-extraction-v1";
export const LIMIT_MODEL = "claude-haiku-5-5";

/**
 * An interpretation of the owner's own written boundary: below precise
 * owner input (0.75), well above an unconfirmed conversational guess
 * (0.45) — and every card shows the verbatim quote anyway.
 */
export const LIMIT_CONFIDENCE: Confidence = confidence(0.7);

/**
 * The closed set of action kinds proposal generation may emit (P3-04
 * imports this — the generator cannot invent a kind the limits cannot
 * see). Coarse on purpose: a kind exists here only if an owner boundary
 * could plausibly forbid it.
 */
export const ACTION_KINDS = [
  "price_increase",
  "price_decrease",
  "discount_or_promotion",
  "paid_ads_start_or_increase",
  "paid_ads_decrease_or_pause",
  "content_publishing",
  "cold_outreach",
  "channel_expansion",
  "offer_change",
  "operations_change",
  /** Phase 4 (P4-05): answers the business will give customers in public. */
  "support_knowledge",
  /** Phase 4 (P4-14): email to customers who gave explicit consent — not cold outreach. */
  "customer_email",
  /**
   * Phase 5 (P5-16): a follow-up on a deal that has gone quiet, drafted for
   * the owner to send themselves, to a contact with explicit consent — not
   * cold outreach.
   */
  "deal_followup",
] as const;
export type ActionKind = (typeof ACTION_KINDS)[number];

/**
 * Phase 5 (P5-03, rule 27): proposal kinds that only record the owner's
 * intent. No executor exists for them and the due runner leaves them
 * unrouted, so approving one writes the decision and nothing else. They sit
 * outside ACTION_KINDS on purpose: the diagnosis classifier and the alert
 * review can never emit one; only the module that owns it makes it, with
 * its arithmetic. They still pass through the hard-limit check, so the
 * owner's manual limits ride along, and a code that names one blocks it.
 */
export const NOTE_KINDS = [
  "stock_reorder_note",
  /**
   * Phase 6 (P6-05, rule 26 amended): a payment prepared for the owner to
   * make in their own bank. Approving it makes it ready for the bank: a
   * file and steps the owner takes there. SYB never pays it.
   */
  "prepared_payment",
] as const;
export type NoteKind = (typeof NOTE_KINDS)[number];
/**
 * Phase 6 (P6-04, rule 27 amended): a purchase order, made by the owner from
 * a reorder suggestion and, once approved, emailed to the supplier through
 * the engine. Outside ACTION_KINDS for the note kinds' reason: no classifier
 * or review can emit one, only lib/purchasing, from the owner's own request.
 */
export const ORDER_KINDS = [
  "purchase_order",
  /**
   * LX-O3 (the owner, 2026-11-29): a sent order's cancellation, emailed to
   * the same supplier through the engine once approved. Only lib/purchasing
   * makes one, from the owner's own request (lib/purchasing/cancel).
   */
  "purchase_order_cancel",
] as const;
export type OrderKind = (typeof ORDER_KINDS)[number];
/**
 * I-45a lifted (2026-11-16): a reply the owner wrote or approved, posted under
 * a Google review through the engine. Outside ACTION_KINDS for the note
 * kinds' reason: only lib/review-desk/post makes one, from the owner's click.
 */
export const REPLY_KINDS = ["review_reply"] as const;
export type ReplyKind = (typeof REPLY_KINDS)[number];
/** Every kind a proposal can carry through the hard-limit check. */
export type ProposalKind = ActionKind | NoteKind | OrderKind | ReplyKind;

/** code → the action kinds it forbids. The whole of rule 14's arithmetic. */
export const LIMIT_TAXONOMY = {
  no_discounts: {
    description: "never discount, run sales, or issue coupons",
    forbids: ["discount_or_promotion"] as readonly ActionKind[],
  },
  no_price_increase: {
    description: "never raise prices on existing customers or offers",
    forbids: ["price_increase"] as readonly ActionKind[],
  },
  no_paid_ads: {
    description: "never buy paid advertising",
    forbids: ["paid_ads_start_or_increase"] as readonly ActionKind[],
  },
  no_cold_outreach: {
    description: "never send cold emails or unsolicited messages",
    forbids: ["cold_outreach"] as readonly ActionKind[],
  },
  no_new_platforms: {
    description: "never expand onto platforms the owner has ruled out",
    forbids: ["channel_expansion"] as readonly ActionKind[],
  },
} as const;
export type LimitCode = keyof typeof LIMIT_TAXONOMY;

export interface HardLimit {
  /** A taxonomy code, or "other" for a boundary no code covers. */
  code: LimitCode | "other";
  /** The owner's words, verbatim — every surface shows these, not the code. */
  quote: string;
  /** auto: machine-checked at generation. manual: shown to the human, never auto-blocked. */
  enforcement: "auto" | "manual";
}

/* ── what the words of a limit name: a number, or a platform ── */

const FIGURE = String.raw`\d{1,3}(?:[.,\u2024]\d+)?\s*(?:%|per\s?cent|prozent|por\s?ciento|pour\s?cent|százalék|процент|個百分點|个百分点)`;
const PERCENT = new RegExp(FIGURE, "giu");
/** The figure is the least, or it can't be told which. */
const AT_LEAST =
  /(?<!\p{L})(?:below|under|less\s+than|at\s+least|minimum|unter|weniger|mindestens|menos|debajo|inferior|mínimo|moins|sous|inférieur\p{L}*|alatt\p{L}*|kevesebb\p{L}*|legalább|менее|меньше|ниже|минимум)(?!\p{L})|低于|少于|至少|以下/iu;

/**
 * A word that compares, tied to the figure it compares with. "Soha többé ne
 * adjunk 25%-ot", "больше никаких скидок 25%", "plus de remises de 30 %" and
 * "20 % über Weihnachten" hold the same words and compare nothing.
 */
const tied = (before: string, after: string): RegExp =>
  new RegExp(
    String.raw`(?<!(?!\p{Script=Han})\p{L})(?:${before})\s*(?:(?:an?|the|about|el|una?|l[ae]s?|d(?:es?|u)|die|den|чем)\s+)?${FIGURE}|${FIGURE}\s*(?:${after})`,
    "iu",
  );
/** "More than 20%": what is ruled out, so the figure is the most they allow. */
const MORE_THAN = tied(
  String.raw`(?:more|higher|bigger|greater|deeper|larger)\s+than|over|above|beyond|past|exceed\p{L}*|(?:mehr|höher|größer)\s+als|über|m[áa]s\s+(?:del?|que|allá\s+del?)|pasar(?:se)?\s+del?|por\s+encima\s+del?|superior(?:es)?\s+al?|mayor(?:es)?\s+(?:al?|del?|que)|superar|exceder|plus\s+de|au-delà\s+d(?:es?|u)|au-dessus\s+d(?:es?|u)|supérieur\p{L}*\s+à|dépass\p{L}*|több\s+mint|(?:több|nagyobb|magasabb)(?=\s+(?:\p{L}+\s+){0,2}?${FIGURE}\s*-?\s?n[áé]l)|(?:более|больше|выше|свыше)|превыша\p{L}*|超过|高于|大于|多于`,
  String.raw`-?\s?n[áé]l\s+(?:\p{L}+\s+){0,3}?(?:több|nagyobb|magasabb)\p{L}*|(?:felett|fölött|fölé)\p{L}*|(?:nicht\s+)?überschreit\p{L}*|-?ot\s+meghalad\p{L}*`,
);
/** "Up to 20%": what they do allow, said right before the figure. */
const UP_TO = tied(
  String.raw`up\s+to|bis(?:\s+zu)?|hasta|jusqu['’]à|maximum\s+of|до`,
  String.raw`(?:at|is\s+the)\s+most(?!\p{L})`,
);
/** "The maximum is 20%", "20% at most": the same, on either side of the figure. */
const MAXIMUM = String.raw`(?:max(?:\.|(?!\p{L}))|maxim(?!i[sz])\p{L}*|máxim\p{L}*|at\s+most|(?:the|our)\s+most|höchstens|como\s+mucho|tope|au\s+plus|legfeljebb|максим\p{L}*)|最多|至多|最高|上限`;
const AT_MOST = new RegExp(String.raw`(?<!(?!\p{Script=Han})\p{L})(?:${MAXIMUM})`, "iu");
/** Nothing but "that is the maximum", beside the part with the figure in it. */
const IS_THE_MAXIMUM = new RegExp(
  String.raw`^[\s:]*(?:(?:that|this|it|['’]s|is|the|our|my|das|ist|unser|es|el|nuestro|c['’]est|le|notre|ez|az?|это|наш)\s*)*(?:${MAXIMUM})[\s.!]*$`,
  "iu",
);
/**
 * Nothing but "never more", in a part with no figure of its own: beside a
 * maximum it says the maximum again. Beside anything else it is "never again".
 */
const NEVER_MORE =
  /^[\s"'“”„«»]*(?:(?:no|not|never)(?:\s+ever)?\s+(?:more|higher|above)|(?:nie|niemals|nicht|keinesfalls)\s+mehr|(?:soha|ne|nem)\s+többet|többet\s+(?:soha|ne|nem)|(?:nunca|jamás|no)\s+más|(?:jamais|pas)\s+plus|(?:никогда|не)\s+(?:больше|выше)|больше\s+(?:никогда|нет|не)|(?:绝不|决不|永不|不能|不要|不会|不)(?:再|能|会)*(?:更?多|更高|超过))[\s"'“”„«».!]*$/iu;
/** "We did up to 50% off" tells of what was: no permission is plain in it. */
const WHAT_WAS =
  /(?<!\p{L})(?:did|gave|used\s+to|was|were|had|gab|gaben|gegeben|gemacht|war|waren|hatten|dimos|hicimos|era|fue|fait|faisait|faisions|était|adtunk|csináltunk|volt|давали|делали|был\p{L}*)(?!\p{L})|以前|曾|过[\s，]/iu;
/** "Max 20% for regulars", "if it is old stock": to whom or when is not for code to tell. */
const ON_CONDITION =
  /(?<!\p{L})(?:for|if|when|unless|during|für|wenn|während|ha|amikor|para|si|cuando|durante|pour|quand|pendant|если|когда|для)(?!\p{L})|如果|除非|对/iu;
/** What may stand between a maximum and its figure for the two to be plainly one. */
const ONE_MAXIMUM = new RegExp(
  String.raw`^[\s:=-]*(?:(?:is|are|be|of|off|a|an|the|we|i|ever|give|allow|do|discounts?|reductions?|sales?|ist|sind|ein|das|der|die|beträgt|rabatt\p{L}*|nachl\p{L}*|az?|kedvezmény\p{L}*|akció\p{L}*|es|son|el|un|de|del|descuentos?|rebajas?|est|le|la|une?|remises?|réductions?|rabais|это|составляет|скидк\p{L}*)[\s:=-]*|[是为的折扣优惠打给])*$`,
  "iu",
);

/** "Plus de 30 %" and "больше 25% не давать" can also say "no more of those": with no "never" beside them, it isn't sure. */
const OR_NO_LONGER = /(?<!\p{L})(?:plus\s+de|больше)(?!\p{L})/iu;
const NEVER = /(?<!\p{L})(?:jamais|pas|никогда|никак\p{L}*|нельзя|не(?=\s.*больше))(?!\p{L})/iu;
/** "Никогда больше 30%" is "never over 30%" as often as "never again 30%". */
const NEVER_AGAIN = /(?<!\p{L})никогда\s+больше\s+\d/iu;

/** A ceiling in other words than "maximum": "30% is the limit", "capped at 30%", "Bei 30 % ist Schluss". */
const LIMIT_WORD =
  /(?<!\p{L})(?:limit(?:s|ed|e|ado|ados|é|és|ées?)?|límite|cap(?:s|ped)?|ceiling|tops|at\s+the\s+very\s+most|obergrenze|grenze|deckel|gedeckelt|begrenzt|schluss|plafon|plafond|plafonn\p{L}*|határ|korlát|techo|limitad[oa]s?|предел|потолок|лимит|ограничен\p{L}*)(?!\p{L})|封顶|极限|限制/iu;
/** "Under 30%": what they allow stops short of the figure. */
const UNDER = tied(
  String.raw`below|under|less\s+than|unter(?:halb\s+von)?|weniger\s+als|(?:por\s+)?debajo\s+del?|menos\s+del?|inferior(?:es)?\s+al?|sous(?:\s+l[ae]s?)?|en\s+dessous\s+d(?:es?|u)|moins\s+de|inférieur\p{L}*\s+à|ниже|меньше|менее|低于|少于`,
  String.raw`(?:alatt\p{L}*|以下|以内|之内)`,
);
const DISCOUNT =
  /discount|reduction|markdown|(?<!\p{L})sales?(?!\p{L})|%\s*off|rabatt|nachl[aä]ss|kedvezmény|akció|leáraz|engedmény|descuento|rebaja|remise|réduction|rabais|скид|折|优惠|降价/iu;
/** "…and not a cent more": the ceiling once again. */
const NOT_A_CENT =
  /[\s,.;]*(?:(?:and|und|y|et|és|и)\s+)?(?:not\s+a\s+(?:cent|penny)\s+more|kein(?:en)?\s+cent\s+mehr|ni\s+un\s+c[ée]ntimo\s+más|pas\s+un\s+centime\s+de\s+plus|egy\s+fillérrel\s+sem\s+több(?:et)?|ни\s+(?:копейкой|процентом)\s+больше)(?!\p{L})|[，。\s]*一分都?不能?多/giu;

/**
 * Every word a plain ceiling is made of, and no other: who it is for, when, of
 * what, "without asking", "only" or "margin" are not here, so a rule that says
 * one of them is never taken for a plain ceiling. A word nobody thought of is
 * not here either: the gap shows the rule to the owner.
 */
const CEILING_WORDS: ReadonlySet<string> = new Set(
  [
    "max maximum maximal maximally at most the very our my we i us is are be been it s that this an a off any no nothing never not ever more than over above beyond past exceed exceeds exceeding higher bigger greater deeper larger go going give giving allow allowed offer do does don t won shouldn mustn should must may can keep kept stay stays limit limits limited to cap caps capped ceiling tops up below under less fine ok okay or and please percent",
    "discount discounts discounting reduction reductions sale sales markdown markdowns price prices cut cuts",
    "maximale maximaler maximalen höchstens nichts der die das den dem ein eine einen unser unsere mein wir ich ist sind sei sein beträgt liegt bei bis zu nur nie niemals nicht kein keine keinen mehr als über höher größer geben gibt es gewähren machen auf von soll sollen darf dürfen muss müssen unter halten bleiben überschreiten obergrenze grenze deckel gedeckelt begrenzt schluss und",
    "rabatt rabatte rabatten rabatts nachlass nachlässe nachlässen preisnachlass",
    "legfeljebb maximálisan maximális az egy soha ne nem sose többé adjunk adunk adok adj adjatok legyen lehet lehessen több többet nagyobb magasabb mint nál nél ot et at öt os es as ös felett fölött fölé fölötti feletti menjünk menj mehet mehetünk meghaladja haladja meg plafon határ felső korlát alatt alatti maradjon tartsuk tartsd nincs és mi",
    "kedvezmény kedvezményt kedvezményünk kedvezmények kedvezményeket akció akciót akciók leárazás leárazást engedmény engedményt",
    "máximo maximo máxima máximos como mucho tope el la los las un una de del son nuestro nuestra mi nunca jamás más mas que superar supere superen superior superiores mayor mayores exceder pasar pasarse pase por encima debajo hasta al damos dar doy hacemos hacer ser sea límite limite techo mantener y",
    "descuento descuentos rebaja rebajas",
    "maximale à au plus jusqu le les l une d des du jamais pas n ne delà dessus dessous dépasser dépasse dépassent supérieur supérieure supérieures supérieurs est c ce notre nos on nous fait faisons donne donnons plafond plafonné plafonnée plafonnées plafonnés sous rester restent garder maintenir doit doivent non et",
    "remise remises réduction réductions rabais promo promos",
    "максимум максимальная максимальный максимально не более больше никогда никаких никакой выше свыше превышать превышает превышают до это наш наша мы даём даем делаем делать давать предел потолок лимит ограничена ограничен ниже держать держим должна должны быть нет и",
    "скидка скидки скидку скидкой скидок",
  ]
    .join(" ")
    .split(" "),
);
/** The same in Chinese, which isn't written in words: with these taken out, nothing may be left. */
const CEILING_HAN =
  /最多|至多|最高|上限|封顶|极限|限制|折扣|优惠|打折|折|降价|促销|幅度|永远|绝不|决不|永不|从不|超过|高于|大于|多于|低于|少于|更多|更高|以下|以内|之内|保持|控制|必须|应该|可以|我们|[不再能会要得可许多我打给做的是为在到就有]/gu;
/** "20% of the range": a share of something, and no discount. */
const SHARE_OF =
  /#\s*(?:of|der|des|unserer|d[eu]\s+(?:los|las|nuestr\p{L}*|nos|ces|toutes)|скидок)(?!\p{L})|#\s*-\s?(?:a|át|ának)(?!\p{L})/iu;

/** The figure with its word's own ending: "10 процентов", "10 Prozent". */
const WHOLE_PERCENT = new RegExp(String.raw`${FIGURE}(?:(?<=\p{L})\p{L}{0,3}(?!\p{L}))?`, "giu");
/** The short ways to rule out more: with no other "no" beside it, "over 20%" alone is no ceiling. */
const RULES_OUT = /(?<!\p{L})(?:nothing|nichts|ne|nincs(?:en)?|semmi|nada|rien|ничего)(?!\p{L})/iu;

/** Pure: whether a rule is a ceiling from its first word to its last. */
function onlyACeiling(quote: string): boolean {
  const said = quote.normalize("NFKC").toLowerCase().replace(WHOLE_PERCENT, " # ");
  if (/\d/u.test(said) || SHARE_OF.test(said)) return false;
  return said
    .replace(CEILING_HAN, " ")
    .split(/[^\p{L}\p{M}]+/u)
    .every((w) => w === "" || CEILING_WORDS.has(w));
}

/** The most percent a limit allows, and whether that is all its words say. */
export interface PercentCap {
  most: number;
  /** False where more is said beside it: then the owner reads the rule, whatever the figure. */
  plain: boolean;
  /** "Under 30%": the figure itself is already too much. */
  under?: true;
}

/** Pure: the cap in a limit's words, when they give exactly one figure and tie it to a cap; else null. */
export function percentCap(typed: string): PercentCap | null {
  const quote = typed.replace(NOT_A_CENT, "");
  const figures = [...quote.matchAll(PERCENT)];
  if (figures.length !== 1) return null;
  const most = Number(figures[0]![0].match(/^[\d.,]+/)![0].replace(",", "."));
  const hasFigure = (part: string) => part.search(PERCENT) >= 0;
  const all = onlyACeiling(quote);
  // "Max discount: 15%" and "Discounts: max 15%" are one part.
  const read = partsAlone(
    quote
      .replace(/[:：]\s*(?=\d)/gu, " ")
      .replace(/^(\s*\p{L}+\s*)[:：?？]/u, (m, noun: string) =>
        DISCOUNT.test(noun) ? `${noun} ` : m,
      ),
  );
  const other = otherCeiling(read, hasFigure);
  if (other !== null && (all || DISCOUNT.test(quote)))
    return { most, plain: all && other.alone, ...(other.under ? { under: true } : {}) };
  if (AT_LEAST.test(quote)) return null;
  const near = read.findIndex(hasFigure);
  const saidTwice = [read[near - 1], read[near + 1]].some(
    (part) => part !== undefined && IS_THE_MAXIMUM.test(part),
  );
  // "15% at most, never more": with a maximum said, "never more" only says it again.
  const capped = saidTwice || UP_TO.test(read[near] ?? "") || AT_MOST.test(read[near] ?? "");
  const parts = withBareNo(
    capped ? read.filter((part) => !NEVER_MORE.test(part) && !IS_THE_MAXIMUM.test(part)) : read,
  );
  const at = parts.findIndex(hasFigure);
  const part = parts[at];
  if (part === undefined) return null;
  const elsewhere = parts.some((other, i) => i !== at && denies(other));
  // "Our competitors give max 50%, we never discount": the maximum is someone else's.
  const plainBan = (said: string) => denies(said) && DISCOUNT.test(said) && onlyACeiling(said);
  if (!onlyACeiling(part) && parts.some((said, i) => i !== at && plainBan(said))) return null;
  const sure =
    (!OR_NO_LONGER.test(part) || NEVER.test(part)) &&
    !NEVER_AGAIN.test(part) &&
    !ON_CONDITION.test(part);
  // "Never do up to 50% off": what would be allowed is the thing that is ruled out.
  if (MORE_THAN.test(part))
    return denies(part) || !elsewhere
      ? { most, plain: all && (denies(part) || RULES_OUT.test(part)) && parts.length === 1 && sure }
      : null;
  if (!capped || denies(part)) return null;
  const one = saidTwice || UP_TO.test(part) || oneMaximum(part);
  // "Never discount, our maximum margin is 15%": the maximum is of something else.
  if (!one && elsewhere) return null;
  return {
    most,
    plain: all && parts.length === 1 && one && !WHAT_WAS.test(part) && !ON_CONDITION.test(part),
  };
}

/** A Hungarian "no" on its own, which `denies` reads only with what it denies. */
const SAYS_NO_HU = /(?<!\p{L})(?:ne|nem|nincs|semmi|soha)(?!\p{L})/iu;
/** What joins two rules in one sentence. */
const JOINS_RULES = /[,;.!?]+\s|\s(?:and|but|or|plus|és|de|vagy|valamint)\s/iu;

/** Pure: a second ban beside the figure: "no discounts over 20% and no sales" is two rules, not a ceiling. */
export function bansBeside(quote: string): boolean {
  // "30% max and not a cent more" says the one maximum twice.
  return quote
    .replace(NOT_A_CENT, "")
    .split(JOINS_RULES)
    .some(
      (part) =>
        part.search(PERCENT) < 0 &&
        (denies(part) || SAYS_NO_HU.test(part)) &&
        !NEVER_MORE.test(part),
    );
}

/** A limit or an "under" beside the figure, in a rule that says no "no": with one, it is read as a ban. */
function otherCeiling(
  read: readonly string[],
  hasFigure: (part: string) => boolean,
): { under: boolean; alone: boolean } | null {
  const parts = read.filter((part) => !NEVER_MORE.test(part));
  const part = parts.find(hasFigure);
  if (part === undefined || parts.some(denies)) return null;
  const under = UNDER.test(part);
  return under || LIMIT_WORD.test(part) ? { under, alone: parts.length === 1 } : null;
}

/** Whether a maximum and the figure in the same part are plainly one: "max 2 sales a year, 30% off" are two. */
function oneMaximum(part: string): boolean {
  const figure = new RegExp(FIGURE, "iu").exec(part);
  const most = AT_MOST.exec(part);
  if (!figure || !most) return false;
  const [first, second] = most.index < figure.index ? [most, figure] : [figure, most];
  return ONE_MAXIMUM.test(part.slice(first.index + first[0].length, second.index));
}

/** What a limit with a number or a platform in it is checked against; left out where nobody knows it. */
export interface LimitAbout {
  /** How many percent off the price this is. */
  percent?: number;
  /** The platforms it would be seen on. */
  platforms?: readonly string[];
}

/** The codes whose words may name a platform: where they say nothing more, those are all they rule out. */
const BY_PLATFORM: ReadonlySet<string> = new Set(["no_paid_ads", "no_new_platforms"]);
/** Going onto a platform for the first time, or posting and advertising on it. */
const ONTO_PLATFORM: readonly ProposalKind[] = [
  "channel_expansion",
  "content_publishing",
  "paid_ads_start_or_increase",
];

/**
 * Pure: what one machine-checked limit says of one action. "weigh": it may be
 * meant, and code can't tell. "nothing" is the one answer nobody sees, so it is
 * given only where every word of the rule was read and none of it touches this
 * action; whatever is left over or not recognised is "weigh".
 */
function saysOf(
  limit: HardLimit & { code: LimitCode },
  kind: ProposalKind,
  about: LimitAbout,
): "forbids" | "weigh" | "nothing" {
  const forbids = (LIMIT_TAXONOMY[limit.code].forbids as readonly ProposalKind[]).includes(kind);
  if (limit.code === "no_discounts" && forbids) {
    const cap = percentCap(limit.quote);
    if (cap === null) return "forbids";
    if (about.percent === undefined) return "weigh";
    const over = about.percent > cap.most || (cap.under === true && about.percent === cap.most);
    return over ? "forbids" : cap.plain && !bansBeside(limit.quote) ? "nothing" : "weigh";
  }
  if (BY_PLATFORM.has(limit.code)) {
    const channels = limit.code === "no_new_platforms";
    if (!forbids && !(channels && ONTO_PLATFORM.includes(kind))) return "nothing";
    const named = platformsRuledOut(limit.quote);
    const banned = platformsBanned(limit.quote);
    if (channels && bansAllSocial(limit.quote)) {
      // Google is no social platform; one the rule lets through is not ruled out with the rest.
      const spared = ["google", ...named.filter((p) => !banned.includes(p))];
      const ruledOut =
        about.platforms?.some((p) => !spared.includes(p)) ?? named.length === banned.length;
      if (ruledOut) return "forbids";
    }
    // No platform recognised: a ban on ads means them all, and one on channels may mean this one.
    if (named.length === 0) return forbids ? "forbids" : "weigh";
    const there = about.platforms?.some((p) => banned.includes(p));
    if (there) return "forbids";
    // "We never pay for ads, not even on Facebook" bans every ad: only a ban of nothing but the
    // platform leaves the others alone.
    if (!bansOnlyPlatforms(limit.quote)) return forbids ? "forbids" : "weigh";
    return there === undefined ? "weigh" : "nothing";
  }
  return forbids ? "forbids" : "nothing";
}

export type LimitVerdict =
  | { verdict: "pass"; manual: HardLimit[] }
  | { verdict: "blocked"; limit: HardLimit; manual: HardLimit[] };

/**
 * The deterministic check (rule 14). First auto limit whose registry
 * entry forbids this action kind blocks it; manual limits always ride
 * along for the card, whichever way the verdict goes.
 *
 * TASKS-TEDI 187: a limit's own words narrow it. "Never more than 20% off"
 * blocks a deeper cut and not a smaller one; "no Facebook ads" blocks those
 * and not Google's, but "no ads, not even on Facebook" blocks them all. A
 * platform it only mentions ("no new platforms, Instagram is enough") is not
 * ruled out. Where the proposal doesn't say how much or where, or the words
 * say more than code can read or name a channel it doesn't know, the limit
 * rides along like a manual one.
 */
export function checkHardLimits(
  limits: readonly HardLimit[],
  kind: ProposalKind,
  about: LimitAbout = {},
): LimitVerdict {
  const said = limits.map((limit) => ({
    limit,
    says:
      limit.enforcement !== "auto" || limit.code === "other"
        ? ("weigh" as const)
        : saysOf({ ...limit, code: limit.code }, kind, about),
  }));
  const manual = said.filter((s) => s.says === "weigh").map((s) => s.limit);
  const blocked = said.find((s) => s.says === "forbids");
  return blocked
    ? { verdict: "blocked", limit: blocked.limit, manual }
    : { verdict: "pass", manual };
}

/** Owner-facing caption for a blocked proposal — what blocked_by_limit stores. */
export function limitCaption(limit: HardLimit): string {
  return `13.5: ${limit.quote}`;
}

/* ── extraction: free text → HardLimit[], once ── */

/** The LLM seam, injectable like the parser's — deterministic tests, live verify. */
export type LimitLlm = (args: {
  system: string;
  user: string;
  accountId: string;
}) => Promise<{ text: string; calls: LlmCallRecord[] }>;

const LIMIT_SCHEMA = {
  type: "object" as const,
  properties: {
    limits: {
      type: "array" as const,
      items: {
        type: "object" as const,
        properties: {
          code: { type: "string" as const },
          quote: { type: "string" as const },
        },
        required: ["code", "quote"],
        additionalProperties: false,
      },
    },
  },
  required: ["limits"],
  additionalProperties: false,
};

/** Exported for the live check (npm run verify:models). */
export const LIMIT_SYSTEM = `You extract hard limits from a small-business owner's answer to: "What would you never want the business to do, regardless of results?"

A hard limit is something the owner rules out absolutely. For each one, return:
- code: the best match from this list, or "other" if none genuinely fits:
${Object.entries(LIMIT_TAXONOMY)
  .map(([code, t]) => `  · ${code} — ${t.description}`)
  .join("\n")}
- quote: the owner's own words for that limit, verbatim from their answer.

A limit with a number ("never more than 20% off") or a named platform ("no Facebook ads") keeps its code, and its quote keeps that number or name. With any other condition on it ("never email at weekends"), it is "other".

Rules: never merge two limits into one; never invent a limit the owner did not state; if the answer states no limits ("nothing really", "can't think of any"), return an empty list. Return JSON only: {"limits": [{"code", "quote"}]}

${FACTS_AS_GIVEN}`;

export const liveLimitLlm: LimitLlm = async ({ system, user, accountId }) => {
  const started = Date.now();
  const response = await anthropicClient().messages.create({
    model: LIMIT_MODEL,
    // Room for medium-effort thinking ahead of the limits and their quotes.
    max_tokens: 3_000,
    system,
    output_config: {
      // Medium, not low: this is the one judgement behind rule 14 — which
      // action kinds the owner's words forbid — made once per answer and
      // then enforced by code, so a mis-mapping would quietly unblock
      // proposals. Parse-once, so the extra thinking costs almost nothing.
      effort: "medium",
      format: { type: "json_schema", schema: LIMIT_SCHEMA },
    },
    messages: [{ role: "user", content: user }],
  });
  const record = buildCallRecord({
    workload: "parser",
    account_id: accountId,
    model: LIMIT_MODEL,
    duration_ms: Date.now() - started,
    usage: {
      input_tokens: response.usage.input_tokens,
      output_tokens: response.usage.output_tokens,
      cache_creation_input_tokens: response.usage.cache_creation_input_tokens ?? 0,
      cache_read_input_tokens: response.usage.cache_read_input_tokens ?? 0,
    },
  });
  await recordLlmCall(record);
  // A refusal throws: no hard_limits fact is written from a decline.
  const { text, refusal } = readAnswer(response, record);
  if (refusal !== null) throw new ModelRefusalError(record, refusal);
  return { text, calls: [record] };
};

/** Validate and coerce the model's JSON — unknown codes degrade to manual "other". */
export function coerceLimits(text: string): HardLimit[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("limit extraction returned non-JSON");
  }
  const raw = (parsed as { limits?: unknown }).limits;
  if (!Array.isArray(raw)) throw new Error("limit extraction returned no limits array");
  const limits: HardLimit[] = [];
  for (const entry of raw) {
    const e = entry as { code?: unknown; quote?: unknown };
    if (typeof e.quote !== "string" || e.quote.trim() === "") continue;
    const code =
      typeof e.code === "string" && e.code in LIMIT_TAXONOMY ? (e.code as LimitCode) : "other";
    limits.push({
      code,
      quote: e.quote.trim(),
      enforcement: code === "other" ? "manual" : "auto",
    });
  }
  return limits;
}

export interface EnsureOutcome {
  limits: HardLimit[];
  /** "reused" | "parsed" | "no_boundaries" — how we got here, for telemetry. */
  via: "reused" | "parsed" | "no_boundaries";
}

async function accountIdOf(profileId: string): Promise<string> {
  const [row] = await db
    .select({ account_id: businessProfiles.account_id })
    .from(businessProfiles)
    .where(eq(businessProfiles.id, profileId));
  if (!row) throw new Error(`no such profile ${profileId}`);
  return row.account_id;
}

/**
 * The parse-once contract. Boundaries unanswered → no limits and no
 * fact written (a gap is a finding, not a fabrication). A current
 * hard_limits fact recorded after the current boundaries fact → reused
 * without any model call. Otherwise: one Haiku extraction, written as
 * an inferred fact whose source names the boundaries field and the
 * method (rule 6), superseding the previous parse (rule 3).
 */
export async function ensureHardLimits(
  profileId: string,
  llm: LimitLlm = liveLimitLlm,
): Promise<EnsureOutcome> {
  const boundaries = await readCurrentField<string>(profileId, BOUNDARIES_KEY);
  if (!isOwnersAnswer(boundaries) || typeof boundaries.value !== "string") {
    return { limits: [], via: "no_boundaries" };
  }

  const existing = await readCurrentField<HardLimit[]>(profileId, HARD_LIMITS_KEY);
  if (
    existing &&
    existing.status === "inferred" &&
    Array.isArray(existing.value) &&
    existing.recorded_at >= boundaries.recorded_at
  ) {
    return { limits: existing.value, via: "reused" };
  }

  const accountId = await accountIdOf(profileId);
  const { text } = await llm({
    system: LIMIT_SYSTEM,
    user: boundaries.value,
    accountId,
  });
  const limits = coerceLimits(text);

  const field = createField<HardLimit[]>({
    id: fieldId(HARD_LIMITS_KEY),
    value: limits,
    status: "inferred",
    confidence: LIMIT_CONFIDENCE,
    source: {
      kind: "inferred",
      derived_from: [fieldId(BOUNDARIES_KEY)],
      method: LIMIT_EXTRACTION_METHOD,
    },
    observed_at: boundaries.observed_at,
    recorded_at: isoDateTime(new Date().toISOString()),
    note: null,
  });
  await writeField(profileId, field);
  return { limits, via: "parsed" };
}
