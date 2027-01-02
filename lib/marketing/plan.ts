// The marketing plan's choices (TASKS-MARKETING M-1). Pure: every choice is
// made by code from facts the owner stated or figures that were measured, and
// carries what it rests on. What can't be chosen without guessing becomes one
// question of the bank (Missing). No model, no database, no write.
//
//   goal      the owner's first goal that marketing can move
//   offer     what one sale leaves × how many sell; the named best seller
//             settles a tie or stands in when costs aren't known
//   audience  the group worth most, or the one that buys the offer, or the
//             owner's own description of a typical customer
//   channels  where customers say they find the business, then where it sells,
//             then what did well before; one main, at most one second
//   money     profit on a first sale × a small assumed number of sales, held
//             under the owner's monthly limit
//   test      one, with its lines and read day set before it starts

import { shiftDay } from "../anomaly/baseline";
import { marketingGoals } from "../content/jobs";
import { ALL_CODE, OTHER_CODE } from "../core/enum-value";
import { readInterval, timesPerYear } from "../core/interval";
import type { Money } from "../core/money";
import { money, multiply, ratioOf, scaleMoney, subtract } from "../core/money";
import { CHANCE_AT_MOST, callLines, stopBelow } from "./chance";
import {
  adsRuledOut,
  channelMeant,
  foundAt,
  kmIn,
  postsAtAPace,
  promisesReturns,
  saysNoPosts,
} from "./plan-words";
import type {
  AccountStart,
  Because,
  Choice,
  MarketingPlanBody,
  Missing,
  PieceJob,
  PlanChannel,
  PlanMoney,
  PlanTest,
  TestVerdict,
} from "./types";

/** The plan's own assumptions, named: none of them is a fact about the business. */
export const PLAN = {
  weeks: 4,
  /** An assumption: how many first sales a test's budget has to be able to pay for. */
  test_sales: 5,
  /** An assumption: a pass line this many times the usual orders is said to need a big change. */
  big_change: 1.5,
  /** Four weeks as a share of a month: 28 days of 365 / 12. */
  four_weeks: { of: 336, in: 365 },
  /** An ad's results are read after this many days, once the pause rule can speak (lib/ads). */
  ad_test_days: 14,
  /** An assumption: the hours one piece takes to plan, make and post. */
  hours_per_piece: 2,
  /** The pace when the owner's hours are not known. */
  modest_per_week: 2,
  most_per_week: 5,
  /** An assumption: from this many posts on, a page has something to show behind an ad. */
  show_posts: 6,
} as const;

/** The channel types that carry regular pieces, and the most a week each one bears. */
export const PIECE_CHANNELS: Readonly<Record<string, number>> = {
  social_organic: 5,
  email: 1,
  website: 1,
  direct_message: 1,
};

/** Pieces a week the owner makes now, by question 8.1f's codes. */
const PACE_NOW: Readonly<Record<string, number>> = {
  daily: PLAN.most_per_week,
  several_weekly: 3,
  weekly: 1,
  monthly: 1,
};

/** Purchases a year behind question 6.2's frequency codes: an order of size, only ever compared. */
const TIMES_A_YEAR: Readonly<Record<string, number>> = {
  one_time: 1,
  occasional: 3,
  monthly: 12,
  weekly: 52,
  daily: 365,
};

/** Pure: how often in a year a code or the owner's own words say ("every 6 weeks"); null when they don't say a number. */
function timesAYear(said: string): number | null {
  const listed = TIMES_A_YEAR[said];
  if (listed !== undefined) return listed;
  const read = readInterval(said);
  return read.ok ? timesPerYear(read.interval) : null;
}

/** Less often than about once a month is no pace to plan a week by. */
const LEAST_A_YEAR = 10;

/** Pure: pieces a week the owner makes now, by a code or their own words; null when neither says. */
function paceNow(said: string): number | null {
  const listed = PACE_NOW[said];
  if (listed !== undefined) return listed;
  const read = readInterval(said);
  if (!read.ok || timesPerYear(read.interval) < LEAST_A_YEAR) return null;
  return Math.min(PLAN.most_per_week, Math.max(1, Math.round(timesPerYear(read.interval) / 52)));
}

/**
 * Shares of the pieces, in tenths. Before the first customers, more of them introduce the business; a
 * page with nothing on it yet is filled with things to see and proof before it asks for the sale (M-8).
 */
export type PieceMix = "empty" | "new" | "known";
const JOB_TENTHS: Readonly<Record<PieceMix, Readonly<Record<PieceJob, number>>>> = {
  empty: { get_noticed: 5, build_trust: 4, ask_for_the_sale: 1 },
  new: { get_noticed: 5, build_trust: 3, ask_for_the_sale: 2 },
  known: { get_noticed: 4, build_trust: 3, ask_for_the_sale: 3 },
};

/** A fact as the plan reads it: the value, its field key, and whether it was measured. */
export interface Known<T> {
  value: T;
  key: string;
  measured: boolean;
}

export interface GoalInput {
  id: string;
  statement: string;
  area: string | null;
}

export interface SegmentInput {
  id: string;
  /** The fact the group's words come from. */
  key: string;
  text: string;
  spend: Known<Money> | null;
  /** A code of question 6.2's list, or the owner's own words for how often. */
  frequency: Known<string> | null;
}

