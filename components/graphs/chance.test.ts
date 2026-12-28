// A chance worked out from a thousand runs is never said as certain: not in
// the headline, not in the reading of a day, not in the table.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import { TODAY, baseInputs, cost, daily, eur } from "../../lib/cash/fixtures";
import { forecastCash, type CashInputs, type CashReady } from "../../lib/cash/model";
import { cashFigure } from "../../lib/graphs/cash";
import { whole } from "../home/format";
import messages from "../../messages/en.json";
import { CashFigureView } from "./CashFigure";
import { chanceOf } from "./words";

const drawn = (over: Partial<CashInputs>): { title: string; all: string } => {
  const inputs = baseInputs({
    revenue: daily(TODAY, 120, (_, n) => 80_000 + ((n * 37) % 11) * 6_000),
    ...over,
  });
  const f = forecastCash(inputs) as CashReady;
  const m = { status: "ready", key: "cash", ...cashFigure(f, inputs.revenue!.values) } as const;
  const all = renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale: "en", messages, timeZone: "UTC" } as never,
      createElement(CashFigureView, { m }),
    ),
  );
  return { all, title: /<h2[^>]*>(.*?)<\/h2>/.exec(all)![1]!.replace(/<[^>]+>/g, "") };
};

describe("a chance is never certain", () => {
  it("plenty of cash stays above the line in over 99% of the ways, never in 100%", () => {
    const { title, all } = drawn({ cash: { status: "known", fact: eur(9_000_000) } });
    expect(title).toMatch(/^You stay above .* in over 99% of the ways this could go$/);
    expect(all).not.toContain("100%");
    expect(all).toContain("<td>under 1%</td>");
    // The three ends lie within a pixel of each other here: their words still don't meet.
    const ys = ["good", "middle", "slow"].map((word) =>
      Number(new RegExp(`y="([\\d.]+)"[^>]*>${word}<`).exec(all)![1]),
    );
    expect(ys[1]! - ys[0]!).toBeGreaterThanOrEqual(30);
    expect(ys[2]! - ys[1]!).toBeGreaterThanOrEqual(30);
  });

  it("a heavy bill on no cash is almost certain, and said so", () => {
    const { title, all } = drawn({
      cash: { status: "known", fact: eur(100) },
      costs: [cost("Rent", 90_000, "monthly")],
    });
    expect(title).toBe("You’ll almost certainly run short in the week of 27 October");
    expect(all).toContain("<td>over 99%</td>");
  });

  it("a share between is said as it is", () => {
    expect(chanceOf(0.004)).toBe("less");
    expect(chanceOf(0.01)).toBeNull();
    expect(chanceOf(0.99)).toBeNull();
    expect(chanceOf(0.9951)).toBe("over");
  });
});

describe("an amount that rounds to nothing", () => {
  it("has no minus sign", () => {
    expect(whole(-30, "EUR", "en")).toBe("€0");
    expect(whole(-0.0001, "EUR", "de-DE")).toBe(whole(0, "EUR", "de-DE"));
    expect(whole(-60, "EUR", "en")).toBe("−€1");
  });
});
