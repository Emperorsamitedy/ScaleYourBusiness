// W-6 against the database: a goal off its path and a season ahead raise an
// alert through the same sweep as cash and stock, once, sharing the day's one
// phone alert; and the warning email's stop link switches the warning emails
// off for its own owner only, with no sign-in. Clocks are pinned to a Tuesday
// in November: Budapest is UTC+1, so 09:00 UTC is mid-morning.

import "dotenv/config";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "../../db";
import { users, warningAlerts, watchActivity } from "../../db/schema";
import type { EmailFetch } from "../auth/email";
import { fakePushService } from "../push/send";
import { business, cleanup, device } from "../push/test-fixtures";
import { stopToken as summaryStopToken } from "../summary/switch";
import { stopWarningEmails, viewWarningStop, warningStopToken } from "./prefs";
import { raiseDueWarningAlerts } from "./sweep";
import { warningPref } from "./switch";

const NOW = new Date("2026-11-10T09:00:00Z");
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const ago = (ms: number) => new Date(NOW.getTime() - ms);

const GOAL =
  "Alert: this goal has been off track for 3 weekly checks in a row. A full review of everything since day zero comes next.";
const SEASON =
  "Busy weeks ahead: last year the same 2 weeks ran at 1.8× your normal week. This year they start on 2026-12-01, in 3 weeks.";

