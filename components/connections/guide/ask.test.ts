// The question a walk begins with (TASKS-TEDI 147): what each answer leaves of
// the steps, how many and which number each then has, how the answer is kept,
// and what somebody who isn't sure is told.

import { createElement } from "react";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import en from "../../../messages/en.json";
import type { FixPoint } from "../fix";
import { POINTS, stepAt } from "../fix";
import { GUIDE_DATA } from "../guide-data";
import { stepCount } from "../openings";
import { AskFirst, FindOut } from "./AskFirst";
import { ANSWERS, answerIn, answerWith, pathOf, withAnswer } from "./ask";
import { guideFaults, sayGuide } from "./steps";
import type { Answer, ConnectGuide } from "./types";

const ASKS = Object.values(GUIDE_DATA).filter((g) => g.ask !== undefined);
const INSTAGRAMS = ["instagram", "instagram_service"] as const;
const ids = (guide: ConnectGuide<string>, answer: Answer | null) =>
  pathOf(guide, answer).steps.map((s) => s.id);

describe("what an answer leaves of the walk", () => {
  it("only Instagram asks, both ways in, and once for the two", () => {
    expect(ASKS.map((g) => g.id)).toEqual([...INSTAGRAMS]);
    expect(new Set(ASKS.map((g) => g.ask?.id)).size).toBe(1);
  });

  it("who has a professional account is shown no step of the switch, who hasn't is shown it first", () => {
    for (const id of INSTAGRAMS) {
      expect(ids(GUIDE_DATA[id], "yes")).toEqual(["word", "sign_in", "permissions"]);
      expect(ids(GUIDE_DATA[id], "no").slice(0, 3)).toEqual(["account", "switch", "word"]);
      expect(ids(GUIDE_DATA[id], null)).toEqual(ids(GUIDE_DATA[id], "no"));
    }
  });

  it("a walk that asks nothing stays whole whatever is answered", () => {
    for (const answer of ANSWERS) expect(pathOf(GUIDE_DATA.stripe, answer)).toBe(GUIDE_DATA.stripe);
  });

  it("the steps are counted as they are shown, the result included", () => {
    for (const id of INSTAGRAMS) {
      expect(stepCount(id, null, undefined, "yes")).toBe(4);
      expect(stepCount(id, null, undefined, "no")).toBe(6);
    }
    expect(stepCount("stripe", null, undefined, "yes")).toBe(stepCount("stripe"));
  });
});

describe("the step that puts something right", () => {
  it("has the number it is shown with, on both answers", () => {
    expect(stepAt("instagram", "sign_in", undefined, "yes")?.n).toBe(2);
    expect(stepAt("instagram", "sign_in", undefined, "no")?.n).toBe(4);
    for (const id of INSTAGRAMS) {
      const guide = GUIDE_DATA[id];
      for (const answer of [...ANSWERS, null]) {
        for (const point of Object.keys(POINTS[id]) as FixPoint[]) {
          const step = stepAt(id, point, undefined, answer);
          // The press that shows it settles the answer first (useFixStep).
          const shown = ids(guide, answerWith(guide, answer, point));
          expect(step && shown[step.n - 1], `${id} ${point} ${answer}`).toBe(point);
        }
      }
    }
  });

  it("one the answer left out turns the answer, and no other step does", () => {
    const guide = GUIDE_DATA.instagram;
    expect(answerWith(guide, "yes", "account")).toBe("no");
    expect(answerWith(guide, null, "account")).toBe("no");
    expect(answerWith(guide, "yes", "sign_in")).toBe("yes");
    expect(answerWith(guide, "no", "sign_in")).toBe("no");
    expect(answerWith(guide, null, "sign_in")).toBeNull();
    expect(answerWith(GUIDE_DATA.stripe, null, "start")).toBeNull();
  });
});

