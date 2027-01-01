// The words each page carries (lib/i18n/page-words.json) against what its
// browser code can ask for, read from the code itself (scripts/page-words.ts).
// When this fails after a change to a screen, make the list again:
//
//   npm run words:pages

import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { useTranslations } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import {
  DYNAMIC,
  FRAME_FILES,
  LATER,
  browserFiles,
  frameNeeds,
  notSent,
  outermost,
  pageNeeds,
  pretend,
  routeOf,
  sentBy,
  wordsOf,
} from "../../scripts/page-words";
import { AppWords, MoreWords, fetchNeeded } from "../../components/locale/Words";
import en from "../../messages/en.json";
import { namedCatalogue } from "../assistant/name";
import { LOCALES } from "./locales";
import { copyWords, fillIn, joinWords, pickWords } from "./page-words";
import type { Words } from "./page-words";
import list from "./page-words.json";

const english = en as unknown as Words;
const pages = pageNeeds();
const frame = frameNeeds();
const lists = list.pages as Record<string, string[]>;
const REMAKE = "run: npm run words:pages";

describe("every page carries the words it can say", () => {
  it.each(pages.map((p) => [p.page, p] as const))("%s", (_, p) => {
    expect(p.unknown, "a hook whose branch cannot be read: DYNAMIC in the script").toEqual([]);
    expect(notSent(p.words, [...list.always, ...sentBy(lists, p.layouts)]), REMAKE).toEqual([]);
  });

  it("the frame around them has its own, and the rest of it is fetched", () => {
    expect([...frame.always.unknown, ...frame.later.unknown]).toEqual([]);
    expect(notSent(frame.always.words, list.always), REMAKE).toEqual([]);
    expect(notSent(frame.later.words, [...list.always, ...list.later]), REMAKE).toEqual([]);
  });

  it("each folder's layout sends the list of that folder", () => {
    for (const dir of new Set(pages.flatMap((p) => p.layouts))) {
      const file = dir === "app" ? "app/page.tsx" : `${dir}/layout.tsx`;
      expect(readFileSync(file, "utf8"), file).toContain(`<PageWords of="${routeOf(dir)}">`);
      expect(lists[routeOf(dir)], dir).toBeDefined();
    }
  });

  it("every listed path is there in all seven languages", () => {
    const all = [...list.always, ...list.later, ...Object.values(lists).flat()];
    for (const locale of LOCALES) {
      const words = JSON.parse(readFileSync(`messages/${locale}.json`, "utf8")) as Words;
      const gone = all.filter((p) => Object.keys(pickWords(words, [p])).length === 0);
      expect(gone, locale).toEqual([]);
    }
  });
});

describe("the walk sees what it must", () => {
  it("a branch that cannot be read is reported, never passed over", () => {
    pretend("components/made-up.tsx", `"use client"; export const X = (p) => useTr(p.of).tr("a");`);
    expect(wordsOf(["components/made-up.tsx"]).unknown).toEqual([
      "components/made-up.tsx useTr(p.of)",
    ]);
  });

  it("single words, templates, tables and choices; the whole branch once the translator is handed on", () => {
    const used = (body: string) => {
      const file = "components/made-up.tsx";
      pretend(file, `"use client"; const SAID = { a: "ask", b: "more" } as const; ${body}`);
      return wordsOf([file]).words;
    };
    expect(used(`function A() { const t = useTranslations("nav"); return t("ask"); }`)).toEqual([
      "nav.ask",
    ]);
    expect(
      used(`function A(p) { const { tr } = useTr("nav"); return tr(\`item.\${p.x}\`); }`),
    ).toEqual(["nav.item"]);
    expect(
      used(`function A(p) { const t = useTranslations("nav"); return t(SAID[p.x]); }`),
    ).toEqual(["nav.ask", "nav.more"]);
    expect(used(`function A(p) { const { tr } = useTr("nav"); return say(tr); }`)).toEqual(["nav"]);
    expect(used(`function A(p) { const t = useTranslations("nav"); return t(p.x); }`)).toEqual([
      "nav",
    ]);
    // The same short name in two places is two translators.
    expect(
      used(`function A() { const t = useTranslations("nav"); return t("ask"); }
            function B() { const t = useTranslations("common"); return say(t); }`),
    ).toEqual(["common", "nav.ask"]);
    // Over the whole catalogue, given a key from elsewhere: any path written in these files.
    expect(
      used(`const key = (x) => x ? "locale.badCurrency" : "common.unreachable";
            function A(p) { const t = useTranslations(); return t(key(p.x)); }`),
    ).toEqual(["common.unreachable", "locale.badCurrency"]);
  });

  it("a part left out of a list is found missing", () => {
    expect(notSent(["nav.ask", "stop"], ["nav"])).toEqual(["stop"]);
    expect(notSent(["common.roles"], ["common.roles.owner"])).toEqual(["common.roles"]);
    expect(
      notSent(
        ["common.roles"],
        ["common.roles.owner", "common.roles.manager", "common.roles.viewer"],
      ),
    ).toEqual([]);
    expect(outermost(["a.b", "a", "ab.c"])).toEqual(["a", "ab.c"]);
  });

  it("nothing is excused that is no longer there", () => {
    const seen = new Set<string>();
    const files = new Set([
      ...pages.flatMap((p) => browserFiles(p.page)),
      ...FRAME_FILES.flatMap((f) => browserFiles(f, { client: true })),
    ]);
    for (const f of files) {
      const text = readFileSync(f, "utf8");
      for (const d of Object.keys(DYNAMIC))
        if (d.startsWith(`${f} `) && text.length > 0) seen.add(d);
    }
    expect(Object.keys(DYNAMIC).filter((d) => !seen.has(d))).toEqual([]);
  });
});

