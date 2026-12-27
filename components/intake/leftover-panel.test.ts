// The panel of the last open questions (TASKS-TEDI 42): what it claims about
// a question is true of that question, in every language.

import { createElement } from "react";
import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { LOCALES } from "@/lib/i18n/locales";
import { trFor } from "@/lib/i18n/server-tr";
import type { LeftoverItem } from "@/lib/intake/leftover/types";
import en from "../../messages/en.json";
import type { Leftover } from "./LeftoverPanel";
import { LeftoverPanel, leftOutNotice } from "./LeftoverPanel";

vi.mock("../../app/leftover.css", () => ({}));

const item = (over: Partial<LeftoverItem>): LeftoverItem => ({
  question_id: "5.3a",
  prompt: "What share is left?",
  status: "skipped",
  compared: true,
  finding: null,
  ...over,
});
const html = (items: LeftoverItem[]): string => {
  const leftover: Leftover = {
    view: { items, left_out: [], due: false },
    checking: false,
    busy: false,
    notice: null,
    act: async () => undefined,
    reasons: new Map(),
    offered: new Set(),
  };
  return renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale: "en", messages: en, timeZone: "UTC" } as never,
      createElement(LeftoverPanel, { leftover, place: "interview", onAsk: () => undefined }),
    ),
  );
};

const margin = item({
  finding: { kind: "answered", token: "t", said: [], more: 0, products: 3, answer: "59.5%" },
});

describe("the panel of the last open questions", () => {
  it("says a margin worked out over every product comes from every product", () => {
    expect(html([margin])).toContain("price, cost and monthly sales of all 3 things you sell");
    expect(html([margin])).toContain("<b>59.5%</b>");
    const said = [{ question: "Scones: price", answer: "€3.90" }];
    const one = item({
      finding: { kind: "answered", token: "t", said, more: 0, answer: "64%" },
    });
    expect(html([one])).not.toContain("things you sell");
    expect(html([one])).toContain("€3.90");
  });

  it("says how many were compared when it was not all of them", () => {
    const unread = item({ question_id: "13.4", compared: false });
    expect(html([margin, unread])).toContain("I compared 1 of them");
    expect(html([margin, item({ question_id: "13.4" })])).toContain("I compared them");
  });

  it("claims a lower open count only for a question that counted as open", () => {
    expect(leftOutNotice("skipped")).toBe("doneLeftOut");
    expect(leftOutNotice("unknown")).toBe("doneLeftOutUnknown");
    for (const locale of LOCALES) {
      const t = trFor(locale, "leftover");
      expect(t("doneLeftOutUnknown"), locale).not.toBe(t("doneLeftOut"));
      expect(t("doneLeftOutUnknown"), locale).not.toMatch(
        /open|offen|abierta|ouverte|nyitott|открыт|未回答/,
      );
    }
  });

  it("keeps skipping a question and taking it off the list apart in Hungarian", () => {
    const t = trFor("hu-HU", "leftover");
    for (const key of ["leaveOut", "leftOut", "doneLeftOut", "doneLeftOutUnknown"]) {
      expect(t(key), key).not.toMatch(/hagy/i);
    }
    expect(t("skipped")).toMatch(/hagy/i);
  });
});
