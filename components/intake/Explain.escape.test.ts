// TASKS-TEDI 40: an "i" opened inside a Sheet (Lex under 1100 px). One Escape
// closes the words and leaves the sheet, and the interview in it, open. Both
// hooks are the real ones, run without React's renderer on a window and a
// document that pass a key down as a browser does: the window's capturing
// listeners, then the document's, each in the order they were added.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react", async (original) => ({
  ...(await original<object>()),
  useEffect: (effect: () => void) => effect(),
  useRef: <T>(current: T) => ({ current }),
}));

type Listener = (e: unknown) => void;
const listeners = { window: [] as Listener[], document: [] as Listener[] };
const node = (at: Listener[]) => ({
  addEventListener: (_type: string, f: Listener, capture: boolean) => {
    if (!capture) throw new Error("only capturing listeners are expected here");
    at.push(f);
  },
  removeEventListener: (_type: string, f: Listener) => {
    at.splice(at.indexOf(f), 1);
  },
});

/** The sheet, holding everything in the test. */
const sheet = {
  contains: () => true,
  querySelector: () => null,
  querySelectorAll: () => [],
  focus: () => {},
};

function press(key: string): void {
  let stopped = false;
  const e = {
    key,
    isComposing: false,
    target: { closest: () => sheet },
    preventDefault: () => {},
    stopPropagation: () => (stopped = true),
  };
  for (const at of [listeners.window, listeners.document]) {
    if (stopped) return;
    for (const f of [...at]) f(e);
  }
}

beforeEach(() => {
  listeners.window.length = 0;
  listeners.document.length = 0;
  vi.stubGlobal("HTMLElement", class {});
  vi.stubGlobal("window", node(listeners.window));
  vi.stubGlobal("document", {
    ...node(listeners.document),
    activeElement: null,
    documentElement: { style: { overflow: "" } },
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("Escape with the words open inside a sheet", () => {
  it("closes only the words; with none open it closes the sheet", async () => {
    const { useOverlay } = await import("../ui/overlay");
    const { useEscape } = await import("./Explain");
    const closed: string[] = [];
    const root = { current: sheet as unknown as HTMLElement };
    // The sheet opens first, as it always does: its listener is the older one.
    useOverlay(true, () => closed.push("sheet"), root);
    useEscape(true, () => closed.push("words"), root);

    press("Escape");
    expect(closed).toEqual(["words"]);

    // React would take the words' listener off now.
    listeners.window.length = 0;
    press("Escape");
    expect(closed).toEqual(["words", "sheet"]);
  });

  it("lets every other key through to the sheet, whose Tab stays inside it", async () => {
    const { useEscape } = await import("./Explain");
    const seen: string[] = [];
    listeners.document.push((e) => seen.push((e as { key: string }).key));
    useEscape(true, () => seen.push("closed"), {
      current: sheet as unknown as HTMLElement,
    });
    press("Tab");
    expect(seen).toEqual(["Tab"]);
  });
});
