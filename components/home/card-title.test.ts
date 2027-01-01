// What a yes orders, spends or publishes is never shortened beside the button.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import { DecisionCard, cardTitle } from "./DecisionCard";
import { summaryHead } from "./format";

describe("the title beside Approve", () => {
  it("keeps a purchase order's lines and cost, however long it is", () => {
    const summary =
      "Email purchase order PO-12 to Kovács Kft.: 3 items, €120.00 at the prices on file for 2 lines, 1 line to be priced by the supplier";
    expect(summary.length).toBeGreaterThan(110);
    expect(cardTitle({ summary, detail: { po: "PO-12" } })).toBe(summary);
    expect(cardTitle({ summary })).toBe(summary);
  });

  it("shortens only a finding to look into", () => {
    const summary =
      "Investigate: Revenue fell 59% below the expected level for this day of the week: 1 358.00 EUR on 24 December against 3 312.00 EUR";
    expect(cardTitle({ summary, detail: { metric_key: "revenue", run_days: 3 } })).toBe(
      "Investigate: Revenue fell 59% below the expected level for this day of the week",
    );
  });
});

describe("the owner's own rule beside Approve", () => {
  const draw = (detail: object): string =>
    renderToStaticMarkup(
      createElement(
        NextIntlClientProvider,
        { locale: "en", messages: en, timeZone: "UTC" } as never,
        createElement(DecisionCard, {
          proposal: {
            id: "p1",
            action: { kind: "discount_or_promotion", summary: "A sale", detail },
          },
          range: null,
          by: null,
          signedIn: true,
          onDecided: () => undefined,
        }),
      ),
    );

  it("is read above the two answers when code can't check it, and nothing is drawn without one", () => {
    const html = draw({ manual_limits: ["Never discount more than 20%."] });
    const rule = html.indexOf("Your rule: “Never discount more than 20%”. Lex can’t check this");
    expect(rule).toBeGreaterThan(-1);
    expect(html.indexOf('class="hd-pair"')).toBeGreaterThan(rule);
    expect(draw({ manual_limits: [] })).not.toContain("Your rule");
    expect(draw({})).not.toContain("Your rule");
  });
});

describe("summaryHead", () => {
  it("keeps the news in German and French, where a figure follows the name", () => {
    expect(
      summaryHead(
        "Untersuchen: Buchungsumsatz: 3 Tage in Folge 59 % unter dem erwarteten Niveau: 1.358,00 € am 24. Dezember gegenüber erwarteten 3.312,00 €",
      ),
    ).toBe("Untersuchen: Buchungsumsatz: 3 Tage in Folge 59 % unter dem erwarteten Niveau");
    expect(
      summaryHead(
        "À examiner : Chiffre d’affaires : 59 % en dessous du niveau attendu pendant 3 jours de suite ; 1 358,00 € le 24 décembre contre 3 312,00 €",
      ),
    ).toBe(
      "À examiner : Chiffre d’affaires : 59 % en dessous du niveau attendu pendant 3 jours de suite",
    );
  });

  it("never cuts inside a clock time", () => {
    const summary =
      "Change the Saturday opening hours on the website and on the Google profile from 10:00 to 08:00 for the whole of the summer season";
    expect(summary.length).toBeGreaterThan(110);
    expect(summaryHead(summary)).toBe(summary);
  });
});
