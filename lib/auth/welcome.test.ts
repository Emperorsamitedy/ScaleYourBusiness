// TASKS-TEDI 66: the welcome email goes once per person, ever; only for a
// first account; and never costs anybody their sign-in. The provider is a
// stub throughout: nothing is sent.

import "dotenv/config";
import { eq, inArray } from "drizzle-orm";
import type * as NextServer from "next/server";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const scheduled = vi.hoisted(() => ({ jobs: [] as (() => Promise<unknown>)[], outside: false }));
vi.mock("next/server", async (original) => ({
  ...(await original<typeof NextServer>()),
  after: (job: () => Promise<unknown>) => {
    if (scheduled.outside) throw new Error("`after` was called outside a request scope");
    scheduled.jobs.push(job);
  },
}));

import { db } from "../../db";
import {
  accounts,
  authSessions,
  businessProfiles,
  intakeEvents,
  loginTokens,
  rateLimits,
  teamInvites,
  users,
  welcomeEmails,
} from "../../db/schema";
import { bootstrapIntake } from "../intake/service";
import { journeyOf } from "../journey/stage";
import type { EmailFetch } from "./email";
import { welcomeEmailContent, welcomeNext } from "./email-content";
import { requestLogin } from "./service";
import { redeemLogin, signInWithEmail } from "./sign-in";
import { sendWelcome, WELCOME_RATE_LIMIT_WAIT_MS, welcomeHash } from "./welcome";

process.env.CONNECTOR_KEY ??= "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

const KEYS = ["RESEND_API_KEY", "APP_URL"] as const;
const before = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
const emails: string[] = [];
const email = () => {
  const e = `welcome-${crypto.randomUUID()}@example.com`;
  emails.push(e);
  return e;
};

beforeEach(() => {
  scheduled.jobs.length = 0;
  scheduled.outside = false;
  process.env.RESEND_API_KEY = "test-not-a-key";
  process.env.APP_URL = "https://app.example/";
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  for (const k of KEYS) {
    if (before[k] === undefined) delete process.env[k];
    else process.env[k] = before[k];
  }
});
afterAll(async () => {
  await db.delete(welcomeEmails).where(inArray(welcomeEmails.email_hash, emails.map(welcomeHash)));
  const rows = await db.select().from(users).where(inArray(users.email, emails));
  const accountIds = rows.map((r) => r.account_id);
  if (accountIds.length > 0) {
    await db.delete(authSessions).where(inArray(authSessions.account_id, accountIds));
    await db.delete(teamInvites).where(inArray(teamInvites.account_id, accountIds));
    await db.update(accounts).set({ owner_user_id: null }).where(inArray(accounts.id, accountIds));
    await db.delete(users).where(inArray(users.account_id, accountIds));
    await db.delete(businessProfiles).where(inArray(businessProfiles.account_id, accountIds));
    await db.delete(accounts).where(inArray(accounts.id, accountIds));
  }
  await db.delete(loginTokens).where(inArray(loginTokens.email, emails));
  await db.delete(rateLimits).where(
    inArray(
      rateLimits.key,
      emails.map((e) => `login:email:${e}:3600000`),
    ),
  );
});

interface Sent {
  key: string | null;
  to: string[];
  subject: string;
  text: string;
  html: string;
}
/** A provider that answers each call with the next status (the last one repeats). */
function provider(...statuses: (number | "timeout")[]) {
  const sent: Sent[] = [];
  const answer: EmailFetch = async (_url, init) => {
    const body = JSON.parse(String(init.body)) as Omit<Sent, "key">;
    sent.push({ ...body, key: new Headers(init.headers).get("Idempotency-Key") });
    const status = statuses[Math.min(sent.length, statuses.length) - 1] ?? 200;
    if (status === "timeout") throw new DOMException("late", "TimeoutError");
    return new Response(JSON.stringify({ id: "re_1" }), { status });
  };
  return { sent, answer };
}
const person = (e: string) => ({ email: e, account_id: crypto.randomUUID() });
const row = async (e: string) =>
  (
    await db
      .select()
      .from(welcomeEmails)
      .where(eq(welcomeEmails.email_hash, welcomeHash(e)))
  )[0];

