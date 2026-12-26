// TASKS-TEDI 80: what the card may say after a save, whatever came back.

import { describe, expect, it, vi } from "vitest";
import { saveQuietHours } from "./quiet-save";

const NEXT = { from: 23, until: 7 };
const OLD = { from: 21, until: 8 };
const lost = async (): Promise<never> => {
  throw new TypeError("Failed to fetch");
};

describe("saving the quiet hours", () => {
  it("is saved on a yes, and reads nothing again", async () => {
    const read = vi.fn(async () => OLD);
    expect(await saveQuietHours(NEXT, async () => 200, read)).toEqual({ state: "saved" });
    expect(read).not.toHaveBeenCalled();
  });

  it("tells a refusal by its status, so the server's English is never shown", async () => {
    const why = async (status: number) => {
      const read = vi.fn(async () => OLD);
      const answer = await saveQuietHours(NEXT, async () => status, read);
      expect(read).not.toHaveBeenCalled();
      return answer;
    };
    expect(await why(401)).toEqual({ state: "failed", why: "signIn" });
    expect(await why(403)).toEqual({ state: "failed", why: "owner" });
    expect(await why(422)).toEqual({ state: "failed", why: "room" });
    expect(await why(404)).toEqual({ state: "failed", why: "ourSide" });
  });

  it("a lost answer: saved when the server has the new hours, not saved when it has the old", async () => {
    expect(await saveQuietHours(NEXT, lost, async () => NEXT)).toEqual({ state: "saved" });
    expect(await saveQuietHours(NEXT, lost, async () => OLD)).toEqual({
      state: "failed",
      why: "noAnswer",
      quiet: OLD,
    });
    expect(
      await saveQuietHours(
        NEXT,
        async () => 500,
        async () => OLD,
      ),
    ).toEqual({
      state: "failed",
      why: "ourSide",
      quiet: OLD,
    });
  });

  it("claims nothing when the hours can't be read either", async () => {
    expect(await saveQuietHours(NEXT, lost, lost)).toEqual({ state: "unclear" });
    expect(await saveQuietHours(NEXT, lost, async () => null)).toEqual({ state: "unclear" });
  });
});
