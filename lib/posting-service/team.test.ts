// What only ScaleX's team can put right at the posting service: the bill or
// the key. Kept until a sign-in works, so /ops can show it.

import "dotenv/config";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { teamTrouble, teamTroubleOver, teamTroubles, tellTeam } from "./team";

beforeAll(teamTroubleOver);
afterAll(teamTroubleOver);

describe("what the team has to look at", () => {
  it("the bill for a card or the plan's limit; the key for everything else", () => {
    expect(teamTrouble({ status: 402, code: null })).toBe("billing");
    expect(teamTrouble({ status: 403, code: "usage_limit_reached" })).toBe("billing");
    expect(teamTrouble({ status: 403, code: "account_deletion_scheduled" })).toBe("billing");
    expect(teamTrouble({ status: 401, code: null })).toBe("key");
    expect(teamTrouble({ status: 403, code: "read_only_key" })).toBe("key");
  });

  it("is kept once for each, with its last time, until a sign-in works", async () => {
    const first = new Date("2026-12-29T10:00:00Z");
    const last = new Date("2026-12-30T10:00:00Z");
    await tellTeam(null, { status: 401, code: null }, first);
    await tellTeam(null, { status: 402, code: "payment_required" }, first);
    await tellTeam(null, { status: 402, code: "payment_required" }, last);
    expect(await teamTroubles()).toEqual([
      { trouble: "billing", at: last },
      { trouble: "key", at: first },
    ]);
    await teamTroubleOver();
    expect(await teamTroubles()).toEqual([]);
  });
});
