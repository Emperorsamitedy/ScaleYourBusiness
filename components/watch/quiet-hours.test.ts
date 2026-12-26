// TASKS-TEDI 80: the two quiet hours as the card draws them.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import hu from "../../messages/hu-HU.json";
import { QuietHoursForm, zoneText } from "./QuietHoursForm";

type Props = Parameters<typeof QuietHoursForm>[0];
function draw(over: Partial<Props> = {}, locale: "en" | "hu-HU" = "en"): string {
  const props: Props = {
    quiet: { from: 22, until: 7 },
    zone: "Europe/Budapest",
    locale,
    refusal: null,
    saved: "idle",
    error: null,
    onChange: () => undefined,
    ...over,
  };
  return renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale, messages: locale === "en" ? en : hu, timeZone: "UTC" } as never,
      createElement(QuietHoursForm, props),
    ),
  );
}

describe("the quiet hours form", () => {
  it("offers every whole hour, with the ones in force chosen", () => {
    const html = draw();
    expect(html.match(/<option /g)).toHaveLength(48);
    expect(html).toContain('<option value="22" selected="">22:00</option>');
    expect(html).toContain('<option value="7" selected="">07:00</option>');
    expect(html).not.toContain("disabled");
  });

  it("says whose times they are, on which clock, and what the same time twice means", () => {
    expect(draw()).toContain("the whole business");
    expect(draw()).toContain("Central European Time");
    expect(draw()).toContain("the same time twice for no quiet hours");
    expect(draw({}, "hu-HU")).toContain("közép-európai idő");
    expect(zoneText("Not/AZone", "en")).toBe("Not/AZone");
  });

  it("lets nobody but an owner change them, and says why", () => {
    const html = draw({ refusal: "Only an owner can." });
    expect(html.match(/disabled=""/g)).toHaveLength(2);
    expect(html).toContain("Only an owner can.");
  });

  it("tells saved from not saved", () => {
    expect(draw({ saved: "saved" })).toContain("Saved");
    expect(draw({ saved: "saved" })).not.toContain('role="alert"');
    const failed = draw({ saved: "failed", error: "no connection" });
    expect(failed).toContain('role="alert"');
    expect(failed).toContain("Not saved: no connection.");
  });
});
