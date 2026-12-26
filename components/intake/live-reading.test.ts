// The live reading card (TASKS-TEDI 53): the whole takings are named only
// when the figure is a share of them, in every language.

import { createElement } from "react";
import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LOCALES } from "@/lib/i18n/locales";
import type { AppLocale } from "@/lib/i18n/locales";
import { trFor } from "@/lib/i18n/server-tr";
import type { LiveReading as Reading } from "@/lib/intake/types";
import en from "../../messages/en.json";
import { LiveReading } from "./LiveReading";

const READING: Reading = {
  label: "What you keep from each sale",
  value_pct: 10.8,
  basis: "takings",
  missing: null,
  currency: "EUR",
  formula: "f",
  inputs: 6,
  stated_pct: null,
};
const html = (over: Partial<Reading>): string =>
  renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale: "en", messages: en, timeZone: "UTC" } as never,
      createElement(LiveReading, { reading: { ...READING, ...over } }),
    ),
  );

describe("the live reading's line", () => {
  it("speaks of the money taken in only for a share of the takings", () => {
    expect(html({})).toContain("Of every €100 you take in, about €11 is left");
    expect(html({})).not.toContain("On average");
  });

  it("says it is an average, and what the whole figure needs", () => {
    const card = html({ basis: "average", value_pct: 50 });
    expect(card).toContain("On average across the things you sell, about €50 of every €100");
    expect(card).toContain("once each thing you sell has a price, a cost and monthly sales");
    expect(card).not.toContain("Of every €100 you take in");
    expect(html({ basis: "average", value_pct: -5 })).toContain("you lose about €5");
  });

  it("has its own words for the average in every language", () => {
    for (const locale of LOCALES as readonly AppLocale[]) {
      const tr = trFor(locale, "intake");
      const at = { hundred: "€100", kept: "€11", lost: "€11" };
      expect(tr("live.averageKept", at), locale).toContain("€11");
      expect(tr("live.averageLost", at), locale).toContain("€11");
      expect(tr("live.averageKept", at), locale).not.toBe(tr("live.kept", at));
    }
  });
});
