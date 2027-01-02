// What an opened row says of a connection through the posting service, and
// when it has all it can have — TASKS-TEDI 191, in every language.

import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import type { Areas } from "../../lib/social/areas";
import { areasFor, moreAreas } from "../../lib/social/areas";
import type { AppLocale } from "../../lib/i18n/locales";
import type { PostingCard } from "../../lib/execution/posting-service-login";
import type { AccountReading } from "../../lib/social/reading";
import de from "../../messages/de-DE.json";
import en from "../../messages/en.json";
import es from "../../messages/es-ES.json";
import fr from "../../messages/fr-FR.json";
import hu from "../../messages/hu-HU.json";
import ru from "../../messages/ru-RU.json";
import zh from "../../messages/zh-Hans.json";
import { accessGiven, askedBeside, givenLines, leftOut, newestRead } from "./given";
import type { CnTr } from "./words";

const ALL: Record<AppLocale, unknown> = {
  en,
  "de-DE": de,
  "es-ES": es,
  "fr-FR": fr,
  "hu-HU": hu,
  "ru-RU": ru,
  "zh-Hans": zh,
};
const LOCALES = Object.keys(ALL) as AppLocale[];
const tr = (locale: AppLocale): CnTr =>
  createTranslator({
    locale,
    messages: ALL[locale] as never,
    namespace: "connections.posting" as never,
    onError: (error) => {
      throw error;
    },
  }) as unknown as CnTr;

const NOW = Date.parse("2027-01-10T12:00:00Z");
const EVERYTHING: Areas = {
  posting: "granted",
  analytics: "granted",
  comments: "granted",
  messaging: "granted",
};
const READING: AccountReading = {
  history: "done",
  posts_from: "2026-02-03",
  followers_from: "2027-01-01",
  no_messages: false,
  answers: "on_yes",
};
type Platform = PostingCard["platform"];
/** A card as the server builds it, for a business in an EU country. */
const of = (
  platform: Platform,
  areas: Partial<Areas> | null,
  reading: Partial<AccountReading> = {},
  testStore = false,
) => {
  const who = { country: "HU", testStore };
  const given = areas === null ? null : { ...EVERYTHING, ...areas };
  const gain = given === null ? [] : moreAreas(platform, who, given);
  return {
    platform,
    areas: given,
    areas_read_at: "2027-01-10T04:50:00Z",
    can_ask: areasFor(platform, { ...who, more: true }),
    more: gain.length === 0 ? null : { areas: gain, consent: [] },
    reading: { ...READING, ...reading },
    last_read: null,
    last_read_at: "2027-01-10T04:50:00Z",
  } satisfies Partial<PostingCard>;
};
const TIKTOK = { comments: "not_requested", messaging: "not_requested" } as const;
const said = (card: ReturnType<typeof of>, locale: AppLocale = "en") =>
  Object.fromEntries(givenLines(card, tr(locale), locale, NOW).map((l) => [l.part, l.text]));

describe("how much was given (the row's own words)", () => {
  it("all of what ScaleX can ask for there is the highest", () => {
    expect(accessGiven(of("instagram", {}))).toBe("all");
    expect(accessGiven(of("facebook", {}))).toBe("all");
  });

  it("one part left out or never asked for is not", () => {
    for (const state of ["missing", "not_requested"] as const) {
      expect(accessGiven(of("instagram", { messaging: state })), state).toBe("part");
      expect(accessGiven(of("facebook", { comments: state })), state).toBe("part");
    }
  });

  it("a part that isn't known, or an account not read yet, is neither", () => {
    expect(accessGiven(of("instagram", { comments: "unknown" }))).toBeNull();
    expect(accessGiven(of("instagram", null))).toBeNull();
    // Nobody can sign in here now, so nothing can be given either.
    expect(accessGiven({ ...of("instagram", { comments: "missing" }), more: null })).toBeNull();
    expect(accessGiven({ ...of("instagram", {}), can_ask: [] })).toBeNull();
  });

  it("given at a sign-in and not read since: not called all of it, and what was left out is", () => {
    const unread = (areas: Partial<Areas>) => ({ ...of("instagram", areas), areas_read_at: null });
    expect(accessGiven(unread({}))).toBeNull();
    // A refusal the platform named itself is known at once.
    expect(accessGiven(unread({ messaging: "missing" }))).toBe("part");
  });

  it("TikTok is measured by what may be asked for: a real business has all, a test store doesn't", () => {
    expect(accessGiven(of("tiktok", TIKTOK))).toBe("all");
    expect(accessGiven(of("tiktok", TIKTOK, {}, true))).toBe("part");
  });
});

