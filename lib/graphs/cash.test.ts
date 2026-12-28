import { describe, expect, it } from "vitest";
import { TODAY, baseInputs, cost, daily, eur } from "../cash/fixtures";
import { forecastCash, type CashInputs, type CashReady } from "../cash/model";
import { CASH_FIGURE, cashFigure } from "./cash";

const varied = (_day: string, n: number) => 80_000 + ((n * 37) % 11) * 6_000;
function of(over: Partial<CashInputs> = {}) {
  const inputs = baseInputs({ revenue: daily(TODAY, 120, varied), ...over });
  const f = forecastCash(inputs) as CashReady;
  expect(f.status).toBe("ready");
  return { f, fig: cashFigure(f, inputs.revenue!.values) };
}

describe("cash ahead", () => {
  it("starts at today's cash and draws every day of thirteen weeks, bands in order", () => {
    const { f, fig } = of();
    for (const b of fig.bands) {
      expect(b[0]).toBe(f.start.amount_minor);
      expect(b).toHaveLength(92);
    }
    for (let d = 0; d < 92; d++)
      for (let i = 1; i < fig.bands.length; i++)
        expect(fig.bands[i]![d]!).toBeGreaterThanOrEqual(fig.bands[i - 1]![d]!);
    expect(fig.bands.flat().every(Number.isSafeInteger)).toBe(true);
  });

  it("agrees with the Cash flow forecast: its middle ends between the slow and the good end", () => {
    const { f, fig } = of();
    const middle = fig.bands[4]!.at(-1)!;
    expect(middle).toBeGreaterThan(f.end.low);
    expect(middle).toBeLessThan(f.end.high);
  });

  it("gives the same answer every time it is asked", () => {
    expect(of().fig).toEqual(of().fig);
  });

  it("no chance of running short with plenty of cash; near certain with none and a heavy bill", () => {
    const rich = of({ cash: { status: "known", fact: eur(9_000_000) } }).fig;
    expect(rich.worst.share).toBe(0);
    expect(rich.clear).toBe(1);
    const poor = of({
      cash: { status: "known", fact: eur(100) },
      costs: [cost("Rent", 90_000, "monthly")],
    }).fig;
    expect(poor.worst.share).toBeGreaterThan(0.95);
    expect(poor.clear).toBeLessThan(0.05);
  });

  it("the worst week's chance is never under any one of its days'", () => {
    const { fig } = of({ cash: { status: "known", fact: eur(4_000) } });
    expect(fig.worst.share).toBeGreaterThanOrEqual(Math.max(...fig.under) - 1e-9);
    expect(fig.paths).toHaveLength(CASH_FIGURE.shown);
  });
});
