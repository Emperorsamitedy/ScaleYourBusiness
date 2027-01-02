// Where your money goes: one month's sales, what they were spent on, and what
// is left, as bands whose width is the money.
//
// Measured: the sales, and what the connected ad accounts spent. Everything
// else is the business's own answers, counted by the Cash flow screen's rules
// (lib/cash/model.ts): what comes with a sale as a share of sales, bills by how
// often they are paid (a quarterly one as a third, a yearly one as a twelfth).
// So a month here and that forecast can't tell two stories (flow.test.ts holds
// them together). What goes in equals what comes out, to the minor unit.
//
// A cost that can't be counted (no amount, no frequency, another currency)
// makes what is kept look better than it is, so then nothing is drawn.

import { CASH, blockSum, type CashInputs, type CostLine } from "../cash/model";
import { enumCode } from "../core/enum-value";
import { monthlyMinor, oftenOf } from "../economics/how-often";
import { addDays, sum } from "./maths";
import type { NotYet } from "./model";

export const FLOW_FIGURE = {
  /** Sources of sales named; the rest are one band. */
  sources: 4,
  /** Costs named; the rest are one band. */
  costs: 7,
} as const;

/** What a band is called: a code of graphs.flow.band, or the owner's own name for it. */
export interface FlowBand {
  code: string;
  /** The owner's words, where the band is one product or one bill of their own. */
  name?: string;
  /** How many smaller ones it stands for. */
  count?: number;
  amount_minor: number;
}

export interface FlowFigure {
  currency: string;
  period: { kind: "month"; from: string } | { kind: "typical"; weeks: number };
  /** What came in; its amounts add up to `sales_minor`. */
  sources: FlowBand[];
  sales_minor: number;
  costs: FlowBand[];
  costs_minor: number;
  /** Sales less costs: under zero when the month cost more than it brought. */
  kept_minor: number;
  /** What is kept of each hundred sold, never rounded in the owner's favour. */
  kept_per_100: number | null;
  source: string;
  /** The ad accounts read, by name; empty when none measured any spend. */
  ads_from: string[];
  /** Sales are named by product: pieces sold at the owner's prices. */
  by_product: boolean;
}

export interface FlowInputs {
  cash: CashInputs;
  /** "None" said to the question about regular bills (5.1). */
  no_bills: boolean;
  /** Measured pieces sold a day by the sales' own source; the price where the product is one of the offers. */
  units: readonly { day: string; name: string | null; price_minor: number | null; units: number }[];
  /** Measured ad spend a day, every ad account's own. */
  ads: readonly { day: string; source: string; currency: string; amount_minor: number }[];
}

/** Which band a cost belongs to, by the bank's cost_category codes. */
const BAND: Readonly<Record<string, string>> = {
  materials: "make",
  packaging: "post",
  shipping: "post",
  payment_fees: "fees",
  platform_fees: "fees",
  salaries: "wages",
  contractors: "wages",
  software: "software",
  hosting: "software",
  rent: "rent",
  warehouse: "rent",
  insurance: "insurance",
  utilities: "utilities",
  loan_payments: "loan",
  accounting: "accounting",
  vehicle: "vehicle",
  marketing: "marketing",
};

/** Last month when every day of it was measured, else a typical one from the full weeks there are. */
function periodOf(
  values: ReadonlyMap<string, number>,
  today: string,
): { period: FlowFigure["period"]; days: string[]; months: number } | null {
  const end = addDays(`${today.slice(0, 7)}-01`, -1);
  const from = `${end.slice(0, 7)}-01`;
  const days: string[] = [];
  for (let d = from; d <= end; d = addDays(d, 1)) days.push(d);
  if (days.every((d) => values.has(d))) return { period: { kind: "month", from }, days, months: 1 };
  const weeks = weeksOf(values, today);
  if (weeks.length < CASH.min_weeks) return null;
  return {
    period: { kind: "typical", weeks: weeks.length },
    days: weeks.flatMap((w) => Array.from({ length: 7 }, (_, i) => addDays(w, i))),
    months: weeks.length / CASH.weeks_per_month,
  };
}
/** The full weeks among the last thirteen, by their first day. */
const weeksOf = (values: ReadonlyMap<string, number>, today: string): string[] =>
  Array.from({ length: CASH.recent_weeks }, (_, j) => addDays(today, -7 * (j + 1))).filter(
    (w) => blockSum(values, w) !== null,
  );

