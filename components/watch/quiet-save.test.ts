// TASKS-TEDI 80: what the card may say after a save, whatever came back.

import { describe, expect, it, vi } from "vitest";
import type { QuietHours } from "../../lib/push/quiet-hours";
import { afterSave, saveQuietHours } from "./quiet-save";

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

  /** The card's two lists, one choice at a time: what was sent, and what each choice left. */
  const pick = async (...picks: Partial<QuietHours>[]) => {
    const sent: QuietHours[] = [];
    let inForce = OLD;
    let chosen: QuietHours | null = null;
    const states: string[] = [];
    for (const one of picks) {
      const next: QuietHours = { ...(chosen ?? inForce), ...one };
      const answer = await saveQuietHours(
        next,
        async (hours) => {
          sent.push(hours);
          return 200;
        },
        async () => inForce,
      );
      const after = afterSave(next, answer);
      inForce = after.inForce ?? inForce;
      chosen = after.chosen;
      states.push(answer.state);
    }
    return { sent, inForce, chosen, states };
  };

  it("a pair half made is kept and not sent; the other time makes it whole and saves it", async () => {
    expect(await pick({ from: 9 })).toEqual({
      sent: [],
      inForce: OLD,
      chosen: { from: 9, until: 8 },
      states: ["half"],
    });
    expect(await pick({ from: 9 }, { until: 17 })).toEqual({
      sent: [{ from: 9, until: 17 }],
      inForce: { from: 9, until: 17 },
      chosen: null,
      states: ["half", "saved"],
    });
    // The end chosen first: 21 to 20, on the way to 9 to 20.
    expect(await pick({ until: 20 }, { from: 9 })).toEqual({
      sent: [{ from: 9, until: 20 }],
      inForce: { from: 9, until: 20 },
      chosen: null,
      states: ["half", "saved"],
    });
  });

  it("a refused or lost choice is still put back, or kept when nobody knows", () => {
    expect(afterSave(NEXT, { state: "failed", why: "owner" })).toEqual({
      chosen: null,
      inForce: null,
    });
    expect(afterSave(NEXT, { state: "failed", why: "noAnswer", quiet: OLD })).toEqual({
      chosen: null,
      inForce: OLD,
    });
    expect(afterSave(NEXT, { state: "unclear" })).toEqual({ chosen: NEXT, inForce: null });
  });
});
