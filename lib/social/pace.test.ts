// Every business shares one number of calls a minute (TASKS-TEDI 189). Pure.

import { describe, expect, it } from "vitest";
import { CALLS_A_MINUTE, callsAMinute, pacer } from "./pace";

describe("calls a minute", () => {
  it("few up to two accounts, many from the third", () => {
    expect(callsAMinute(0)).toBe(CALLS_A_MINUTE.few_accounts);
    expect(callsAMinute(2)).toBe(CALLS_A_MINUTE.few_accounts);
    expect(callsAMinute(3)).toBe(CALLS_A_MINUTE.many_accounts);
  });

  it("waits before the call that would be one too many, and not before the others", async () => {
    let now = 0;
    const waits: number[] = [];
    const next = pacer(3, {
      now: () => now,
      sleep: async (ms) => {
        waits.push(ms);
        now += ms;
      },
    });
    for (let i = 0; i < 3; i += 1) {
      await next();
      now += 1000;
    }
    expect(waits).toEqual([]);
    await next();
    expect(waits).toEqual([57_000]);
    // The second one's minute ends a second after the first one's.
    await next();
    expect(waits).toEqual([57_000, 1000]);
  });
});
