// The website check in an owner's words (Levi's list of 30 December 2026,
// points 5, 8, 17 and 18): the same trouble is said once, and no size or
// millisecond stands where a barber reads it. The measured numbers stay in
// the finding itself, one press away.
//
// Pure. The words are the "site" catalogue's `audit.plain`; English is
// messages/en.json, so /site and the report say the same thing.

import { intlTag } from "../../i18n/locales";
import type { AppLocale } from "../../i18n/locales";
import type { DiagnosisFinding, Severity } from "../../diagnosis/findings";
import type { Tr } from "../../i18n/tr";
import { englishTr } from "../../i18n/tr";
import type { FindingBasis, SiteFinding, SiteFindingCode } from "./findings";
import { SITE_AUDIT_KEY, bareUrl, euroWords } from "./findings";

const EN = (): Tr => englishTr("site");

const RANK: Readonly<Record<Severity, number>> = { critical: 0, high: 1, medium: 2, low: 3 };

/** Four measurements of one thing to an owner: the site is slow. */
const SPEED: ReadonlySet<SiteFindingCode> = new Set([
  "page_heavy",
  "lcp_slow",
  "inp_slow",
  "tbt_slow",
]);

/** One thing to fix, with every measurement that says so. */
export interface OwnerFinding {
  key: string;
  /** "slow" and "broken_links" stand for several measurements; the rest for one. */
  code: SiteFindingCode | "slow" | "broken_links";
  severity: Severity;
  /** The severest first; never empty. */
  parts: readonly [SiteFinding, ...SiteFinding[]];
}

const stake = (f: OwnerFinding): number =>
  Math.max(...f.parts.map((p) => (p.euro.computed ? p.euro.high_minor : -1)));

/**
 * Pure: what an owner has to fix, each thing once, most urgent first. In the
 * same urgency a broken link comes before the rest (a visitor is stuck there,
 * and it is quick to put right), then what costs most.
 */
export function ownerFindings(findings: readonly SiteFinding[]): OwnerFinding[] {
  const group = (
    codes: (c: SiteFindingCode) => boolean,
    many: "slow" | "broken_links",
  ): OwnerFinding[] => {
    const [first, ...rest] = findings
      .filter((f) => codes(f.code))
      .sort((a, b) => RANK[a.severity] - RANK[b.severity]);
    if (!first) return [];
    return [
      {
        key: rest.length > 0 ? many : first.id,
        code: rest.length > 0 ? many : first.code,
        severity: first.severity,
        parts: [first, ...rest],
      },
    ];
  };
  const broken = (c: SiteFindingCode) => c === "broken_link";
  const slow = (c: SiteFindingCode) => SPEED.has(c);
  return [
    ...group(broken, "broken_links"),
    ...group(slow, "slow"),
    ...findings
      .filter((f) => !broken(f.code) && !slow(f.code))
      .map((f): OwnerFinding => ({ key: f.id, code: f.code, severity: f.severity, parts: [f] })),
  ].sort(
    (a, b) =>
      RANK[a.severity] - RANK[b.severity] ||
      Number(broken(b.parts[0].code)) - Number(broken(a.parts[0].code)) ||
      stake(b) - stake(a),
  );
}

/** "your home page", "the page /pages/contact". */
function pageWords(url: string, tr: Tr): string {
  try {
    const path = new URL(url).pathname.replace(/\/$/, "");
    return path === "" ? tr("audit.plain.home") : tr("audit.plain.page", { path });
  } catch {
    return url;
  }
}

/** The pages a finding is about, each once. */
const pagesOf = (f: OwnerFinding): string[] => [...new Set(f.parts.map((p) => p.page_url))];

const upper = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** Pure: the finding's title, as an owner would say it. */
export function plainTitle(f: OwnerFinding, tr: Tr = EN()): string {
  const [first] = f.parts;
  const pages = pagesOf(f);
  const key = f.code === "slow" ? (pages.length > 1 ? "slow_site" : "slow_page") : f.code;
  const count = f.code === "broken_links" ? f.parts.length : (first.evidence.value ?? 0);
  return upper(
    tr(`audit.plain.title.${key}`, {
      page: pageWords(first.page_url, tr),
      count,
      // A number of clicks says so; the fields of a form are a bare count.
      value: f.code === "path_long" ? tr("audit.unit.clicks", { count }) : String(count),
      device: tr(
        first.evidence.strategy === "desktop" ? "audit.plain.onComputer" : "audit.plain.onPhone",
      ),
    }),
  );
}