export interface OfferInput {
  id: string;
  name: string;
  kind: string | null;
  /** Whether it is sold now; of the owner's own words, what they come closest to. */
  lifecycle: string | null;
  /** Their own words for that, while they haven't said which one it is on the list. */
  sale_words?: string;
  price: Known<Money> | null;
  cost: Known<Money> | null;
  /** The owner's own margin for it, in percent. */
  margin_stated: Known<number> | null;
  /** Card fees, packaging and the like on one sale, in the price's currency (minor units). */
  sale_costs_minor: number;
  /** A cost of each sale couldn't be counted: what a sale leaves isn't known. */
  sale_costs_uncounted?: true;
  volume: Known<number> | null;
  main_customer: Known<string> | null;
}

export interface ChannelInput {
  channel_id: string;
  /** Of the owner's own words, what it is planned like (lib/content/channel-kind). */
  type: string | null;
  platform: string | null;
  name: string;
  /** The channel in the owner's own words, when they gave none of the list. */
  words?: string | null;
  /** Their words for its type, while `type` is only the nearest to them. */
  near?: string | null;
  monthly_sales: Known<number> | null;
  /** More of the business's own measured posts here did better than usual than worse. */
  posts_did_well: boolean;
}

export interface PlanInputs {
  /** ISO day the plan is drawn up. */
  today: string;
  goals: readonly GoalInput[];
  segments: readonly SegmentInput[];
  sells_to: string | null;
  typical_customer: Known<string> | null;
  customers_visit: boolean;
  offers: readonly OfferInput[];
  best_seller_id: string | null;
  refund_policy: string | null;
  channels: readonly ChannelInput[];
  discovery: string | null;
  best_post: string | null;
  primary_id: string | null;
  underperforming_id: string | null;
  /** The same two (7.3a, 7.3b) in the owner's own words, when they picked none of their channels. */
  primary_words?: string | null;
  underperforming_words?: string | null;
  hours_per_week: Known<number> | null;
  posts_now: string | null;
  /** The platforms they market on, or want to (questions 8.1e1 and 8.1e2), by their codes. Left out: not known. */
  markets_on?: readonly string[] | null;
  /** The same in their own words, where the list had none of it. */
  markets_on_words?: string | null;
  /** What holds the business back (13.2) in the owner's own words: shown to be weighed, and decides nothing. */
  holds_back?: Known<string> | null;
  /** Of every hundred taken in, what is left (question 5.3a), in percent. */
  business_margin: Known<number> | null;
  ceiling: Money | null;
  advertising: string | null;
  do_not_repeat: string | null;
  orders_monthly: Known<number> | null;
  /** False when the owner said no money comes in yet; null when that isn't known. */
  has_sales: boolean | null;
  /** M-6: the last plan's test, once it was read. */
  last: LastTest | null;
  /** M-8: what is on the business's own pages. Left out: not looked at. */
  pages?: PagesInput;
  /** M-8: the start a running plan was drawn up on, which the posts it asked for don't change. */
  account?: AccountStart | null;
}

export interface PagesInput {
  /** Question 8.1e: whether anything is posted for the business. */
  creates: Known<boolean> | null;
  /** Posts and videos published through ScaleX and still up. */
  published: number;
}

export interface LastTest {
  /** PlanTest.what of that plan. */
  what: string;
  offer_id: string | null;
  main_channel: string | null;
  verdict: TestVerdict;
  /** It stopped for being too close to call a second time, not for falling clearly short. */
  twice?: true;
}

const answer = (key: string, say: string, values?: Because["values"]): Because => ({
  kind: "answer",
  key,
  say,
  ...(values ? { values } : {}),
});
const workedOut = (key: string, say: string, values?: Because["values"]): Because => ({
  ...answer(key, say, values),
  kind: "worked_out",
});
const from = (k: Known<unknown>, say: string, values?: Because["values"]): Because => ({
  ...answer(k.key, say, values),
  kind: k.measured ? "measured" : "answer",
});

/** Pure: the Monday after `today`, the day the calendar starts too. */
export function nextMonday(today: string): string {
  const day = new Date(`${today}T00:00:00Z`).getUTCDay();
  return shiftDay(today, (8 - day) % 7 || 7);
}

/** What the last plan's test showed, as a reason for this one. */
const lastRead = (say: string): Because => workedOut("marketing_plan.result", say);

/* ── the goal ── */

export function chooseGoal(goals: readonly GoalInput[]): MarketingPlanBody["goal"] {
  const goal = marketingGoals(goals)[0];
  if (!goal) return null;
  const key = `goals.${goal.id}.statement`;
  return { value: { field_key: key, text: goal.statement }, because: [answer(key, "goal_yours")] };
}

/* ── the offer, and what one sale of it leaves ── */

export interface OfferProfit {
  profit: Money;
  because: Because;
}