describe("what the opened row says", () => {
  it("names each part with what it does, once", () => {
    const all = said(of("instagram", {}));
    expect(Object.keys(all)).toEqual(["posts", "figures", "comments", "messages"]);
    expect(all.posts).toBe("Publishes what you approve.");
    expect(all.figures).toMatch(/^Reads your posts and followers\. Last read: .+\./);
    expect(all.figures).toContain("Posts since 3 February 2026.");
    expect(all.figures).toContain("Followers are counted from 1 January 2027.");
    expect(all.comments).toContain("when you say yes");
    expect(all.messages).toContain("24 hours");
  });

  it("says what wasn't given, and has no line for what isn't known", () => {
    const less = said(of("facebook", { comments: "missing", messaging: "not_requested" }));
    expect(less.comments).toBe("Not given. ScaleX can't see comments.");
    expect(less.messages).toBe("Not given. ScaleX can't see messages.");
    const unknown = said(of("facebook", { comments: "unknown", messaging: "unknown" }));
    expect(Object.keys(unknown)).toEqual(["posts", "figures"]);
    expect(said(of("facebook", null))).toEqual({});
  });

  it("posting or figures taken back at the platform is said, never passed over", () => {
    const less = said(of("facebook", { posting: "missing", analytics: "missing" }));
    expect(less.posts).toBe("Not given. ScaleX can't post.");
    expect(less.figures).toBe("Not given. ScaleX can't read your posts and followers.");
    const unknown = said(of("facebook", { posting: "unknown", analytics: "unknown" }));
    expect(Object.keys(unknown)).toEqual(["comments", "messages"]);
  });

  it("where answers are held it never says ScaleX sends them", () => {
    const held = said(of("instagram", {}, { answers: "in_app" }));
    for (const part of [held.comments, held.messages]) {
      expect(part).toContain("You answer in the app.");
      expect(part).not.toContain("when you say yes");
    }
  });

  it("older posts still to come, and the setting behind missing messages, only while it is so", () => {
    const now = said(of("instagram", {}, { history: "reading", posts_from: null }));
    expect(now.figures).toContain("still being read");
    expect(now.figures).not.toContain("Posts since");
    expect(said(of("instagram", {})).figures).not.toContain("still being read");
    const quiet = said(of("instagram", {}, { no_messages: true }));
    expect(quiet.messages).toContain("“Allow access to messages”");
    expect(said(of("instagram", {})).messages).not.toContain("Allow access");
  });

  it("TikTok: one line until its comments are open, then its own rules", () => {
    expect(said(of("tiktok", TIKTOK))).toMatchObject({
      both: "ScaleX doesn't read comments and messages on TikTok yet.",
    });
    const store = said(of("tiktok", TIKTOK, {}, true));
    expect(store.both).toBeUndefined();
    expect(store.comments).toBe("Not given. ScaleX can't see comments.");
    expect(store.messages).toContain("the EU, the UK and Switzerland");
    const given = said(of("tiktok", {}, {}, true));
    expect(given.messages).toContain("48 hours");
  });

  it.each(LOCALES)("has a sentence for every platform, part and state in %s", (locale) => {
    for (const platform of ["instagram", "facebook", "tiktok"] as const) {
      for (const state of ["granted", "missing", "not_requested"] as const) {
        for (const answers of ["on_yes", "in_app"] as const) {
          for (const testStore of [false, true]) {
            const card = of(
              platform,
              { posting: state, analytics: state, comments: state, messaging: state },
              { answers, no_messages: true, history: "reading" },
              testStore,
            );
            const lines = givenLines(card, tr(locale), locale, NOW);
            expect(lines.length).toBeGreaterThanOrEqual(3);
            for (const line of lines) {
              expect(line.text.length).toBeGreaterThan(5);
              expect(line.text).not.toMatch(/connections\.|posting_service|Zernio|_requested|\{/);
              expect(tr(locale)(`part.${line.part}`)).not.toContain("connections.");
            }
          }
        }
      }
    }
  });
});

describe("the small ones", () => {
  it("the newest time of reading counts, whichever kind it was", () => {
    const at = (last_read: string | null, last_read_at: string | null) =>
      newestRead({ last_read, last_read_at });
    expect(at("2027-01-02T00:00:00Z", "2027-01-03T00:00:00Z")).toBe("2027-01-03T00:00:00Z");
    expect(at("2027-01-04T00:00:00Z", null)).toBe("2027-01-04T00:00:00Z");
    expect(at(null, null)).toBeNull();
    expect(newestRead(null)).toBeNull();
  });

  it("something was left out only where comments or messages were refused and can still be given", () => {
    expect(leftOut(of("instagram", { comments: "missing" }))).toBe(true);
    expect(leftOut(of("instagram", {}))).toBe(false);
    // Never asked for is not left out.
    expect(leftOut(of("tiktok", TIKTOK, {}, true))).toBe(false);
  });

  it("a consent's short form names what it asks beside posting, and nothing it doesn't", () => {
    const asked = (...ends: string[]) => askedBeside(ends.map((e) => ({ scope: `x.read_${e}` })));
    expect(asked("figures", "comments", "messages")).toEqual(["figures", "both"]);
    expect(asked("figures", "comments")).toEqual(["figures", "comments"]);
    expect(asked()).toEqual([]);
  });
});
