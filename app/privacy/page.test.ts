// The privacy page names the posting service before it is open to everyone
// (TASKS-TEDI 182): who it is, what it gets, and how to end it, in every language.

import { createTranslator } from "next-intl";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { SOCIAL_KEEP } from "../../lib/social/keep";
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

  // TASKS-TEDI 191: what people write is read too, kept for a time, and erased on request.
  const WORDS: Record<keyof typeof ALL, [comments: string, messages: string, erase: string]> = {
    en: ["comments", "messages", "erased"],
    "de-DE": ["Kommentare", "Nachrichten", "gelöscht"],
    "es-ES": ["comentarios", "mensajes", "borrar"],
    "fr-FR": ["commentaires", "messages", "effacée"],
    "hu-HU": ["hozzászólás", "üzenet", "törölhetők"],
    "ru-RU": ["комментарии", "сообщения", "удалить"],
    "zh-Hans": ["评论", "消息", "删除"],
  };
  const KEPT: Record<keyof typeof ALL, [goes: string, stays: string, age: string, city: string]> = {
    en: ["deleted after {gone} days", "stay in ScaleX", "age", "city"],
    "de-DE": ["nach {gone} Tagen gelöscht", "bleiben in ScaleX", "Alter", "Stadt"],
    "es-ES": ["se borran a los {gone} días", "se quedan en ScaleX", "edad", "ciudad"],
    "fr-FR": ["supprimés après {gone} jours", "restent dans ScaleX", "âge", "ville"],
    "hu-HU": ["{gone} nap múlva törlődnek", "a ScaleX-ben maradnak", "életkor", "város"],
    "ru-RU": ["удаляются через {gone} дней", "остаются в ScaleX", "возраст", "город"],
    "zh-Hans": ["会在 {gone} 天后删除", "留在 ScaleX 中", "年龄", "城市"],
  };
  const ALL_OR_WITHIN = [
    "all of it goes",
    "wird alles",
    "todo se borra",
    "tout est supprimé",
    "mindez",
    "всё удаляется",
    "所有这些",
  ];
  it.each(Object.entries(ALL))(
    "names comments, messages, how long they stay and the erasing, in %s",
    async (locale, m) => {
      const html = await page(locale, m);
      for (const word of WORDS[locale as keyof typeof ALL]) expect(html).toContain(word);
      for (const days of [SOCIAL_KEEP.messages, SOCIAL_KEEP.comments, SOCIAL_KEEP.set_aside]) {
        expect(html).toContain(String(days));
      }
      expect(html).toContain(m.legal.privacy.writersHead);
    },
  );

  it.each(Object.entries(ALL))(
    "says what goes after disconnecting and what stays, and what is read of who follows, in %s",
    async (locale, m) => {
      // Only people's words go, once the days are over: never "all of it", never "within".
      const [goes, stays, age, city] = KEPT[locale as keyof typeof ALL];
      const keep = m.legal.privacy.postingKeep;
      expect(keep).toContain(goes);
      expect(keep).toContain(stays);
      for (const word of ALL_OR_WITHIN) expect(keep).not.toContain(word);
      const html = await page(locale, m);
      expect(html).toContain(String(SOCIAL_KEEP.disconnected));
      for (const word of [age, city]) expect(html).toContain(word);
    },
  );

  it("a language without the words on erasing fails", async () => {
    const privacy: Record<string, string> = { ...en.legal.privacy };
    delete privacy.postingErase;
    const missing = { ...en, legal: { ...en.legal, privacy } };
    await expect(page("en", missing)).rejects.toThrow(/postingErase/);
  });

  it("a language without those words isn't passed over in silence", async () => {
    const privacy: Record<string, string> = { ...en.legal.privacy };
    delete privacy.postingWho;
    const missing = { ...en, legal: { ...en.legal, privacy } };
    await expect(page("en", missing)).rejects.toThrow(/postingWho/);
  });
});
