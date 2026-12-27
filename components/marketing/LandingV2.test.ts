// The hero tour as the server draws it (specs/ux-spec-v1.md §7.1b): what the
// plan and its approval say in every language, before any motion has run.

import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import { LOCALES, type AppLocale } from "../../lib/i18n/locales";
import { V2, mugLeaves_minor, salesToCover } from "../../lib/marketing/landing-v2";
import type { ShownRate } from "../../lib/fx/shown";
import { LandingV2 } from "./LandingV2";
import { TOUR_START } from "./landing-v2-motion";

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({ push: () => undefined, refresh: () => undefined }),
}));

const catalogue = (l: string) => JSON.parse(readFileSync(`messages/${l}.json`, "utf8"));
const page = (l: AppLocale, rate: ShownRate | null = null): string =>
  renderToStaticMarkup(
    createElement(NextIntlClientProvider, {
      locale: l,
      messages: catalogue(l),
      timeZone: "UTC",
      children: createElement(LandingV2, {
        prices: { report: { amount_minor: 1, currency: "EUR" } },
        rate,
      }),
    }),
  );
/** One tour screen's markup, up to the next screen or the tour's pointer. */
const screen = (html: string, step: string): string =>
  (html.split(`id="lx-step-${step}"`)[1] ?? "").split(/role="tabpanel"|data-m="tourCur"/)[0] ?? "";
const words = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ");

/** Each language's words for shipping, and for the break-even point the plan must not claim. */
const SHIPPING: Record<string, RegExp> = {
  en: /shipping/,
  "de-DE": /Versand/,
  "es-ES": /envío/,
  "fr-FR": /livraison/,
  "hu-HU": /szállítás/,
  "ru-RU": /доставк/,
  "zh-Hans": /运费/,
};
const BREAK_EVEN =
  /break-?even|Gewinnschwelle|punto de equilibrio|seuil de rentabilité|fedezeti pont|безубыточност|盈亏平衡/i;

describe.each(LOCALES)("the tour's plan in %s", (l) => {
  const html = page(l);
  const t = catalogue(l).landingV2;

  it("says its amounts are before shipping, and never calls them break-even", () => {
    const plan = words(screen(html, "plan"));
    expect(plan).toMatch(SHIPPING[l] ?? /^$/);
    expect(plan).not.toMatch(BREAK_EVEN);
  });

  it("says how many days of the ad the sales would pay for", () => {
    expect(t.plan.needed).toContain("{days}");
    expect(words(screen(html, "plan"))).toMatch(new RegExp(`(^|\\D)${V2.ad.days}\\D`));
  });

  it("puts the outcomes under what they depend on: the yes", () => {
    const yes = words(screen(html, "yes"));
    expect(yes).toContain(t.decide.ifApprove);
    expect(yes.indexOf(t.decide.ifApprove)).toBeLessThan(yes.indexOf(t.decide.paused));
  });

  it("writes the yes on the button, which a keyboard reaches, and not over the plan", () => {
    const yes = screen(html, "yes");
    const button = yes.match(/<button[^>]*data-m="tourBtn"[^>]*>[\s\S]*?<\/button>/)?.[0] ?? "";
    expect(button).toContain(t.decide.stamp);
    expect(button).not.toContain("tabindex");
    expect(yes).not.toContain('class="stamp"');
  });
});

describe("the free-check demo's money", () => {
  const RATE: ShownRate = { currency: "HUF", date: "2026-12-23", per_eur: "384.52" };
  const demo = (html: string) =>
    (html.split('id="s8"')[1] ?? "").split("</section>")[0]!.replace(/\s/g, " ");

  it("is forints for a Hungarian reader, at the stored rate, which it names", () => {
    const shown = demo(page("hu-HU", RATE));
    // €25,000, a third of it, and Eurostat's €13,217, each × 384.52
    for (const amount of ["9 610 000 Ft", "3 200 000 Ft", "5 080 000 Ft"]) {
      expect(shown).toContain(amount);
    }
    expect(shown).not.toMatch(/EUR|€/);
    expect(shown).toContain("Európai Központi Bank");
  });

  it("stays in euros without a rate, and in every other language", () => {
    expect(demo(page("hu-HU"))).not.toMatch(/ Ft|Európai Központi Bank/);
    expect(demo(page("en"))).toContain("€25,000");
  });
});

describe("the tour before its motion", () => {
  const css = readFileSync("app/landing-v2.css", "utf8");
  const rule = (selector: string) => css.split(`\n${selector} {`)[1]?.split("}")[0] ?? "";

  it("has the diagnosis open, and stands it up if no script ever comes", () => {
    const tabs = [...page("en").matchAll(/<button[^>]*role="tab"[^>]*>/g)].map(([b]) => b);
    expect(tabs.map((b) => b.includes('aria-selected="true"'))).toEqual(
      tabs.map((_, i) => i === TOUR_START),
    );
    expect(page("en")).toContain(
      `data-m="tourScr">${catalogue("en").landingV2.tour.tab.diagnosis}<`,
    );
    expect(rule(".lx:not(.js) .scene.diag")).toContain("lx-stand");
  });

  it("gives the plan's figure room for every digit it counts up to", () => {
    const digits = String(salesToCover(V2.ad.spent_minor, mugLeaves_minor())).length;
    const room = Number(rule(".lx .cover-n").match(/min-width: calc\((\d)ch/)?.[1] ?? 0);
    expect(room).toBeGreaterThanOrEqual(digits);
  });
});
