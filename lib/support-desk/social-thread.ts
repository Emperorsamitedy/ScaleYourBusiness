// One comment thread or conversation, read for the desk — TASKS-TEDI 190.
//
// Trusted side: what the draft is given, what the check before the yes needs
// and what the owner's screen shows. The model never gets a name, a handle or
// an id: writers are "Person 1", "Person 2" and "The business".

import { and, eq } from "drizzle-orm";
import { db } from "../../db";
import { connections, socialAccounts, socialThreads } from "../../db/schema";
import type { SocialMessageRow, SocialPlatform, SocialThreadRow } from "../support/social";
import type { SocialKind, ThreadState } from "./social-rules";
import { escaped, whole } from "./social-rules";

/** The lines a draft is written from, and the most the screen shows. */
export const DRAFT_LINES = 20;
export const SCREEN_LINES = 200;

export const areaFor = (kind: string): "comments" | "messaging" =>
  kind === "comment" ? "comments" : "messaging";

/** The thread, held to its business. */
export async function threadOf(
  profileId: string,
  threadId: string | null,
): Promise<SocialThreadRow | null> {
  if (threadId === null) return null;
  const [row] = await db
    .select()
    .from(socialThreads)
    .where(and(eq(socialThreads.id, threadId), eq(socialThreads.profile_id, profileId)));
  return row ?? null;
}

export interface LiveAccount {
  row: typeof socialAccounts.$inferSelect;
  connection: typeof connections.$inferSelect;
}

/**
 * The account a thread stands on, while it is this business's and connected.
 * Found by the account's own id at the service AND the business, so a thread
 * of one business never reaches another's account.
 */
export async function accountOfThread(
  thread: Pick<SocialThreadRow, "service_account_id" | "account_id" | "profile_id" | "platform">,
): Promise<LiveAccount | null> {
  const [found] = await db
    .select({ row: socialAccounts, connection: connections })
    .from(socialAccounts)
    .innerJoin(connections, eq(connections.id, socialAccounts.connection_id))
    .where(
      and(
        eq(socialAccounts.service_account_id, thread.service_account_id),
        eq(socialAccounts.account_id, thread.account_id),
        eq(socialAccounts.profile_id, thread.profile_id),
        eq(socialAccounts.platform, thread.platform),
        eq(connections.account_id, thread.account_id),
        eq(connections.status, "connected"),
      ),
    );
  return found ?? null;
}

const ms = (at: string | null): number => (at === null ? 0 : Date.parse(at));

/** The newest line a person wrote that still has its words or its picture. */
export function lastIn(lines: readonly SocialMessageRow[]): SocialMessageRow | null {
  return [...lines].reverse().find((m) => m.direction === "in" && m.deleted_at === null) ?? null;
}

/** The newest line of the business, whoever typed it. */
export function lastOut(lines: readonly SocialMessageRow[]): SocialMessageRow | null {
  return [...lines].reverse().find((m) => m.direction === "out") ?? null;
}

export function stateOf(thread: SocialThreadRow, lines: readonly SocialMessageRow[]): ThreadState {
  const from = ms(thread.last_in_at);
  return {
    kind: thread.kind as SocialKind,
    platform: thread.platform as SocialPlatform,
    last_in_at: thread.last_in_at,
    set_aside: thread.set_aside,
    gone_at: thread.gone_at,
    sent_since: lines.filter((m) => m.direction === "out" && ms(m.sent_at) > from).length,
    names: [...new Set(lines.flatMap((m) => [m.person_name, m.person_handle]))],
  };
}

/** Scripts that put no space between words: a name there is found as it stands. */
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

/**
 * Takes one shown name out. One of two letters is taken as a whole word only,
 * since "Li" also begins other words; a single letter would empty the text.
 */
function withoutName(words: string, name: string): string {
  const letters = [...name].length;
  if (letters < 2) return words;
  return letters === 2 && !UNSPACED.test(name)
    ? words.replace(whole(escaped(name), "gu"), "[name]")
    : words.replaceAll(name, "[name]");
}

/**
 * The thread as the model reads it, oldest first. `mask` is the desk's own
 * mask for addresses; names are taken out here, since a person often signs.
 */
export function modelThread(
  lines: readonly SocialMessageRow[],
  mask: (text: string) => string,
): { text: string; lastCustomer: string } {
  const people = new Map<string, number>();
  const who = (m: SocialMessageRow): string => {
    if (m.direction === "out") return "The business";
    const id = m.person_id ?? `line:${m.id}`;
    if (!people.has(id)) people.set(id, people.size + 1);
    return `Person ${people.get(id)}`;
  };
  const shown = [
    ...new Set(lines.flatMap((m) => [m.person_name, m.person_handle]).map((n) => n?.trim() ?? "")),
  ].sort((a, b) => b.length - a.length);
  const clean = (words: string): string => {
    let out = mask(words);
    for (const name of shown) out = withoutName(out, name);
    return out.replace(/@[\p{L}\p{N}_.]+/gu, "[name]");
  };
  const named = lines.map((m) => ({ m, who: who(m) }));
  const text = named
    .filter(({ m }) => m.deleted_at === null)
    .slice(-DRAFT_LINES)
    .map(
      ({ m, who }) =>
        `${who}:\n${m.words.trim() === "" ? "(a picture, a video or a voice message)" : clean(m.words)}`,
    )
    .join("\n\n---\n\n");
  return { text, lastCustomer: clean(lastIn(lines)?.words ?? "") };
}
