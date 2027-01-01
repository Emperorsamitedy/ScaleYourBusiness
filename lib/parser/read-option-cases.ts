// 48 typed replies and what each one means on its question's list: the reading
// test of 1 January 2027, for the option reader's words and for the code that
// takes its answer. Made up, in all seven languages; no customer wrote them.
// Used by the tests here, and by anyone who tries the real model with a key.

import type { Nearness } from "../core/own-words";
import type { AppLocale } from "../i18n/locales";

export interface ReadCase {
  question: string;
  /** A field of the question's rows, where it was typed there. */
  field?: string;
  locale: AppLocale;
  reply: string;
  /** The options the reply means; none when no option says it. */
  means: readonly string[];
  /** False when the reply says more than those options do. */
  whole?: false;
  /** What is near without being it. */
  near?: readonly [Nearness, ...string[]];
}

const TYPE = { question: "1.2" } as const;
const SHIPS = { question: "1.4.1.5b" } as const;
const BLOCKS = { question: "13.2" } as const;
const LEGAL = { question: "11.1a" } as const;
const en = { locale: "en" } as const;

export const READ_CASES: readonly ReadCase[] = [
  { ...TYPE, ...en, reply: "mobile dog grooming", means: [], near: ["loosely", "salon_beauty"] },
  {
    ...{ ...TYPE, ...en, whole: false, means: ["salon_beauty"] },
    reply: "nail tech, i rent a chair in someone elses salon",
  },
  {
    ...{ ...TYPE, ...en, whole: false, means: ["cafe", "bar"], near: ["same_kind", "cafe"] },
    reply: "cofee shop in the day, cocktail bar fri n sat nights",
  },
  { ...TYPE, ...en, reply: "tattoo studio", means: [], near: ["loosely", "salon_beauty"] },
  {
    ...{ ...TYPE, ...en, means: [], near: ["same_kind", "gym_fitness"] },
    reply: "personal trainer, i go to ppls houses",
  },
  { ...TYPE, ...en, reply: "airbnb, got 2 flats", means: ["tourism_accommodation"] },
  { ...TYPE, locale: "hu-HU", reply: "autoszerelo muhely meg gumizas", means: ["automotive"] },
  {
    ...{ ...TYPE, locale: "de-DE", means: ["professional_services"] },
    reply: "steuerberaterin, bin allein",
  },
  {
    ...{ ...TYPE, locale: "es-ES", means: [], near: ["same_kind", "restaurant"] },
    reply: "food truck de hamburguesas",
  },
  {
    ...{ question: "1.4", ...en, means: ["physical_products", "subscriptions"] },
    reply: "candles n a monthly candle box",
  },
  { question: "1.4", ...en, reply: "my time basically lol", means: ["services"] },
  { question: "1.4", locale: "ru-RU", reply: "ногти делаю, иногда обучаю", means: ["services"] },
  { question: "1.5", ...en, reply: "been open 3 weeks", means: ["recently_launched"] },
  {
    ...{ question: "1.5", ...en, means: [], near: ["loosely", "operating"] },
    reply: "busy in summer, shut in winter",
  },
  {
    ...{ question: "1.5", locale: "es-ES", means: ["preparing_to_launch"] },
    reply: "abro en marzo, ya tengo el local",
  },
  { question: "4.1", ...en, reply: "a few quid here n there", means: ["yes"] },
  {
    ...{ question: "4.1", locale: "hu-HU", means: ["previously"] },
    reply: "volt, de tavasz óta semmi",
  },
  {
    ...{ question: "4.1", ...en, whole: false, means: ["yes", "not_launched"] },
    ...{ reply: "only from friends so far, not officially open", near: ["same_kind", "yes"] },
  },
  { ...SHIPS, ...en, reply: "its included in the price", means: ["business_pays"] },
  {
    ...{ ...SHIPS, locale: "de-DE", whole: false, means: ["free_over_threshold"] },
    reply: "ab 49€ frei sonst 4,90",
  },
  {
    ...{ ...SHIPS, ...en, whole: false, means: ["mixed"] },
    reply: "free in the uk, rest of world they pay",
  },
  { ...SHIPS, ...en, reply: "pickup only", means: [] },
  {
    ...{ ...BLOCKS, ...en, means: ["low_conversion"] },
    reply: "everyone asks the price then dissapears",
  },
  {
    ...{ ...BLOCKS, ...en, means: ["owner_overload"] },
    reply: "its just me doing everything, cant keep up",
  },
  {
    ...{ ...BLOCKS, locale: "fr-FR", means: ["lack_of_staff"] },
    reply: "jarrive pas a recruter des coiffeuses",
  },
  { ...BLOCKS, ...en, reply: "council dug up the road outside since june", means: [] },
  { question: "8.1b", ...en, reply: "boosted a few insta posts", means: ["instagram_ads"] },
  {
    ...{ question: "8.1b", ...en, means: ["facebook_ads", "instagram_ads", "offline_print"] },
    reply: "meta and the local paper",
  },
  // Two named companies that aren't on the list: nothing is near a name.
  { question: "8.1b", locale: "zh-Hans", reply: "小红书投流，抖音也投过一点", means: [] },
  { ...LEGAL, locale: "hu-HU", reply: "katás egyéni", means: ["sole_trader"], whole: false },
  {
    ...{ ...LEGAL, ...en, whole: false, means: ["llc_ltd"] },
    reply: "limited company but im the only director",
  },
  // A joke about cash is no statement that a business isn't registered.
  { ...LEGAL, ...en, reply: "just cash in hand for now lol", means: [] },
  { question: "4.2b", ...en, reply: "sumup", means: [] },
  {
    ...{ question: "4.2b", ...en, whole: false, means: ["shopify_payments"] },
    reply: "shopify does it mostly, bit of paypal",
  },
  {
    ...{ question: "10.2", ...en, whole: false, near: ["loosely", "sending_reminders"] },
    ...{ means: ["answering_messages", "creating_invoices"] },
    reply: "dms n invoices, chasing ppl who owe me",
  },
  {
    ...{ question: "10.2", locale: "zh-Hans", reply: "微信上回客人、排预约" },
    means: ["answering_messages", "booking_appointments"],
  },
  { question: "4.1f", ...en, reply: "xmas is like half my year", means: ["highly_seasonal"] },
  { question: "4.1f", locale: "fr-FR", reply: "un peu plus calme en aout c tout", means: ["mild"] },
  {
    ...{ question: "6.4b", ...en, means: ["implied_consent"] },
    reply: "well they gave me there email when they ordered",
  },
  // Part of them agreed: no option is true of everyone, and consent is never near.
  { question: "6.4b", ...en, reply: "new ones ticked the box, old ones never did", means: [] },
  {
    ...{ question: "2.1", locale: "ru-RU", means: ["both"] },
    reply: "продаю в инсте, но люди и домой ко мне приходят",
  },
  { question: "11.1b", locale: "hu-HU", reply: "aam vagyok", means: ["below_threshold"] },
  { question: "5.1", field: "category", ...en, reply: "van lease", means: ["vehicle"] },
  { question: "7.1", field: "platform", ...en, reply: "car boot on sundays", means: ["in_person"] },
  {
    ...{ question: "6.1a", ...en, means: ["both"] },
    reply: "mums mostly, 2 nurseries order every week tho",
  },
  {
    ...{ question: "1.4.1.2", ...en, means: ["partly"] },
    reply: "just the best sellers, rest i make when its orderd",
  },
  { question: "8.1", ...en, reply: "tried it once, waste of money", means: ["previously"] },
  {
    ...{ question: "9.1", ...en, means: [], near: ["loosely", "operating"] },
    reply: "open but weekends only til my leg heals",
  },
];
