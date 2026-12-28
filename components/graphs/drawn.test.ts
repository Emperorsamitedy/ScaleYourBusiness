// What a figure draws, at both widths: that its words have room of their own,
// and that a help number stands on the mark its line speaks of.

import { createElement as h, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import de from "../../messages/de-DE.json";
import en from "../../messages/en.json";
import fr from "../../messages/fr-FR.json";
import hu from "../../messages/hu-HU.json";
import ru from "../../messages/ru-RU.json";
import type { Ready } from "../../lib/graphs/model";
import { textWidth } from "../charts/useChartWidth";
import { ArcsFigureView } from "./ArcsFigure";
import { FixedWidth, Opened } from "./FigureCard";
import { Waiting } from "./Figures";
import { FlowFigureView } from "./FlowFigure";
import { PriceFigureView } from "./PriceFigure";
import { StockFigureView } from "./StockFigure";
import { TrackFigureView } from "./TrackFigure";

const LOCALES = { en, "de-DE": de, "fr-FR": fr, "hu-HU": hu, "ru-RU": ru };
const html = (figure: ReactElement, w: number, locale: keyof typeof LOCALES = "en") =>
  renderToStaticMarkup(
    h(
      NextIntlClientProvider,
      { locale, messages: LOCALES[locale], timeZone: "UTC", children: null },
      h(FixedWidth.Provider, { value: w }, h(Opened.Provider, { value: true }, figure)),
    ),
  );
interface Word {
  text: string;
  x: number;
  y: number;
  from: number;
  to: number;
}
const wordsOf = (page: string): Word[] =>
  [...page.matchAll(/<text ([^>]*)>([^<]*)<\/text>/g)].map(([, a, text]) => {
    const num = (k: string) => Number(new RegExp(` ?${k}="([-\\d.]+)"`).exec(a!)?.[1]);
    const wide = textWidth([text!], num("font-size") * 0.54);
    const x = num("x");
    const anchor = /text-anchor="(\w+)"/.exec(a!)?.[1];
    const from = anchor === "end" ? x - wide : anchor === "middle" ? x - wide / 2 : x;
    return { text: text!, x, y: num("y"), from, to: from + wide };
  });
const marksOf = (page: string) =>
  [...page.matchAll(/class="fig-mark"[^>]*left:([-\d.]+)px;top:([-\d.]+)px/g)].map((m) => ({
    x: Number(m[1]) + 11,
    y: Number(m[2]) + 11,
  }));

const flow = {
  key: "flow",
  status: "ready",
  currency: "EUR",
  period: { kind: "month", from: "2026-11-01" },
  sources: [
    { code: "own", name: "Mug", amount_minor: 2_400_000 },
    { code: "rest_sales", amount_minor: 1_600_000 },
  ],
  sales_minor: 4_000_000,
  costs: ["make", "post", "wages", "fees", "rent", "insurance", "loan", "ads"].map((code, i) => ({
    code,
    amount_minor: i === 0 ? 1_800_000 : 100_000,
  })),
  costs_minor: 2_500_000,
  kept_minor: 1_500_000,
  kept_per_100: 37,
  source: "Shopify",
  ads_from: [],
  by_product: true,
} as unknown as Ready<"flow">;

const range = Array.from({ length: 15 }, (_, d) => Math.max(0, 90 - d * 18));
const stock = {
  key: "stock",
  status: "ready",
  item: "Mug",
  source: "Shopify",
  from: "2026-12-27",
  today: "2026-12-28",
  on_hand: 90,
  ahead: 14,
  past: [[{ day: "2026-12-27", units: 90 }]],
  bands: Array.from({ length: 7 }, (_, i) => range.map((v) => (v ? v + i * 2 : 0))),
  paths: [range],
  months: 0,
  case: "late",
  lead: { days: 10, supplier: "S", order_by: "2026-12-28", arrives: "2027-01-07" },
  out: { first: "2026-12-31", last: "2027-01-01" },
} as unknown as Ready<"stock">;

describe("where the money goes", () => {
  it.each([816, 339])("stands in the middle, the total over its stem, at %i", (w) => {
    const page = html(h(FlowFigureView, { m: flow }), w);
    const height = Number(/<svg[^>]* height="(\d+)/.exec(page)![1]);
    const words = wordsOf(page);
    const left = words.filter((t) => t.text === "Mug" || t.text === "Other sales");
    const middle = left.reduce((a, t) => a + t.y, 0) / left.length;
    expect(Math.abs(middle - height / 2)).toBeLessThan(height * 0.12);
    const total = words.find((t) => /sold/.test(t.text))!;
    const stem = [...page.matchAll(/<rect x="([\d.]+)" y="([\d.]+)"/g)]
      .map((m) => [Number(m[1]), Number(m[2])] as const)
      .find(([x]) => x > w * 0.3 && x < w * 0.5)!;
    expect(stem[1] - total.y).toBeGreaterThanOrEqual(8);
    expect(stem[1] - total.y).toBeLessThanOrEqual(22);
  });
});

describe("when it runs out", () => {
  it.each([816, 339])("the number for the pale block stands in it, at %i", (w) => {
    const page = html(h(StockFigureView, { m: stock }), w);
    const line = wordsOf(page).find((t) => t.text === "order today")!.x - 7;
    const mark = marksOf(page)[1]!;
    expect(page).toContain(en.graphs.stock.how.block);
    expect(mark.x - line).toBeGreaterThan(20);
  });
  it.each([816, 339])("the count is never crossed by the order line, at %i", (w) => {
    for (const locale of ["en", "fr-FR"] as const) {
      const words = wordsOf(html(h(StockFigureView, { m: stock }), w, locale));
      const count = words.find((t) => /^90 /.test(t.text))!;
      const line = words.find((t) => /^(order|commander) /.test(t.text))!.x - 7;
      expect(count.from > line || count.to < line).toBe(true);
      expect(count.to).toBeLessThanOrEqual(w);
    }
  });
});

const arcs = {
  key: "arcs",
  status: "ready",
  source: "Shopify",
  unit: "orders",
  orders: 7841,
  items: [505, 1427, 715, 2474].map((count, i) => ({ name: `Thing ${i}`, count })),
  arcs: [
    { a: 0, b: 1, lift: 2.1, together: 190 },
    { a: 2, b: 3, lift: 1.5, together: 330 },
  ],
} as unknown as Ready<"arcs">;

describe("bought together", () => {
  it.each([432, 500, 816])("keeps every order count inside and apart, at %i", (w) => {
    const words = wordsOf(html(h(ArcsFigureView, { m: arcs }), w, "de-DE"));
    const counts = words.filter((t) => /^(505|1\.427|715|2\.474)/.test(t.text));
    expect(counts).toHaveLength(4);
    counts.forEach((t, i) => {
      expect(t.from).toBeGreaterThanOrEqual(0);
      expect(t.to).toBeLessThanOrEqual(w);
      if (i > 0) expect(t.from).toBeGreaterThan(counts[i - 1]!.to);
    });
  });
});

const dot = (day: string, at: number) => ({
  id: day,
  kind: "weekly_metric",
  metric: "revenue.daily",
  subject: "",
  unit: "money",
  currency: "EUR",
  day,
  low: 100,
  high: 200,
  actual: 150,
  verdict: "inside",
  at,
  far: false,
});
const track = {
  key: "track",
  status: "ready",
  case: "some",
  inside: 2,
  graded: 2,
  cant_tell: 0,
  dots: [dot("2026-12-07", 0.3), dot("2026-12-14", 0.6)],
} as unknown as Ready<"track">;

describe("did the forecasts come true", () => {
  it("never cuts the day from a week's name on a narrow card", () => {
    const words = wordsOf(html(h(TrackFigureView, { m: track }), 264, "hu-HU"));
    const names = words.filter((t) => t.text.startsWith("Elad"));
    expect(names).toHaveLength(2);
    for (const t of names) expect(t.text).not.toContain("…");
  });
});

const price = {
  key: "price",
  status: "ready",
  name: "Mug",
  currency: "HUF",
  fee: 0.029,
  unit_minor: 410_000,
  now_minor: 999_000,
  best_minor: 1_210_000,
  verdict: "raise",
  edge: null,
  gain: { mid: 51_617_521, low: 33_579_729, high: 69_655_312 },
  demand: { a: 2431.78, d: 0.00122, va: 11246.5, vd: 8.65e-9, vad: 0.009722, t: 1.372 },
  tried: { min_minor: 899_000, max_minor: 1_399_000, prices: 4 },
  months: [
    [899_000, 1368],
    [999_000, 1239],
    [1_199_000, 912],
    [1_399_000, 677],
  ].map(([price_minor, units], i) => ({ from: `2025-0${i + 1}-01`, price_minor, units })),
} as unknown as Ready<"price">;

describe("the best price", () => {
  it("is named on its dot even where the words are long", () => {
    const words = wordsOf(html(h(PriceFigureView, { m: price }), 339, "ru-RU"));
    expect(words.some((t) => /^12\s100/.test(t.text))).toBe(true);
    for (const t of words) expect(t.to).toBeLessThanOrEqual(345);
  });
});

describe("what a figure still needs", () => {
  it("is set apart from the figure's name in Hungarian", () => {
    const f = { key: "price", status: "not_yet", reason: "prices", have: 0, need: 3 } as const;
    const said = (locale: "en" | "hu-HU") =>
      renderToStaticMarkup(
        h(
          NextIntlClientProvider,
          { locale, messages: LOCALES[locale], timeZone: "UTC", children: null },
          h(Waiting, { f }),
        ),
      ).replace(/<[^>]+>/g, "");
    expect(said("hu-HU")).toMatch(/^A legjobb ár: 3 ár kell hozzá/);
    expect(said("en")).toMatch(/^Best price needs/);
  });
});
