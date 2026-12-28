// The first day's screen, drawn with the four fixture businesses in every
// language: every word is there, nothing is said twice, every button leads somewhere.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { IntlError } from "next-intl";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import de from "../../messages/de-DE.json";
import en from "../../messages/en.json";
import es from "../../messages/es-ES.json";
import fr from "../../messages/fr-FR.json";
import hu from "../../messages/hu-HU.json";
import ru from "../../messages/ru-RU.json";
import zh from "../../messages/zh-Hans.json";
import type { FirstDay } from "../../lib/home/first-day";
import { barelyAnswered, firstDayFixtures } from "../../lib/home/first-day.fixtures";
import { moneyMayLead } from "../../lib/home/home-start";
import type { AppLocale } from "../../lib/i18n/locales";
import { FirstDayConnect, FirstDayReady, FirstDayTop } from "./FirstDay";

const WORDS = {
  en,
  "hu-HU": hu,
  "de-DE": de,
  "es-ES": es,
  "fr-FR": fr,
  "ru-RU": ru,
  "zh-Hans": zh,
} as unknown as Record<AppLocale, typeof en>;

function page(day: FirstDay, locale: AppLocale = "en", needs = false, moneyLeads = false) {
  const errors: IntlError[] = [];
  const html = renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      {
        locale,
        messages: WORDS[locale],
        timeZone: "UTC",
        onError: (e: IntlError) => void errors.push(e),
      } as never,
      createElement(FirstDayTop, { day, figure: null, moneyLeads }),
      createElement(FirstDayReady, { day, under: { needs, plan: needs } }),
      createElement(FirstDayConnect, { day }),
    ),
  );
  return { html, errors, words: html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ") };
}
const times = (text: string, part: string) => text.split(part).length - 1;

describe("Home on the first day", () => {
  it("has every word in every language, for full answers and for hardly any", () => {
    for (const locale of Object.keys(WORDS) as AppLocale[]) {
      const all = { ...firstDayFixtures(locale), barely: barelyAnswered(locale) };
      for (const [name, day] of Object.entries(all)) {
        const { errors, html } = page(day, locale);
        expect(errors, `${locale} ${name}`).toEqual([]);
        expect(html, `${locale} ${name}`).not.toMatch(/home\.firstDay|NaN|undefined/);
      }
    }
  });

  // v1 build spec §6.2 and §6.6: no money figure leads under grade B, in any language.
  it("leads with the finding, not its range, at a grade that does not allow it", () => {
    for (const locale of Object.keys(WORDS) as AppLocale[])
      for (const [name, day] of Object.entries(firstDayFixtures(locale))) {
        const { html } = page(day, locale, false, moneyMayLead("D"));
        expect(html, `${locale} ${name}`).not.toContain("fd-fig-val");
        const title = /<h1[^>]*>(.*?)<\/h1>/.exec(html)![1]!;
        expect(title, `${locale} ${name}`).not.toMatch(/[€$£¥]|EUR|GBP|HUF|Ft/);
      }
    // The range is still said, at the size of a line.
    expect(page(firstDayFixtures().gym).words).toContain("an estimated £77 to £764 more a month");
  });

  it("prints the range large at a grade that allows it, and says it once", () => {
    const { words, html } = page(firstDayFixtures().gym, "en", false, moneyMayLead("B"));
    expect(words).toContain("Northgate Gym covers 94% of its bills");
    expect(times(words, "£764")).toBe(1);
    expect(times(html, "fd-fig-val")).toBe(1);
    expect(times(html, "<h1")).toBe(1);
    expect(times(html, 'home-btn fd-go"')).toBe(1);
  });

  it("asks where an answer is missing, and draws no empty chart", () => {
    const { html } = page(barelyAnswered());
    expect(html).not.toContain("fd-bar");
    expect(html).not.toContain("fd-fig-val");
    expect(html).toContain("/intake?ask=");
  });

  it("counts only the rows it shows", () => {
    // The gym has a decision waiting: that is answered under Needs you, not listed here.
    const { gym } = firstDayFixtures();
    const listed = gym.items.find((i) => i.key === "ready")!.ready;
    expect(listed.map((r) => r.key)).toContain("decision");
    expect(page(gym).words).toContain(`Lex has ${listed.length - 1} things ready for you`);
  });

  it("gives every button a screen of the app", () => {
    for (const day of Object.values(firstDayFixtures()))
      for (const [, href] of page(day).html.matchAll(/href="([^"]*)"/g))
        expect(href).toMatch(/^\/[a-z]/);
  });
});
