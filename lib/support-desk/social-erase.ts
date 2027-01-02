// Erasing a person who commented or wrote — TASKS-TEDI 190, rule 22.
//
// Here, in one transaction with the support lock: what they wrote goes in every
// thread of the business on that platform, the business's answers there go too
// (they can name the person), and what other people wrote stays. A keyed hash
// of the person, of each thread erased whole and of each single line stays, so
// neither the hourly check nor a late event brings any of it back. Under a
// comment others wrote in too, the same stands for the business's answers of
// before, whoever they were to: one that wasn't read yet can name the person.
//
// At the posting service, after the commit: its copy of the conversation and
// the contact, and once more a day later, because older messages may still be
// coming in there. What fails is tried once a day, thirty times at most. The
// platform itself keeps what was written there; the screen says so.

import { and, asc, eq, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { db } from "../../db";
import {
  assistantChanges,
  socialErasures,
  socialMessages,
  socialThreads,
  supportReplies,
  supportTickets,
} from "../../db/schema";
import { logSafeError } from "../core/log-safe";
import { postingServiceEnv } from "../env";
import type { PostingServiceClient } from "../posting-service/client";
import { PostingServiceError, postingServiceClient } from "../posting-service/client";
import { tellTeam } from "../posting-service/team";
import type { ErasureKind, SocialThreadRow, SocialTx } from "../support/social";
import { resettleTicket, socialErasureHash } from "../support/social";

export const ERASE_TRIES = 30;
const DAY_MS = 86_400_000;

/** One copy still standing at the service. The ids are emptied when it is gone. */
type Left = { pass: "first" | "again" } & (
  { what: "conversation"; account_id: string; id: string } | { what: "contact"; id: string }
);

async function remember(
  tx: SocialTx,
  accountId: string,
  kind: ErasureKind,
  platform: string,
  id: string | null,
  now: Date,
  left: Left[] = [],
): Promise<void> {
  const hash = socialErasureHash(kind, platform, id);
  // Nobody's id: held by its own line instead, never by an empty one.
  if (hash === null) return;
  await tx.insert(socialErasures).values({
    account_id: accountId,
    kind,
    hash,
    erased_at: now.toISOString(),
    left_to_erase: left,
    ...(left.length === 0 ? { done_at: now.toISOString() } : {}),
  });
}

/** The row kind Lex keeps a shown answer under (lib/assistant/show actionRowKind). */
export const SHOWN_ANSWER_ROW = "do.social_reply";

/**
 * What Lex kept of answers that are gone: erased with a person, or cleared
 * with their conversation. The rows hold the answer's words, so they go too.
 */
export async function forgetShownAnswers(
  tx: SocialTx | typeof db,
  profileId: string | null = null,
): Promise<void> {
  await tx
    .delete(assistantChanges)
    .where(
      and(
        eq(assistantChanges.kind, SHOWN_ANSWER_ROW),
        ...(profileId === null ? [] : [eq(assistantChanges.profile_id, profileId)]),
        sql`NOT EXISTS (SELECT 1 FROM ${supportReplies} WHERE ${supportReplies.id}::text = ${assistantChanges.payload}->>'reply_id')`,
      ),
    );
}

/** A whole thread, its ticket, drafts and answers with it (ON DELETE CASCADE). Needs the support lock. */
export async function eraseSocialThread(
  tx: SocialTx,
  thread: SocialThreadRow,
  now: Date,
): Promise<void> {
  const left: Left[] =
    thread.kind === "message"
      ? [
          {
            what: "conversation",
            account_id: thread.service_account_id,
            id: thread.service_id,
            pass: "first",
          },
          ...(thread.service_contact_id
            ? [{ what: "contact" as const, id: thread.service_contact_id, pass: "first" as const }]
            : []),
        ]
      : [];
  await remember(tx, thread.account_id, "thread", thread.platform, thread.service_id, now, left);
  if (thread.kind === "message") {
    await remember(tx, thread.account_id, "person", thread.platform, thread.person_id, now);
  }
  await tx.delete(socialThreads).where(eq(socialThreads.id, thread.id));
  await forgetShownAnswers(tx, thread.profile_id);
}

/** Take single lines out of a comment thread others wrote in too. Needs the support lock. */
async function eraseLines(
  tx: SocialTx,
  thread: SocialThreadRow,
  lines: readonly { id: string; service_id: string }[],
  now: Date,
): Promise<void> {
  const out = await tx
    .select({ id: socialMessages.id, service_id: socialMessages.service_id })
    .from(socialMessages)
    .where(and(eq(socialMessages.thread_id, thread.id), eq(socialMessages.direction, "out")));
  const gone = [...new Map([...lines, ...out].map((l) => [l.id, l])).values()];
  for (const line of gone) {
    await remember(tx, thread.account_id, "item", thread.platform, line.service_id, now);
  }
  if (gone.length > 0) {
    await tx.delete(socialMessages).where(
      inArray(
        socialMessages.id,
        gone.map((l) => l.id),
      ),
    );
  }
  const [other] = await tx
    .select({ id: socialMessages.id })
    .from(socialMessages)
    .where(
      and(
        eq(socialMessages.thread_id, thread.id),
        eq(socialMessages.direction, "in"),
        isNull(socialMessages.deleted_at),
      ),
    )
    .limit(1);
  if (!other) {
    await eraseSocialThread(tx, thread, now);
    return;
  }
  // An answer given before now and not read yet: on its way, or typed in the app.
  await remember(tx, thread.account_id, "answers", thread.platform, thread.service_id, now);
  // The link went to the first comment, which may be one of these.
  if (gone.some((l) => l.service_id === thread.service_id)) {
    await tx.update(socialThreads).set({ url: null }).where(eq(socialThreads.id, thread.id));
  }
  const tickets = await tx
    .update(supportTickets)
    .set({ answer: null })
    .where(eq(supportTickets.social_thread_id, thread.id))
    .returning({ id: supportTickets.id });
  if (tickets.length > 0) {
    await tx.delete(supportReplies).where(
      inArray(
        supportReplies.ticket_id,
        tickets.map((t) => t.id),
      ),
    );
    await forgetShownAnswers(tx, thread.profile_id);
  }
  await resettleTicket(tx, thread.id, now);
}

/** Everything one person wrote to one business on one platform. Needs the support lock. */
export async function eraseSocialPerson(
  tx: SocialTx,
  who: { account_id: string; profile_id: string; platform: string; person_id: string },
  now: Date,
): Promise<number> {
  await remember(tx, who.account_id, "person", who.platform, who.person_id, now);
  const theirs = await tx
    .select({
      thread: socialThreads,
      id: socialMessages.id,
      service_id: socialMessages.service_id,
      person_id: socialMessages.person_id,
    })
    .from(socialThreads)
    .leftJoin(
      socialMessages,
      and(
        eq(socialMessages.thread_id, socialThreads.id),
        eq(socialMessages.person_id, who.person_id),
      ),
    )
    .where(
      and(
        eq(socialThreads.account_id, who.account_id),
        eq(socialThreads.profile_id, who.profile_id),
        eq(socialThreads.platform, who.platform),
        or(eq(socialMessages.person_id, who.person_id), eq(socialThreads.person_id, who.person_id)),
      ),
    );
  const threads = new Map<
    string,
    { thread: SocialThreadRow; lines: { id: string; service_id: string }[] }
  >();
  for (const r of theirs) {
    const at = threads.get(r.thread.id) ?? { thread: r.thread, lines: [] };
    if (r.id !== null && r.service_id !== null)
      at.lines.push({ id: r.id, service_id: r.service_id });
    threads.set(r.thread.id, at);
  }
  for (const { thread, lines } of threads.values()) {
    if (thread.kind === "message") await eraseSocialThread(tx, thread, now);
    else await eraseLines(tx, thread, lines, now);
  }
  return threads.size;
}

/** The writer of one line: everything they wrote, or, when nobody says who it was, that line alone. */
export async function eraseWriterOf(
  tx: SocialTx,
  accountId: string,
  messageId: string,
  now: Date,
): Promise<number> {
  const [found] = await tx
    .select({ message: socialMessages, thread: socialThreads })
    .from(socialMessages)
    .innerJoin(socialThreads, eq(socialThreads.id, socialMessages.thread_id))
    .where(and(eq(socialMessages.id, messageId), eq(socialThreads.account_id, accountId)));
  if (!found) return 0;
  const { message, thread } = found;
  if (thread.kind === "message" && thread.person_id === null) {
    await eraseSocialThread(tx, thread, now);
    return 1;
  }
  const person = thread.kind === "message" ? thread.person_id : message.person_id;
  if (person !== null) {
    return eraseSocialPerson(
      tx,
      {
        account_id: accountId,
        profile_id: thread.profile_id,
        platform: thread.platform,
        person_id: person,
      },
      now,
    );
  }
  await eraseLines(tx, thread, [message], now);
  return 1;
}

/** Everybody who wrote this address, and every answer that holds it. Needs the support lock. */
export async function eraseSocialAddress(
  tx: SocialTx,
  accountId: string,
  address: string,
  now: Date,
): Promise<number> {
  const lines = await tx
    .select({ id: socialMessages.id })
    .from(socialMessages)
    .innerJoin(socialThreads, eq(socialThreads.id, socialMessages.thread_id))
    .where(
      and(
        eq(socialThreads.account_id, accountId),
        sql`position(${address.trim().toLowerCase()} in lower(${socialMessages.words})) > 0`,
      ),
    );
  let threads = 0;
  // One after another: an earlier one may have taken the next with it.
  for (const line of lines) threads += await eraseWriterOf(tx, accountId, line.id, now);
  return threads;
}

/* ── at the posting service ────────────────────────────────────────── */

export interface ErasedThere {
  done: number;
  left: number;
}

/**
 * Erase the service's copies that are due. Never throws: what fails is tried
 * again tomorrow, and after thirty times the team is told.
 */
export async function eraseAtService(
  args: { accountId?: string; now?: Date; client?: PostingServiceClient; limit?: number } = {},
): Promise<ErasedThere> {
  const out: ErasedThere = { done: 0, left: 0 };
  if (args.client === undefined && postingServiceEnv() === null) return out;
  const client = args.client ?? postingServiceClient;
  const now = args.now ?? new Date();
  const rows = await db
    .select()
    .from(socialErasures)
    .where(
      and(
        isNull(socialErasures.done_at),
        sql`jsonb_array_length(${socialErasures.left_to_erase}) > 0`,
        or(isNull(socialErasures.again_at), lte(socialErasures.again_at, now.toISOString())),
        ...(args.accountId ? [eq(socialErasures.account_id, args.accountId)] : []),
      ),
    )
    .orderBy(asc(socialErasures.erased_at))
    .limit(args.limit ?? 20);
  for (const row of rows) {
    const left: Left[] = [];
    let failed: unknown = null;
    for (const item of row.left_to_erase as Left[]) {
      try {
        if (item.what === "conversation") {
          await client.conversationErase({ account_id: item.account_id, conversation_id: item.id });
        } else {
          await client.contactErase(item.id);
        }
        if (item.pass === "first") left.push({ ...item, pass: "again" });
      } catch (error) {
        failed = error;
        left.push(item);
      }
    }
    const tries = row.tries + (failed === null ? 0 : 1);
    const given_up = tries >= ERASE_TRIES;
    if (failed !== null) {
      console.error(
        JSON.stringify({
          event: "social_erase_failed",
          account_id: row.account_id,
          erasure_id: row.id,
          tries,
          ...logSafeError(failed),
        }),
      );
      if (given_up) {
        await tellTeam(
          row.account_id,
          failed instanceof PostingServiceError
            ? failed
            : { status: 0, code: null, request: "conversation_erase" },
          now,
        );
      }
    }
    const over = left.length === 0 || given_up;
    await db
      .update(socialErasures)
      .set({
        left_to_erase: over ? [] : left,
        tries,
        again_at: over ? null : new Date(now.getTime() + DAY_MS).toISOString(),
        done_at: left.length === 0 ? now.toISOString() : null,
      })
      .where(eq(socialErasures.id, row.id));
    if (left.length === 0) out.done += 1;
    else out.left += 1;
  }
  return out;
}