describe("the welcome email: once per person", () => {
  it("sends one, records it, and never sends another", async () => {
    const who = person(email());
    const p = provider(200);
    expect(await sendWelcome(who, p.answer)).toBe("sent");
    expect(await sendWelcome(who, p.answer)).toBe("already");
    // The same person, however the address was typed.
    expect(await sendWelcome({ ...who, email: ` ${who.email.toUpperCase()} ` }, p.answer)).toBe(
      "already",
    );
    expect(p.sent).toHaveLength(1);
    expect(p.sent[0]!.to).toEqual([who.email]);
    expect((await row(who.email))!.outcome).toBe("sent");
  });

  it("two first sign-ins at once send one", async () => {
    const e = email();
    const p = provider(200);
    const out = await Promise.all([1, 2, 3].map(() => sendWelcome(person(e), p.answer)));
    expect(out.sort()).toEqual(["already", "already", "sent"]);
    expect(p.sent).toHaveLength(1);
  });

  it("tries a lost answer once more under the same key, and no more than that", async () => {
    const back = provider("timeout", 200);
    const a = person(email());
    expect(await sendWelcome(a, back.answer)).toBe("sent");
    expect(back.sent).toHaveLength(2);
    expect(back.sent[0]!.key).toBe(back.sent[1]!.key);
    expect(back.sent[0]!.key).toMatch(/^welcome-[0-9a-f]{64}$/);

    const down = provider(500);
    const b = person(email());
    expect(await sendWelcome(b, down.answer)).toBe("unknown");
    expect(down.sent).toHaveLength(2);
    expect(await sendWelcome(b, down.answer)).toBe("already");

    // A refusal is an answer: it isn't asked again.
    const no = provider(422);
    expect(await sendWelcome(person(email()), no.answer)).toBe("refused");
    expect(no.sent).toHaveLength(1);
  });

  it("waits out a rate limit and tries once more under the same key, and no more than that", async () => {
    const waits: number[] = [];
    const pause = async (ms: number) => void waits.push(ms);

    const busy = provider(429, 200);
    const a = person(email());
    expect(await sendWelcome(a, busy.answer, pause)).toBe("sent");
    expect(busy.sent).toHaveLength(2);
    expect(busy.sent[0]!.key).toBe(busy.sent[1]!.key);
    expect(waits).toEqual([WELCOME_RATE_LIMIT_WAIT_MS]);
    expect((await row(a.email))!.outcome).toBe("sent");

    // Still limited: the one retry is spent, and there is no wait after it.
    waits.length = 0;
    const full = provider(429);
    const b = person(email());
    expect(await sendWelcome(b, full.answer, pause)).toBe("refused");
    expect(full.sent).toHaveLength(2);
    expect(waits).toHaveLength(1);
    expect((await row(b.email))!.outcome).toBe("refused");

    // Any other refusal is neither waited for nor asked again.
    waits.length = 0;
    const no = provider(403, 200);
    expect(await sendWelcome(person(email()), no.answer, pause)).toBe("refused");
    expect(no.sent).toHaveLength(1);
    expect(waits).toHaveLength(0);
  });

  it("claims nothing when it has no key, or no address for its button", async () => {
    const e = email();
    const p = provider(200);
    delete process.env.RESEND_API_KEY;
    expect(await sendWelcome(person(e), p.answer)).toBe("not_configured");
    process.env.RESEND_API_KEY = "test-not-a-key";
    delete process.env.APP_URL;
    expect(await sendWelcome(person(e), p.answer)).toBe("not_configured");
    expect(p.sent).toHaveLength(0);
    expect(await row(e)).toBeUndefined();
  });

  it("holds and logs no address, and never throws", async () => {
    const who = person(email());
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await sendWelcome(who, provider(200).answer);
    expect(JSON.stringify(await row(who.email))).not.toContain(who.email);
    expect(JSON.stringify(log.mock.calls)).not.toContain(who.email);
    expect(JSON.stringify(log.mock.calls)).toContain(who.account_id);

    vi.spyOn(db, "insert").mockImplementation(() => {
      throw new Error("the database is away");
    });
    expect(await sendWelcome(person(email()), provider(200).answer)).toBe("failed");
  });
});

