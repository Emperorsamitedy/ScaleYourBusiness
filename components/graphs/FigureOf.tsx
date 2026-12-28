"use client";

// Which drawing belongs to which figure. Each is fetched when it is first
// drawn, so a screen with one figure doesn't carry the other twelve.

import dynamic from "next/dynamic";
import type { ComponentType } from "react";
import type { AnyReady } from "../../lib/graphs/model";

const VIEWS = {
  cash: dynamic(() => import("./CashFigure").then((x) => x.CashFigureView)),
  flow: dynamic(() => import("./FlowFigure").then((x) => x.FlowFigureView)),
  map: dynamic(() => import("./MapFigure").then((x) => x.MapFigureView)),
  price: dynamic(() => import("./PriceFigure").then((x) => x.PriceFigureView)),
  moves: dynamic(() => import("./MovesFigure").then((x) => x.MovesFigureView)),
  ads: dynamic(() => import("./AdsFigure").then((x) => x.AdsFigureView)),
  duel: dynamic(() => import("./DuelFigure").then((x) => x.DuelFigureView)),
  parts: dynamic(() => import("./PartsFigure").then((x) => x.PartsFigureView)),
  hours: dynamic(() => import("./HoursFigure").then((x) => x.HoursFigureView)),
  arcs: dynamic(() => import("./ArcsFigure").then((x) => x.ArcsFigureView)),
  stock: dynamic(() => import("./StockFigure").then((x) => x.StockFigureView)),
  goal: dynamic(() => import("./GoalFigure").then((x) => x.GoalFigureView)),
  track: dynamic(() => import("./TrackFigure").then((x) => x.TrackFigureView)),
};

export function FigureOf({ m }: { m: AnyReady }) {
  const View = VIEWS[m.key] as ComponentType<{ m: AnyReady }>;
  return <View m={m} />;
}
