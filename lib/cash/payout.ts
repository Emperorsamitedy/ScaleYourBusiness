// When the money from a sale reaches the bank — Phase 5 Session B (P5-07).
//
// A table, as data (rule 4): every code of the bank's payment_provider
// vocabulary (question 4.2b) → the days between a sale and the payout that
// carries it, as a low–high range. These are planning assumptions from each
// provider's usual payout schedule, not a measurement of the owner's own
// payouts (nothing reads payouts: rule 26), so the screen labels them
// ASSUMED with PAYOUT_SOURCE. The cautious end of the forecast takes the
// slow end of the range, the hopeful end the fast one.
//
// A business whose customers pay only in ways no provider sits between
// (4.2a: cash, a bank transfer, an invoice) is paid the same day. With no
// provider answer the range is the widest: a sale may take a week to land.
//
// A provider in the owner's own words is shown by those words, with the wide
// range of one whose schedule isn't here; a listed provider the words name
// widens it further, and is never put in the place of the one they wrote. A
// way of paying in their own words isn't known to be a direct one: whatever
// range was chosen is widened for it, and the reason quotes it. Where the words
// say how often the money comes ("every two weeks"), that is the slow end.
//
// L-4b: the words (why, the day range) in the reader's language through
// optional words (lib/cash/words.ts), English by default; a provider's
// name comes from the catalogue by its code, brand names kept.

import { OTHER_CODE } from "../core/enum-value";
import { readInterval } from "../core/interval";
import type { IntervalUnit } from "../core/interval";
import { listSep } from "../i18n/punctuation";
import type { Words } from "./words";
import { cashEnglish, countText } from "./words";

/** Days from a sale to the payout that carries it. */
export interface PayoutDays {
  low: number;
  high: number;
  /** How the screen names the provider. */
  label: string;
  /**
   * The slow end while the account is new (D108, the store team's note of
   * 2026-12-13): a new account's first payouts can be held for the
   * provider's checks. Unset where the provider doesn't hold new accounts.
   */
  new_high?: number;
}

/** A business that started this many days ago or fewer has a new payment account (1.5b). */
export const NEW_ACCOUNT_DAYS = 90;

export const PAYOUT_DAYS: Readonly<Record<string, PayoutDays>> = {
  stripe: { low: 2, high: 7, label: "Stripe", new_high: 14 },
  paypal: { low: 0, high: 1, label: "PayPal", new_high: 21 },
  square: { low: 1, high: 2, label: "Square" },
  adyen: { low: 1, high: 3, label: "Adyen" },
  mollie: { low: 1, high: 3, label: "Mollie" },
  klarna: { low: 7, high: 14, label: "Klarna" },
  shopify_payments: { low: 2, high: 5, label: "Shopify Payments", new_high: 14 },
  apple_google_pay: { low: 1, high: 3, label: "Apple Pay or Google Pay" },
  local_provider: { low: 1, high: 5, label: "your local payment provider" },
  bank_only: { low: 0, high: 0, label: "your bank" },
  other: { low: 1, high: 7, label: "your payment provider" },
};

/** No provider named: anything from the same day to a week. */
export const PAYOUT_UNKNOWN: PayoutDays = { low: 0, high: 7, label: "an unnamed provider" };

/** Paid without a provider in between: the money is there the day of the sale. */
export const PAYOUT_DIRECT: PayoutDays = { low: 0, high: 0, label: "paid directly" };

/** Payment methods (bank vocabulary payment_method) that go through a provider's payout. */
export const PROVIDER_METHODS: ReadonlySet<string> = new Set([
  "card",
  "online_payment",
  "installments",
]);

/** Connector providers that are themselves a payment provider of the vocabulary. */
export const SERIES_PROVIDER_CODE: Readonly<Record<string, string>> = {
  stripe: "stripe",
  square: "square",
};

