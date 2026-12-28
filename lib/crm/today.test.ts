// "People to write to today", against the database: who is on it, the yes and
// the send through the campaign engine with a fake Resend, and the rest that
// holds for every campaign. No model and no network is reached.

import "dotenv/config";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "../../db";
import {
  accounts,
  businessProfiles,
  campaignSends,
  connections,
  contactSuppressions,
  contactVisits,
  contacts,
  contentItems,
  customerMessages,
  decisionLog,
  executionAttempts,
  executionHalts,
  executions,
  fieldRecords,
  intakeEvents,
  modeDecisions,
  proposals,
  supportTickets,
  users,
} from "../../db/schema";
import type { DraftLlm } from "../content/draft";
import { confidence } from "../core/confidence";
import { createField } from "../core/field";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import { consentToCampaignEmail } from "../execution/email-consent";
import { haltExecutions, resumeExecutions } from "../execution/engine";
import { setStationUnchecked } from "../ladder/ladder";
import type { MailFetch } from "../execution/providers/email-campaign";
import { createEmailCampaignExecutor } from "../execution/providers/email-campaign";
import { bootstrapIntake } from "../intake/service";
import { writeField } from "../profile/field-store";
import type { LimitLlm } from "../proposals/hard-limits";
import { createProposal } from "../proposals/service";
import { campaignReviewVerdict } from "./campaign-review";
import { dbCampaignBackend, sendCampaignNow } from "./campaign-send";
import type { ConsentStatus } from "./contacts";
import { addContact, emailHash, eraseContact } from "./contacts";
import { importContacts } from "./import";
import { jurisdictionTableHash, lawReviewVerdict } from "./law-review";
import { CONTACT_REST_DAYS, TODAY_GOOD_DAYS, writtenRecently } from "./rest";
import { RHYTHM } from "./rhythm";
import { notNow, peopleToday } from "./today";
import {
  MESSAGE,
  changeMessage,
  liveMessages,
  messageFrame,
  shownHash,
  wholeEmail,
  writeMessage,
} from "./today-messages";
import { prepareToday } from "./today-run";
import { sendToday } from "./today-send";

const DAY = 86_400_000;
const NOW = new Date();
const ago = (n: number) => new Date(NOW.getTime() - n * DAY).toISOString().slice(0, 10);
const made: { account_id: string; profile_id: string }[] = [];
const checks = {
  lawReview: async () =>
    lawReviewVerdict(
      { table_sha256: jurisdictionTableHash(), reviewed_on: "2026-10-18" },
      jurisdictionTableHash(),
    ),
  campaignReview: async () => campaignReviewVerdict({ reviewed_on: "2026-10-20" }),
};
const limitLlm: LimitLlm = async () => ({ text: JSON.stringify({ limits: [] }), calls: [] });
let drafts = 0;
const draftLlm: DraftLlm = async () => {
  drafts += 1;
  return { text: `It would be lovely to see you in the workshop again. Note ${drafts}.` };
};
const ENV = ["SESSION_D_REAL_WRITES", "RESEND_API_KEY", "APP_URL", "EMAIL_FROM"] as const;
const before: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const k of ENV) before[k] = process.env[k];
  process.env.SESSION_D_REAL_WRITES = "on";
  process.env.RESEND_API_KEY = "re_test_today";
  process.env.APP_URL = "https://syb.test";
  process.env.EMAIL_FROM = "ScaleX <hello@send.syb.test>";
  drafts = 0;
  vi.stubGlobal("fetch", async () => {
    throw new Error("the network was touched");
  });
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
  for (const k of ENV) {
    if (before[k] === undefined) delete process.env[k];
    else process.env[k] = before[k];
  }
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
afterAll(async () => {
  const p = made.map((m) => m.profile_id);
  const a = made.map((m) => m.account_id);
  if (p.length === 0) return;
  await db.delete(campaignSends).where(inArray(campaignSends.profile_id, p));
  const runs = await db
    .select({ id: executions.id })
    .from(executions)
    .where(inArray(executions.profile_id, p));
  if (runs.length > 0)
    await db.delete(executionAttempts).where(
      inArray(
        executionAttempts.execution_id,
        runs.map((r) => r.id),
      ),
    );
  await db.delete(executions).where(inArray(executions.profile_id, p));
  await db.delete(contentItems).where(inArray(contentItems.profile_id, p));
  await db.delete(customerMessages).where(inArray(customerMessages.profile_id, p));
  await db.delete(proposals).where(inArray(proposals.profile_id, p));
  await db.delete(supportTickets).where(inArray(supportTickets.account_id, a));
  await db.delete(contacts).where(inArray(contacts.account_id, a));
  await db.delete(contactSuppressions).where(inArray(contactSuppressions.account_id, a));
  await db.delete(connections).where(inArray(connections.account_id, a));
  await db.delete(modeDecisions).where(inArray(modeDecisions.profile_id, p));
  await db.delete(intakeEvents).where(inArray(intakeEvents.profile_id, p));
  await db.delete(fieldRecords).where(inArray(fieldRecords.profile_id, p));
  await db.delete(executionHalts).where(inArray(executionHalts.account_id, a));
  await db.delete(users).where(inArray(users.account_id, a));
  await db.delete(businessProfiles).where(inArray(businessProfiles.id, p));
  await db.delete(accounts).where(inArray(accounts.id, a));
});

