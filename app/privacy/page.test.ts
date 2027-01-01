// The privacy page names the posting service before it is open to everyone
// (TASKS-TEDI 182): who it is, what it gets, and how to end it, in every language.

import { createTranslator } from "next-intl";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import de from "../../messages/de-DE.json";
import en from "../../messages/en.json";
import es from "../../messages/es-ES.json";
import fr from "../../messages/fr-FR.json";
import hu from "../../messages/hu-HU.json";
import ru from "../../messages/ru-RU.json";
import zh from "../../messages/zh-Hans.json";

type Locale = Parameters<typeof createTranslator>[0]["locale"];
const now = vi.hoisted(() => ({ locale: "en", messages: {} as unknown }));
vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({
      locale: now.locale as Locale,
      messages: now.messages as never,
      namespace: namespace as never,
      onError: (error) => {
        throw error;
      },
    }),
}));
// The frame around the facts isn't what is tested here.
vi.mock("../../components/auth/LegalPlaceholder", () => ({
  LegalPlaceholder: ({ facts }: { facts?: ReactElement }) => facts ?? null,
}));

const { default: PrivacyPage } = await import("./page");
const page = async (locale: string, messages: unknown) => {
  now.locale = locale;
  now.messages = messages;
  return renderToStaticMarkup(await PrivacyPage());
};

const ALL = { en, "de-DE": de, "es-ES": es, "fr-FR": fr, "hu-HU": hu, "ru-RU": ru, "zh-Hans": zh };

describe("/privacy on the posting service", () => {
  it.each(Object.entries(ALL))("names it, and the three platforms, in %s", async (locale, m) => {
    const html = await page(locale, m);
    for (const name of ["ZERNIO SOFTWARE SL", "Instagram", "Facebook", "TikTok"]) {
      expect(html).toContain(name);
    }
    expect(html).toContain('href="https://zernio.com/privacy-policy"');
    expect(html).toContain('href="https://zernio.com/subprocessors"');
  });

  it("says what it gets, only if one is connected through it, and how to end it", async () => {
    const html = await page("en", en);
    expect(html).toMatch(/If you connect one of these through our posting service/);
    expect(html).toMatch(/pictures and videos you approve/);
    expect(html).toMatch(/figures/);
    expect(html).toMatch(/press Disconnect/);
  });

  it("a language without those words isn't passed over in silence", async () => {
    const privacy: Record<string, string> = { ...en.legal.privacy };
    delete privacy.postingWho;
    const missing = { ...en, legal: { ...en.legal, privacy } };
    await expect(page("en", missing)).rejects.toThrow(/postingWho/);
  });
});