/** Pure: what one sale leaves after its own costs, by the best basis there is; null when unknown. */
export function profitOf(
  offer: OfferInput,
  businessMargin: Known<number> | null = null,
): OfferProfit | null {
  const price = offer.price?.value ?? null;
  if (price === null || price.amount_minor <= 0) return null;
  if (offer.sale_costs_uncounted) return null;
  const costs = money(offer.sale_costs_minor, price.currency);
  if (offer.cost !== null && offer.cost.value.currency === price.currency) {
    return {
      profit: subtract(subtract(price, offer.cost.value), costs),
      because: from(offer.cost, "money_cost", { offer: offer.name }),
    };
  }
  const stated = offer.margin_stated ?? businessMargin;
  if (stated === null) return null;
  return {
    profit: subtract(scaleMoney(price, Math.round(stated.value * 100), 10_000), costs),
    because: from(stated, offer.margin_stated ? "money_offer_margin" : "money_business_margin", {
      margin: stated.value,
    }),
  };
}

/** Pure: the share of the price a sale leaves, in whole percent. */
const marginPercent = (profit: Money, price: Money): number =>
  Math.round(ratioOf(profit, price) / 100);

function wayOf(
  offer: OfferInput,
  p: PlanInputs,
): { way: NonNullable<MarketingPlanBody["offer"]>["value"]["way"]; because: Because[] } {
  if (offer.kind === "service" && p.customers_visit) {
    return {
      way: "first_visit",
      because: [answer("presence.customers_visit", "way_first_visit")],
    };
  }
  if (promisesReturns(p.refund_policy)) {
    return {
      way: "guarantee",
      because: [answer("revenue.payment.refund_policy", "way_guarantee")],
    };
  }
  return { way: "as_it_is", because: [] };
}

export function chooseOffer(p: PlanInputs): MarketingPlanBody["offer"] {
  const sold = p.offers.filter((o) => o.lifecycle !== "planned" && o.lifecycle !== "discontinued");
  // One whose own words leave open whether it is sold now waits behind one that plainly is.
  const plain = sold.filter((o) => o.sale_words === undefined);
  // Before launch everything is still planned: then the plan is for what is coming.
  const offers =
    [
      plain,
      sold,
      p.offers.filter((o) => o.lifecycle !== "discontinued"),
      p.offers.filter((o) => o.sale_words !== undefined),
    ].find((pool) => pool.length > 0) ?? [];
  const aboutSale = (o: OfferInput | undefined, say: string): Because[] =>
    o?.sale_words === undefined
      ? []
      : [answer(`offers.${o.id}.lifecycle`, say, { offer: o.name, words: o.sale_words })];
  // One held back by their own words is said where it matters, so it can be put right.
  const held = aboutSale(
    p.offers.find(
      (o) =>
        o.sale_words !== undefined &&
        !offers.includes(o) &&
        (o.id === p.best_seller_id || offers.length === 1),
    ),
    "offer_held",
  );
  const pick = (offer: OfferInput, because: Because) => {
    const { way, because: why } = wayOf(offer, p);
    return {
      value: { offer_id: offer.id, name: offer.name, way },
      because: [because, ...aboutSale(offer, "offer_sale_words"), ...held, ...why],
    };
  };
  const named = offers.find((o) => o.id === p.best_seller_id) ?? null;

  // What each earns a month. Two currencies are never compared (rule 1), a loss is never pushed, and
  // a named best seller whose earnings aren't known isn't passed over for one whose are: the same
  // rule as the calendar's own (lib/content/offer-choice).
  const earning = offers.flatMap((o) => {
    const made = profitOf(o);
    const volume = o.volume?.value ?? 0;
    if (!made || !o.volume || volume <= 0 || made.profit.amount_minor <= 0) return [];
    return [
      { offer: o, profit: made.profit, volume: o.volume, earns: multiply(made.profit, volume) },
    ];
  });
  const comparable = new Set(earning.map((e) => e.profit.currency)).size === 1;
  const unknown = named !== null && (!named.volume || named.volume.value <= 0 || !profitOf(named));
  if (offers.length > 1 && comparable && !unknown && earning.length > 1) {
    const most = Math.max(...earning.map((e) => e.earns.amount_minor));
    const top = earning.filter((e) => e.earns.amount_minor === most);
    const best = top.length === 1 ? top[0] : top.find((e) => e.offer.id === named?.id);
    if (best) {
      return pick(
        best.offer,
        top.length > 1
          ? answer("offers.best_seller_id", "offer_best_seller")
          : workedOut(best.volume.key, "offer_earns_most", {
              margin: marginPercent(best.profit, best.offer.price!.value),
              volume: best.volume.value,
            }),
      );
    }
  }
  if (named) return pick(named, answer("offers.best_seller_id", "offer_best_seller"));
  if (offers.length === 1) {
    const only = offers[0]!;
    return pick(only, answer(`offers.${only.id}.name`, "offer_only"));
  }
  // Costs unknown: the one that sells most, when every one's number is known.
  const counted = offers.flatMap((o) => (o.volume ? [{ offer: o, volume: o.volume }] : []));
  if (counted.length > 1 && counted.length === offers.length) {
    const most = Math.max(...counted.map((c) => c.volume.value));
    const top = counted.filter((c) => c.volume.value === most);
    if (most > 0 && top.length === 1) {
      return pick(top[0]!.offer, from(top[0]!.volume, "offer_sells_most", { volume: most }));
    }
  }
  return null;
}

