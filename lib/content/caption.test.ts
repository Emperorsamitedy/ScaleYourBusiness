// D110: the on-screen line fits the frame, in every script a brief writes in.
import { describe, expect, it } from "vitest";
import { layCaption } from "./caption";

const VERTICAL = { w: 1080, h: 1920 };

describe("D110 — the on-screen line's layout", () => {
  it("leaves a short line as it is, at the full size", () => {
    expect(layCaption("Somebody was here before you", VERTICAL)).toEqual({
      text: "Somebody was here before you",
      size: 16,
    });
    expect(layCaption("别吃这个", VERTICAL)).toEqual({ text: "别吃这个", size: 16 });
  });

  it("breaks Chinese between words, at the comma when it can, never before a mark", () => {
    expect(layCaption("有人比你先来过这里，猜猜是谁？", VERTICAL).text).toBe(
      "有人比你先来过这里，\n猜猜是谁？",
    );
    const long = layCaption("我又忘了问昨天晚上你想的到底是哪一种面包了，真的对不起。", VERTICAL);
    for (const line of long.text.split("\n")) {
      expect(line).not.toMatch(/^[，。？！、]/);
      expect([...line].length).toBeLessThanOrEqual(12);
    }
    expect(long.text.replaceAll("\n", "")).toBe(
      "我又忘了问昨天晚上你想的到底是哪一种面包了，真的对不起。",
    );
  });

  it("makes a long line smaller, never too small to read", () => {
    const long = "Megint elfelejtettem megkérdezni, melyik kenyérre gondolt tegnap este";
    expect(layCaption(long, VERTICAL).size).toBeLessThan(16);
    expect(layCaption("Megint ".repeat(17), VERTICAL).size).toBeGreaterThanOrEqual(9);
    // A wide frame has the room.
    expect(layCaption(long, { w: 1920, h: 1080 }).size).toBe(16);
  });
});
