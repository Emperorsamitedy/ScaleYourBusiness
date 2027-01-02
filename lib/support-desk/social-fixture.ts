// A business with comments and messages, for tests — TASKS-TEDI 190. Real
// database rows, the posting service in memory, no network. Tests only.
//
// Every person, word and id here is made up, and each of them carries a
// marker, so a test can look for what must not stand anywhere.

import { and, eq, inArray } from "drizzle-orm";
import { vi } from "vitest";
import { db } from "../../db";
import {
  assistantChanges,
  contactSuppressions,
  decisionLog,
  executionAttempts,
  executions,
  knowledgeEntries,
  ledgerEntries,
  measurementPlans,
  proposals,
  socialAccounts,
  socialEvents,
  socialMessages,
  socialThreads,
  supportReplies,
  supportSettings,
  supportTickets,
} from "../../db/schema";
import type { ServiceBusiness } from "../content/posting-service-fixture";
import {
  cleanUpServiceBusinesses,
  noSleep,
  serviceBusiness,
} from "../content/posting-service-fixture";
import { createServiceInboxProvider } from "../execution/providers/service-inbox";
import type { ServiceArea } from "../posting-service/client";
import type { FakeConversation, FakePostingService } from "../posting-service/fake";
import { FAKE_KEY, fakePostingService } from "../posting-service/fake";
import type { SocialAccount, SocialIn, SocialPlatform } from "../support/social";
import { fileSocial } from "../support/social";

export const ALL_AREAS: readonly ServiceArea[] = ["posting", "analytics", "comments", "messaging"];
export const minutesAgo = (n: number): string => new Date(Date.now() - n * 60_000).toISOString();

const NAMES = ["SESSION_D_REAL_WRITES", "ZERNIO_WEBHOOK_SECRET"] as const;
const before = new Map(NAMES.map((n) => [n, process.env[n]]));
const made: string[] = [];
const madeAccounts: string[] = [];

/** The app's own client reaches the fake too, wherever a path makes one by itself. */
export function useFake(at: () => FakePostingService): void {
  process.env.SESSION_D_REAL_WRITES = "on";
  // Put there for the app to find, and put back at the end: only lib/env reads it.
  vi.stubEnv("ZERNIO_API_KEY", FAKE_KEY);
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const r = await at().fetch(String(url), init as never);
    return new Response(await r.text(), { status: r.status });
  });
}

export async function cleanUpSocial(): Promise<void> {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  for (const [name, value] of before) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  if (made.length > 0) {
    await db.delete(assistantChanges).where(inArray(assistantChanges.profile_id, made));
    await db.delete(supportSettings).where(inArray(supportSettings.profile_id, made));
    await db.delete(knowledgeEntries).where(inArray(knowledgeEntries.profile_id, made));
  }
  if (madeAccounts.length > 0) {
    await db
      .delete(contactSuppressions)
      .where(inArray(contactSuppressions.account_id, madeAccounts));
  }
  await cleanUpServiceBusinesses();
}

export interface Person {
  id: string;
  name: string;
  username: string;
}
/** Somebody nobody else in the database is. */
export function person(name = "Zsuzsi Markerova"): Person {
  const n = crypto.randomUUID().slice(0, 8);
  return { id: `person-${n}`, name, username: `handle_${n}` };
}

