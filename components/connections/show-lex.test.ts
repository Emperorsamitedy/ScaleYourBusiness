// What Lex says of a screen (task 120): the guide's own words for the place it
// pointed at, the reader's device's version, and a visible key said first.

import { createElement } from "react";
import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { ShowLexAnswer } from "../../lib/connectors/show-lex-words";
import en from "../../messages/en.json";
import { LexSays, wordsAt } from "./ShowLex";
import type { ConnectGuide } from "./guide";

const C = en.connections.showLex;
const guide: ConnectGuide = {
  id: "stripe",
  steps: [
    {
      id: "make_key",
      name: "Make the key",
      expect: "A list",
      do: "Press Create.",
      place: { where: "At the top right.", then: "A form." },
      variants: [{ when: "It asks for a code", do: "Type the code." }],
      stuck: [{ says: "No access", do: "Ask the owner." }],
      devices: { phone: { do: "Tap Create." } },
    },
  ],
  done: { platform: "Stripe" },
};

const drawn = (said: Parameters<typeof LexSays>[0]["said"]): string =>
  renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale: "en", messages: en, timeZone: "UTC" } as never,
      createElement(LexSays, { guide, said }),
    ),
  );
const at = (part: Exclude<ShowLexAnswer["where"], string>["part"], seen = false) => ({
  answer: { where: { step: "make_key", part }, private: seen },
  device: null,
});

describe("what Lex says of a screen", () => {
  it("is where it is and what to press, in the guide's own words", () => {
    expect(drawn(at({ of: "do" }))).toContain("<strong>Make the key</strong>");
    expect(drawn(at({ of: "do" }))).toContain("Press Create.");
    expect(drawn(at({ of: "variants", at: 0 }))).toContain("Type the code.");
    expect(drawn(at({ of: "stuck", at: 0 }))).toContain("Ask the owner.");
  });
  it("is what that device shows", () => {
    const where = { step: "make_key", part: { of: "do" } } as const;
    expect(wordsAt(guide, where, "phone")?.do).toBe("Tap Create.");
    expect(wordsAt(guide, where, "windows")?.do).toBe("Press Create.");
    expect(wordsAt(guide, { ...where, step: "gone" }, null)).toBeNull();
  });
  it("starts with keeping a key private, only when one can be read", () => {
    const html = drawn(at({ of: "do" }, true));
    expect(html.indexOf(C.private)).toBeGreaterThan(-1);
    expect(html.indexOf(C.private)).toBeLessThan(html.indexOf("Press Create."));
    expect(drawn(at({ of: "do" }))).not.toContain(C.private);
  });
  it("says when it can't tell, and when the page is none of the steps", () => {
    const say = (where: "elsewhere" | "unclear") =>
      drawn({ answer: { where, private: false }, device: null }).replace(/&#x27;/g, "'");
    expect(say("unclear")).toContain(C.unclear);
    expect(say("elsewhere")).toContain(C.elsewhere);
    expect(drawn({ reason: "too_many" })).toContain(C.reason.too_many);
  });
});
