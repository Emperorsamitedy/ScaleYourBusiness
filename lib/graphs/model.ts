// What a figure's loader hands the screen. A figure is ready only when the
// business has the history its sum needs (rule 25): a thin one says what is
// missing and how far along it is, never a guess. Every amount is integer
// minor units of the figure's one currency (rule 1); shares are 0..1.

import type { FigureKey } from "./kinds";
import type { FigureModels } from "./models";

/** Why a figure isn't drawn yet. `have` of `need` counts days, months, orders … (its own words say which). */
export interface NotYet {
  status: "not_yet";
  /** The reason's code: graphs.<key>.notYet.<reason> says it in the reader's words. */
  reason: string;
  have?: number;
  need?: number;
  /** Where to give or connect what is missing. */
  href?: string;
}
/** The figure has no meaning for this business (no stock, no ads): nothing is said about it. */
export interface DoesNotApply {
  status: "none";
}
export type Ready<K extends FigureKey> = { status: "ready"; key: K } & FigureModels[K];
export type FigureResult<K extends FigureKey = FigureKey> = K extends FigureKey
  ? Ready<K> | (NotYet & { key: K }) | (DoesNotApply & { key: K })
  : never;

/** Any figure that is ready, whichever it is. */
export type AnyReady = { [K in FigureKey]: Ready<K> }[FigureKey];

/** What every loader is given. */
export interface FigureContext {
  account_id: string;
  profile_id: string;
  now: Date;
  /** The owner's date, YYYY-MM-DD; measured series are read up to the day before. */
  today: string;
  /** A subject asked for by name (a product, a goal), where the figure has several. */
  subject?: string | null;
}
export type Loader<K extends FigureKey> = (
  ctx: FigureContext,
) => Promise<Omit<Ready<K>, "key"> | NotYet | DoesNotApply>;