export async function socialBusiness(
  opts: {
    platform?: SocialPlatform;
    areas?: readonly ServiceArea[];
    mode?: "instant" | "watching";
    service?: FakePostingService;
  } = {},
) {
  const service = opts.service ?? fakePostingService();
  const platform = opts.platform ?? "instagram";
  const b: ServiceBusiness = await serviceBusiness(service, {
    connect: [platform],
    areas: opts.areas ?? ALL_AREAS,
    ...(opts.mode ? { mode: opts.mode } : {}),
  });
  made.push(b.profile_id);
  madeAccounts.push(b.account_id);
  const there = b.connected[platform]!.account;

  const row = async (): Promise<SocialAccount> =>
    (
      await db.select().from(socialAccounts).where(eq(socialAccounts.service_account_id, there.id))
    )[0]!;
  const file = async (item: SocialIn, opts2: { whole?: boolean; now?: Date } = {}) => {
    const account = await row();
    return db.transaction((tx) =>
      fileSocial(tx, account, item, opts2.now ?? new Date(), { whole: opts2.whole === true }),
    );
  };

  let n = 0;
  /** One comment, at the service and filed here. `under` = the comment it answers. */
  const comment = async (args: {
    words: string;
    from?: Person | null;
    at?: string;
    post?: string;
    under?: string;
    own?: boolean;
    /** Only there: what ScaleX hasn't heard of. */
    unheard?: boolean;
  }) => {
    const post = args.post ?? "post-1";
    const from = args.own ? null : args.from === undefined ? person() : args.from;
    const id = `${there.id}:${post}:c${(n += 1)}`;
    const sent_at = args.at ?? minutesAgo(30);
    service.comments.push({
      id,
      accountId: there.id,
      postId: post,
      parentId: args.under ?? null,
      message: args.words,
      createdTime: sent_at,
      from: args.own ? { isOwner: true } : from ? { ...from, isOwner: false } : {},
      isHidden: false,
    });
    if (args.unheard) return { id, from, filed: null };
    const filed = await file({
      kind: "comment",
      service_id: id,
      parent_id: args.under ?? null,
      post: { platform_post_id: post, words: "The post", url: `https://posts.test/${post}` },
      from: from ? { id: from.id, name: from.name, handle: from.username } : null,
      own: args.own === true,
      words: args.words,
      sent_at,
    });
    return { id, from, filed };
  };

  /** A conversation with its first message, at the service and filed here. */
  const conversation = async (args: {
    words: string;
    from?: Person;
    at?: string;
    contact?: string | null;
  }) => {
    const from = args.from ?? person();
    const c: FakeConversation = {
      id: `conv-${crypto.randomUUID().slice(0, 8)}`,
      accountId: there.id,
      participantId: from.id,
      participantName: from.name,
      updatedAt: args.at ?? minutesAgo(30),
      messages: [],
    };
    service.conversations.push(c);
    const contact = args.contact === undefined ? `contact-${c.id}` : args.contact;
    if (contact !== null) service.contacts.push(contact);
    const write = async (
      words: string,
      over: { at?: string; direction?: "in" | "out"; via_api?: boolean; unheard?: boolean } = {},
    ) => {
      const id = `mid-${crypto.randomUUID().slice(0, 8)}`;
      const sentAt = over.at ?? minutesAgo(5);
      const direction = over.direction ?? "in";
      c.messages.push({
        id,
        direction: direction === "in" ? "incoming" : "outgoing",
        message: words,
        sentAt,
        ...(over.via_api ? { sentVia: "api" } : {}),
        ...(direction === "in" ? { senderId: from.id, senderName: from.name } : {}),
      });
      c.updatedAt = sentAt;
      if (over.unheard) return { id, filed: null };
      const filed = await file({
        kind: "message",
        service_id: id,
        conversation_id: c.id,
        participant_id: from.id,
        contact_id: contact,
        from: direction === "in" ? { id: from.id, name: from.name, handle: from.username } : null,
        direction,
        via_api: over.via_api === true,
        words,
        sent_at: sentAt,
      });
      return { id, filed };
    };
    const first = await write(args.words, { at: args.at ?? minutesAgo(30) });
    return { c, from, contact, write, first };
  };

  const threads = () =>
    db.select().from(socialThreads).where(eq(socialThreads.profile_id, b.profile_id));
  const lines = (threadId?: string) =>
    db
      .select()
      .from(socialMessages)
      .where(
        and(
          eq(socialMessages.profile_id, b.profile_id),
          ...(threadId ? [eq(socialMessages.thread_id, threadId)] : []),
        ),
      )
      .orderBy(socialMessages.sent_at);
  const tickets = () =>
    db
      .select()
      .from(supportTickets)
      .where(eq(supportTickets.profile_id, b.profile_id))
      .orderBy(supportTickets.created_at);
  const replies = () =>
    db
      .select()
      .from(supportReplies)
      .where(eq(supportReplies.profile_id, b.profile_id))
      .orderBy(supportReplies.created_at);
  const answers = () =>
    db
      .select()
      .from(proposals)
      .where(and(eq(proposals.profile_id, b.profile_id), eq(proposals.module, "replies")));
  const runs = () => db.select().from(executions).where(eq(executions.profile_id, b.profile_id));

  /** Every row about this business that isn't a comment, a message or its ticket. */
  const everythingElse = async (): Promise<string> => {
    const all = await runs();
    const tries =
      all.length === 0
        ? []
        : await db
            .select()
            .from(executionAttempts)
            .where(
              inArray(
                executionAttempts.execution_id,
                all.map((r) => r.id),
              ),
            );
    return JSON.stringify([
      all,
      tries,
      await db.select().from(proposals).where(eq(proposals.profile_id, b.profile_id)),
      await db.select().from(decisionLog).where(eq(decisionLog.profile_id, b.profile_id)),
      await db.select().from(assistantChanges).where(eq(assistantChanges.profile_id, b.profile_id)),
      await db.select().from(socialEvents).where(eq(socialEvents.account_id, b.account_id)),
      await db.select().from(measurementPlans).where(eq(measurementPlans.profile_id, b.profile_id)),
      await db.select().from(ledgerEntries).where(eq(ledgerEntries.profile_id, b.profile_id)),
    ]);
  };

  return {
    ...b,
    service,
    platform,
    there,
    provider: createServiceInboxProvider({ client: service.client, sleep: noSleep }),
    row,
    file,
    comment,
    conversation,
    threads,
    lines,
    tickets,
    replies,
    answers,
    runs,
    everythingElse,
    /** What reached the platform: answers and messages, whatever came back. */
    sent: () => [
      ...service.sent("POST", /\/comments\/.+\/replies$/),
      ...service.sent("POST", "/messages"),
    ],
  };
}

export type SocialBusiness = Awaited<ReturnType<typeof socialBusiness>>;
