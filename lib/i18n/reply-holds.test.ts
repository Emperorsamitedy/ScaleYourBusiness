// Why an answer to a comment or a message isn't sent from ScaleX, in every
// language — TASKS-TEDI 191. A reply's own words: a post's say "post".

import { describe, expect, it } from "vitest";
import { ANSWER_HOLDS, holdsLifted } from "../ladder/answer-holds";
import { LOCALES } from "./locales";

const HOLDS = ["first_month", "sole_trader", "plan", "watching", "no_decision"] as const;
type Said = Record<string, string>;
const words = async (locale: string): Promise<{ reply: Said; hold: Said }> => {
  const all = (await import(`../../messages/${locale}.json`)) as {
    default: { outlookWords: { reply: Said; hold: Said } };
  };
  return all.default.outlookWords;
};

describe("why an answer is held", () => {
  it.each(LOCALES)(
    "has each reason in its own words in %s, and only the first month a day",
    async (locale) => {
      const { reply, hold } = await words(locale);
      for (const why of HOLDS) {
        expect(reply[why], why).toBeTruthy();
        expect(reply[why]!.includes("{day}"), why).toBe(why === "first_month");
        expect(reply[why], why).not.toMatch(/\d/);
        expect(reply[why], why).not.toBe(hold[why]);
      }
      expect(new Set(HOLDS.map((why) => reply[why])).size).toBe(HOLDS.length);
    },
  );

  it("they are still held like posts: the owner hasn't decided otherwise (O4)", () => {
    expect(ANSWER_HOLDS).toBe("like_posts");
    expect(holdsLifted("service_inbox")).toBe(false);
  });
});
