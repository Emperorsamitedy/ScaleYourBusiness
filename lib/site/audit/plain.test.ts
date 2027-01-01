// The website check in an owner's words (Levi, 30 December 2026): one thing
// is said once, a broken link first in its urgency, no size or millisecond in
// a title, and a sign-in page that only refuses programs is not "broken".

import { describe, expect, it } from "vitest";
import type { DiagnosisFinding } from "../../diagnosis/findings";
import { trFor } from "../../i18n/server-tr";
import type { SiteFinding, SiteFindingCode } from "./findings";
import { SITE_AUDIT_KEY, withoutRefusals } from "./findings";
import { classifyLink, isBroken } from "./links";
import {
  ownerFindings,
  plainTitle,
  plainWhere,
  plainWhy,
  toDiagnosisFindings,
  withSiteFindings,
} from "./plain";

const SHOP = "https://shop.example";

function finding(
  code: SiteFindingCode,
  page: string,
  severity: SiteFinding["severity"],
  more: Partial<SiteFinding["evidence"]> & { id?: string } = {},
): SiteFinding {
  const { id, ...evidence } = more;
  return {
    id: id ?? `${code}:mobile:${SHOP}${page}`,
    code,
    page_url: `${SHOP}${page}`,
    kind: "measured",
    severity,
    title: { en: `${code} 6.5 MB 257 ms` },
    detail: { en: "Lab data." },
    evidence: {
      screenshot: null,
      basis: "lab",
      strategy: "mobile",
      source: "pagespeed_insights v5",
      measured_at: "2026-12-26T08:00:00.000Z",
      ...evidence,
    },
    threshold: "heavy > 3.0 MB",
    step_in_journey: 0,
    euro: { computed: false, why: "not computed" },
  };
}

/** What the check found on the test store on 26 December. */
const KINEGLOW: SiteFinding[] = [
  finding("page_heavy", "/", "high", { value: 6_500_000, unit: "bytes" }),
  finding("broken_link", "/", "high", {
    id: `broken_link:${SHOP}/sale`,
    value: 404,
    basis: "page_read",
  }),
  finding("lcp_slow", "/pages/contact", "medium", { value: 3500, unit: "ms" }),
  finding("tbt_slow", "/collections/all", "medium", { value: 257, unit: "ms" }),
  finding("tap_targets", "/products/bar", "low", { value: 3, unit: "count" }),
];

describe("what an owner has to fix", () => {
  it("a heavy, a slow and a frozen page are one thing; the broken link stands first", () => {
    const fixes = ownerFindings(KINEGLOW);
    expect(fixes.map((f) => f.code)).toEqual(["broken_link", "slow", "tap_targets"]);
    expect(fixes[1]?.parts).toHaveLength(3);
    expect(fixes[1]?.severity).toBe("high");
    expect(fixes.map((f) => plainTitle(f))).toEqual([
      "A link on your home page goes to a missing page",
      "Your website is slow: make it faster",
      "3 buttons or links are too small to tap on the page /products/bar",
    ]);
    expect(plainWhere(fixes[1]!)).toBe(
      "Where: your home page, the page /pages/contact and the page /collections/all.",
    );
    expect(plainWhere(fixes[0]!)).toBe("The link goes to shop.example/sale.");
  });

  it("a page that is only heavy keeps its own words, without the size", () => {
    const [fix] = ownerFindings([KINEGLOW[0]!]);
    expect(plainTitle(fix!)).toBe("Your home page is heavy: make it faster");
    expect(plainWhere(fix!)).toBeNull();
    // Two measurements of the same page are that page, not the whole site.
    const same = ownerFindings([KINEGLOW[0]!, finding("lcp_slow", "/", "medium")]);
    expect(same).toHaveLength(1);
    expect(plainTitle(same[0]!)).toBe("Your home page is slow: make it faster");
  });

  it("several broken links are one thing, each address named", () => {
    const two = ownerFindings([
      KINEGLOW[1]!,
      finding("broken_link", "/", "medium", { id: `broken_link:${SHOP}/old`, value: 410 }),
    ]);
    expect(two).toHaveLength(1);
    expect(plainTitle(two[0]!)).toBe("2 links on your website go to missing pages");
    expect(plainWhere(two[0]!)).toBe("The links go to shop.example/sale and shop.example/old.");
  });

  it("urgency still comes before everything: a small broken link waits for a high one", () => {
    const fixes = ownerFindings([
      finding("broken_link", "/blog", "medium", { id: `broken_link:${SHOP}/x`, value: 404 }),
      KINEGLOW[0]!,
    ]);
    expect(fixes.map((f) => f.code)).toEqual(["page_heavy", "broken_link"]);
  });

  it("counts are said with what they count", () => {
    const title = (code: SiteFindingCode, page: string, value: number) =>
      plainTitle(ownerFindings([finding(code, page, "medium", { value })])[0]!);
    expect(title("path_long", "/", 5)).toBe("Checkout is 5 clicks away from your home page");
    expect(title("form_long", "/contact", 9)).toBe(
      "The form on the page /contact asks for 9 things",
    );
    expect(title("tap_targets", "/", 1)).toBe(
      "1 button or link is too small to tap on your home page",
    );
  });

  it("no title or reason in any language holds a size, a millisecond or an open placeholder", () => {
    for (const locale of ["en", "hu-HU", "de-DE", "es-ES", "fr-FR", "ru-RU", "zh-Hans"] as const) {
      const tr = trFor(locale, "site");
      for (const f of [
        ...ownerFindings(KINEGLOW),
        ...KINEGLOW.flatMap((k) => ownerFindings([k])),
      ]) {
        const said = `${plainTitle(f, tr)} ${plainWhy(f, tr)} ${plainWhere(f, tr, locale) ?? ""}`;
        expect(said, locale).not.toMatch(/\d\s?(MB|ms|мс|毫秒)|[{}]|audit\./);
      }
    }
  });
});

