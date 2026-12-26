// The free check's sum with figures missing: it says how many, in every
// language, and names the record each one is in (TASKS-TEDI 7).

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { checkAnswers, workOut } from "../../lib/entry/check";
import { benchWords } from "../../lib/entry/options";
import { LOCALES } from "../../lib/i18n/locales";
import { trFor } from "../../lib/i18n/server-tr";
import { CheckResultView } from "./CheckResultView";

const shown = (locale: (typeof LOCALES)[number], price: string | null) => {
  const result = workOut(
    checkAnswers({
      sector: "salon_beauty",
      country: "IE",
      employees: "2",
      takings: null,
      ops: { missed: null, price },
    }),
  );
  const tr = trFor(locale, "entry");
  const bench = benchWords("salon_beauty", result, locale);
  return renderToStaticMarkup(createElement(CheckResultView, { result, bench, tr, locale }));
};

describe("a sum with figures missing", () => {
  it("counts them", () => {
    expect(shown("en", "30")).toContain("1 figure is missing, so there is no sum yet.");
    expect(shown("en", null)).toContain("2 figures are missing, so there is no sum yet.");
  });

  it("says one and two differently in every language", () => {
    for (const locale of LOCALES) {
      const tr = trFor(locale, "entry");
      const [one, two] = [1, 2].map((count) => tr("sum.noFigure", { count }));
      expect(one, locale).not.toBe(two);
      expect(two, locale).toMatch(/2/);
      expect(shown(locale, null), locale).toContain(two);
    }
  });
});
