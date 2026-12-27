// TASKS-TEDI 80: the two quiet hours as the card draws them.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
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

  it("names this browser's clock while the business has none, never GMT for want of one", () => {
    const real = Intl.DateTimeFormat.prototype.resolvedOptions;
    const spy = vi
      .spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions")
      .mockImplementation(function (this: Intl.DateTimeFormat) {
        return { ...real.call(this), timeZone: "America/New_York" };
      });
    const html = draw({ zone: null });
    spy.mockRestore();
    expect(html).toContain("(Eastern Time)");
    expect(html).not.toContain("GMT");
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
    const unclear = draw({ saved: "unclear" });
    expect(unclear).toContain('role="alert"');
    expect(unclear).toContain("may or may not be saved");
    expect(unclear).not.toContain("The times above are the ones in force");
    const half = draw({ quiet: { from: 9, until: 8 }, saved: "half" });
    expect(half).toContain('<option value="9" selected="">09:00</option>');
    expect(half).toContain("Not saved yet: leave at least two hours");
    expect(half).not.toContain("The times above are the ones in force");
  });
});
