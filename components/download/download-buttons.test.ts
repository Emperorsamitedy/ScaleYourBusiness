// "Download: Excel | PDF": two real links, in every language.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { NextIntlClientProvider } from "next-intl";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LOCALES } from "../../lib/i18n/locales";
import { DownloadButtons, formatHref } from "./DownloadButtons";

const draw = (locale: string, props: Parameters<typeof DownloadButtons>[0]) => {
  const messages = JSON.parse(
    readFileSync(join(process.cwd(), "messages", `${locale}.json`), "utf8"),
  ) as Record<string, unknown>;
  return renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale, messages: { download: messages.download }, timeZone: "UTC" } as never,
      createElement(DownloadButtons, props),
    ),
  );
};

describe("the download buttons", () => {
  it("adds the format to whatever the route carries", () => {
    expect(formatHref("/api/x", "pdf")).toBe("/api/x?format=pdf");
    expect(formatHref("/api/x?month=2026-11", "xlsx")).toBe("/api/x?month=2026-11&format=xlsx");
    expect(formatHref("/api/x#a", "pdf")).toBe("/api/x?format=pdf#a");
  });

  it("are links, not buttons, each saying what it does in every language", () => {
    for (const l of LOCALES) {
      const html = draw(l, { href: "/api/history/export" });
      const hrefs = [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
      expect(hrefs, l).toEqual([
        "/api/history/export?format=xlsx",
        "/api/history/export?format=pdf",
      ]);
      expect(html, l).toMatch(/aria-label="[^"]*Excel[^"]*"/);
      expect(html, l).toMatch(/aria-label="[^"]*PDF[^"]*"/);
      expect(html, l).not.toContain("<button");
      expect(html, l).not.toContain("download.label");
    }
  });

  it("says what is downloaded when it is told", () => {
    expect(draw("en", { href: "/x", label: "Your orders" })).toContain(">Your orders<");
    expect(draw("en", { href: "/x" })).toContain(">Download<");
  });
});
