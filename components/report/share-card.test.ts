// The share screen says, before a link is made, that a finding can quote the
// owner, and points to the findings (TASKS-TEDI 187), in every language.

import { NextIntlClientProvider } from "next-intl";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import de from "@/messages/de-DE.json";
import en from "@/messages/en.json";
import es from "@/messages/es-ES.json";
import fr from "@/messages/fr-FR.json";
import hu from "@/messages/hu-HU.json";
import ru from "@/messages/ru-RU.json";
import zh from "@/messages/zh-Hans.json";
import { ShareCard } from "./ShareCard";

const FILES = {
  en,
  "de-DE": de,
  "es-ES": es,
  "fr-FR": fr,
  "hu-HU": hu,
  "ru-RU": ru,
  "zh-Hans": zh,
};

describe("what is said before a link is made", () => {
  it("is that the findings can quote them, with the way to read them first", () => {
    for (const [locale, messages] of Object.entries(FILES)) {
      const say = messages.report.share;
      const out = renderToStaticMarkup(
        createElement(NextIntlClientProvider, {
          ...{ locale: locale as "en", messages: messages as typeof en },
          children: createElement(ShareCard),
        }),
      );
      expect(out, locale).toContain('href="#rq-findings"');
      expect(out.indexOf(say.readFirst), locale).toBeGreaterThan(-1);
      expect(out.indexOf(say.readFirst), locale).toBeLessThan(out.indexOf("<button"));
    }
  });

  it("is said of no other language's file, nor left in English", () => {
    const said = Object.values(FILES).map((m) => m.report.share.quotes);
    expect(new Set(said).size).toBe(said.length);
  });
});