async function say(profileId: string, key: string, value: unknown) {
  const at = isoDateTime(NOW.toISOString());
  await writeField(
    profileId,
    createField<unknown>({
      id: fieldId(key),
      value,
      status: "answered",
      confidence: confidence(0.75),
      source: { kind: "owner_input" },
      observed_at: at,
      recorded_at: at,
    }),
  );
}

async function business() {
  const s = await bootstrapIntake();
  made.push(s);
  await say(s.profile_id, "identity.legal_name", "Emberworks");
  await say(s.profile_id, "legal.country", "Hungary");
  await say(s.profile_id, "legal.postal_address", "Kossuth Lajos utca 12, 1053 Budapest");
  await db.insert(modeDecisions).values({
    profile_id: s.profile_id,
    mode: "instant",
    watch_weeks: null,
    inputs: { reasons: ["test"] },
    reasoning: "test",
    confidence: "0.900",
    review_at: new Date(NOW.getTime() + 42 * DAY).toISOString(),
  });
  const [u] = await db
    .insert(users)
    .values({
      account_id: s.account_id,
      email: `today-${crypto.randomUUID()}@test.local`,
      display_name: "Owner",
      role: "owner",
    })
    .returning({ id: users.id });
  await consentToCampaignEmail({
    accountId: s.account_id,
    senderName: "Emberworks",
    replyTo: "hello@emberworks.test",
    confirmation: "allow",
  });
  return {
    accountId: s.account_id,
    profileId: s.profile_id,
    userId: u!.id,
    tag: crypto.randomUUID().slice(0, 8),
  };
}
type B = Awaited<ReturnType<typeof business>>;

async function came(
  b: B,
  name: string,
  days: number[],
  consent: ConsentStatus = "explicit_consent",
) {
  const c = await addContact(b.accountId, {
    email: `${name}-${b.tag}@customers.test`,
    name,
    consent: { status: consent, source: "test" },
  });
  if (days.length > 0)
    await db
      .insert(contactVisits)
      .values(days.map((d) => ({ account_id: b.accountId, contact_id: c.id, day: ago(d) })));
  return c;
}
async function suppress(b: B, email: string) {
  await db
    .insert(contactSuppressions)
    .values({ account_id: b.accountId, email_hash: emailHash(email), reason: "unsubscribed" });
}
/** Late by their own rhythm: every fifteen days, last here 45 days ago. */
const LATE = [90, 75, 60, 45];

function fake() {
  const to: string[] = [];
  const texts: string[] = [];
  const send: MailFetch = async (_url, init) => {
    const m = JSON.parse(String(init.body)) as { to: string[]; text: string };
    to.push(m.to[0]!);
    texts.push(m.text);
    return new Response(JSON.stringify({ id: `re_${crypto.randomUUID()}` }), { status: 200 });
  };
  const sleep = async () => undefined;
  return {
    to,
    texts,
    provider: createEmailCampaignExecutor({
      fetch: send,
      sleep,
      backend: dbCampaignBackend(checks),
    }),
    sleep,
  };
}
async function picksOf(b: B, ids: string[]) {
  const m = (await liveMessages(b.profileId)).find((x) => x.reason === "late")!;
  const shown = shownHash(m.subject, wholeEmail(m, await messageFrame(b.profileId)));
  return ids.map((contact_id) => ({
    contact_id,
    reason: "late" as const,
    message_id: m.id,
    shown,
  }));
}
const ids = async (b: B) => (await peopleToday(b, NOW)).people.map((p) => p.contact_id).sort();