describe("a link is broken only for a person", () => {
  it("missing, failing and unreachable are; a page that refuses programs is not", () => {
    for (const s of [404, 410, 500, 503, null]) expect(isBroken(s), String(s)).toBe(true);
    for (const s of [200, 301, 401, 403, 406, 429]) expect(isBroken(s), String(s)).toBe(false);
  });

  it("Shopify's sign-in address is a sign-in page, and an old check's 406 is taken out", () => {
    const at = new URL(`${SHOP}/customer_authentication/redirect?locale=en`);
    expect(classifyLink(at, "Log in", new URL(SHOP)).never_follow).toBe("login_or_account");
    const old = finding("broken_link", "/", "high", {
      id: `broken_link:${at.href}`,
      value: 406,
    });
    expect(withoutRefusals([old, ...KINEGLOW])).toEqual(KINEGLOW);
  });
});

describe("in the report", () => {
  const fmt = (m: number, c: string) => `${m / 100} ${c}`;
  const own = (
    title: string,
    evidence: string[],
    severity: DiagnosisFinding["severity"],
  ): DiagnosisFinding => ({
    area: "operations",
    title,
    detail: "",
    evidence,
    severity,
    confidence: 0.8,
  });

  it("small things stay on /site, and the words are the report's language", () => {
    const en = toDiagnosisFindings(KINEGLOW, fmt);
    expect(en.map((f) => f.title)).toEqual([
      "A link on your home page goes to a missing page",
      "Your website is slow: make it faster",
    ]);
    expect(en[1]?.detail).toBe(
      "Visitors wait, and some leave before the page shows. Where: your home page, the page /pages/contact and the page /collections/all.",
    );
    const hu = toDiagnosisFindings(KINEGLOW, fmt, { tr: trFor("hu-HU", "site"), locale: "hu-HU" });
    expect(hu[1]?.title).toBe("A weboldala lassú: tegye gyorsabbá");
  });

  it("what the diagnosis already says of the website is not said again, as severe as measured", () => {
    const measured = toDiagnosisFindings(KINEGLOW, fmt);
    const site = own("Your site has a broken link and loads slowly", [SITE_AUDIT_KEY], "medium");
    const other = own("You don't know your costs", ["costs.x"], "high");
    const list = withSiteFindings(measured, [other, site]);
    expect(list.map((f) => f.title)).toEqual([other.title, site.title]);
    expect(list[1]?.severity).toBe("high");
  });

  it("a finding that only touches the check doesn't stand for it", () => {
    const measured = toDiagnosisFindings(KINEGLOW, fmt);
    const mixed = own("No leads", ["marketing.leads", SITE_AUDIT_KEY], "medium");
    expect(withSiteFindings(measured, [mixed])).toHaveLength(measured.length + 1);
    expect(withSiteFindings([], [mixed])).toEqual([mixed]);
  });
});
