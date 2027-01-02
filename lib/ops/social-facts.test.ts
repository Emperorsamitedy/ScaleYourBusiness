// Which accounts a run should have got to (TASKS-TEDI 191): one that waits for a
// new sign-in is nobody's late run, and one read by hand hides no other.

import { describe, expect, it } from "vitest";
import type { AccountSeen } from "./social-facts";
import { accountsBehind } from "./social-facts";

const NOW = new Date("2027-01-10T12:00:00Z");
const hoursAgo = (n: number) => new Date(NOW.getTime() - n * 3_600_000).toISOString();
const GIVEN = {
  posting: "granted",
  analytics: "granted",
  comments: "granted",
  messaging: "granted",
};
const one = (over: Partial<AccountSeen> = {}): AccountSeen => ({
  areas: GIVEN,
  status: "connected",
  connected_at: hoursAgo(24 * 20),
  sweep: hoursAgo(1),
  read: hoursAgo(7),
  ...over,
});
const of = (...rows: AccountSeen[]) => accountsBehind(rows, NOW);

describe("accountsBehind", () => {
  it("accounts both runs got to are behind in neither", () => {
    expect(of(one(), one())).toEqual({
      inbox_accounts: 2,
      waiting: 0,
      sweep_behind: 0,
      read_behind: 0,
    });
  });

  it("one that waits for a new sign-in is only waiting, however long ago it was read", () => {
    const paused = one({ status: "paused", sweep: hoursAgo(90), read: hoursAgo(90) });
    expect(of(paused)).toEqual({ inbox_accounts: 0, waiting: 1, sweep_behind: 0, read_behind: 0 });
  });

  it("one just read doesn't hide another left behind", () => {
    const left = one({ sweep: hoursAgo(5), read: hoursAgo(40) });
    expect(of(one({ read: hoursAgo(0) }), left)).toMatchObject({ sweep_behind: 1, read_behind: 1 });
  });

  it("never read counts from the day it was connected", () => {
    const never = { sweep: null, read: null };
    expect(of(one({ ...never, connected_at: hoursAgo(2) }))).toMatchObject({
      sweep_behind: 0,
      read_behind: 0,
    });
    expect(of(one({ ...never, connected_at: hoursAgo(50) }))).toMatchObject({
      sweep_behind: 1,
      read_behind: 1,
    });
  });

  it("what wasn't given is no run's to read", () => {
    const posts = { ...GIVEN, comments: "missing", messaging: "not_requested" };
    expect(of(one({ areas: posts, sweep: null }))).toMatchObject({
      inbox_accounts: 0,
      sweep_behind: 0,
    });
    expect(of(one({ areas: { ...GIVEN, analytics: "missing" }, read: null })).read_behind).toBe(0);
  });
});