describe("who gets one", () => {
  const run = async () => {
    const p = provider(200);
    vi.stubGlobal("fetch", p.answer);
    for (const job of scheduled.jobs.splice(0)) await job();
    return p.sent;
  };

  it("a new address, after its sign-in was answered, and not again at the next one", async () => {
    const e = email();
    const session = await signInWithEmail(e, null, { language: "hu-HU" });
    expect(session.session_token).toBeTruthy();
    // Nothing went yet: the sign-in never waits for it.
    expect(scheduled.jobs).toHaveLength(1);
    const [sent] = await run();
    expect(sent!.subject).toBe("Üdvözöljük a ScaleX-ben");
    expect(sent!.html).toContain('href="https://app.example/home"');

    await signInWithEmail(e, null);
    expect(scheduled.jobs).toHaveLength(0);
  });

  it("nobody who had an account before the welcome existed, removed people included", async () => {
    const old = email();
    const [account] = await db
      .insert(accounts)
      .values({ reporting_currency: "HUF", locale: "en-GB" })
      .returning({ id: accounts.id });
    const [u] = await db
      .insert(users)
      .values({ account_id: account!.id, email: old, display_name: "Old", role: "owner" })
      .returning({ id: users.id });
    await signInWithEmail(old, null);
    expect(scheduled.jobs).toHaveLength(0);

    // Taken off that team since: signing in makes a business of their own, and still no welcome.
    const keeper = email();
    await db
      .insert(users)
      .values({ account_id: account!.id, email: keeper, display_name: "K", role: "owner" });
    await db.update(users).set({ removed_at: new Date().toISOString() }).where(eq(users.id, u!.id));
    const again = await signInWithEmail(old, null);
    expect(again.account_id).not.toBe(account!.id);
    expect(scheduled.jobs).toHaveLength(0);
  });

  it("nobody who only accepts a team invite", async () => {
    const host = await signInWithEmail(email(), null);
    scheduled.jobs.length = 0;
    const guest = email();
    const [invite] = await db
      .insert(teamInvites)
      .values({
        account_id: host.account_id,
        email: guest,
        role: "viewer",
        token_hash: crypto.randomUUID(),
        expires_at: new Date(Date.now() + 86_400_000).toISOString(),
        invited_by: host.user_id,
      })
      .returning({ id: teamInvites.id });
    const login = await requestLogin(guest, null, invite!.id);
    const joined = await redeemLogin(login.token);
    expect(joined.account_id).toBe(host.account_id);
    expect(scheduled.jobs).toHaveLength(0);
  });

  it("somebody keeping an idea goes back to that check; any other way back is Home", async () => {
    await signInWithEmail(email(), null, undefined, { business: false, back: "/i/AbCdEfGh12" });
    await signInWithEmail(email(), null, undefined, { back: "/customers" });
    const [idea, business] = await run();
    expect(idea!.text).toContain("https://app.example/i/AbCdEfGh12");
    expect(idea!.text).toContain("Your idea check is where you left it.");
    expect(business!.text).toContain("https://app.example/home");
    expect(business!.text).not.toContain("idea");
  });

  it("somebody who answered the questions before signing up is not asked to start them", async () => {
    const fresh = await bootstrapIntake();
    await signInWithEmail(email(), fresh.profile_id);
    const answered = await bootstrapIntake();
    await db.insert(intakeEvents).values({
      profile_id: answered.profile_id,
      kind: "funnel_core_completed",
    });
    await signInWithEmail(email(), answered.profile_id);

    const [before, after] = await run();
    expect(before!.text).toContain("about eight minutes of questions");
    expect(after!.text).not.toContain("eight minutes");
    // The core questions are done and more are open, so it is going on, not starting (TASKS-TEDI 63).
    expect(after!.text).toContain("you carry on where you stopped");
    expect(after!.text).toContain("https://app.example/home");
  });

  it("a sign-in still works where nothing can run afterwards", async () => {
    scheduled.outside = true;
    const session = await signInWithEmail(email(), null);
    expect(session.session_token).toBeTruthy();
    expect(scheduled.jobs).toHaveLength(0);
  });
});

describe("what it says", () => {
  it("names the step this business is at, in lib/journey's own terms", () => {
    const f = {
      currency_chosen: false,
      facts: 0,
      core_done: false,
      open_questions: 90,
      has_report: false,
      connections: 0,
      mode_decided: false,
      wanted: [],
    };
    const at = (facts: Partial<typeof f>) => welcomeNext(journeyOf({ ...f, ...facts }));
    expect(at({})).toBe("next");
    // The language step alone is not an answer to a question.
    expect(at({ currency_chosen: true })).toBe("next");
    expect(at({ facts: 3 })).toBe("nextStarted");
    expect(at({ facts: 30, core_done: true })).toBe("nextStarted");
    expect(at({ facts: 0, core_done: true })).toBe("nextStarted");
    expect(at({ facts: 90, core_done: true, open_questions: 9 })).toBe("nextDiagnosis");
    expect(at({ facts: 30, core_done: true, has_report: true })).toBe("nextReady");
  });

  it("what ScaleX does, one next step and one button", () => {
    const c = welcomeEmailContent({ origin: "https://app.example" });
    expect(c.subject).toBe("Welcome to ScaleX");
    expect(c.text).toContain("Nothing runs until you approve it.");
    expect(c.text).toContain("Carry on in ScaleX: https://app.example/home");
    expect(c.html.match(/<a /g)).toHaveLength(1);
  });
});
