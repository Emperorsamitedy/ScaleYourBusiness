// A yes or a no to what Lex asked, with the words people put around it. What
// says more than that is neither, so the question is asked again.

import { describe, expect, it } from "vitest";
import { yesOrNo } from "./yes-or-no";

describe("a reply to a yes-or-no question", () => {
  it("is a yes, in every language, with what is said around it", () => {
    for (const said of [
      ...["yes", "Yes, that's it", "Yes, that’s it.", "yes it is", "Yep, exactly!", "that's right"],
      ...[
        "Ja, genau",
        "Sí, eso es",
        "Oui, c'est ça",
        "Igen, az az",
        "Да, верно",
        "是的",
        "对，就是这个",
      ],
    ]) {
      expect(yesOrNo(said), said).toEqual({ says: "yes" });
    }
  });

  it("is a no, in every language, with what is said around it", () => {
    for (const said of [
      ...[
        "no",
        "No, keep my own words",
        "no thanks, keep mine",
        "keep my own words",
        "No, it isn't.",
      ],
      ...["Nein, behalten Sie meine Worte", "No, no es eso", "Non, gardez mes mots"],
      ...[
        "Nem, maradjanak a saját szavaim",
        "Нет, оставьте мои слова",
        "不，保留我自己的话",
        "不是",
      ],
    ]) {
      expect(yesOrNo(said), said).toEqual({ says: "no" });
    }
  });

  it("is unclear when it opens so and says more, or says both", () => {
    expect(yesOrNo("No, it's a partnership")).toEqual({
      ...{ says: "unclear", opens: "no", rest: "it's a partnership" },
    });
    expect(yesOrNo("yes but only since May")).toMatchObject({ says: "unclear", opens: "yes" });
    expect(yesOrNo("yes, no")).toMatchObject({ says: "unclear" });
    expect(yesOrNo("not sure")).toMatchObject({ says: "unclear", opens: null });
  });

  it("is no reply at all where it opens with neither", () => {
    for (const said of [
      "pet hotel",
      "let me ask my accountant",
      "nothing filed yet",
      "yesterday",
    ]) {
      expect(yesOrNo(said), said).toBeNull();
    }
    expect(yesOrNo("notary office")).toBeNull();
    expect(yesOrNo("")).toBeNull();
  });
});
