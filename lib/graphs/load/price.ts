// Reads every price a product was recorded at and what the shop sold at each. Read-only.

import { minorUnitExponent } from "../../core/money";
import type { Loader } from "../model";
import { priceFigure } from "../price";
import { monthsAtOnePrice } from "../prices";
import { priceStep, sellingOf } from "../product";
import { ASK_OFFERS, loadEconomics, loadPriceHistory } from "./economics";

export const loadPrice: Loader<"price"> = async (ctx) => {
  const got = await loadEconomics(ctx.profile_id);
  if (!got) return { status: "none" };
  const { economics: e, sale } = got;
  if (ctx.subject && !e.offers.some((o) => o.offer_id === ctx.subject)) return { status: "none" };
  const { products } = sellingOf(e);
  const p = ctx.subject ? products.find((x) => x.offer_id === ctx.subject) : products[0];
  if (!p) return { status: "not_yet", reason: "units", href: "/connections" };
  if (p.cost_minor === null) return { status: "not_yet", reason: "cost", href: ASK_OFFERS };
  // A cost the engine couldn't count makes every sale look better than it is.
  if (!got.sale_known) return { status: "not_yet", reason: "cost", href: "/intake?ask=5.2" };
  const past = await loadPriceHistory(ctx, p.offer_id, e.currency);
  if (!past.daily) return { status: "not_yet", reason: "units", href: "/connections" };
  const answer = priceFigure({
    name: p.name,
    currency: e.currency,
    price_minor: p.price_minor,
    fee: sale.fee,
    unit_minor: p.cost_minor + sale.each_minor,
    step_minor: priceStep(p.price_minor, minorUnitExponent(e.currency)),
    months: monthsAtOnePrice(past.spans, past.daily),
  });
  if (answer.ok) return { status: "ready", ...answer.figure };
  const { reason } = answer;
  return "have" in answer
    ? { status: "not_yet", reason, have: answer.have, need: answer.need }
    : { status: "not_yet", reason };
};