describe("who is on it", () => {
  it("names those who agreed, counts those who didn't, and leaves out the rest", async () => {
    const b = await business();
    const on = await came(b, "on", LATE);
    await came(b, "soon", [60, 45, 30, 15]);
    await came(b, "silent", LATE, "implied_consent");
    const gone = await came(b, "gone", LATE);
    await suppress(b, gone.email!);
    const waiting = await came(b, "waiting", LATE);
    await db.insert(supportTickets).values({
      account_id: b.accountId,
      profile_id: b.profileId,
      contact_id: waiting.id,
      reason: "customer_asked",
      summary: "The bowl arrived broken",
      status: "open",
    } as never);
    const list = await peopleToday(b, NOW);
    expect(list.people.map((p) => p.contact_id)).toEqual([on.id]);
    expect(list.people[0]!.why).toEqual({ reason: "late", days: 45, usual: 15, own: true });
    expect(list.not_agreed).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(list)).not.toContain("silent");
  });

  it("a problem put right comes up once it is answered; a question about hours doesn't", async () => {
    const b = await business();
    const bad = await came(b, "bad", [5]);
    const ask = await came(b, "ask", [5]);
    const answered = (contact_id: string, summary: string) => ({
      account_id: b.accountId,
      profile_id: b.profileId,
      contact_id,
      reason: "customer_asked",
      summary,
      status: "answered",
      resolved_at: new Date(NOW.getTime() - 4 * DAY).toISOString(),
    });
    await db
      .insert(supportTickets)
      .values([
        answered(bad.id, "It arrived broken"),
        answered(ask.id, "Open on Sunday?"),
      ] as never);
    const list = await peopleToday(b, NOW);
    expect(list.people.map((p) => [p.contact_id, p.why.reason])).toEqual([[bad.id, "righted"]]);
  });

  it("'Not now' puts one person aside, and only one's own", async () => {
    const b = await business();
    const other = await business();
    const p = await came(b, "p", LATE);
    expect(await notNow(other.accountId, p.id, NOW)).toBe(false);
    expect(await ids(b)).toEqual([p.id]);
    expect(await notNow(b.accountId, p.id, NOW)).toBe(true);
    expect(await ids(b)).toEqual([]);
  });

  it("an erased customer's visits go with them", async () => {
    const b = await business();
    const p = await came(b, "p", LATE);
    await eraseContact(b.accountId, p.id);
    expect(await db.select().from(contactVisits).where(eq(contactVisits.contact_id, p.id))).toEqual(
      [],
    );
    expect(await ids(b)).toEqual([]);
  });
});

describe("the orders export", () => {
  it("reads every order's day, counts a day once, and skips what didn't stand", async () => {
    const b = await business();
    const mail = `anna-${b.tag}@customers.test`;
    const csv = [
      "Name,Email,Financial Status,Created at,Cancelled at,Billing Name",
      `#1004,${mail},paid,${ago(45)} 10:00:00 +0100,,Anna Kovács`,
      `#1003,${mail},paid,${ago(60)} 10:00:00 +0100,,Anna Kovács`,
      `#1002,${mail},paid,${ago(75)} 10:00:00 +0100,,Anna Kovács`,
      `#1002,${mail},,${ago(75)} 10:00:00 +0100,,`,
      `#1001,${mail},paid,${ago(90)} 10:00:00 +0100,,Anna Kovács`,
      `#1005,${mail},refunded,${ago(2)} 10:00:00 +0100,,Anna Kovács`,
    ].join("\n");
    const out = await importContacts(b.accountId, csv, {
      status: "explicit_consent",
      statement: "ticked at checkout",
    });
    expect(out.imported).toBe(1);
    const [c] = await db.select().from(contacts).where(eq(contacts.account_id, b.accountId));
    expect(c).toMatchObject({ name: "Anna Kovács", orders_count: 4 });
    const days = await db.select().from(contactVisits).where(eq(contactVisits.contact_id, c!.id));
    expect(days.map((d) => d.day).sort()).toEqual([ago(90), ago(75), ago(60), ago(45)]);
    expect(await ids(b)).toEqual([c!.id]);
  });

  it("a customers export still gives its one date, and a second row stays a duplicate", async () => {
    const b = await business();
    const mail = `b-${b.tag}@customers.test`;
    const out = await importContacts(
      b.accountId,
      `email,name,last order date,orders\n${mail},Ben,${ago(20)},3\n${mail},Ben,${ago(20)},3`,
      { status: "explicit_consent", statement: "asked in the shop" },
    );
    expect(out.imported).toBe(1);
    expect(out.skipped.duplicate_in_batch).toBe(1);
    const [c] = await db.select().from(contacts).where(eq(contacts.account_id, b.accountId));
    expect(c!.orders_count).toBe(3);
    expect(
      await db.select().from(contactVisits).where(eq(contactVisits.contact_id, c!.id)),
    ).toHaveLength(1);
  });
});

