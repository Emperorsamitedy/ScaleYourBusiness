// The Bundles screen's own read of the orders (or visits), with every pair it
// found and not only the few it lists. Read-only.

import { BUNDLES } from "../../bundles/pairs";
import { loadBundles } from "../../bundles/load";
import { arcsFigure } from "../arcs";
import type { Loader } from "../model";

/** Pairs asked for: more than a figure can hold, so the best are never cut off. */
const EVERY_PAIR = { ...BUNDLES, max_pairs: 500 };

export const loadArcs: Loader<"arcs"> = async ({ account_id, profile_id, now }) => {
  const { sources } = await loadBundles(account_id, profile_id, now, undefined, EVERY_PAIR);
  for (const s of sources) {
    if (s.result.status !== "mined") continue;
    const f = arcsFigure(s.pairs);
    if (f)
      return {
        status: "ready",
        ...f,
        source: s.label,
        unit: s.kind,
        baskets: s.result.baskets,
      };
  }
  if (sources.length === 0) return { status: "none" };
  const few = sources.flatMap((s) => (s.result.status === "too_few" ? [s.result] : []));
  const most = few.sort((a, b) => b.baskets - a.baskets)[0];
  return most && few.length === sources.length
    ? { status: "not_yet", reason: "orders", have: most.baskets, need: most.needed }
    : { status: "not_yet", reason: "pairs", href: "/patterns#bundles" };
};
