// Which buttons a finding means, as /site shows it (TASKS-TEDI 176).

import type { AbstractIntlMessages } from "next-intl";
import { NextIntlClientProvider } from "next-intl";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import { LOCALES } from "../../lib/i18n/locales";
import { localeTr } from "../../lib/i18n/request-tr";
import type { SiteFinding } from "../../lib/site/audit/findings";
import type { SitePictures } from "../../lib/site/audit/pictures";
import type { SiteAuditView } from "../../lib/site/audit/view";
import { SiteAuditSheet } from "./SiteAuditSheet";
import { marksFor } from "./site-view";

const HOME = "https://shop.example/";
const SRC = "data:image/webp;base64,UklGRg==";

const finding = (value = 2, code: SiteFinding["code"] = "tap_targets"): SiteFinding => ({
  id: `${code}:mobile:${HOME}`,
  code,
  page_url: HOME,
  kind: "measured",
  severity: "low",
  title: { en: "2 buttons or links are too small" },
  detail: { en: "Google's tap-target check." },
  evidence: {
    screenshot: null,
    value,
    unit: "count",
    basis: "lab",
    strategy: "mobile",
    source: "pagespeed_insights v5",
    measured_at: "2027-01-01T08:00:00.000Z",
  },
  threshold: "any is a finding",
  step_in_journey: 0,
  euro: { computed: false, why: "" },
});

const audit = (pictures?: SitePictures, findings: SiteFinding[] = []) =>
  ({
    pages: [
      {
        url: HOME,
        role: "home",
        clicks: 0,
        speed_error: null,
        desktop: null,
        mobile: {
          field: null,
          lab: { lcp_ms: 1800, page_bytes: 900_000 },
          ...(pictures ? { pictures } : {}),
        },
      },
    ],
    findings,
    path: { kind: "checkout", steps: [], clicks: 2, notes: [] },
    refused: [],
    never: [],
    pagespeed: { note: null, next_from: null },
  }) as unknown as SiteAuditView;

const shot = { src: SRC, width: 412, height: 180, marks: 2 };

describe("which buttons a finding means", () => {
  it("shows the cut-outs with what the buttons say", () => {
    const marks = marksFor(
      audit({ tap_targets: { shots: [shot], names: ["Menu", "Search"] } }),
      finding(),
    );
    expect(marks).toEqual({
      caption: "Outlined in red, as a phone shows it.",
      shots: [
        {
          src: SRC,
          width: 412,
          height: 180,
          alt: "Part of your page on a phone, with 2 buttons or links outlined in red",
        },
      ],
      names: "Which ones: “Menu” and “Search”.",
    });
  });

  it("says how many are outlined when not all of them are", () => {
    const marks = marksFor(audit({ tap_targets: { shots: [shot], names: [] } }), finding(9));
    expect(marks?.caption).toBe("2 of 9 are outlined in red, as a phone shows them.");
    expect(marks?.names).toBeNull();
  });

  it("says only the names where there is no picture", () => {
    const marks = marksFor(audit({ tap_targets: { shots: [], names: ["Menu"] } }), finding(1));
    expect(marks).toEqual({ caption: null, shots: [], names: "Which ones: “Menu”." });
  });

  it("shows nothing for another finding, or a check made before pictures were kept", () => {
    const kept = audit({ tap_targets: { shots: [shot], names: [] } });
    expect(marksFor(kept, finding(1, "page_heavy"))).toBeNull();
    expect(marksFor(kept, finding(1, "contrast"))).toBeNull();
    expect(marksFor(audit(), finding())).toBeNull();
    expect(marksFor(kept, { ...finding(), page_url: `${HOME}other` })).toBeNull();
  });

  it("has its words in every language", async () => {
    for (const locale of LOCALES) {
      const marks = marksFor(
        audit({ contrast: { shots: [shot], names: ["Menu", "Search"] } }),
        finding(5, "contrast"),
        await localeTr(locale, "site"),
        locale,
      );
      for (const said of [marks?.caption, marks?.names, marks?.shots[0]?.alt]) {
        expect(said).toBeTruthy();
        expect(said).not.toContain("audit.plain");
      }
    }
  });
});

describe("the sheet", () => {
  it("puts the pictures under the finding, in view and not under Details", () => {
    const html = renderToStaticMarkup(
      createElement(NextIntlClientProvider, {
        locale: "en",
        messages: en as unknown as AbstractIntlMessages,
        timeZone: "UTC",
        children: createElement(SiteAuditSheet, {
          audit: audit({ tap_targets: { shots: [shot], names: ["Menu"] } }, [finding()]),
          notice: null,
        }),
      }),
    );
    expect(html).toContain(`src="${SRC}"`);
    expect(html.indexOf(SRC)).toBeLessThan(html.indexOf("st-fix-more"));
  });
});
