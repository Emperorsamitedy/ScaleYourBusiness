// Idea 53 (I-53.4): pushPlan at its boundaries. Pure: no database.
// Budapest is UTC+1 on 2026-11-10 (winter) and UTC+2 on 2026-07-10 (summer).

import { describe, expect, it } from "vitest";
import type { QueuedItem } from "./plan";
import { inQuietHours, kindWords, nextRelease, pushPlan, pushWords } from "./plan";

const ZONE = "Europe/Budapest";
const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const C = "33333333-3333-4333-8333-333333333333";

const item = (id: string, over: Partial<QueuedItem> = {}): QueuedItem => ({
  proposal_id: id,
  status: "pending",
  kind: "price_increase",
  expires_at: "2026-12-31T00:00:00.000Z",
  ...over,
});

const at = (iso: string) => new Date(iso);
const base = {
  zone: ZONE,
  halted: false,
  devices: 1,
  lastSentAt: null,
  queued: [item(A)],
};

describe("quiet hours, 21:00 to 08:00 in the business's zone", () => {
  it("07:59 local is quiet, 08:00 is not", () => {
    expect(inQuietHours(at("2026-11-10T06:59:00Z"), ZONE)).toBe(true);
    expect(inQuietHours(at("2026-11-10T07:00:00Z"), ZONE)).toBe(false);
  });

  it("20:59 local is not quiet, 21:00 is", () => {
    expect(inQuietHours(at("2026-11-10T19:59:00Z"), ZONE)).toBe(false);
    expect(inQuietHours(at("2026-11-10T20:00:00Z"), ZONE)).toBe(true);
  });

  it("follows daylight saving: 08:00 in July is 06:00 UTC", () => {
    expect(inQuietHours(at("2026-07-10T05:59:00Z"), ZONE)).toBe(true);
    expect(inQuietHours(at("2026-07-10T06:00:00Z"), ZONE)).toBe(false);
  });

  it("holds an evening proposal until 08:00 the next morning", () => {
    const plan = pushPlan({ ...base, now: at("2026-11-10T20:30:00Z") });
    expect(plan).toMatchObject({ act: "hold", why: "quiet_hours", keep: [A] });
    expect(plan.act === "hold" && plan.until).toBe("2026-11-11T07:00:00.000Z");
  });

  it("holds a 03:00 proposal until 08:00 the same morning", () => {
    expect(nextRelease(at("2026-11-11T02:00:00Z"), ZONE).toISOString()).toBe(
      "2026-11-11T07:00:00.000Z",
    );
  });

  it("sends a held proposal at 08:00", () => {
    const plan = pushPlan({ ...base, now: at("2026-11-11T07:00:00Z") });
    expect(plan.act).toBe("send");
  });

  it("uses the zone it is given, not the server's", () => {
    // 20:30 UTC is 15:30 in New York: not quiet there.
    expect(
      pushPlan({ ...base, zone: "America/New_York", now: at("2026-11-10T20:30:00Z") }).act,
    ).toBe("send");
  });
});

describe("at most one alert a day (ux-spec §9)", () => {
  it("holds a second alert the same local day until the next 08:00", () => {
    const plan = pushPlan({
      ...base,
      now: at("2026-11-10T15:00:00Z"),
      lastSentAt: "2026-11-10T07:05:00Z",
    });
    expect(plan).toMatchObject({ act: "hold", why: "daily_cap" });
    expect(plan.act === "hold" && plan.until).toBe("2026-11-11T07:00:00.000Z");
  });

  it("sends once the local day has turned, even under 24 hours later", () => {
    const plan = pushPlan({
      ...base,
      now: at("2026-11-11T07:00:00Z"),
      lastSentAt: "2026-11-10T19:30:00Z",
    });
    expect(plan.act).toBe("send");
  });

  it("counts the day in the business's zone: 23:30 UTC is already tomorrow in Budapest", () => {
    // Last sent 23:30 UTC on the 10th = 00:30 on the 11th locally (quiet, so it can't have been
    // sent then in practice, but the day arithmetic must still be the zone's).
    const plan = pushPlan({
      ...base,
      now: at("2026-11-11T09:00:00Z"),
      lastSentAt: "2026-11-10T23:30:00Z",
    });
    expect(plan).toMatchObject({ act: "hold", why: "daily_cap" });
  });
});

