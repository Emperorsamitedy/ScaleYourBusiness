// The card of the posts the owner made by hand (TASKS-TEDI 189): a figure the
// platform didn't give isn't shown as 0, and the words are shortened.

import { describe, expect, it } from "vitest";
import type { OwnPostCard } from "../../lib/content/own-posts";
import { englishTr } from "../../lib/i18n/tr";
import { ownPostLine } from "./OwnPosts";

const tr = englishTr("content");
const post = (over: Partial<OwnPostCard> = {}): OwnPostCard => ({
  id: "1",
  platform: "instagram",
  words: "The stall on\n\nSaturday",
  published_at: "2026-11-03T10:00:00.000Z",
  url: null,
  views: null,
  reach: 1234,
  interactions: 7,
  ...over,
});

describe("one post on the card", () => {
  it("says the platform, the day and the figures there are, and nothing of one there isn't", () => {
    const line = ownPostLine(post(), tr);
    expect(line.words).toBe("The stall on Saturday");
    expect(line.meta).toContain("Instagram · ");
    expect(line.meta).toContain("reach 1 234 · interactions 7");
    expect(line.meta).not.toContain("views");
    expect(ownPostLine(post({ reach: 0 }), tr).meta).toContain("reach 0");
  });

  it("shortens long words in one line", () => {
    const { words } = ownPostLine(post({ words: "word ".repeat(60) }), tr);
    expect(words.endsWith("…")).toBe(true);
    expect(words.length).toBeLessThanOrEqual(111);
  });
});
