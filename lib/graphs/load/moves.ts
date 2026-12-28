// Reads the business's own economics: prices, costs, sales and bills. Read-only.

import type { Loader } from "../model";
import { movesFigure } from "../moves";
import { costsKnown, sellingOf, type Product } from "../product";
import { ASK_BILLS, ASK_OFFERS, loadEconomics } from "./economics";

const costed = (p: Product): p is Product & { cost_minor: number } => p.cost_minor !== null;

export const loadMoves: Loader<"moves"> = async (ctx) => {
  const got = await loadEconomics(ctx.profile_id);
  if (!got) return { status: "none" };
  const { economics: e, sale } = got;
  const { products, left_out } = sellingOf(e);
  if (products.length === 0)
    return {
      status: "not_yet",
      reason: e.offers.length === 0 ? "price" : "units",
      href: ASK_OFFERS,
    };
  const known = products.filter(costed);
  if (known.length < products.length)
    return {
      status: "not_yet",
      reason: "cost",
      have: known.length,
      need: products.length,
      href: ASK_OFFERS,
    };
  if (!costsKnown(e)) return { status: "not_yet", reason: "bills", href: ASK_BILLS };
  return {
    status: "ready",
    ...movesFigure({
      currency: e.currency,
      products: known,
      sale,
      bills_minor: e.fixed_costs_monthly!.value.amount_minor,
      left_out,
    }),
  };
};