export const PAYOUT_SOURCE =
  "a planning assumption from the provider's usual payout schedule, not a measurement of your payouts";

export interface PayoutChoice {
  days: PayoutDays;
  /** The bank code it came from, or null. */
  code: string | null;
  /** In words: why these days. */
  why: string;
}

const UNIT_DAYS: Readonly<Record<IntervalUnit, number>> = { day: 1, week: 7, month: 31, year: 366 };
/** Words that say how often somebody is paid hold this many words at most. */
const SAID_WORDS = 8;
/** Longer than any payout schedule: how long one sale waits can't be told from it. */
const LONGEST_PAYOUT = UNIT_DAYS.month;

/**
 * Pure: the days between payouts, where the owner's words say how often the
 * money comes ("Wolt pays me every two weeks"): 14. Null when they don't. The
 * words around it are set aside, because it is only ever used to widen a range.
 */
export function payoutEvery(text: string | null): number | null {
  const said = (text ?? "").trim().split(/\s+/);
  for (let long = Math.min(SAID_WORDS, said.length); long > 0; long--) {
    for (let from = 0; from + long <= said.length; from++) {
      const read = readInterval(said.slice(from, from + long).join(" "));
      if (!read.ok) continue;
      const { times, every, unit } = read.interval;
      const days = Math.ceil((every * UNIT_DAYS[unit]) / times);
      return days <= LONGEST_PAYOUT ? days : null;
    }
  }
  return null;
}

interface PayoutArgs {
  provider: string | null;
  methods: readonly string[] | null;
  series_provider: string | null;
  /** D108: the business started within NEW_ACCOUNT_DAYS (1.5b), so first payouts may be held. */
  new_account?: boolean;
  /**
   * 4.2b in the owner's own words, the listed providers those words name, and
   * the one the owner said they stand for.
   */
  provider_words?: string | null;
  provider_named?: readonly string[];
  provider_placed?: string | null;
  /** A way of paying (4.2a) in their own words. */
  method_words?: string | null;
}

/**
 * Pure: the payout range for a business, from its stated provider (4.2b),
 * else the measured series' own provider, else the widest range — unless
 * its stated payment methods (4.2a) never go through a provider. A way of
 * paying in their own words widens any of these, and never narrows one.
 */
export function payoutFor(args: PayoutArgs, words: Words = cashEnglish()): PayoutChoice {
  const chosen = providerPayout(args, words);
  const method = args.method_words ?? null;
  if (method === null || chosen.days === PAYOUT_DIRECT) return chosen;
  const every = payoutEvery(method);
  const days = {
    ...chosen.days,
    low: Math.min(chosen.days.low, PAYOUT_UNKNOWN.low),
    high: Math.max(chosen.days.high, PAYOUT_UNKNOWN.high, every ?? 0),
  };
  const said = { words: method, read: every === null ? "no" : "yes" };
  return {
    days,
    code: chosen.code,
    why:
      chosen.code === null
        ? words.tr("payout.methodWords", { ...said, days: days.high })
        : words.tr("payout.alsoWords", { ...said, why: chosen.why, days: dayRange(days, words) }),
  };
}