/* ── who first ── */

const same = (a: string, b: string): boolean => {
  const [x, y] = [a.trim().toLocaleLowerCase(), b.trim().toLocaleLowerCase()];
  return x !== "" && y !== "" && (x.includes(y) || y.includes(x));
};

/** Pure: the one item with the highest figure; null on a tie, or when any figure is missing. */
function highest<T>(items: readonly T[], figure: (t: T) => number | null): T | null {
  const figures = items.map(figure);
  if (items.length < 2 || figures.some((f) => f === null)) return null;
  const most = Math.max(...(figures as number[]));
  return figures.filter((f) => f === most).length === 1 ? items[figures.indexOf(most)]! : null;
}

export function chooseAudience(
  p: PlanInputs,
  offer: OfferInput | null,
): MarketingPlanBody["audience"] {
  const picked = pickAudience(p, offer);
  if (!picked) return null;
  // How far they come matters only to a place people visit, and only as the owner put it.
  const said = [
    { key: picked.because.key, text: picked.text },
    ...(p.typical_customer
      ? [{ key: p.typical_customer.key, text: p.typical_customer.value }]
      : []),
  ];
  const near = p.customers_visit
    ? said.map((s) => ({ key: s.key, km: kmIn(s.text) })).find((s) => s.km !== null)
    : undefined;
  return {
    value: { text: picked.text, near_km: near?.km ?? null },
    because: [
      picked.because,
      ...(near?.km ? [answer(near.key, "audience_near", { km: near.km })] : []),
    ],
  };
}

function pickAudience(
  p: PlanInputs,
  offer: OfferInput | null,
): { text: string; because: Because } | null {
  const { segments } = p;
  if (segments.length === 1) {
    const s = segments[0]!;
    return { text: s.text, because: answer(s.key, "audience_only_group") };
  }
  const spend = (s: SegmentInput) =>
    s.spend && s.spend.value.currency === segments[0]?.spend?.value.currency
      ? s.spend.value.amount_minor
      : null;
  const worth = highest(segments, (s) => {
    const each = spend(s);
    const times = s.frequency ? timesAYear(s.frequency.value) : null;
    return each === null || times === null ? null : each * times;
  });
  if (worth) return { text: worth.text, because: workedOut(worth.key, "audience_worth_most") };
  const buys = offer?.main_customer ?? null;
  if (buys && offer) {
    const because = answer(buys.key, "audience_buys_offer", { offer: offer.name });
    const match = segments.filter((s) => same(s.text, buys.value));
    if (match.length === 1) return { text: match[0]!.text, because };
    if (segments.length === 0) return { text: buys.value, because };
  }
  const spends = highest(segments, spend);
  if (spends?.spend) {
    return { text: spends.text, because: from(spends.spend, "audience_spends_most") };
  }
  if (segments.length === 0 && p.typical_customer) {
    return {
      text: p.typical_customer.value,
      because: answer(p.typical_customer.key, "audience_typical"),
    };
  }
  return null;
}

/* ── where ── */

const PRIMARY_KEY = "channels.primary_id";
const WEAK_KEY = "channels.underperforming_id";

interface Ranked {
  channel: ChannelInput;
  because: Because[];
  /** Lower first: where in the owner's words it is named, its sales, what did well. */
  rank: readonly number[];
  weak: boolean;
  /** The last plan's test of it ended in a stop. */
  stopped: boolean;
}

function rankChannel(c: ChannelInput, p: PlanInputs): Ranked {
  const because: Because[] = [];
  const at = foundAt(p.discovery, c);
  if (at !== null) because.push(answer("customers.discovery_path", "channel_found_here"));
  const primary = p.primary_id === c.channel_id;
  if (primary) because.push(answer(PRIMARY_KEY, "channel_sells_most"));
  const sales = c.monthly_sales && c.monthly_sales.value > 0 ? c.monthly_sales : null;
  if (sales) because.push(from(sales, "channel_sales", { sales: sales.value }));
  if (c.posts_did_well) {
    because.push({
      kind: "measured",
      key: `channels.${c.channel_id}.posts`,
      say: "channel_posts_did_well",
    });
  }
  const best = foundAt(p.best_post, c) !== null;
  if (best) because.push(answer("marketing.best_performing_content", "channel_best_post"));
  // Said to be where they market: a reason, but the last of them to put one before another.
  // "other" names nothing, so it is never the same as another "other": their own words are read.
  const chosen =
    p.markets_on?.some((m) => m !== OTHER_CODE && (m === c.platform || m === c.type)) === true ||
    foundAt(p.markets_on_words ?? null, c) !== null;
  if (chosen) because.push(answer("marketing.platforms", "channel_chosen"));
  // M-6: what was tried and read comes before what was said.
  const tried =
    p.last?.what === "main_channel" && p.last.main_channel === c.channel_id ? p.last.verdict : null;
  if (tried === "keep") because.unshift(lastRead("last_channel_worked"));
  if (tried === "change") because.push(lastRead("last_channel_between"));
  const stopped = tried === "stop";
  const weak = stopped || p.underperforming_id === c.channel_id;
  return {
    channel: c,
    because,
    rank: [
      stopped ? 1 : tried === "keep" ? -1 : 0,
      at ?? Number.MAX_SAFE_INTEGER,
      -(sales?.value ?? 0),
      primary ? 0 : 1,
      c.posts_did_well ? 0 : 1,
      best ? 0 : 1,
      weak ? 1 : 0,
      chosen ? 0 : 1,
    ],
    weak,
    stopped,
  };
}

