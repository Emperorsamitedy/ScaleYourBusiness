// The emergency stop's own rules (TASKS-TEDI 150, the owner, 29 December
// 2026): stopping asks once, starting again is one press, and a press nobody
// answered never leaves the page guessing. Each rule passes and fails once.

import { describe, expect, it } from "vitest";
import {
  afterReading,
  heldKey,
  onPress,
  pressStop,
  readStop,
  readsAgainIn,
  startsAgain,
} from "./stop-model";

const HALTED = { halted: true, halted_at: "2026-12-29T10:00:00.000Z", reason: null };
const RUNNING = { halted: false, halted_at: null, reason: null };

type Answer = { status: number; body: unknown } | "offline";
/** A server that gives these answers in turn, and what it was asked. */
function server(...answers: Answer[]) {
  const asked: string[] = [];
  const outlives: boolean[] = [];
  const request = (async (_url: string, init?: RequestInit) => {
    asked.push(init?.method ?? "GET");
    outlives.push(init?.keepalive === true);
    const a = answers.shift() ?? "offline";
    if (a === "offline") throw new TypeError("Failed to fetch");
    return new Response(JSON.stringify(a.body), { status: a.status });
  }) as typeof fetch;
  return { request, asked, outlives };
}

describe("what a press does", () => {
  it("the first press asks, and the second one stops", () => {
    expect(onPress({ halted: false, asking: false })).toBe("ask");
    expect(onPress({ halted: false, asking: true })).toBe("stop");
  });

  it("starting again never asks", () => {
    expect(onPress({ halted: true, asking: false })).toBe("start");
    expect(onPress({ halted: true, asking: true })).toBe("start");
  });

  it("a key held down is not a second press; a key pressed again is", () => {
    expect(heldKey({ key: "Enter", repeat: true })).toBe(true);
    expect(heldKey({ key: "Enter", repeat: false })).toBe(false);
    expect(heldKey({ key: "Escape", repeat: true })).toBe(false);
  });
});

describe("a finger still pressing after the stop", () => {
  it("starts nothing; a press a second later does", () => {
    expect(startsAgain(10_300, 10_000)).toBe(false);
    expect(startsAgain(11_000, 10_000)).toBe(true);
    expect(startsAgain(5, -Infinity)).toBe(true); // stopped before this page was opened
  });
});

describe("what a reading of the state changes", () => {
  it("shows what another tab or person did since", () => {
    expect(afterReading(HALTED, RUNNING)).toEqual(RUNNING);
    expect(afterReading(RUNNING, HALTED)).toEqual(HALTED);
    const later = { ...HALTED, halted_at: "2026-12-29T11:00:00.000Z" };
    expect(afterReading(HALTED, later)).toEqual(later);
  });

  it("keeps what is shown, an open question too, when it says the same or nothing", () => {
    expect(afterReading(RUNNING, { ...RUNNING })).toBe("keep");
    expect(afterReading(HALTED, null)).toBe("keep");
    expect(afterReading(HALTED, "hidden")).toBe("keep");
  });

  it("offers the stop when the first reading got no answer, and nothing to a stranger", () => {
    expect(afterReading(null, null)).toEqual(RUNNING);
    expect(afterReading(null, "hidden")).toBe("hidden");
  });

  it("is made again soon after an unanswered press, and now and then while stopped", () => {
    expect(readsAgainIn({ halted: false, unanswered: true })).toBe(4_000);
    expect(readsAgainIn({ halted: true, unanswered: false })).toBe(30_000);
    expect(readsAgainIn({ halted: false, unanswered: false })).toBeNull();
  });
});

describe("the press itself", () => {
  it("stops, and starts again, with one request each", async () => {
    const stop = server({ status: 200, body: HALTED });
    expect(await pressStop("stop", stop.request)).toEqual({ halt: HALTED });
    expect(stop.asked).toEqual(["POST"]);
    const start = server({ status: 200, body: RUNNING });
    expect(await pressStop("start", start.request)).toEqual({ halt: RUNNING });
    expect(start.asked).toEqual(["DELETE"]);
    // Only the stop still goes out from a page that is being closed.
    expect([stop.outlives, start.outlives]).toEqual([[true], [false]]);
  });

  it("with no answer it says that nothing was stopped, or that all is still stopped", async () => {
    expect(await pressStop("stop", server().request)).toEqual({ failure: { key: "notStopped" } });
    expect(await pressStop("start", server().request)).toEqual({ failure: { key: "notStarted" } });
    const broken = server({ status: 500, body: {} }, { status: 200, body: RUNNING });
    expect(await pressStop("stop", broken.request)).toEqual({ failure: { key: "notStopped" } });
  });

  it("an answer lost on the way back is not a failure: the state is read, and it stopped", async () => {
    const s = server("offline", { status: 200, body: HALTED });
    expect(await pressStop("stop", s.request)).toEqual({ halt: HALTED });
    expect(s.asked).toEqual(["POST", "GET"]);
  });

  it("a refusal keeps the server's reason, and a sign-in that ended says so", async () => {
    const words = "Only an owner can start things up again after a stop.";
    const no = server({ status: 403, body: { error: words } });
    expect(await pressStop("start", no.request)).toEqual({ failure: { words } });
    const out = server({ status: 401, body: { error: "no intake session" } });
    expect(await pressStop("stop", out.request)).toEqual({ failure: { key: "signIn" } });
  });
});

describe("reading the state", () => {
  it("is hidden only from a reader with no business here", async () => {
    expect(await readStop(server({ status: 401, body: {} }).request)).toBe("hidden");
    expect(await readStop(server({ status: 200, body: HALTED }).request)).toEqual(HALTED);
  });

  it("is unknown, never hidden, when nobody answered", async () => {
    expect(await readStop(server().request)).toBeNull();
    expect(await readStop(server({ status: 500, body: {} }).request)).toBeNull();
    expect(await readStop(server({ status: 429, body: {} }).request)).toBeNull();
  });
});
