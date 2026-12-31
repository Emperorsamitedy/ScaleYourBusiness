// The bookings card leads to Square's own row only where Square can be
// connected (TASKS-TEDI 159).

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import { BookingsImportSection } from "./BookingsImportSection";

const draw = (onSquare: (() => void) | null) =>
  renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale: "en", messages: en, timeZone: "UTC" } as never,
      createElement(BookingsImportSection, { onSquare }),
    ),
  );

describe("Square on the bookings card", () => {
  it("is a link where it can be connected, and isn't named where it can't", () => {
    const html = draw(() => undefined);
    expect(html).toContain('href="/connections?focus=cn-src-square"');
    const said = en.connections.bookings.square.replace(/<\/?a>/g, "");
    expect(html.replace(/<[^>]+>/g, "")).toContain(said);
    const without = draw(null);
    expect(without).not.toContain("focus=cn-src-square");
    expect(without).toContain("Fresha");
  });
});
