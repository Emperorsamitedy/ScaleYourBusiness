// The last website check stays on /site (TASKS-TEDI 89): the tiles, the tabs
// and the sheet read one check, a newer one is the only thing that replaces
// it, and no tile says "not checked" about a check that ran. And the
// priorities' colours can be read (90).

import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LOCALES } from "../../lib/i18n/locales";
import { localeTr } from "../../lib/i18n/request-tr";
import { englishTr } from "../../lib/i18n/tr";
import type { SiteAuditView } from "../../lib/site/audit/view";
import { Glance, tabAt } from "./SiteScreen";
import type { SiteAudit } from "./SiteScreen";
import { newestAudit, phoneSpeed } from "./site-view";

const audit = (over: object = {}): SiteAuditView =>
  ({
    id: "a",
    ran_at: "2026-12-26T10:00:00.000Z",
    pages: [],
    path: { clicks: 3, steps: [], notes: [] },
    broken: [],
    findings: [],
    page_reads: 23,
    ...over,
  }) as unknown as SiteAuditView;

const page = (lcp: number | null) => ({ mobile: { field: null, lab: { lcp_ms: lcp } } });
const slow = (strategy: "mobile" | "desktop", value: number) => ({
  code: "lcp_slow",
  page_url: "https://shop.example/",
  euro: { computed: false, why: "" },
  evidence: { metric: "lcp_ms", unit: "ms", value, strategy, basis: "lab" },
});

const tiles = (
  measured: SiteAuditView | null,
  tr = englishTr("site"),
  looked: SiteAudit | null = null,
  pending: Parameters<typeof Glance>[0]["pending"] = [],
) =>
  renderToStaticMarkup(
    createElement(Glance, {
      measured,
      audit: looked,
      pending,
      onOpen: () => undefined,
      tr,
      locale: "en",
    }),
  );

describe("the last check", () => {
  it("is replaced by a newer one only", () => {
    const old = audit();
    const later = audit({ id: "b", ran_at: "2026-12-27T10:00:00.000Z" });
    expect(newestAudit(null, null)).toBeNull();
    expect(newestAudit(old, null)).toBe(old);
    expect(newestAudit(null, old)).toBe(old);
    expect(newestAudit(old, later)).toBe(later);
    expect(newestAudit(later, old)).toBe(later);
  });

  it("is held by the screen, not by the sheet that goes away with its tab", () => {
    const sheet = readFileSync("components/site/SiteAuditSheet.tsx", "utf8");
    const screen = readFileSync("components/site/SiteScreen.tsx", "utf8");
    expect(sheet).not.toContain("useState");
    // Read again whenever the page opens, so a page the browser kept is brought up to date.
    expect(screen).toContain('Promise.all([fetch("/api/site").catch(() => null), storedAudit()])');
    // The page's own copy is used only to find the newest one.
    expect(screen.match(/served\.audit/g)).toHaveLength(1);
  });
});

describe("the tiles", () => {
  it("say it isn't checked only when no check ran", async () => {
    for (const locale of LOCALES) {
      const tr = await localeTr(locale, "site");
      expect(tiles(null, tr), locale).toContain(tr("glance.notMeasured"));
      for (const a of [
        audit(),
        audit({ pages: [page(1200)] }),
        audit({ findings: [slow("mobile", 4300)] }),
      ]) {
        expect(tiles(a, tr), locale).not.toContain(tr("glance.notMeasured"));
      }
    }
  });

  it('never say "not checked yet" under a heading that names the day of the words check', () => {
    const looked = { checked_at: "2026-12-26T10:00:00.000Z", pages: [], notes: [], unreadable: [] };
    const out = tiles(null, englishTr("site"), looked);
    expect(out).not.toContain("Not checked yet");
    expect(out.match(/Not measured/g)).toHaveLength(2);
  });

  it("each open what they name, unless nothing was read yet", () => {
    const looked = { checked_at: "2026-12-26T10:00:00.000Z", pages: [], notes: [], unreadable: [] };
    const waiting = [{ id: "p1" }] as unknown as Parameters<typeof Glance>[0]["pending"];
    const opens = (out: string) => out.match(/st-tile-go/g)?.length ?? 0;
    expect(opens(tiles(null))).toBe(0);
    expect(opens(tiles(audit()))).toBe(2);
    expect(opens(tiles(audit(), englishTr("site"), looked, waiting))).toBe(4);
    // Each is a link to that tab, so a middle click opens it beside this one.
    expect(tiles(audit())).toContain('href="/site?tab=measured&amp;focus=st-tab-measured"');
    // The tab it opens may be the open one already, so the press also goes there.
    expect(readFileSync("components/site/SiteScreen.tsx", "utf8")).toContain(
      'scrollIntoView({ block: "start" })',
    );
  });

  it("open the tab their address names, while the page has it", () => {
    const has = { changes: ["p1"], audit: false };
    expect(tabAt("measured", has)).toEqual({ kind: "measured" });
    expect(tabAt("p1", has)).toEqual({ kind: "change", id: "p1" });
    expect(tabAt("audit", { ...has, audit: true })).toEqual({ kind: "audit" });
    // No words check to show, a change that is gone, or nothing asked: the usual tab.
    for (const asked of ["audit", "p2", null]) expect(tabAt(asked, has)).toBeNull();
  });

  it("call the site quick only when its speed on a phone was measured", () => {
    expect(phoneSpeed(audit())).toBe("unmeasured");
    expect(phoneSpeed(audit({ pages: [page(null), { mobile: null }] }))).toBe("unmeasured");
    expect(phoneSpeed(audit({ pages: [page(1200)] }))).toBe("quick");
    expect(tiles(audit())).toContain("Not measured");
    expect(tiles(audit())).not.toContain("Quick");
    expect(tiles(audit({ pages: [page(1200)] }))).toContain("Quick");
  });

  it("name the slowest page on a phone, never a computer's figure", () => {
    const worst = slow("mobile", 5200);
    expect(phoneSpeed(audit({ findings: [slow("mobile", 4300), worst] as never }))).toBe(worst);
    expect(phoneSpeed(audit({ pages: [page(1200)], findings: [slow("desktop", 9000)] }))).toBe(
      "quick",
    );
  });
});

describe("the priorities' colours", () => {
  const css = readFileSync("app/site.css", "utf8");
  const tokens = readFileSync("app/sheet.css", "utf8");
  const colour = (value: string): string => {
    const token = /^var\(--([a-z0-9-]+)\)$/.exec(value)?.[1];
    return token ? (new RegExp(`--${token}: (#[0-9a-f]{6});`).exec(tokens)?.[1] ?? "") : value;
  };
  const light = (hex: string): number => {
    const [r, g, b] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };

  it.each(["first", "worth", "small"])("%s reads at 4.5:1 or better", (prio) => {
    const rule = css.split(`.st-prio.${prio} {`)[1]?.split("}")[0] ?? "";
    const back = light(colour(/background: ([^;]+);/.exec(rule)?.[1] ?? ""));
    const ink = light(colour(/(?:^|\s)color: ([^;]+);/.exec(rule)?.[1] ?? ""));
    const ratio = (Math.max(back, ink) + 0.05) / (Math.min(back, ink) + 0.05);
    expect(ratio).toBeGreaterThanOrEqual(4.5);
  });
});
