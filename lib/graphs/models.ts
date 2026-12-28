// Each figure's own shape, kept beside its sum (lib/graphs/<key>.ts).

import type { CashFigure } from "./cash";
import type { FlowFigure } from "./flow";
import type { MapFigure } from "./map";
import type { PriceFigure } from "./price";
import type { MovesFigure } from "./moves";
import type { AdsFigure } from "./ads";
import type { DuelFigure } from "./duel";
import type { PartsFigure } from "./parts";
import type { HoursFigure } from "./hours";
import type { ArcsFigure } from "./arcs";
import type { StockFigure } from "./stock";
import type { GoalFigure } from "./goal";
import type { TrackFigure } from "./track";

export interface FigureModels {
  cash: CashFigure;
  flow: FlowFigure;
  map: MapFigure;
  price: PriceFigure;
  moves: MovesFigure;
  ads: AdsFigure;
  duel: DuelFigure;
  parts: PartsFigure;
  hours: HoursFigure;
  arcs: ArcsFigure;
  stock: StockFigure;
  goal: GoalFigure;
  track: TrackFigure;
}