describe("the frame's later parts are drawn once their words are there", () => {
  it("only these draw them, each behind the wait", () => {
    const drawn = browserFiles(FRAME_FILES[0]!, { client: true, stop: LATER });
    const names = LATER.map((f) => f.slice(f.lastIndexOf("/") + 1, -".tsx".length));
    const by = drawn.filter((f) => {
      const text = readFileSync(f, "utf8");
      return names.some((n) => new RegExp(`(from |import\\()"[./a-z]*/${n}"`).test(text));
    });
    expect(by.sort()).toEqual([
      "components/nav/AppFrame.tsx",
      "components/nav/LexPanel.tsx",
      "components/nav/NoteFab.tsx",
    ]);
    for (const f of by) expect(readFileSync(f, "utf8"), f).toMatch(/<LaterSheet|useWantedWords\(/);
  });

  it("a page takes helpers from the frame's files, never a part that is drawn", () => {
    // The walk from a page stops at those files, so what they draw is not counted for it.
    const files = new Set(pages.flatMap((p) => browserFiles(p.page, { stop: FRAME_FILES })));
    for (const f of files) {
      for (const m of readFileSync(f, "utf8").matchAll(
        /import \{([^}]*)\} from "[./a-z]*\/(?:AppFrame|LexPanel)"/g,
      )) {
        const names = (m[1] ?? "").split(",").map((n) => n.trim());
        for (const n of names.filter(Boolean)) expect(n, f).toMatch(/^(type |[a-z])/);
      }
    }
  });
});

describe("what a new visitor's first pages weigh", () => {
  // The catalogue is about 760,000 characters; each of these carried all of it.
  it.each(["/", "/login", "/signup", "/start", "/intake", "/pricing", "/idea", "/grow", "/check"])(
    "%s",
    (route) => {
      const sent = pickWords(english, [...list.always, ...(lists[route] ?? [])]);
      expect(JSON.stringify(sent).length).toBeLessThan(45_000);
    },
  );
});

describe("the words in the browser", () => {
  const Says = ({ of, word }: { of: string; word: string }) =>
    createElement("p", null, useTranslations(of as "nav")(word as "ask"));
  const shown = (words: Words, more: Words, of: string, word: string) =>
    renderToStaticMarkup(
      createElement(AppWords, {
        locale: "en",
        stamp: "en Lex",
        timeZone: "UTC",
        words,
        children: createElement(MoreWords, {
          words: more,
          children: createElement(Says, { of, word }),
        }),
      }),
    );

  it("a page's own words stand beside the frame's", () => {
    const base = pickWords(english, ["nav.ask"]);
    const more = pickWords(english, ["nav.more", "stop"]);
    expect(shown(base, more, "nav", "ask")).toBe(`<p>${en.nav.ask}</p>`);
    expect(shown(base, more, "nav", "more")).toBe(`<p>${en.nav.more}</p>`);
  });

  it("a word that is not there is left blank, never shown as its key", () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(shown({}, {}, "nav", "ask")).toBe("<p></p>");
    expect(quiet).toHaveBeenCalled();
    quiet.mockRestore();
  });

  it("picking and joining leave the catalogue itself alone", () => {
    const before = JSON.stringify(english.nav);
    const both = joinWords(pickWords(english, ["nav.ask"]), pickWords(english, ["nav.more"]));
    expect(both).toEqual({ nav: { ask: en.nav.ask, more: en.nav.more } });
    expect(pickWords(english, ["nav.ask", "nav"]).nav).toEqual(en.nav);
    expect(pickWords(english, ["no.such", "nav.ask.deeper"])).toEqual({ nav: {} });
    expect(JSON.stringify(english.nav)).toBe(before);
  });

  it("filling in adds what is missing in place and changes nothing that is there", () => {
    const own = pickWords({ nav: { ask: "Ask Nova" } }, ["nav.ask"]);
    const nav = own.nav;
    expect(fillIn(own, english)).toBe(own);
    // The same branch, so a translator made over it finds the new words and stays itself.
    expect(own.nav).toBe(nav);
    expect(own.nav).toMatchObject({ ask: "Ask Nova", more: en.nav.more });
    expect(own.stop).toEqual(en.stop);
    expect(own.stop).not.toBe(english.stop);
    expect(copyWords(english)).toEqual(english);
  });

  it("the late words are fetched once for a language, and again after a switch", () => {
    const hu = { stamp: "hu" };
    expect(fetchNeeded("en", null, null)).toBe(true);
    expect(fetchNeeded("en", null, { stamp: "en" })).toBe(false);
    expect(fetchNeeded("en", { stamp: "en" }, null)).toBe(false);
    // Switched while the first was on its way, or after a try for the new one failed.
    expect(fetchNeeded("en", null, hu)).toBe(true);
    expect(fetchNeeded("en", hu, null)).toBe(true);
  });

  it("the business's own name for Lex is in what is picked", () => {
    const named = namedCatalogue(english, "Nova", "en");
    expect(JSON.stringify(pickWords(named, list.always))).toContain("Ask Nova");
  });
});
