// Reads one product's price, costs and sales, and the bills it helps to pay. Read-only.

import { minorUnitExponent } from "../../core/money";
import { mapFigure } from "../map";
import type { Loader } from "../model";
import { pastMonths } from "../prices";
import { costsKnown, priceStep, sellingOf } from "../product";
import { ASK_BILLS, ASK_OFFERS, loadEconomics, loadPriceHistory } from "./economics";

export const loadMap: Loader<"map"> = async (ctx) => {
  const got = await loadEconomics(ctx.profile_id);
  if (!got) return { status: "none" };
  const { economics: e, sale } = got;
  const { products, left_out } = sellingOf(e);
  const asked = ctx.subject ? e.offers.find((o) => o.offer_id === ctx.subject) : undefined;
  if (ctx.subject && !asked) return { status: "none" };
  const p = asked ? products.find((x) => x.offer_id === asked.offer_id) : products[0];
  if (!p) {
    const reason =
      e.offers.length === 0
        ? "price"
        : asked && asked.price.currency !== e.currency
          ? "currency"
          : "units";
    return { status: "not_yet", reason, href: ASK_OFFERS };
  }
  if (p.cost_minor === null) return { status: "not_yet", reason: "cost", href: ASK_OFFERS };
  if (!costsKnown(e)) return { status: "not_yet", reason: "bills", href: ASK_BILLS };
  const past = await loadPriceHistory(ctx, p.offer_id, e.currency);
  return {
    status: "ready",
    ...mapFigure({
      name: p.name,
      currency: e.currency,
      price_minor: p.price_minor,
      units: p.units,
      fee: sale.fee,
      unit_minor: p.cost_minor + sale.each_minor,
      bills_minor: e.fixed_costs_monthly!.value.amount_minor,
      takings_minor: p.takings_minor,
      all_takings_minor: products.reduce((n, x) => n + x.takings_minor, 0),
      step_minor: priceStep(p.price_minor, minorUnitExponent(e.currency)),
      products: products.length,
      left_out,
      measured: got.counted.has(p.offer_id),
      path: past.daily ? pastMonths(past.spans, past.daily, past.spans.at(-1)!.to) : [],
    }),
  };
};