/** Pure: why it matters, in one sentence. */
export function plainWhy(f: OwnerFinding, tr: Tr = EN()): string {
  const key = f.code === "slow" ? "slow" : f.code === "broken_links" ? "broken_link" : f.code;
  return tr(`audit.plain.why.${key}`);
}

/**
 * Pure: where to look, where the title can't say it: the pages that are slow,
 * or the addresses that lead nowhere. Null when the title says it all.
 */
export function plainWhere(
  f: OwnerFinding,
  tr: Tr = EN(),
  locale: AppLocale = "en",
): string | null {
  const list = (items: readonly string[]) =>
    new Intl.ListFormat(intlTag(locale), { type: "conjunction" }).format(items);
  if (f.parts[0].code === "broken_link") {
    // The id is the address the link leads to (findings.ts).
    const to = f.parts.map((p) => bareUrl(p.id.replace(/^broken_link:/, "")));
    return tr("audit.plain.where.links", { count: to.length, list: list(to) });
  }
  const pages = pagesOf(f);
  return pages.length > 1
    ? tr("audit.plain.where.pages", { list: list(pages.map((u) => pageWords(u, tr))) })
    : null;
}

/* ── into the report ── */

/** How many site findings the report carries, most urgent first. */
export const REPORT_SITE_FINDINGS = 4;

const CONFIDENCE: Readonly<Record<FindingBasis, number>> = {
  field: 0.9,
  field_origin: 0.8,
  lab: 0.75,
  page_read: 0.7,
};

/**
 * Pure: the check's findings as diagnosis findings: medium and above, at most
 * REPORT_SITE_FINDINGS, each citing the audit fact, in the report's language.
 * They are marked measured so the report shows them apart from the
 * diagnosis's judgement. A figure is there only where one could be worked out.
 */
export function toDiagnosisFindings(
  findings: readonly SiteFinding[],
  format: (minor: number, currency: string) => string,
  say: { tr: Tr; locale: AppLocale } = { tr: EN(), locale: "en" },
): DiagnosisFinding[] {
  return ownerFindings(findings)
    .filter((f) => RANK[f.severity] <= RANK.medium)
    .slice(0, REPORT_SITE_FINDINGS)
    .map((f) => {
      const priced = f.parts.find((p) => p.euro.computed);
      const cost =
        priced && priced.euro.computed
          ? say.locale === "en"
            ? `${upper(euroWords(priced.euro, format))}.`
            : say.tr("audit.plain.cost", {
                range: say.tr("audit.euroRange", {
                  low: format(priced.euro.low_minor, priced.euro.currency),
                  high: format(priced.euro.high_minor, priced.euro.currency),
                }),
              })
          : null;
      return {
        area: "sales",
        title: plainTitle(f, say.tr),
        detail: [plainWhy(f, say.tr), plainWhere(f, say.tr, say.locale), cost]
          .filter((s) => s !== null)
          .join(" "),
        evidence: [SITE_AUDIT_KEY],
        severity: f.severity,
        confidence: CONFIDENCE[f.parts[0].evidence.basis],
        kind: "measured" as const,
      };
    });
}

/** Whether a finding of the diagnosis's own is about the website check and little else. */
const aboutTheCheck = (f: DiagnosisFinding): boolean =>
  f.evidence.includes(SITE_AUDIT_KEY) && f.evidence.every((k) => k.startsWith("presence."));

/**
 * Pure: the check's findings beside the diagnosis's own, with nothing said
 * twice. Where the diagnosis already speaks of the check ("your site has a
 * broken link and loads slowly"), that one finding stays, as severe as the
 * worst thing measured; otherwise the measured ones join the list.
 */
export function withSiteFindings(
  measured: readonly DiagnosisFinding[],
  own: readonly DiagnosisFinding[],
): DiagnosisFinding[] {
  const worst = [...measured].sort((a, b) => RANK[a.severity] - RANK[b.severity])[0];
  if (!worst) return [...own];
  const said = own.findIndex(aboutTheCheck);
  if (said < 0) return [...measured, ...own];
  return own.map((f, i) =>
    i === said && RANK[worst.severity] < RANK[f.severity] ? { ...f, severity: worst.severity } : f,
  );
}