/**
 * Pure: 7.3a and 7.3b as the channel each one names. In their own words, an
 * answer counts when it names one channel of theirs and no other place; else
 * it is quoted with the plan, never left out in silence.
 */
function channelsSaid(
  p: PlanInputs,
): Pick<PlanInputs, "primary_id" | "underperforming_id"> & { unread: Because[] } {
  const most = p.primary_words ? channelMeant(p.primary_words, p.channels) : p.primary_id;
  const less = p.underperforming_words
    ? channelMeant(p.underperforming_words, p.channels, { sellsLess: true })
    : p.underperforming_id;
  return {
    primary_id: most,
    underperforming_id: less,
    unread: [
      ...(p.primary_words && most === null
        ? [answer(PRIMARY_KEY, "channel_most_unread", { words: p.primary_words })]
        : []),
      ...(p.underperforming_words && less === null
        ? [answer(WEAK_KEY, "channel_less_unread", { words: p.underperforming_words })]
        : []),
    ],
  };
}

function byRank(a: Ranked, b: Ranked): number {
  const i = a.rank.findIndex((r, n) => r !== b.rank[n]);
  return i === -1 ? 0 : a.rank[i]! - b.rank[i]!;
}

/** Pure: pieces a week the owner can keep up, and why. */
export function paceOf(p: Pick<PlanInputs, "hours_per_week" | "posts_now">): {
  per_week: number;
  because: Because;
} {
  if (p.hours_per_week) {
    const pieces = Math.floor(p.hours_per_week.value / PLAN.hours_per_piece);
    return {
      per_week: Math.min(PLAN.most_per_week, Math.max(1, pieces)),
      because: from(p.hours_per_week, "pace_hours", { hours: p.hours_per_week.value }),
    };
  }
  const now = p.posts_now === null ? null : paceNow(p.posts_now);
  if (now !== null) {
    return { per_week: now, because: answer("marketing.content_frequency", "pace_now") };
  }
  return {
    per_week: PLAN.modest_per_week,
    because: workedOut("marketing.content_frequency", "pace_modest"),
  };
}

export function chooseChannels(given: PlanInputs): MarketingPlanBody["channels"] {
  const { unread, ...named } = channelsSaid(given);
  const p = { ...given, ...named };
  const ranked = p.channels
    .filter((c) => c.type !== null && c.type in PIECE_CHANNELS)
    .map((c) => rankChannel(c, p))
    .sort(byRank);
  const shown = ranked.filter((r) => r.because.length > 0);
  // M-6: with no reason for any other, the one after a channel that fell short is tried next.
  const tryNext = shown[0]?.stopped === true && ranked[0] !== shown[0] ? ranked[0]! : null;
  const main = tryNext ?? shown[0] ?? (ranked.length === 1 ? ranked[0]! : null);
  // Several channels and nothing that tells them apart: that is a question, not a coin toss.
  // Two they market on, and nothing more about either, is the same.
  const said = (r: Ranked) => r.because.every((b) => b.say === "channel_chosen");
  const beside = main === shown[0] ? shown[1] : undefined;
  if (!main || (beside && said(main) && said(beside) && byRank(main, beside) === 0)) return null;

  const pace = paceOf(p);
  const most = (r: Ranked) => PIECE_CHANNELS[r.channel.type!]!;
  const next = pace.per_week > 1 ? (shown.find((r) => r !== main && !r.weak) ?? null) : null;
  const secondShare = next ? Math.min(most(next), Math.max(1, Math.floor(pace.per_week / 3))) : 0;
  const planned = (r: Ranked, n: number): PlanChannel => ({
    channel: r.channel.channel_id,
    name: r.channel.name,
    per_week: Math.min(most(r), n),
  });
  // Planned like the nearest on the list, and said so, with the answer to change.
  const near = [main, ...(next ? [next] : [])].flatMap(({ channel: c }) =>
    c.near
      ? [answer(`channels.${c.channel_id}.type`, `channel_near_${c.type}`, { words: c.near })]
      : [],
  );
  const why =
    main.because.length > 0
      ? main.because
      : tryNext
        ? [lastRead("last_channel_next")]
        : [answer(`channels.${main.channel.channel_id}.type`, "channel_only")];
  return {
    value: {
      main: planned(main, pace.per_week - secondShare),
      second: next ? planned(next, secondShare) : null,
      leave: ranked
        .filter((r) => r !== main && r !== next)
        .map((r) => ({
          channel: r.channel.channel_id,
          name: r.channel.name,
          because: r.stopped
            ? lastRead(p.last?.twice ? "last_channel_twice" : "last_channel_stopped")
            : r.weak
              ? answer(WEAK_KEY, "leave_sells_too_little")
              : r.because.length === 0
                ? workedOut("customers.discovery_path", "leave_not_named")
                : workedOut("customers.discovery_path", "leave_later"),
        })),
    },
    because: [...why.slice(0, 1), ...near, ...why.slice(1), ...unread, pace.because],
  };
}

