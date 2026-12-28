// Home on a business's first days — pure: which parts stand on the page, and
// where the small drawing puts its marks.

import type { Money } from "../../lib/core/money";
import type {
  FirstDay,
  FirstDayItem,
  FirstDayReady,
  FirstDayText,
  FirstDayValue,
} from "../../lib/home/first-day";

/** What the server knew before the first response (lib/home/home-start.ts). */
export interface StartFlags {
  sales: boolean;
  visitors: boolean;
  waits: boolean;
}
/** What the page's own reads have said since; null while one is out. */
export interface Since {
  /** The cash forecast is ready. */
  cash: boolean | null;
  /** The sales chart is drawn. */
  sales: boolean | null;
  live: "live" | "not_connected" | "paused" | "unavailable" | null;
  /** How many things need the owner, the marketing plan apart: it stands in what Lex has ready. */
  needs: number | null;
  /** Lex's activity or what he made has a line in it besides what waits. */
  work: boolean | null;
}
export interface Parts {
  /** The first day's lead stands where the money picture comes later. */
  top: boolean;
  sales: boolean;
  visitors: boolean;
  needs: boolean;
  work: boolean;
}

/**
 * Pure: the parts drawn on the first days; null for any other business. Until
 * a read is back the server's own answer holds, so a part is never drawn one
 * way and then the other; afterwards the read decides, and each part gives
 * way by itself. Lex's lists wait for a line to put in them.
 */
export function firstDayParts(start: StartFlags | null, since: Since): Parts | null {
  if (!start) return null;
  return {
    top: since.cash !== true,
    sales: since.sales ?? start.sales,
    visitors: since.live === null ? start.visitors : since.live !== "not_connected",
    needs: since.needs === null ? start.waits : since.needs > 0,
    work: since.work === true,
  };
}

/**
 * Pure: what Lex has ready and is not already on the page. A decision is
 * always answered under "Needs you"; the plan stands there too once that
 * column is drawn and counts it.
 */
export function readyRows(
  item: FirstDayItem,
  under: { needs: boolean; plan: boolean },
): FirstDayReady[] {
  return item.ready.filter(
    (r) => r.key !== "decision" && !(r.key === "plan" && under.needs && under.plan),
  );
}

/**
 * The page's first sentence: how the month stands against its bills. A share,
 * never money: these are the owner's own figures (grade D), and no euro figure
 * stands in a headline under grade B (v1 build spec §6.2).
 */
export interface Opening {
  key: "keeps" | "short" | "even";
  name: string;
  /** keeps: the share of the sales that covers the bills. short: the share of the bills that is covered. */
  share: number;
}

/** Under this share of the bills, a month is level with them: the answers are no finer than that. */
const LEVEL = 0.02;

/**
 * Pure: what the sales they make leave once the bills are paid. Null unless
 * the name, the sales and the bills were all said: then the business's name
 * and place stand there (item "you").
 */
export function openingOf(day: FirstDay): Opening | null {
  const item = day.items.find((i) => i.key === "sale");
  const v = item ? saleView(item) : null;
  if (!v?.cover || day.name === null) return null;
  const { now, bills } = v.cover;
  const earned = v.amounts ? v.amounts.leaves.amount_minor * now : v.kept * now;
  const left = Math.round(earned) - bills.amount_minor;
  return {
    key: Math.abs(left) < bills.amount_minor * LEVEL ? "even" : left > 0 ? "keeps" : "short",
    name: day.name,
    share: left > 0 ? bills.amount_minor / earned : earned / bills.amount_minor, // not money: a share shown as a percent
  };
}

/** How the finding's estimate reads beside its large figure. */
export interface MoneyLead {
  kind: "gain" | "upTo" | "swing";
  /** The first thing to do, where the report names one; the figures are not said again. */
  line: FirstDayText | null;
}

/** Pure: the lead's figure and line; null when the finding has no range. */
export function moneyLead(item: FirstDayItem): MoneyLead | null {
  const r = item.range;
  if (!r) return null;
  const first = item.line.values?.first;
  return {
    kind: r.low.amount_minor < 0 ? "swing" : r.low.amount_minor === 0 ? "upTo" : "gain",
    line: first === undefined ? null : { key: "money.line.first", values: { first } },
  };
}

export interface SaleView {
  /** The share of a sale that stays, 0..1; a sale that leaves nothing is all cost. */
  kept: number;
  /** The three amounts; null when only the share was said. */
  amounts: { price: Money; costs: Money; leaves: Money } | null;
  /** The month against what covers its bills, in sales or in money; null when either is not known. */
  cover: {
    in: "sales" | "money";
    now: number;
    need: number;
    bills: Money;
    enough: boolean;
    /** Places on the shared scale, 0..1. */
    nowAt: number;
    needAt: number;
  } | null;
}

/** The longer of the two ends here on the scale, so its mark is never on the edge. */
const LONGEST = 0.92;

function cover(
  unit: "sales" | "money",
  now: number | null,
  need: number | null,
  bills: Money | null,
): SaleView["cover"] {
  if (now === null || need === null || need <= 0 || !bills || bills.amount_minor <= 0) return null;
  const most = Math.max(now, need);
  return {
    in: unit,
    now,
    need,
    bills,
    enough: now >= need,
    nowAt: (now / most) * LONGEST,
    needAt: (need / most) * LONGEST,
  };
}

const moneyIn = (v: FirstDayValue | undefined): Money | null =>
  typeof v === "object" && "money" in v ? v.money : null;

/**
 * Pure: item "sale" as a drawing. From the amounts where they are known; from
 * the share they said stays with them where that is all there is. Null when
 * the item asks, and there is nothing to draw.
 */
export function saleView(item: FirstDayItem): SaleView | null {
  const s = item.sale;
  if (s) {
    const { price, costs, leaves } = s;
    return {
      kept:
        price.amount_minor > 0
          ? Math.min(1, Math.max(0, leaves.amount_minor / price.amount_minor)) // not money: a bar's length
          : 0,
      amounts: { price, costs, leaves },
      cover: cover("sales", s.sales_now, s.sales_to_cover, s.bills_monthly),
    };
  }
  const share = item.title.values?.percent;
  if (typeof share !== "object" || !("percent" in share)) return null;
  const said = item.line.values ?? {};
  return {
    kept: Math.min(1, Math.max(0, share.percent / 100)),
    amounts: null,
    cover: cover(
      "money",
      moneyIn(said.now)?.amount_minor ?? null,
      moneyIn(said.needed)?.amount_minor ?? null,
      moneyIn(said.bills),
    ),
  };
}