/** `total` shared out by weight in whole minor units, adding up exactly (largest remainder). */
export function shareOut(total: number, weights: readonly number[]): number[] {
  const all = sum(weights);
  if (!(all > 0)) return weights.map(() => 0);
  const exact = weights.map((w) => (total * w) / all);
  const out = exact.map(Math.floor);
  let left = total - sum(out);
  for (const i of exact.map((v, i) => [v - Math.floor(v), i] as const).sort((a, b) => b[0] - a[0]))
    if (left-- > 0) out[i[1]]!++;
  return out;
}

const no = (reason: string, href: string): NotYet => ({ status: "not_yet", reason, href });
const ASK = { bills: "/intake?ask=5.1", offers: "/intake?ask=3.1", orders: "/intake?ask=4.1b" };

/** What comes with each sale, as shares of sales by band, by lib/cash/model.ts's own rules. */
function perSale(c: CashInputs): { band: string; share: number }[] | NotYet {
  let units = 0;
  let taken = 0;
  let deliver = 0;
  for (const o of c.offers) {
    if (!o.price || !o.volume_month || o.volume_month.value === 0) continue;
    if (!o.cost) return no("offers", ASK.offers);
    units += o.volume_month.value;
    taken += o.price.amount_minor * o.volume_month.value;
    deliver += o.cost.amount_minor * o.volume_month.value;
  }
  // Without a price, a cost and a number sold, what the goods cost isn't known.
  if (!(taken > 0)) return no("offers", ASK.offers);
  const out = [{ band: "make", share: deliver / taken }];
  const of = (per: "per_unit" | "per_job") =>
    c.costs.filter((x) => {
      const often = oftenOf(x);
      return x.amount !== null && often.is === "per_sale" && often.per === per;
    });
  for (const x of of("per_unit"))
    out.push({ band: bandOf(x), share: (x.amount!.amount_minor * units) / taken }); // not money: a share of sales
  const jobs = of("per_job");
  if (jobs.length > 0) {
    const each = ordersPerMinor(c);
    if (each === null) return no("orders", ASK.orders);
    for (const x of jobs) out.push({ band: bandOf(x), share: x.amount!.amount_minor * each });
  }
  for (const x of c.costs)
    if ((x.share_pct ?? 0) > 0) out.push({ band: bandOf(x), share: x.share_pct! / 100 });
  return out;
}

function ordersPerMinor(c: CashInputs): number | null {
  let orders = 0;
  let sales = 0;
  const weeks: number[] = [];
  for (let j = 0; j < CASH.recent_weeks; j++) {
    const from = addDays(c.today, -7 * (j + 1));
    const s = blockSum(c.revenue!.values, from);
    if (s === null) continue;
    weeks.push(s);
    const o = c.volume ? blockSum(c.volume.values, from) : null;
    if (o === null) continue;
    orders += o;
    sales += s;
  }
  if (orders > 0 && sales > 0) return orders / sales;
  const mid = [...weeks].sort((a, b) => a - b);
  const m = mid.length;
  const median = m === 0 ? 0 : (mid[(m - 1) >> 1]! + mid[m >> 1]!) / 2;
  return c.orders_month && median > 0
    ? c.orders_month.value / (median * CASH.weeks_per_month)
    : null;
}

/** A cost's band: its category's, or the owner's own name for one of no category here. */
const bandOf = (x: CostLine): string =>
  BAND[enumCode(x.category) ?? ""] ?? (x.unnamed ? "other" : `name:${x.label}`);

const band = (key: string, amount_minor: number): FlowBand =>
  key.startsWith("name:")
    ? { code: "own", name: key.slice(5), amount_minor }
    : { code: key, amount_minor };

/** Largest first; past `keep`, the smallest are one band. */
function fold(all: readonly FlowBand[], keep: number, code: string): FlowBand[] {
  const list = all.filter((b) => b.amount_minor > 0);
  list.sort((a, b) => b.amount_minor - a.amount_minor);
  if (list.length <= keep) return list;
  const rest = list.slice(keep - 1);
  return [
    ...list.slice(0, keep - 1),
    {
      code,
      count: rest.length,
      amount_minor: sum(rest.map((b) => b.amount_minor)),
    },
  ];
}