/* ── what the pages already hold (M-8) ── */

/** Pure: whether there is something to see on the business's pages, and what says so. Null: not known. */
export function accountStart(
  p: Pick<PlanInputs, "pages" | "account" | "posts_now" | "has_sales">,
): { start: AccountStart | null; because: Because[] } {
  if (p.account !== undefined) return { start: p.account, because: [] };
  if (!p.pages) return { start: null, because: [] };
  const { creates, published } = p.pages;
  const key = "marketing.content_frequency";
  if (published >= PLAN.show_posts) {
    const because: Because = {
      kind: "measured",
      key: "content.published",
      say: "pages_published",
      values: { posts: published },
    };
    return { start: "running", because: [because] };
  }
  // In their own words only a pace says they post, and a plain no that they don't ("I stopped last
  // year"); words that say neither leave it to what else is known.
  const now = p.posts_now;
  if (now === "never" || (now !== null && saysNoPosts(now)))
    return { start: "empty", because: [answer(key, "pages_empty")] };
  if (now !== null && (Object.hasOwn(PACE_NOW, now) || now === "irregular" || postsAtAPace(now)))
    return { start: "running", because: [answer(key, "pages_posting")] };
  if (creates) {
    return creates.value
      ? { start: "running", because: [from(creates, "pages_posting")] }
      : { start: "empty", because: [from(creates, "pages_empty")] };
  }
  // No customers yet and nothing said about posts: the page is taken to be new too.
  return p.has_sales === false
    ? { start: "empty", because: [answer("revenue.generates_revenue", "pages_new")] }
    : { start: null, because: [] };
}

/* ── the money ── */

/** Pure: the return at which an ad earns back what it costs, rounded up so it never flatters. */
export function breakEvenRoas(profit: Money, price: Money): number {
  return Math.ceil(ratioOf(price, profit) / 100) / 100;
}

export function workOutMoney(p: PlanInputs, offer: OfferInput | null): Choice<PlanMoney> | null {
  const made = offer ? profitOf(offer, p.business_margin) : null;
  if (!offer?.price || !made) return null;
  const { profit } = made;
  const none = {
    profit_per_order: profit,
    break_even_roas: null,
    test_budget: null,
    ceiling: p.ceiling,
  };
  const limit = "marketing.monthly_ad_ceiling";
  if (profit.amount_minor <= 0) {
    return {
      value: none,
      because: [made.because, workedOut(offer.price.key, "money_no_profit")],
    };
  }
  const known = { ...none, break_even_roas: breakEvenRoas(profit, offer.price.value) };
  const stop = (because: Because) => ({ value: known, because: [made.because, because] });
  const ad = p.last?.what === "one_ad" && p.last.offer_id === offer.id ? p.last.verdict : null;
  if (ad === "stop") return stop(lastRead(p.last?.twice ? "last_ad_twice" : "last_ad_stopped"));
  if (adsRuledOut(p.do_not_repeat)) return stop(answer("goals.do_not_repeat", "money_no_ads"));
  if (p.ceiling && p.ceiling.currency !== profit.currency) {
    return stop(answer(limit, "money_limit_currency"));
  }
  if (p.ceiling && p.ceiling.amount_minor <= 0) return stop(answer(limit, "money_limit_none"));

  // M-8: an ad sends people to look. With nothing there to see, that comes first.
  if (accountStart(p).start === "empty") {
    return stop(workedOut("content.published", "money_nothing_to_see"));
  }

  const wanted = multiply(profit, PLAN.test_sales);
  const held = p.ceiling !== null && p.ceiling.amount_minor < wanted.amount_minor;
  return {
    value: { ...known, test_budget: held ? p.ceiling : wanted },
    because: [
      made.because,
      held
        ? answer(limit, "money_held")
        : workedOut(made.because.key, "money_sales", { sales: PLAN.test_sales }),
      ...(ad === "keep" ? [lastRead("last_ad_paid")] : []),
      ...(ad === "change" ? [lastRead("last_ad_between")] : []),
      ...(p.advertising === "previously"
        ? [answer("marketing.advertising_status", "money_ads_before")]
        : []),
    ],
  };
}

/* ── the pieces' jobs ── */

/**
 * Pure: every piece of the four weeks given one job; the largest remainders take what rounding leaves.
 * From three pieces on, no stage of the funnel is left with none.
 */
export function shareJobs(pieces: number, business: PieceMix): Record<PieceJob, number> {
  const tenths = JOB_TENTHS[business];
  const jobs = Object.keys(tenths) as PieceJob[];
  const out = Object.fromEntries(
    jobs.map((j) => [j, Math.floor((pieces * tenths[j]) / 10)]),
  ) as Record<PieceJob, number>;
  const left = pieces - jobs.reduce((n, j) => n + out[j], 0);
  [...jobs]
    .sort((a, b) => ((pieces * tenths[b]) % 10) - ((pieces * tenths[a]) % 10))
    .slice(0, left)
    .forEach((j) => out[j]++);
  for (const j of pieces >= jobs.length ? jobs.filter((x) => out[x] === 0) : []) {
    out[jobs.reduce((a, b) => (out[b] > out[a] ? b : a))]--;
    out[j]++;
  }
  return out;
}