describe("the message", () => {
  it("is written once, kept, and never holds what code adds", async () => {
    const b = await business();
    await came(b, "p", LATE);
    expect(await prepareToday(b, { now: NOW, draftLlm, limitLlm })).toMatchObject({
      people: 1,
      ready: 1,
      failed: 0,
    });
    const wrote = drafts;
    await prepareToday(b, { now: NOW, draftLlm, limitLlm });
    expect(drafts).toBe(wrote);
    const [m] = await liveMessages(b.profileId);
    expect(m!.reason).toBe("late");
    expect(m!.body).not.toContain("{{unsubscribe_url}}");
    const whole = wholeEmail(m!, await messageFrame(b.profileId));
    expect(whole.split("{{unsubscribe_url}}")).toHaveLength(2);
    expect(whole).toContain("Kossuth Lajos utca 12");
  });

  it("the owner's change supersedes it; an empty one or a link slot doesn't", async () => {
    const b = await business();
    const first = await writeMessage({ ...b, reason: "late", draftLlm, limitLlm, now: NOW });
    const change = (subject: string, body: string) =>
      changeMessage({ profileId: b.profileId, reason: "late", subject, body });
    await expect(change("", "x")).rejects.toMatchObject({ code: "empty" });
    await expect(change("Hi", "{{unsubscribe_url}}")).rejects.toMatchObject({ code: "slot" });
    await expect(change("Hi", "x".repeat(MESSAGE.max_chars + 1))).rejects.toMatchObject({
      code: "too_long",
    });
    const mine = await change("See you soon?", "The kiln is on again.");
    expect(mine.by_owner).toBe(true);
    const rows = await db
      .select()
      .from(customerMessages)
      .where(eq(customerMessages.profile_id, b.profileId));
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.id === first.id)!.superseded_at).not.toBeNull();
    // And it is not written over by the next morning.
    expect((await writeMessage({ ...b, reason: "late", draftLlm, limitLlm })).id).toBe(mine.id);
  });

  it("stops at the day's cap", async () => {
    const b = await business();
    for (let i = 0; i < MESSAGE.per_day; i += 1)
      await writeMessage({ ...b, reason: "late", again: true, draftLlm, limitLlm, now: NOW });
    await expect(
      writeMessage({ ...b, reason: "late", again: true, draftLlm, limitLlm, now: NOW }),
    ).rejects.toMatchObject({ code: "limit" });
  });
});

