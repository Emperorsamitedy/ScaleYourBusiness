// The cross-fade between two languages (TASKS-TEDI 134): when it is shown,
// and that the words change whether it is or not.

import { afterEach, describe, expect, it, vi } from "vitest";
import { crossFade, fades } from "./words-fade";

const CAN = { supported: true, reduced: false, hidden: false };

/** A browser with, or without, the View Transitions API. */
function browser(o: { reduced?: boolean; hidden?: boolean; transitions?: boolean }) {
  const classes = new Set<string>();
  const started = vi.fn((swap: () => void) => {
    swap();
    return { ready: Promise.resolve(), finished: Promise.resolve() };
  });
  vi.stubGlobal("window", { matchMedia: () => ({ matches: o.reduced ?? false }) });
  vi.stubGlobal("document", {
    hidden: o.hidden ?? false,
    documentElement: {
      classList: { add: (c: string) => classes.add(c), remove: (c: string) => classes.delete(c) },
    },
    ...(o.transitions === false ? {} : { startViewTransition: started }),
  });
  return { classes, started };
}

afterEach(() => vi.unstubAllGlobals());

describe("whether a change of language is faded", () => {
  it("is, where the browser can and the person does not mind motion", () => {
    expect(fades(CAN)).toBe(true);
  });
  it("is not under reduced motion, in a hidden tab, or without support", () => {
    expect(fades({ ...CAN, reduced: true })).toBe(false);
    expect(fades({ ...CAN, hidden: true })).toBe(false);
    expect(fades({ ...CAN, supported: false })).toBe(false);
  });
});

describe("the change itself", () => {
  it("runs inside the fade, and leaves nothing behind", async () => {
    const { classes, started } = browser({});
    const swap = vi.fn();
    crossFade(swap);
    expect(started).toHaveBeenCalledOnce();
    expect(swap).toHaveBeenCalledOnce();
    expect(classes.has("words-fade")).toBe(true);
    await new Promise((r) => setTimeout(r, 0));
    expect(classes.has("words-fade")).toBe(false);
  });
  it.each([{ reduced: true }, { hidden: true }, { transitions: false }])(
    "just happens, once, after the caller, with %o",
    async (o) => {
      const { classes, started } = browser(o);
      const swap = vi.fn();
      crossFade(swap);
      expect(swap).not.toHaveBeenCalled();
      await Promise.resolve();
      expect(started).not.toHaveBeenCalled();
      expect(swap).toHaveBeenCalledOnce();
      expect(classes.size).toBe(0);
    },
  );
});
