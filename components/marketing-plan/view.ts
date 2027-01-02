// What the marketing plan's page shows, worked out from the plan itself
// (lib/marketing/types.ts). Pure: which state the page is in, the one line at
// its head, a row for each part, and the four weeks with the read day marked.

import type { Tr } from "../../lib/i18n/tr";
import type { AppLocale } from "../../lib/i18n/locales";
import { intlTag } from "../../lib/i18n/locales";
import type {
  Because,
  MarketingPlanBody,
  MarketingPlanView,
  Missing,
  PlanMoney,
  PlanPart,
  PlanTest,
  TestResult,
} from "../../lib/marketing/types";
import { closeTwice } from "../../lib/marketing/chance";
import { minorUnitExponent, money, multiply } from "../../lib/core/money";
import { shiftDays } from "../../lib/signals/holidays";
import { moneyText, num } from "../sheet/num";

/** The order an owner asks in: what for, who, with what, where, for how much, what is tested. */
export const PARTS: readonly PlanPart[] = [
  "goal",
  "audience",
  "offer",
  "channels",
  "money",
  "test",
];

export type PlanState = "none" | "ended" | "draft" | "approved" | "outdated" | "over";

/** Pure: the page's state. A plan put aside for a newer one is no plan to act on. */
export function planState(plan: MarketingPlanView | null): PlanState {
  if (plan === null || plan.status === "replaced") return "none";
  if (plan.status === "ended") return "ended";
  // Four weeks that ran out changed nothing: that is said before anything else.
  if (plan.over) return "over";
  if (plan.outdated) return "outdated";
  return plan.status;
}

/** The buttons a state offers, the main one first. Never one this person can't use. */
export type PlanAction = "draw_up" | "approve" | "end";
export function planActions(plan: MarketingPlanView | null, canDecide: boolean): PlanAction[] {
  if (!canDecide) return [];
  switch (planState(plan)) {
    case "none":
    case "ended":
      return ["draw_up"];
    case "outdated":
      return plan?.status === "approved" ? ["draw_up", "end"] : ["draw_up"];
    case "over":
      return ["draw_up"];
    case "draft":
      return ["approve", "end"];
    case "approved":
      return ["end"];
  }
}

export interface PartRow {
  part: PlanPart;
  /** chosen: the plan says it; missing: one question settles it; open: it waits for another part. */
  state: "chosen" | "missing" | "open";
  because: readonly Because[];
  /** The first question that would settle it. */
  ask: Missing | null;
}

/** Pure: one row a part, always all six, so what is not known shows too. */
export function partRows(body: MarketingPlanBody): PartRow[] {
  return PARTS.map((part) => {
    const choice = body[part];
    const ask = body.missing.find((m) => m.part === part) ?? null;
    return {
      part,
      state: choice !== null ? "chosen" : ask !== null ? "missing" : "open",
      because: choice?.because ?? ask?.because ?? [],
      ask,
    };
  });
}

