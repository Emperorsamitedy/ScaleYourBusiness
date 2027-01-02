// What the model is given of a thread (TASKS-TEDI 190): the words, and nobody's name.

import { describe, expect, it } from "vitest";
import type { SocialMessageRow } from "../support/social";
import { modelThread } from "./social-thread";

let n = 0;
const line = (
  words: string,
  name: string | null,
  over: Partial<SocialMessageRow> = {},
): SocialMessageRow => {
  n += 1;
  return {
    id: `line-${n}`,
    thread_id: "thread",
    profile_id: "profile",
    platform: "instagram",
    service_id: `service-${n}`,
    parent_service_id: null,
    person_id: name,
    person_name: name,
    person_handle: null,
    direction: "in",
    words,
    has_attachment: false,
    by_scalex: false,
    sent_at: "2027-01-02T10:00:00.000Z",
    edited_at: null,
    hidden_at: null,
    deleted_at: null,
    ...over,
  };
};
const read = (words: string, name: string | null) =>
  modelThread([line(words, name)], (t) => t).lastCustomer;

describe("names", () => {
  it("one of two letters is taken out where it stands as a word", () => {
    expect(read("Is it ready? Li", "Li")).toBe("Is it ready? [name]");
    expect(read("Это готово? Ян.", "Ян")).toBe("Это готово? [name].");
    expect(read("Is it ready? Li", " Li ")).toBe("Is it ready? [name]");
  });

  it("and not where it only begins another word", () => {
    expect(read("Do you have the Lilac one in Linz?", "Li")).toBe(
      "Do you have the Lilac one in Linz?",
    );
    expect(read("В Янтарном есть?", "Ян")).toBe("В Янтарном есть?");
  });

  it("where no space stands between words, it is taken out as it stands", () => {
    expect(read("我是王伟，请问到货了吗？", "王伟")).toBe("我是[name]，请问到货了吗？");
    expect(read("王小明想问价格", "王小明")).toBe("[name]想问价格");
    expect(read("请问到货了吗？", "王伟")).toBe("请问到货了吗？");
  });

  it("a single letter names nobody, and no name leaves the words alone", () => {
    expect(read("A table for two?", "A")).toBe("A table for two?");
    expect(read("A table for two?", "")).toBe("A table for two?");
    expect(read("A table for two?", null)).toBe("A table for two?");
  });

  it("everybody's are taken out of everybody's words, and the writers are numbered", () => {
    const { text } = modelThread(
      [
        line("Is it ready? Li", "Li"),
        line("Ask Li, he knows", "Annamari"),
        line("Yes, Annamari", null, { direction: "out" }),
      ],
      (t) => t,
    );
    expect(text).toBe(
      "Person 1:\nIs it ready? [name]\n\n---\n\nPerson 2:\nAsk [name], he knows\n\n---\n\nThe business:\nYes, [name]",
    );
  });
});