/* ── the one test ── */

export function setTest(
  p: PlanInputs,
  chosen: Pick<MarketingPlanBody, "from" | "to" | "offer" | "channels" | "money">,
): Choice<PlanTest> | null {
  const offer = chosen.offer?.value.name;
  if (offer === undefined) return null;
  const spend = chosen.money?.value;
  const percent = CHANCE_AT_MOST * 100;
  const between = (what: string) => p.last?.what === what && p.last.verdict === "change";
  if (spend?.test_budget && spend.profit_per_order) {
    // The sales that pay the budget back. It is stopped only under a number an ad that
    // does pay would seldom end on.
    const orders = Math.ceil(ratioOf(spend.test_budget, spend.profit_per_order) / 10_000);
    const stop = stopBelow(orders);
    const second = between("one_ad") && p.last?.offer_id === chosen.offer?.value.offer_id;
    return {
      value: {
        what: "one_ad",
        values: { offer, days: PLAN.ad_test_days },
        measure: "orders",
        pass_at_least: orders,
        stop_below: stop,
        read_on: shiftDay(chosen.from, PLAN.ad_test_days),
        lines: "chance",
        ...(second ? { again: true } : {}),
      },
      because: [
        workedOut(chosen.offer!.because[0]!.key, "test_pays_back", { orders }),
        ...(stop > 0
          ? [workedOut(chosen.offer!.because[0]!.key, "test_ad_chance", { stop, percent })]
          : []),
      ],
    };
  }
  const main = chosen.channels?.value.main;
  if (!main) return null;
  const known = p.orders_monthly;
  const now = known?.value ?? (p.has_sales === false ? 0 : null);
  if (now === null) return null;
  // The orders four weeks bring at today's pace; the lines are set on that, not on a whole month.
  const usual = (now * PLAN.four_weeks.of) / PLAN.four_weeks.in;
  const { pass } = callLines(usual);
  const second = between("main_channel") && p.last?.main_channel === main.channel;
  return {
    value: {
      what: "main_channel",
      values: { offer, channel: main.name, weeks: PLAN.weeks },
      measure: "orders",
      pass_at_least: pass,
      stop_below: stopBelow(usual),
      // The day after the last, so every day of the four weeks is counted.
      read_on: shiftDay(chosen.to, 1),
      lines: "chance",
      ...(second ? { again: true } : {}),
    },
    because:
      known && known.value > 0
        ? [
            from(known, "test_usual", {
              orders: known.value,
              usual: Math.round(usual),
              weeks: PLAN.weeks,
            }),
            workedOut(known.key, "test_chance", { percent }),
            ...(pass >= usual * PLAN.big_change ? [workedOut(known.key, "test_big_change")] : []),
          ]
        : [answer(known?.key ?? "revenue.generates_revenue", "test_first_order")],
  };
}

/* ── the whole plan ── */

/** Pure: the questions that would settle what the plan could not choose, one a part at most. */
function missingFor(p: PlanInputs, body: Omit<MarketingPlanBody, "missing">): Missing[] {
  const out: Missing[] = [];
  // An answer that is there and settles nothing is opened to be changed, not asked again.
  const has = (answered: boolean) => (answered ? { answered: true as const } : {});
  if (!body.goal) {
    out.push({
      part: "goal",
      question_id: "13.1",
      field_key: "goals.list",
      ...has(p.goals.length > 0),
    });
  }
  if (!body.audience) {
    out.push(
      p.segments.length > 1
        ? { part: "audience", question_id: "6.2", field_key: "customers.segments", ...has(true) }
        : p.sells_to === "b2b"
          ? { part: "audience", question_id: "6.1e", field_key: "customers.b2b_profile" }
          : { part: "audience", question_id: "6.1d", field_key: "customers.demographics" },
    );
  }
  if (!body.offer) {
    // "All of them equally", or words that name none, are no answer to ask for again:
    // how many of each sell a month is what tells them apart (data-model §3.4).
    const uncounted =
      p.best_seller_id === ALL_CODE || p.best_seller_id === OTHER_CODE
        ? p.offers.find(
            (o) => !o.volume && o.lifecycle !== "planned" && o.lifecycle !== "discontinued",
          )
        : undefined;
    out.push(
      uncounted
        ? {
            part: "offer",
            question_id: "3.1",
            field_key: `offers.${uncounted.id}.volume_period`,
          }
        : p.offers.length > 1
          ? {
              part: "offer",
              question_id: "3.2",
              field_key: "offers.best_seller_id",
              ...has(p.best_seller_id !== null),
            }
          : { part: "offer", question_id: "3.1", field_key: "offers" },
    );
  }
  if (!body.channels) {
    // A channel in their own words that nothing on the list is near: that answer can be placed.
    const unplaced = p.channels.find((c) => c.words && (c.type === null || c.type === OTHER_CODE));
    const { unread } = channelsSaid(p);
    const quoted = unread.length > 0 ? { because: unread } : {};
    const most = unread.some((b) => b.key === PRIMARY_KEY);
    out.push(
      p.channels.some((c) => c.type !== null && c.type in PIECE_CHANNELS)
        ? {
            part: "channels",
            // What sells most was answered in words that name no one channel: that answer is asked about.
            ...(most
              ? { question_id: "7.3a", field_key: PRIMARY_KEY, ...has(true) }
              : {
                  question_id: "6.3a",
                  field_key: "customers.discovery_path",
                  ...has(p.discovery !== null),
                }),
            ...quoted,
          }
        : {
            part: "channels",
            question_id: "7.1",
            field_key: unplaced ? `channels.${unplaced.channel_id}.type` : "channels",
            ...has(p.channels.length > 0),
          },
    );
  }
  const offer = p.offers.find((o) => o.id === body.offer?.value.offer_id);
  if (!body.money && offer) {
    const lacks = offer.price ? "cost_to_deliver" : "price";
    out.push(
      offer.price && offer.sale_costs_uncounted
        ? { part: "money", question_id: "5.2", field_key: "costs.variable", ...has(true) }
        : { part: "money", question_id: "3.1", field_key: `offers.${offer.id}.${lacks}` },
    );
  }
  if (!body.test && body.offer && body.channels) {
    out.push({
      part: "test",
      question_id: "4.1b",
      field_key: "revenue.order_count_monthly",
    });
  }
  return out;
}