describe("the yes", () => {
  it("sends the exact message to the chosen people once, and then they rest", async () => {
    const b = await business();
    const a = await came(b, "a", LATE);
    const c = await came(b, "c", LATE);
    const left = await came(b, "left", LATE);
    await prepareToday(b, { now: NOW, draftLlm, limitLlm });
    const f = fake();
    const picks = await picksOf(b, [a.id, c.id]);
    const go = () => sendToday({ ...b, ...f, picks, now: NOW, limitLlm, checks });
    expect(await go()).toEqual({ sent: 2, left_out: 0, held: null, suggested: false });
    expect(f.to.sort()).toEqual([a.email, c.email].sort());
    const [m] = await liveMessages(b.profileId);
    expect(f.texts[0]).toContain(m!.body);
    expect(f.texts[0]).toMatch(/https:\/\/syb\.test\/u\//);

    // The same press again reaches nobody, and only the one left out is still on the list.
    await expect(go()).rejects.toMatchObject({ code: "nobody" });
    expect(f.to).toHaveLength(2);
    expect(await ids(b)).toEqual([left.id]);
    expect((await peopleToday(b, NOW)).results).toMatchObject({ written: 2, came_back: 0 });

    // Approved by the person who said yes, and what is logged holds no address.
    const rows = await db.select().from(proposals).where(eq(proposals.profile_id, b.profileId));
    expect(rows.map((r) => r.status)).toEqual(["executed"]);
    expect(JSON.stringify(rows)).not.toContain("@customers.test");
    const log = await db.select().from(decisionLog).where(eq(decisionLog.profile_id, b.profileId));
    expect(JSON.stringify(log)).not.toContain("@customers.test");

    // They came again: counted, for the business as a whole.
    await db
      .insert(contactVisits)
      .values({ account_id: b.accountId, contact_id: a.id, day: ago(-1) });
    expect((await peopleToday(b, new Date(NOW.getTime() + 2 * DAY))).results).toMatchObject({
      written: 2,
      came_back: 1,
    });
  });

  it("refuses a message that changed, somebody who left, and a stopped business", async () => {
    const b = await business();
    const a = await came(b, "a", LATE);
    const quits = await came(b, "quits", LATE);
    await prepareToday(b, { now: NOW, draftLlm, limitLlm });
    const f = fake();
    const old = await picksOf(b, [a.id, quits.id]);
    const go = (picks: typeof old) => sendToday({ ...b, ...f, picks, now: NOW, limitLlm, checks });
    await changeMessage({ profileId: b.profileId, reason: "late", subject: "Hi", body: "Hello." });
    await expect(go(old)).rejects.toMatchObject({ code: "changed" });

    await suppress(b, quits.email!);
    const fresh = await picksOf(b, [a.id, quits.id]);
    await haltExecutions({ accountId: b.accountId, reason: "test", userId: b.userId } as never);
    await expect(go(fresh)).rejects.toMatchObject({ code: "gate" });
    expect(f.to).toEqual([]);
    expect(await db.select().from(proposals).where(eq(proposals.profile_id, b.profileId))).toEqual(
      [],
    );
    await resumeExecutions(b.accountId, b.userId);
    expect(await go(fresh)).toMatchObject({ sent: 1, left_out: 1, held: null });
    expect(f.to).toEqual([a.email]);
  });

  it("refuses an email whose footer changed since it was on the screen", async () => {
    const b = await business();
    const a = await came(b, "a", LATE);
    await prepareToday(b, { now: NOW, draftLlm, limitLlm });
    const f = fake();
    const seen = await picksOf(b, [a.id]);
    await say(b.profileId, "legal.postal_address", "Váci utca 9, 1052 Budapest");
    const go = (picks: typeof seen) => sendToday({ ...b, ...f, picks, now: NOW, limitLlm, checks });
    await expect(go(seen)).rejects.toMatchObject({ code: "changed" });
    expect(f.to).toEqual([]);
    expect(await go(await picksOf(b, [a.id]))).toMatchObject({ sent: 1 });
    expect(f.texts[0]).toContain("Váci utca 9");
  });

  it("at Suggests the yes is recorded and nothing goes out; at Watches there is no yes", async () => {
    const b = await business();
    const a = await came(b, "a", LATE);
    await prepareToday(b, { now: NOW, draftLlm, limitLlm });
    const at = (station: number) =>
      setStationUnchecked({
        profileId: b.profileId,
        capability: "email_campaign",
        station,
        by: b.userId,
      });
    const f = fake();
    const picks = await picksOf(b, [a.id]);
    const go = () => sendToday({ ...b, ...f, picks, now: NOW, limitLlm, checks });
    await at(1);
    await expect(go()).rejects.toMatchObject({ code: "gate", gate: { code: "ladder_off" } });
    await at(2);
    expect(await go()).toMatchObject({ sent: 0, suggested: true });
    expect(f.to).toEqual([]);

    // A yes a week old lapses: they are on the list again, and it can no longer be sent.
    expect(await ids(b)).toEqual([]);
    await db
      .update(proposals)
      .set({ decided_at: new Date(NOW.getTime() - (TODAY_GOOD_DAYS + 1) * DAY).toISOString() })
      .where(eq(proposals.profile_id, b.profileId));
    expect(await ids(b)).toEqual([a.id]);
    await at(3);
    const [old] = await db.select().from(proposals).where(eq(proposals.profile_id, b.profileId));
    const late = await sendCampaignNow({ profileId: b.profileId, proposalId: old!.id, ...f });
    expect(late.message).toContain("more than a week old");
    expect(f.to).toEqual([]);
  });

  it("without the business name the law asks for, nothing is approved", async () => {
    const b = await business();
    const a = await came(b, "a", LATE);
    await prepareToday(b, { now: NOW, draftLlm, limitLlm });
    await db
      .delete(fieldRecords)
      .where(
        and(
          eq(fieldRecords.profile_id, b.profileId),
          eq(fieldRecords.field_key, "identity.legal_name"),
          isNull(fieldRecords.superseded_at),
        ),
      );
    await expect(
      sendToday({
        ...b,
        ...fake(),
        picks: await picksOf(b, [a.id]),
        now: NOW,
        limitLlm,
        checks,
      }),
    ).rejects.toMatchObject({ code: "gaps" });
  });
});

describe("the rest", () => {
  it("holds within the limit and ends after it, also under another contact", async () => {
    const b = await business();
    const a = await came(b, "a", LATE);
    await prepareToday(b, { now: NOW, draftLlm, limitLlm });
    const f = fake();
    await sendToday({ ...b, ...f, picks: await picksOf(b, [a.id]), now: NOW, limitLlm, checks });
    const asked = (days: number, contactId = a.id) =>
      writtenRecently({
        accountId: b.accountId,
        contactId,
        email: a.email,
        now: new Date(NOW.getTime() + days * DAY),
      });
    expect(await asked(CONTACT_REST_DAYS - 1)).toBe(true);
    expect(await asked(CONTACT_REST_DAYS + 1)).toBe(false);
    expect(await asked(1, crypto.randomUUID())).toBe(true);
    expect(RHYTHM.per_day).toBeGreaterThan(0);
  });

  it("counts a person written to twice as one person", async () => {
    const b = await business();
    const a = await came(b, "a", LATE);
    await prepareToday(b, { now: NOW, draftLlm, limitLlm });
    const f = fake();
    const go = async () =>
      sendToday({ ...b, ...f, picks: await picksOf(b, [a.id]), now: NOW, limitLlm, checks });
    await go();
    const then = new Date(NOW.getTime() - 40 * DAY).toISOString();
    await db
      .update(campaignSends)
      .set({ claimed_at: then, sent_at: then })
      .where(eq(campaignSends.account_id, b.accountId));
    await go();
    expect(f.to).toHaveLength(2);
    expect((await peopleToday(b, NOW)).results).toMatchObject({ written: 1, came_back: 0 });
    // Back after the second email: still one person.
    await db
      .insert(contactVisits)
      .values({ account_id: b.accountId, contact_id: a.id, day: ago(-1) });
    expect((await peopleToday(b, new Date(NOW.getTime() + 2 * DAY))).results).toMatchObject({
      written: 1,
      came_back: 1,
    });
  });

  it("two campaigns sending at the same moment reach one person once", async () => {
    const b = await business();
    const a = await came(b, "a", LATE);
    const sends: string[] = [];
    for (const n of [1, 2]) {
      const p = await createProposal({
        profile_id: b.profileId,
        module: "crm",
        action: { kind: "campaign", summary: `test ${n}`, detail: { contact_ids: [a.id] } },
        scenario: {} as never,
        reversibility: { level: "hard", if_you_change_your_mind: "test" },
        expires_at: new Date(NOW.getTime() + 7 * DAY).toISOString(),
      });
      const [run] = await db
        .insert(executions)
        .values({
          proposal_id: p.id,
          profile_id: b.profileId,
          account_id: b.accountId,
          provider: "email_campaign",
          op: "send_campaign",
        })
        .returning({ id: executions.id });
      const id = crypto.randomUUID();
      await db.insert(campaignSends).values({
        id,
        proposal_id: p.id,
        execution_id: run!.id,
        profile_id: b.profileId,
        account_id: b.accountId,
        contact_id: a.id,
        idempotency_key: `syb-campaign-${id}`,
      });
      sends.push(id);
    }
    // Both were checked before either was claimed.
    const claims = await Promise.all(
      sends.map((id, i) =>
        dbCampaignBackend(checks).claim(id, {
          email_hash: emailHash(a.email!),
          token_hash: `${i}${crypto.randomUUID()}`,
          sender_name: "Emberworks",
          body_sha256: "0".repeat(64),
        }),
      ),
    );
    expect(claims.filter((c) => c.claimed)).toHaveLength(1);
    expect(claims.find((c) => !c.claimed)).toEqual({ claimed: false, code: "written_recently" });
  });
});