/** Pure: the range by who pays out alone. */
function providerPayout(args: PayoutArgs, words: Words): PayoutChoice {
  const { tr } = words;
  const source = tr("payout.source");
  if (args.methods !== null && args.methods.length > 0) {
    const through = args.methods.some((m) => PROVIDER_METHODS.has(m) || m === OTHER_CODE);
    if (!through) {
      return { days: PAYOUT_DIRECT, code: null, why: tr("payout.direct") };
    }
  }
  const own = args.provider_words ?? null;
  const every = payoutEvery(own);
  const named = (args.provider_named ?? []).filter((code) => PAYOUT_DAYS[code] !== undefined);
  if (own !== null && named.length > 0) {
    // Others may stand beside the ones it names, so the wide range is never narrowed.
    const placed =
      args.provider_placed != null && PAYOUT_DAYS[args.provider_placed] !== undefined
        ? args.provider_placed
        : OTHER_CODE;
    const codes = [...new Set([placed, ...named])];
    const all = codes.map((code) => PAYOUT_DAYS[code]!);
    const usual = Math.max(...all.map((d) => d.high));
    const held =
      args.new_account === true ? Math.max(usual, ...all.map((d) => d.new_high ?? 0)) : usual;
    const days = {
      low: Math.min(...all.map((d) => d.low)),
      high: Math.max(held, every ?? 0),
      label: own,
    };
    return {
      days,
      code: OTHER_CODE,
      why:
        every !== null && every > held
          ? tr("payout.wordsEvery", { words: own, days: dayRange(days, words) })
          : tr("payout.wordsNamed", {
              words: own,
              names: codes
                .filter((code) => code !== OTHER_CODE)
                .map((code) => tr(`payout.provider.${code}`))
                .join(listSep(words.locale)),
              room: placed === OTHER_CODE ? "yes" : "no",
              held: held > usual ? "yes" : "no",
              days: dayRange(days, words),
              source,
            }),
    };
  }
  // Words the owner has placed on the list are that provider, called by their
  // words. Words that name none say less than a measured series does.
  const placed = own === null ? args.provider : (args.provider_placed ?? null);
  const stated = placed === null ? undefined : PAYOUT_DAYS[placed];
  const provider = own ?? tr(`payout.provider.${placed ?? OTHER_CODE}`);
  const slowest = args.new_account === true ? (stated?.new_high ?? stated?.high) : stated?.high;
  if (own !== null && stated && every !== null && every > slowest!) {
    const days = { ...stated, high: every };
    return {
      days,
      code: placed,
      why: tr("payout.wordsEvery", { words: own, days: dayRange(days, words) }),
    };
  }
  if (stated && placed !== null && args.new_account === true && stated.new_high) {
    const days = { ...stated, high: stated.new_high };
    return {
      days,
      code: placed,
      why: tr("payout.newAccount", {
        provider,
        days: dayRange(days, words),
        source,
      }),
    };
  }
  if (stated && placed !== null) {
    return {
      days: stated,
      code: placed,
      why: tr("payout.stated", {
        provider,
        days: dayRange(stated, words),
        source,
      }),
    };
  }
  const fromSeries =
    args.series_provider !== null ? SERIES_PROVIDER_CODE[args.series_provider] : undefined;
  const measured = fromSeries ? PAYOUT_DAYS[fromSeries] : undefined;
  if (fromSeries && measured) {
    return {
      days: measured,
      code: fromSeries,
      why: tr("payout.series", {
        provider: tr(`payout.provider.${fromSeries}`),
        days: dayRange(measured, words),
        source,
      }),
    };
  }
  if (own !== null) {
    const wide = PAYOUT_DAYS[OTHER_CODE]!;
    const days = { ...wide, high: Math.max(wide.high, every ?? 0), label: own };
    return {
      days,
      code: OTHER_CODE,
      why: tr(every === null ? "payout.words" : "payout.wordsEvery", {
        words: own,
        days: dayRange(days, words),
      }),
    };
  }
  return {
    days: PAYOUT_UNKNOWN,
    code: null,
    why: tr("payout.unknown", { days: PAYOUT_UNKNOWN.high }),
  };
}

/** "2–5 days", "the same day", "1 day". */
export function dayRange(
  d: Pick<PayoutDays, "low" | "high">,
  words: Words = cashEnglish(),
): string {
  const { tr, locale } = words;
  const one = (n: number) => (n === 0 ? tr("payout.sameDay") : tr("payout.days", { count: n }));
  if (d.low === d.high) return one(d.low);
  return d.low === 0
    ? tr("payout.sameDayTo", { count: d.high })
    : tr("payout.range", { low: countText(d.low, locale), high: d.high });
}