/** Pure: the plan for the next four weeks. The same inputs always give the same plan. */
export function choosePlan(p: PlanInputs): MarketingPlanBody {
  const start = nextMonday(p.today);
  const end = shiftDay(start, PLAN.weeks * 7 - 1);
  const goal = chooseGoal(p.goals);
  const offer = chooseOffer(p);
  const chosenOffer = p.offers.find((o) => o.id === offer?.value.offer_id) ?? null;
  const channels = chooseChannels(p);
  const spend = workOutMoney(p, chosenOffer);
  const pieces =
    PLAN.weeks * ((channels?.value.main.per_week ?? 0) + (channels?.value.second?.per_week ?? 0));
  const area = p.goals.find((g) => `goals.${g.id}.statement` === goal?.value.field_key)?.area;
  const isNew = p.has_sales === false || area === "launch" || area === "first_customers";
  const { start: account, because: pages } = accountStart(p);
  const held = spend?.because.some((b) => b.say === "money_nothing_to_see") === true;
  const body = {
    version: 1 as const,
    from: start,
    to: end,
    goal,
    audience: chooseAudience(p, chosenOffer),
    offer,
    channels,
    money: spend,
    jobs: shareJobs(pieces, account === "empty" ? "empty" : isNew ? "new" : "known"),
    funnel: {
      account,
      ad: held
        ? ("held" as const)
        : spend?.value.test_budget
          ? ("planned" as const)
          : ("none" as const),
      because: pages,
    },
    test: setTest(p, { from: start, to: end, offer, channels, money: spend }),
    ...(p.holds_back
      ? { holds_back: { field_key: p.holds_back.key, text: p.holds_back.value } }
      : {}),
  };
  return { ...body, missing: missingFor(p, body) };
}

/** What the plan rests on, flat, so a later look at the same facts can be compared with it. */
export type PlanBasis = Readonly<Record<string, string | number | null>>;

/** Pure: the choices alone. A measured figure that drifts without changing a choice is no change. */
export function basisOf(body: MarketingPlanBody): PlanBasis {
  const amount = (m: Money | null | undefined) => (m ? `${m.amount_minor} ${m.currency}` : null);
  const { main = null, second = null } = body.channels?.value ?? {};
  return {
    goal: body.goal?.value.field_key ?? null,
    goal_text: body.goal?.value.text ?? null,
    audience: body.audience?.value.text ?? null,
    near_km: body.audience?.value.near_km ?? null,
    offer: body.offer?.value.offer_id ?? null,
    way: body.offer?.value.way ?? null,
    main: main?.channel ?? null,
    main_per_week: main?.per_week ?? null,
    second: second?.channel ?? null,
    second_per_week: second?.per_week ?? null,
    profit: amount(body.money?.value.profit_per_order),
    break_even: body.money?.value.break_even_roas ?? null,
    budget: amount(body.money?.value.test_budget),
    ceiling: amount(body.money?.value.ceiling),
    test: body.test?.value.what ?? null,
    account: body.funnel?.account ?? null,
    second_try: body.test?.value.again ? 1 : null,
  };
}

/** Pure: whether the facts would lead to another plan now, or its four weeks have moved past it. */
export function isOutdated(
  plan: { status: string; body: MarketingPlanBody; basis: PlanBasis },
  now: { today: string; basis: PlanBasis },
): boolean {
  if (plan.status !== "draft" && plan.status !== "approved") return false;
  // A draft that should have started, or an approved plan that is over.
  if (now.today > (plan.status === "draft" ? plan.body.from : plan.body.to)) return true;
  return Object.keys(now.basis).some(
    // A running plan's own result makes the next test a second try, not this one.
    (k) =>
      !(k === "second_try" && plan.status === "approved") &&
      (plan.basis[k] ?? null) !== now.basis[k],
  );
}
