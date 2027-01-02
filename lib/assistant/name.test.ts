import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import de from "../../messages/de-DE.json";
import en from "../../messages/en.json";
import es from "../../messages/es-ES.json";
import fr from "../../messages/fr-FR.json";
import hu from "../../messages/hu-HU.json";
import ru from "../../messages/ru-RU.json";
import zh from "../../messages/zh-Hans.json";
import type { AppLocale } from "../i18n/locales";
import { trFor } from "../i18n/server-tr";
import { moduleWords } from "../watch/words";
import { NAME_MAX, named, namedCatalogue, namedScreens, parseAssistantName } from "./name";

// The owner's own name for Lex (TASKS-TEDI 97).

const ALL: Record<AppLocale, unknown> = {
  en,
  "hu-HU": hu,
  "de-DE": de,
  "es-ES": es,
  "fr-FR": fr,
  "ru-RU": ru,
  "zh-Hans": zh,
};

function sentences(tree: unknown, path = ""): [string, string][] {
  if (typeof tree === "string") return [[path, tree]];
  return Object.entries(tree as Record<string, unknown>).flatMap(([k, v]) =>
    sentences(v, path ? `${path}.${k}` : k),
  );
}

describe("what a name may be", () => {
  it.each(["Max", "Anna Mária", "Jean-Luc", "Ödön", "Анна", "小明", "Lexi"])("takes %s", (name) => {
    expect(parseAssistantName(name)).toEqual({ ok: true, name });
  });

  it("tidies the spaces, and keeps an accent typed in two parts as one", () => {
    expect(parseAssistantName("  Anna   Mária ")).toEqual({ ok: true, name: "Anna Mária" });
    expect(parseAssistantName("Ma\u0301ria")).toEqual({ ok: true, name: "Mária" });
  });

  it.each(["", "   ", "Lex", "lex", "LEX"])("reads %j as Lex again", (raw) => {
    expect(parseAssistantName(raw)).toEqual({ ok: true, name: null });
  });

  it("refuses what is too long, not letters, or the product's own name", () => {
    expect(parseAssistantName("a".repeat(NAME_MAX))).toMatchObject({ ok: true });
    expect(parseAssistantName("a".repeat(NAME_MAX + 1))).toEqual({ ok: false, why: "long" });
    for (const raw of ["{name}", "<b>Max", "Max 2", "Max.", "D'Arcy", "a b c d", 7])
      expect(parseAssistantName(raw), String(raw)).toEqual({ ok: false, why: "letters" });
    for (const raw of [
      "ScaleX",
      "Scale-X",
      "ScaleX AI",
      "My ScaleX",
      "Ｓcalex",
      "Lex Luthor",
      "Anna-Lex",
    ])
      expect(parseAssistantName(raw), raw).toEqual({ ok: false, why: "reserved" });
    for (const raw of ["\u0301", "\u3164", "\u115f"])
      expect(parseAssistantName(raw), raw).toEqual({ ok: false, why: "letters" });
    expect(parseAssistantName("Alex")).toEqual({ ok: true, name: "Alex" });
  });
});

describe("the name in a sentence", () => {
  it("replaces Lex as a whole word only", () => {
    expect(named("Ask Lex. Lexington, Alex and Lex's plan", "Max", "en")).toBe(
      "Ask Max. Lexington, Alex and Max's plan",
    );
    expect(named("<b>Lex</b> knows {name}", "Lexi", "en")).toBe("<b>Lexi</b> knows {name}");
  });

  it("puts right the word beside it, in the language's own way", () => {
    expect(named("Le travail de Lex, que Lex fait", "Anna", "fr-FR")).toBe(
      "Le travail d’Anna, qu’Anna fait",
    );
    expect(named("Le travail de Lex", "Max", "fr-FR")).toBe("Le travail de Max");
    expect(named("usted y Lex", "Irene", "es-ES")).toBe("usted e Irene");
    expect(named("Amit a Lex javasol. A Lex dolgozik.", "Anna", "hu-HU")).toBe(
      "Amit az Anna javasol. Az Anna dolgozik.",
    );
    expect(named("Amit a Lex javasol", "Máté", "hu-HU")).toBe("Amit a Máté javasol");
    expect(named("kapcsolja be a „Lex dolgozik” sort", "Ödön", "hu-HU")).toBe(
      "kapcsolja be az „Ödön dolgozik” sort",
    );
    expect(named("问 Lex 一下", "小明", "zh-Hans")).toBe("问小明一下");
    expect(named("问 Lex 一下", "Max", "zh-Hans")).toBe("问 Max 一下");
  });
});

describe("the whole catalogue", () => {
  it.each(Object.keys(ALL) as AppLocale[])("says the new name everywhere, in %s", (locale) => {
    const before = new Map(sentences(ALL[locale]));
    const after = sentences(namedCatalogue(ALL[locale], "Anna", locale));
    expect(after.length).toBe(before.size);
    const left = after.filter(([, s]) => /Lex/u.test(s)).map(([k]) => k);
    // The privacy page's sentence on Lex stands as the owner approved it, for every reader.
    expect(left.filter((k) => k !== "legal.privacy.lexClips")).toEqual([]);
    const changed = after.filter(([k, s]) => before.get(k) !== s);
    expect(changed.length).toBeGreaterThan(70);
    // Nothing but the name's own place moves: the same placeholders, in the same order.
    for (const [k, s] of changed)
      expect(s.match(/[{}<>]/gu), k).toEqual(before.get(k)!.match(/[{}<>]/gu));
  });

  it("is the catalogue itself while the name is Lex", () => {
    expect(namedCatalogue(en, "Lex", "en")).toBe(en);
  });

  // A sentence that bends the name, or says "he" of it, fits Lex and not the next name.
  it.each([
    ["hu-HU", /(?<!\p{L})Lex[-\p{L}]/u],
    ["de-DE", /(?<!\p{L})Lex(?:[’']|s(?!\p{L}))/u],
    [
      "ru-RU",
      /(?<!\p{L})(?:с|к|у|о|об|от|для|без|через) Lex(?!\p{L})|(?<!\p{L})Lex (?:не |уже |ещё )?\p{L}+(?:л|лся)(?!\p{L})/iu,
    ],
  ] as const)("never bends the name in %s", (locale, bent) => {
    const wrong = sentences(ALL[locale])
      .filter(([, s]) => bent.test(s))
      .map(([k, s]) => `${k}: ${s}`);
    expect(wrong).toEqual([]);
  });

  it("renames the screens in an answer, and never a customer called Lex", () => {
    expect(
      namedScreens("Lex Weber ordered twice. See How Lex works.", ["How Lex works"], "Anna", "en"),
    ).toBe("Lex Weber ordered twice. See How Anna works.");
    expect(namedScreens("See How Lex works.", ["How Lex works"], "Lex", "en")).toBe(
      "See How Lex works.",
    );
  });

  it("says the new name in the module line the server sends in English", () => {
    const why = "Analytics stays on: it is how Lex sees your business.";
    const tr = createTranslator({
      locale: "en",
      messages: namedCatalogue(en, "Max", "en"),
      namespace: "watchWords",
    });
    expect(moduleWords(why, { locale: "en", tr: tr as never })).toBe(why.replace("Lex", "Max"));
  });

  it("reaches the words a page builds on the server, in English too", () => {
    expect(trFor("en", "nav", "Max")("item.mode")).toBe("How Max works");
    expect(trFor("hu-HU", "nav", "Max")("item.mode")).toContain("Max");
    expect(trFor("en", "nav")("item.mode")).toBe("How Lex works");
  });
});