afterAll(cleanup);
beforeEach(() => {
  vi.stubEnv("RESEND_API_KEY", "re_test_key");
  vi.stubEnv("APP_URL", "https://app.example");
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

type Business = Awaited<ReturnType<typeof business>>;

const goalLine = (b: Business, at: Date, goalId = "goal-1") =>
  db.insert(watchActivity).values({
    profile_id: b.profile_id,
    at: at.toISOString(),
    kind: "goal_alert",
    detail: GOAL,
    meta: { goal_id: goalId, consecutive_off_track: 3 },
  });

const seasonLine = (b: Business, at: Date, startsOn = "2026-12-01", run = "busy") =>
  db.insert(watchActivity).values({
    profile_id: b.profile_id,
    at: at.toISOString(),
    kind: "season_warning",
    detail: SEASON,
    meta: { run, starts_on: startsOn, starts_in_weeks: 3 },
  });

async function setup() {
  const b = await business();
  await device(b);
  const push = fakePushService();
  const sent: { text: string; headers?: Record<string, string> }[] = [];
  const fetchImpl: EmailFetch = async (_url, init) => {
    sent.push(JSON.parse(String(init.body)) as (typeof sent)[number]);
    return new Response(JSON.stringify({ id: `email-${sent.length}` }), { status: 200 });
  };
  const sweep = () => raiseDueWarningAlerts(NOW, { profileIds: [b.profile_id], push, fetchImpl });
  const alerts = () =>
    db.select().from(warningAlerts).where(eq(warningAlerts.profile_id, b.profile_id));
  return { b, push, sent, sweep, alerts };
}

describe("W-6: a goal off its path raises an alert", () => {
  it("tells it once, by phone to Goals and by one email with the watch's own sentence", async () => {
    const { b, push, sent, sweep, alerts } = await setup();
    await goalLine(b, ago(HOUR));
    expect(await sweep()).toMatchObject({ looked: 1, news: 1, alerts: 1, emails: 1, failed: 0 });
    expect(push.sent[0]?.payload).toMatchObject({
      body: "A goal of yours has been off track for weeks",
      url: "/progress",
    });
    expect(sent[0]?.text).toContain(GOAL);
    expect(sent[0]?.text).toContain("https://app.example/progress");
    expect((await alerts())[0]).toMatchObject({ kind: "goal_alert", email_outcome: "sent" });
    expect(await sweep()).toMatchObject({ looked: 0, alerts: 0 });
  });

  it("stays quiet when the same goal was said three weeks ago, and tells another goal", async () => {
    const { b, push, sweep } = await setup();
    await goalLine(b, ago(21 * DAY));
    await goalLine(b, ago(HOUR));
    expect(await sweep()).toMatchObject({ looked: 1, news: 0, alerts: 0 });
    expect(push.sent).toHaveLength(0);
    await goalLine(b, ago(HOUR / 2), "goal-2");
    expect(await sweep()).toMatchObject({ news: 1, alerts: 1 });
  });
});

describe("W-6: a season ahead raises an alert", () => {
  it("tells a stretch the first week it is said, and not the week after", async () => {
    const { b, push, sent, sweep } = await setup();
    await seasonLine(b, ago(7 * DAY), "2026-12-01");
    await seasonLine(b, ago(HOUR), "2026-11-30");
    // Last week's line is past the window and was this stretch: this week's is not news.
    expect(await sweep()).toMatchObject({ looked: 1, news: 0, alerts: 0 });
    expect(push.sent).toHaveLength(0);
    expect(sent).toHaveLength(0);
  });

  it("tells a new stretch by phone to Seasons, and shares the day's one alert with a goal", async () => {
    const { b, push, sweep } = await setup();
    await seasonLine(b, ago(HOUR));
    await goalLine(b, ago(HOUR));
    expect(await sweep()).toMatchObject({ news: 2, alerts: 2, emails: 1 });
    // Two warnings of two kinds are one alert, counted, tapping to Home.
    expect(push.sent).toHaveLength(1);
    expect(push.sent[0]?.payload).toMatchObject({ body: "2 warnings worth knowing", url: "/home" });
  });
});

describe("W-6: the stop link needs no sign-in and stops only its own owner's warning emails", () => {
  it("is in the email and its headers, and switches that owner's warning emails off", async () => {
    const { b, sent, sweep } = await setup();
    await goalLine(b, ago(HOUR));
    await sweep();
    const token = warningStopToken(b.user_id);
    expect(sent[0]?.text).toContain(`https://app.example/warnings/stop/${token}`);
    expect(sent[0]?.headers?.["List-Unsubscribe"]).toBe(
      `<https://app.example/api/warnings/stop/${token}>`,
    );

    // This owner has a phone switched on (setup), so the page may say so.
    expect(await viewWarningStop(token)).toEqual({ stopped: false, phone: true });
    expect(await stopWarningEmails(token)).toEqual({ stopped: true });
    expect(await viewWarningStop(token)).toEqual({ stopped: true, phone: true });
    const [u] = await db
      .select({ prefs: users.notification_prefs })
      .from(users)
      .where(eq(users.id, b.user_id));
    expect(warningPref(u?.prefs)).toBe(false);
    // Twice is the same.
    expect(await stopWarningEmails(token)).toEqual({ stopped: true });
  });

  it("says no phone is on when this person has switched none on", async () => {
    const b = await business();
    expect(await viewWarningStop(warningStopToken(b.user_id))).toEqual({
      stopped: false,
      phone: false,
    });
  });

  it("leaves every other owner, and every other preference, as it was", async () => {
    const one = await business();
    const other = await business();
    await db
      .update(users)
      .set({ notification_prefs: { weekly_summary: true } })
      .where(eq(users.id, one.user_id));
    await stopWarningEmails(warningStopToken(one.user_id));
    const rows = await db
      .select({ id: users.id, prefs: users.notification_prefs })
      .from(users)
      .where(eq(users.account_id, one.account_id));
    expect(rows[0]?.prefs).toMatchObject({ weekly_summary: true, warning_emails: false });
    const [o] = await db
      .select({ prefs: users.notification_prefs })
      .from(users)
      .where(eq(users.id, other.user_id));
    expect(warningPref(o?.prefs)).toBeNull();
  });

  it("refuses a forged token, a token for no user, and the weekly summary's token", async () => {
    const b = await business();
    const [id, mac] = warningStopToken(b.user_id).split(".") as [string, string];
    expect(
      await stopWarningEmails(`${id}.${(mac[0] === "A" ? "B" : "A") + mac.slice(1)}`),
    ).toBeNull();
    expect(await stopWarningEmails(warningStopToken(crypto.randomUUID()))).toBeNull();
    expect(await stopWarningEmails(summaryStopToken(b.user_id))).toBeNull();
    expect(await viewWarningStop("not-a-token")).toBeNull();
    const [u] = await db
      .select({ prefs: users.notification_prefs })
      .from(users)
      .where(eq(users.id, b.user_id));
    expect(warningPref(u?.prefs)).toBeNull();
  });
});