describe("quiet hours the business set (TASKS-TEDI 80)", () => {
  const plan = (now: string, quiet: { from: number; until: number }, over: object = {}) =>
    pushPlan({ ...base, ...over, quiet, now: at(now) });
  const until = (p: ReturnType<typeof plan>) => (p.act === "hold" ? p.until : p.act);

  it("holds inside one day, 01:00 to 06:00, and nowhere else", () => {
    const early = { from: 1, until: 6 };
    // 00:59 goes, 01:00 waits, 05:59 waits, 06:00 goes (Budapest, UTC+1).
    expect(plan("2026-11-10T23:59:00Z", early).act).toBe("send");
    expect(until(plan("2026-11-11T00:00:00Z", early))).toBe("2026-11-11T05:00:00.000Z");
    expect(until(plan("2026-11-11T04:59:00Z", early))).toBe("2026-11-11T05:00:00.000Z");
    expect(plan("2026-11-11T05:00:00Z", early).act).toBe("send");
    // The usual hours are gone: 22:00 is not quiet here.
    expect(plan("2026-11-10T21:00:00Z", early).act).toBe("send");
  });

  it("holds over midnight, 23:00 to 07:00", () => {
    const night = { from: 23, until: 7 };
    expect(plan("2026-11-10T21:59:00Z", night).act).toBe("send");
    expect(until(plan("2026-11-10T22:00:00Z", night))).toBe("2026-11-11T06:00:00.000Z");
    expect(plan("2026-11-11T06:00:00Z", night).act).toBe("send");
  });

  it("the same hour twice is no quiet hours, and the cap still waits for 08:00", () => {
    const none = { from: 3, until: 3 };
    for (let h = 0; h < 24; h++) {
      expect(plan(`2026-11-11T${String(h).padStart(2, "0")}:30:00Z`, none).act).toBe("send");
    }
    const capped = { lastSentAt: "2026-11-10T09:00:00Z" };
    expect(until(plan("2026-11-10T20:00:00Z", none, capped))).toBe("2026-11-11T07:00:00.000Z");
    // Half past midnight is a new date, not a new day of alerts.
    expect(until(plan("2026-11-10T23:30:00Z", none, capped))).toBe("2026-11-11T07:00:00.000Z");
    expect(plan("2026-11-11T07:00:00Z", none, capped).act).toBe("send");
  });

  it("what the cap held goes when the set quiet hours end, not at midnight", () => {
    const capped = { lastSentAt: "2026-11-10T09:00:00Z" };
    const early = { from: 1, until: 6 };
    expect(until(plan("2026-11-10T19:00:00Z", early, capped))).toBe("2026-11-11T05:00:00.000Z");
    expect(plan("2026-11-10T23:10:00Z", early, capped)).toMatchObject({ why: "daily_cap" });
    expect(plan("2026-11-11T05:00:00Z", early, capped).act).toBe("send");
  });

  it("a pause in the day is not the day's start: yesterday's alert leaves the morning free", () => {
    const lunch = { from: 13, until: 15 };
    const yesterday = { lastSentAt: "2026-11-10T15:00:00Z" }; // 16:00
    expect(plan("2026-11-11T08:00:00Z", lunch, yesterday).act).toBe("send");
    // Before 08:00 it is still yesterday's day of alerts, as with no quiet hours.
    expect(until(plan("2026-11-11T05:00:00Z", lunch, yesterday))).toBe("2026-11-11T07:00:00.000Z");
    // The pause itself holds, and ends when it says.
    expect(until(plan("2026-11-11T12:10:00Z", lunch, yesterday))).toBe("2026-11-11T14:00:00.000Z");
    // One went this morning: the next waits for tomorrow, not for the pause's end.
    const today = { lastSentAt: "2026-11-11T08:00:00Z" };
    expect(until(plan("2026-11-11T11:00:00Z", lunch, today))).toBe("2026-11-12T07:00:00.000Z");
    expect(until(plan("2026-11-11T12:10:00Z", lunch, today))).toBe("2026-11-12T07:00:00.000Z");
  });

  it("never sends two on one date: one just after midnight uses that day's", () => {
    const p = plan(
      "2026-11-11T09:00:00Z",
      { from: 1, until: 6 },
      {
        lastSentAt: "2026-11-10T23:30:00Z",
      },
    );
    expect(p).toMatchObject({ act: "hold", why: "daily_cap", until: "2026-11-12T05:00:00.000Z" });
    // And not at the next midnight either.
    const past = plan(
      "2026-11-11T23:10:00Z",
      { from: 1, until: 6 },
      { lastSentAt: "2026-11-10T23:30:00Z" },
    );
    expect(past).toMatchObject({ act: "hold", until: "2026-11-12T05:00:00.000Z" });
  });

  it("the night an hour is skipped: ending at 02:00, alerts start at 03:00", () => {
    // 29 March 2026: Budapest goes from 02:00 to 03:00 at 01:00 UTC.
    const p = plan("2026-03-29T00:30:00Z", { from: 22, until: 2 });
    expect(until(p)).toBe("2026-03-29T01:00:00.000Z");
    expect(plan("2026-03-29T01:00:00Z", { from: 22, until: 2 }).act).toBe("send");
  });

  it("the night an hour comes twice: ending at 03:00, both 02:30s are quiet", () => {
    // 25 October 2026: 03:00 becomes 02:00 again at 01:00 UTC.
    const night = { from: 22, until: 3 };
    expect(plan("2026-10-25T00:30:00Z", night).act).toBe("hold");
    expect(until(plan("2026-10-25T01:30:00Z", night))).toBe("2026-10-25T02:00:00.000Z");
  });

  it("is right in New York, and where the offset is half an hour", () => {
    const set = { from: 22, until: 7 };
    const ny = plan("2026-11-11T04:00:00Z", set, { zone: "America/New_York" });
    expect(until(ny)).toBe("2026-11-11T12:00:00.000Z");
    const delhi = plan("2026-11-10T20:00:00Z", set, { zone: "Asia/Kolkata" });
    expect(until(delhi)).toBe("2026-11-11T01:30:00.000Z");
  });

  it("whatever is set, a held alert can go at the time the plan named", () => {
    for (let from = 0; from < 24; from++) {
      for (let to = 0; to < 24; to += 3) {
        const p = plan(
          "2026-11-10T22:40:00Z",
          { from, until: to },
          {
            lastSentAt: "2026-11-10T09:00:00Z",
          },
        );
        const then = plan(until(p), { from, until: to }, { lastSentAt: "2026-11-10T09:00:00Z" });
        expect([p.act, then.act], `${from} to ${to}`).toEqual(["hold", "send"]);
      }
    }
  });
});