describe("the answer kept for the visit", () => {
  it("is found again, changed, and taken back, each question on its own", () => {
    const one = withAnswer(null, "a", "yes");
    const two = withAnswer(one, "b", "no");
    expect([answerIn(two, "a"), answerIn(two, "b")]).toEqual(["yes", "no"]);
    expect(answerIn(withAnswer(two, "a", "no"), "a")).toBe("no");
    const again = withAnswer(two, "a", null);
    expect([answerIn(again, "a"), answerIn(again, "b")]).toEqual([null, "no"]);
  });

  it("is none when what is kept is nothing usable", () => {
    for (const raw of [null, "not json", "null", "[]", "4", '{"a":"maybe"}', '{"a":{}}']) {
      expect(answerIn(raw, "a"), String(raw)).toBeNull();
      expect(answerIn(withAnswer(raw, "a", "yes"), "a"), String(raw)).toBe("yes");
    }
    expect(answerIn("{}", "constructor")).toBeNull();
  });
});

describe("a question's faults", () => {
  const guide = GUIDE_DATA.instagram;
  const { ask } = guide;
  if (ask === undefined) throw new Error("no question");
  const skipping = (yes: string[], no: string[] = []) =>
    guideFaults({
      ...guide,
      ask: {
        ...ask,
        answers: {
          yes: { ...ask.answers.yes, skips: yes },
          no: { ...ask.answers.no, skips: no },
        },
      },
    });

  it("one that names its steps has none", () => {
    expect(guideFaults(guide)).toEqual([]);
  });

  it("a step that isn't there, one nobody would see, and an answer that changes nothing are named", () => {
    expect(skipping(["gone"])).toEqual(["ask gone: no_such_step"]);
    expect(skipping(["switch"], ["switch"])).toEqual(["ask: same_steps"]);
    expect(skipping([])).toEqual(["ask: same_steps"]);
    expect(guideFaults({ ...guide, ask: { ...ask, find: { ...ask.find, step: "gone" } } })).toEqual(
      ["ask gone: no_such_step"],
    );
  });
});

describe("the question as it is asked", () => {
  const C = en.connections;
  const drawn = (node: ReactNode): string =>
    renderToStaticMarkup(
      createElement(NextIntlClientProvider, {
        locale: "en",
        messages: en,
        timeZone: "UTC",
        children: node,
      }),
    );
  const said = (id: (typeof INSTAGRAMS)[number]): ConnectGuide => {
    const at = (key: string): string =>
      key
        .split(".")
        .reduce<unknown>((n, k) => (n as Record<string, unknown>)[k], C)
        ?.toString() ?? "";
    return sayGuide(GUIDE_DATA[id], { text: at, rich: (k) => at(k).replace(/<\/?b>/g, "") });
  };

  it("has two answers and a way to find out, which is folded", () => {
    const html = drawn(createElement(AskFirst, { guide: said("instagram"), onAnswer: () => {} }));
    expect(html).toContain(C.guides.ig.ask.question);
    for (const word of ["yes", "no", "unsure"] as const) {
      expect(html).toContain(`>${C.walk.ask[word]}</button>`);
    }
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain("Account type and tools");
  });

  it("who isn't sure is told one thing to press, for their device, and what it tells", () => {
    const find = (device: "phone" | null) =>
      drawn(createElement(FindOut, { guide: said("instagram"), device }));
    expect(find(null)).toContain("Press More, then Settings, then Account type and tools.");
    expect(find(null)).toContain('href="https://instagram.com"');
    // On a phone it is Instagram's own app, which no address opens.
    expect(find("phone")).toContain("Press the three lines at the top right");
    expect(find("phone")).not.toContain("<a ");
    for (const html of [find(null), find("phone")]) {
      // A professional account has no "Account type and tools": its own tools stand there.
      expect(html).toContain(
        "Business tools and controls or Creator tools and controls there instead, the answer is yes",
      );
      expect(html).toContain("Switch to professional account, it is no");
      expect(html).not.toMatch(/<img|<svg[^>]*role="img"/);
    }
  });

  it("who answered no and is professional after all is told so at the first step", () => {
    for (const id of INSTAGRAMS) {
      const first = pathOf(said(id), "no").steps[0];
      expect(first?.variants?.map((v) => v.when)).toContain(
        "It says Business tools and controls or Creator tools and controls instead.",
      );
    }
  });

  it("a guide with no question asks none", () => {
    const { id, steps, done } = said("instagram");
    const guide = { id, steps, done };
    expect(drawn(createElement(AskFirst, { guide, onAnswer: () => {} }))).toBe("");
  });
});