/** One row's field: "offers.<id>.cost_to_deliver" (lib/intake/record-view ENTITY_KEY). */
const ROW_FIELD = /^[a-z_]+\.[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\..+$/i;

/**
 * Pure: where a missing answer is given. The interview does not ask an answered
 * question again, so an answer that settles nothing is opened to be changed,
 * and a field left out of a row is asked for by its own key.
 */
export function askHref(m: Omit<Missing, "part">): string {
  if (m.answered) return `/intake?change=${encodeURIComponent(m.field_key)}`;
  return `/intake?ask=${encodeURIComponent(ROW_FIELD.test(m.field_key) ? m.field_key : m.question_id)}`;
}

/** Pure: where a reason leads: an answer opens to be changed; a figure has no answer to open. */
export function becauseHref(b: Pick<Because, "kind" | "key">): string | null {
  return b.kind === "answer" ? `/intake?change=${encodeURIComponent(b.key)}` : null;
}

const HEAD_WORDS = 44;

/** Pure: the owner's own words, cut at a word when they are too long for a headline. */
export function shortened(text: string, max = HEAD_WORDS): string {
  const clean = text.trim().replace(/\s+/g, " ");
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:.]+$/, "")}…`;
}

/** Pure: the plan in one line: who first, and through what. */
export function planTitle(body: MarketingPlanBody, tr: Tr, locale: AppLocale): string {
  const who = body.audience ? shortened(body.audience.value.text) : null;
  const channel = body.channels?.value.main.name ?? null;
  const line =
    who !== null && channel !== null
      ? tr("head.both", { who, channel })
      : who !== null
        ? tr("head.who", { who })
        : channel !== null
          ? tr("head.channel", { channel })
          : tr("head.open");
  return line.charAt(0).toLocaleUpperCase(intlTag(locale)) + line.slice(1);
}

export interface PlanWeek {
  n: number;
  from: string;
  to: string;
  /** The results are read this week. */
  read: boolean;
}

/** Pure: the four weeks. A read day after the last of them is marked on the last. */
export function planWeeks(body: Pick<MarketingPlanBody, "from" | "test">): PlanWeek[] {
  const readOn = body.test?.value.read_on ?? null;
  const weeks = [0, 1, 2, 3].map((i) => ({
    n: i + 1,
    from: shiftDays(body.from, i * 7),
    to: shiftDays(body.from, i * 7 + 6),
  }));
  const at =
    readOn === null ? -1 : weeks.findIndex((w, i) => readOn <= w.to || i === weeks.length - 1);
  return weeks.map((w, i) => ({ ...w, read: i === at }));
}

/**
 * Pure: the words for a test's lines. A plan stored before the lines stood where
 * chance seldom gets keeps the words it was approved with (rule 41).
 */
export function linesKey(test: Pick<PlanTest, "stop_below" | "lines" | "again">): string {
  if (test.lines !== "chance") return "test.lines";
  const key = test.again ? "second" : "first";
  return `test.called.${key}${test.stop_below > 0 ? "" : "Low"}`;
}

/** Pure: which result words are said: a second test too close to call has its own. */
export const resultKey = (test: PlanTest, result: TestResult): string =>
  `result.${closeTwice(test, result) ? "twice" : result.verdict}.${test.what}`;

export interface TestScale {
  /** Where the stop mark, the pass mark and the result stand, in percent of the line. */
  stop: number;
  pass: number;
  result: number | null;
  /** The two marks stand too close for their numbers to be centred under them. */
  near: boolean;
}

/** Pure: the test's line. It runs from none to past the highest number on it, so nothing sits on its end. */
export function testScale(
  test: Pick<PlanTest, "pass_at_least" | "stop_below">,
  orders: number | null,
): TestScale {
  const most = Math.max(test.pass_at_least, test.stop_below, orders ?? 0, 1) * 1.25;
  const share = (n: number) => Math.round((n / most) * 1000) / 10;
  return {
    stop: share(test.stop_below),
    pass: share(test.pass_at_least),
    result: orders === null ? null : share(orders),
    near: test.stop_below > 0 && share(test.pass_at_least) - share(test.stop_below) < 20,
  };
}

/** Pure: a typed number of orders: whole, not negative, with the spaces a person may put in it. */
export function orderCount(typed: string): number | null {
  const digits = typed.replace(/\s/g, "");
  return /^\d{1,7}$/.test(digits) ? Number(digits) : null;
}

/** Pure: a count or a return, with decimals only where there are some. */
export const figure = (n: number, locale: AppLocale): string =>
  num(n, Number.isInteger(n) ? 0 : 2, locale);

/**
 * Pure: the break-even return said in money, "€250 back for every €100 spent",
 * in the plan's own currency; the bare figure where the plan names no money.
 */
export function breakEvenText(m: PlanMoney, tr: Tr, locale: AppLocale): string | null {
  if (m.break_even_roas === null) return null;
  const currency = (m.profit_per_order ?? m.test_budget ?? m.ceiling)?.currency;
  if (currency === undefined) return figure(m.break_even_roas, locale);
  const spent = money(100 * 10 ** minorUnitExponent(currency), currency);
  const back = multiply(spent, m.break_even_roas);
  return tr("money.back", {
    back: moneyText(back.amount_minor, currency, locale),
    spent: moneyText(spent.amount_minor, currency, locale),
  });
}