describe("grouping, and what the alert says", () => {
  it("one proposal: its kind in a few words, and its own card", () => {
    const plan = pushPlan({ ...base, now: at("2026-11-10T10:00:00Z") });
    expect(plan).toMatchObject({
      act: "send",
      send: [A],
      payload: {
        title: "ScaleX",
        body: "1 thing waits for your yes: a price change",
        url: `/proposals/${A}`,
      },
    });
  });

  it("several made in one run: one alert, a count, and the queue", () => {
    const plan = pushPlan({
      ...base,
      now: at("2026-11-10T10:00:00Z"),
      queued: [item(A), item(B, { kind: "customer_email" }), item(C)],
    });
    expect(plan).toMatchObject({
      act: "send",
      send: [A, B, C],
      payload: { body: "3 things wait for your yes", url: "/proposals" },
    });
  });

  it("never puts a proposal's own words on the lock screen", () => {
    const body = pushWords([item(A, { kind: "customer_email" })]).body;
    expect(body).toBe("1 thing waits for your yes: an email to customers");
    expect(body).not.toMatch(/\d{2,}|€|Ft|\$|@/);
  });

  it("names an unknown kind 'a proposal', never its free text", () => {
    expect(kindWords("something_new")).toBe("a proposal");
    expect(kindWords(null)).toBe("a proposal");
  });
});

describe("what is never sent", () => {
  it("nothing while the emergency stop is on, and the queue is dropped, not held", () => {
    const plan = pushPlan({ ...base, now: at("2026-11-10T10:00:00Z"), halted: true });
    expect(plan).toEqual({ act: "drop", why: "halted", drop: [A] });
  });

  it("nothing for a blocked proposal", () => {
    const plan = pushPlan({
      ...base,
      now: at("2026-11-10T10:00:00Z"),
      queued: [item(A, { status: "blocked" })],
    });
    expect(plan).toEqual({ act: "drop", why: "nothing_waiting", drop: [A] });
  });

  it("drops what was decided or expired meanwhile, and sends the rest", () => {
    const plan = pushPlan({
      ...base,
      now: at("2026-11-10T10:00:00Z"),
      queued: [
        item(A, { status: "approved" }),
        item(B, { expires_at: "2026-11-10T09:59:59.000Z" }),
        item(C),
      ],
    });
    expect(plan).toMatchObject({ act: "send", send: [C], drop: [A, B] });
    expect(plan.act === "send" && plan.payload.url).toBe(`/proposals/${C}`);
  });

  it("an expiry exactly now counts as expired", () => {
    const plan = pushPlan({
      ...base,
      now: at("2026-11-10T10:00:00Z"),
      queued: [item(A, { expires_at: "2026-11-10T10:00:00.000Z" })],
    });
    expect(plan.act).toBe("drop");
  });

  // Review 2026-10-30: the column reads back in Postgres format, which
  // sorts before an ISO "now" of the same UTC day as a string.
  it("a Postgres-format expiry later the same day still waits; an earlier one is stale", () => {
    const later = pushPlan({
      ...base,
      now: at("2026-11-10T10:00:00Z"),
      queued: [item(A, { expires_at: "2026-11-10 19:41:55.439+00" })],
    });
    expect(later).toMatchObject({ act: "send", send: [A] });
    const earlier = pushPlan({
      ...base,
      now: at("2026-11-10T10:00:00Z"),
      queued: [item(A, { expires_at: "2026-11-10 09:41:55.439+00" })],
    });
    expect(earlier).toMatchObject({ act: "drop", drop: [A] });
  });

  it("no device: dropped, so a phone switched on later doesn't get old alerts", () => {
    const plan = pushPlan({ ...base, now: at("2026-11-10T10:00:00Z"), devices: 0 });
    expect(plan).toEqual({ act: "drop", why: "no_devices", drop: [A] });
  });

  it("quiet hours hold the pending ones but still drop the stale ones", () => {
    const plan = pushPlan({
      ...base,
      now: at("2026-11-10T22:00:00Z"),
      queued: [item(A), item(B, { status: "rejected" })],
    });
    expect(plan).toMatchObject({ act: "hold", keep: [A], drop: [B] });
  });
});