/** Sales by product where the pieces sold explain them; else one source. */
function sourcesOf(
  f: FlowInputs,
  days: ReadonlySet<string>,
  months: number,
  sales: number,
): FlowBand[] {
  const one: FlowBand[] = [{ code: "sales", amount_minor: sales }];
  const by = new Map<string, number>();
  let unpriced = false;
  for (const u of f.units) {
    if (!days.has(u.day) || !(u.units > 0)) continue;
    if (u.name === null || u.price_minor === null) unpriced = true;
    else by.set(u.name, (by.get(u.name) ?? 0) + u.units * u.price_minor);
  }
  const names = [...by.keys()];
  const worth = names.map((n) => Math.round(by.get(n)! / months));
  const total = sum(worth);
  if (names.length < 2 || total <= 0) return one;
  // Sold for less than the listed prices (a discount): each product gives way
  // alike. With a product of no known price in it, nothing can be said by product.
  if (total > sales && unpriced) return one;
  const shown = total > sales ? shareOut(sales, worth) : worth;
  const rest = sales - sum(shown);
  const named = fold(
    names.map((name, i) => ({ code: "own", name, amount_minor: shown[i]! })),
    FLOW_FIGURE.sources,
    "rest_sales",
  );
  if (rest === 0) return named;
  // What the pieces don't explain joins the smaller products, never a fifth band.
  const full = named.length === FLOW_FIGURE.sources ? named.pop()!.amount_minor : 0;
  return [...named, { code: "rest_sales", amount_minor: full + rest }];
}

/** Pure: the month's figure, or what is missing for it. */
export function flowFigure(f: FlowInputs): FlowFigure | NotYet {
  const c = f.cash;
  if (c.revenue === null || c.revenue.values.size === 0) return no("sales", "/connections");
  const { currency, values } = c.revenue;
  const p = periodOf(values, c.today);
  if (p === null)
    return {
      status: "not_yet",
      reason: "weeks",
      have: weeksOf(values, c.today).length,
      need: CASH.min_weeks,
    };
  const inside = new Set(p.days);
  const sales = Math.round(sum(p.days.map((d) => values.get(d) ?? 0)) / p.months);
  // More given back than sold: there is no month of sales to split.
  if (sales <= 0) return no("sold_nothing", "/connections");

  // Every cost the owner listed has to be countable.
  if (c.costs.some((x) => x.amount && x.amount.currency !== currency))
    return no("currency", ASK.bills);
  if (c.offers.some((o) => [o.price, o.cost].some((m) => m && m.currency !== currency)))
    return no("currency", ASK.offers);
  const unread = (x: CostLine) => ["unread", "none"].includes(oftenOf(x).is);
  if (c.costs.some((x) => (x.amount ? unread(x) : !(x.share_pct ?? 0))))
    return no("bill", ASK.bills);
  const bills = c.costs.flatMap((x) => {
    const often = oftenOf(x);
    return x.amount && often.is === "dated"
      ? [{ band: bandOf(x), month: monthlyMinor(x.amount.amount_minor, often.interval) }]
      : [];
  });
  if (bills.length === 0 && !f.no_bills) return no("bills", ASK.bills);
  const shares = perSale(c);
  if (!Array.isArray(shares)) return shares;

  const spent = new Map<string, number>();
  const add = (key: string, v: number) => spent.set(key, (spent.get(key) ?? 0) + v);
  const variable = Math.round(sales * sum(shares.map((s) => s.share)));
  shareOut(
    variable,
    shares.map((s) => s.share),
  ).forEach((v, i) => add(shares[i]!.band, v));
  for (const x of bills) add(x.band, x.month);

  // The ads as measured. A marketing bill of the owner's own is most often the
  // same money, so only what it says above the measured spend is added.
  const ads = f.ads.filter((a) => inside.has(a.day) && a.amount_minor !== 0);
  if (ads.some((a) => a.currency !== currency)) return no("currency", "/connections");
  const adsTotal = sum(ads.map((a) => a.amount_minor));
  const ad = Math.max(0, Math.round(adsTotal / p.months));
  if (ad > 0) spent.set("marketing", Math.max(0, (spent.get("marketing") ?? 0) - ad));

  const all = [...spent].map(([key, v]) => band(key, v));
  if (ad > 0) all.push(band("ads", ad));
  const costs = fold(all, FLOW_FIGURE.costs, "rest_costs");
  const costs_minor = sum(costs.map((b) => b.amount_minor));
  const kept = sales - costs_minor;
  const sources = sourcesOf(f, inside, p.months, sales);
  return {
    currency,
    period: p.period,
    sources,
    sales_minor: sales,
    costs,
    costs_minor,
    kept_minor: kept,
    kept_per_100: kept < 0 ? null : Math.floor((kept * 100) / sales),
    source: c.revenue.source,
    ads_from: ad > 0 ? [...new Set(ads.map((a) => a.source))] : [],
    by_product: sources.length > 1,
  };
}
