// Reading the figures for one business. Read-only: measured series, the
// business's own answers and the forecasts on record, handed to each figure's
// own sum. Nothing here writes, calls a model or the network.

import { logSafeError } from "../core/log-safe";
import type { FigureKey } from "./kinds";
import type { FigureContext, FigureResult, Loader } from "./model";
import { loadCash } from "./load/cash";
import { loadFlow } from "./load/flow";
import { loadMap } from "./load/map";
import { loadPrice } from "./load/price";
import { loadMoves } from "./load/moves";
import { loadAds } from "./load/ads";
import { loadDuel } from "./load/duel";
import { loadParts } from "./load/parts";
import { loadHours } from "./load/hours";
import { loadArcs } from "./load/arcs";
import { loadStock } from "./load/stock";
import { loadGoal } from "./load/goal";
import { loadTrack } from "./load/track";

const LOADERS: { [K in FigureKey]: Loader<K> } = {
  cash: loadCash,
  flow: loadFlow,
  map: loadMap,
  price: loadPrice,
  moves: loadMoves,
  ads: loadAds,
  duel: loadDuel,
  parts: loadParts,
  hours: loadHours,
  arcs: loadArcs,
  stock: loadStock,
  goal: loadGoal,
  track: loadTrack,
};

/** The figures asked for, in the order asked. One that fails to load is left out and logged; the rest still show. */
export async function loadFigures(
  keys: readonly FigureKey[],
  ctx: FigureContext,
): Promise<FigureResult[]> {
  const read = await Promise.all(
    keys.map(async (key): Promise<FigureResult | null> => {
      try {
        const got = await LOADERS[key](ctx);
        return { ...got, key } as FigureResult;
      } catch (error) {
        console.error(
          JSON.stringify({
            event: "figure_load_failed",
            account_id: ctx.account_id,
            figure: key,
            ...logSafeError(error),
          }),
        );
        return null;
      }
    }),
  );
  return read.filter((r): r is FigureResult => r !== null);
}
