// The four messages behind "People to write to today" (TASKS-TEDI 125): one
// per reason, in the business's voice and the owner's own style, the same
// words for everyone it goes to, so none of them can name or describe a
// person (rule 24).
//
// Sonnet writes each once, the first morning somebody is on the list for it,
// and it is kept until the owner changes it or asks for another. A change is
// a new row; the one before stays (rule 3). What code adds is not kept in
// it: the greeting, the AI disclosure and the footer with the unsubscribe
// link are put on when it is shown and when it goes, by the same function.

import { and, count, eq, gte, isNull, sql } from "drizzle-orm";
import type { DbTx } from "../../db";
import { db } from "../../db";
import { customerMessages } from "../../db/schema";
import { disclosureLabel, relabel, withDisclosure } from "../content/disclosure";
import type { DraftLlm } from "../content/draft";
import { draftItem } from "../content/draft";
import { readMarketingAnswers } from "../content/marketing-answers";
import { buildVoiceCard } from "../content/voice";
import { logSafeError } from "../core/log-safe";
import { isOwnersAnswer } from "../core/source-ref";
import { sha256 } from "../execution/providers/email-campaign";
import { businessCustomerLocale } from "../i18n/people";
import { wordsFor } from "../i18n/recipient";
import { businessLanguage } from "../llm/language-of";
import { readCurrentField } from "../profile/field-store";
import type { LimitLlm } from "../proposals/hard-limits";
import { ownerStyle } from "../style/store";
import { POSTAL_ADDRESS_KEY, UNSUBSCRIBE_SLOT, complianceFooter } from "./campaign-draft";
import type { TodayReason } from "./rhythm";
import { BUSINESS_NAME_KEY } from "./support-settings";

export type MessageRow = typeof customerMessages.$inferSelect;

export const MESSAGE = {
  /** Written by the model for one business in a day, at most. */
  per_day: 8,
  max_chars: 2_000,
  max_subject: 120,
} as const;

/** What each is for. The model is told what is true of everyone it reaches, and nothing about anyone. */
const BRIEFS: Readonly<Record<TodayReason, string>> = {
  righted:
    "A short, sincere note to customers who told us about a problem that we have since answered. Ask whether everything is fine now and invite them to reply if it isn't. Don't describe the problem, don't make excuses, and sell nothing.",
  second:
    "A short, warm note to customers who bought from us or visited us once a while ago. Thank them for coming and invite them to come again, with one thing we really offer that is worth coming back for.",
  late: "A short, friendly note to regular customers we haven't seen for a while. Say it would be good to see them again. No reproach, no counting how long it has been.",
  thanks:
    "A short thank-you to customers who have been with us often. Only thanks: ask for nothing, offer nothing, sell nothing.",
};
const RULES =
  " The same words go to everyone in this group: no names, no personal details, and don't say how you know. " +
  "At most 90 words. No greeting line and no sign-off block: both are added separately. " +
  "Don't invent offers, prices, discounts, stock levels or deadlines.";

export class MessageError extends Error {
  constructor(
    readonly code: "empty" | "too_long" | "slot" | "limit" | "not_written",
    readonly status = 422,
  ) {
    super(`customer message refused: ${code}`);
    this.name = "MessageError";
  }
}

const live = (profileId: string, reason: TodayReason) =>
  and(
    eq(customerMessages.profile_id, profileId),
    eq(customerMessages.reason, reason),
    isNull(customerMessages.superseded_at),
  );

export async function liveMessages(profileId: string): Promise<MessageRow[]> {
  return db
    .select()
    .from(customerMessages)
    .where(and(eq(customerMessages.profile_id, profileId), isNull(customerMessages.superseded_at)));
}

async function keep(
  row: Omit<typeof customerMessages.$inferInsert, "id">,
  onlyIfNone: boolean,
): Promise<MessageRow> {
  const reason = row.reason as TodayReason;
  return db.transaction(async (tx: DbTx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext(${`customer-message:${row.profile_id}:${reason}`}))`,
    );
    if (onlyIfNone) {
      const [there] = await tx.select().from(customerMessages).where(live(row.profile_id, reason));
      if (there) return there;
    }
    await tx
      .update(customerMessages)
      .set({ superseded_at: new Date().toISOString() })
      .where(live(row.profile_id, reason));
    const [saved] = await tx.insert(customerMessages).values(row).returning();
    return saved!;
  });
}

/** Have it written. `again` replaces the one there; otherwise one already there is returned unread by a model. */
export async function writeMessage(args: {
  profileId: string;
  accountId: string;
  reason: TodayReason;
  again?: boolean;
  draftLlm?: DraftLlm;
  limitLlm?: LimitLlm;
  now?: Date;
}): Promise<MessageRow> {
  const { profileId, reason } = args;
  const language = await businessLanguage(profileId);
  if (!args.again) {
    const [there] = await db.select().from(customerMessages).where(live(profileId, reason));
    // One written before the business changed its customers' language is written again, unless it is the owner's own.
    if (there && (there.by_owner || there.language === language)) return there;
    if (there) args = { ...args, again: true };
  }
  const now = args.now ?? new Date();
  const [today] = await db
    .select({ n: count() })
    .from(customerMessages)
    .where(
      and(
        eq(customerMessages.profile_id, profileId),
        eq(customerMessages.by_owner, false),
        gte(customerMessages.created_at, `${now.toISOString().slice(0, 10)}T00:00:00Z`),
      ),
    );
  if (Number(today?.n ?? 0) >= MESSAGE.per_day) throw new MessageError("limit", 429);

  const words = await wordsFor(await businessCustomerLocale(profileId), "emails");
  const draft = await draftItem({
    card: await buildVoiceCard(profileId, args.limitLlm),
    item: {
      date: now.toISOString().slice(0, 10),
      channel_id: "",
      channel_label: "email",
      format: "email",
      goal_id: null,
      focus: reason,
      brief: BRIEFS[reason] + RULES,
      evidence: [],
    },
    kind: "email",
    accountId: args.accountId,
    language,
    answers: await readMarketingAnswers(profileId),
    style: await ownerStyle(profileId),
    ...(args.draftLlm ? { llm: args.draftLlm } : {}),
  });
  const body = relabel(draft.body, "").replaceAll(UNSUBSCRIBE_SLOT, "").trim();
  if (body === "") throw new MessageError("empty", 502);
  return keep(
    {
      profile_id: profileId,
      reason,
      language,
      subject: words.t(`today.subject.${reason}`),
      body: body.slice(0, MESSAGE.max_chars),
      by_owner: false,
      provenance: draft.provenance as unknown as Record<string, unknown>,
      created_at: now.toISOString(),
    },
    !args.again,
  );
}

/** The owner's own wording, from here on. */
export async function changeMessage(args: {
  profileId: string;
  reason: TodayReason;
  subject: string;
  body: string;
}): Promise<MessageRow> {
  const subject = args.subject.replace(/\s+/g, " ").trim();
  const body = args.body.replace(/\r\n/g, "\n").trim();
  if (subject === "" || body === "") throw new MessageError("empty");
  if (subject.length > MESSAGE.max_subject || body.length > MESSAGE.max_chars)
    throw new MessageError("too_long");
  // The one link each person gets is code's to place, once.
  if (body.includes(UNSUBSCRIBE_SLOT) || subject.includes(UNSUBSCRIBE_SLOT))
    throw new MessageError("slot");
  const [there] = await db.select().from(customerMessages).where(live(args.profileId, args.reason));
  if (!there) throw new MessageError("not_written", 409);
  if (there.subject === subject && there.body === body) return there;
  return keep(
    {
      profile_id: args.profileId,
      reason: args.reason,
      language: there.language,
      subject,
      body,
      by_owner: true,
      provenance: { changed_from: there.id },
    },
    false,
  );
}

export async function answered(profileId: string, key: string): Promise<string | null> {
  const f = await readCurrentField<string>(profileId, key);
  return isOwnersAnswer(f) && typeof f.value === "string" && f.value.trim() !== ""
    ? f.value.trim()
    : null;
}

/** What code puts round every message: the same for the preview and for what is sent. */
export async function messageFrame(profileId: string): Promise<{ greeting: string; foot: string }> {
  const [name, postal, locale] = await Promise.all([
    answered(profileId, BUSINESS_NAME_KEY),
    answered(profileId, POSTAL_ADDRESS_KEY),
    businessCustomerLocale(profileId),
  ]);
  const w = await wordsFor(locale, "emails.campaign");
  return { greeting: w.t("greeting"), foot: complianceFooter(name, postal, w) };
}

/** The whole email as it goes, with the unsubscribe slot still a slot. */
export function wholeEmail(
  m: Pick<MessageRow, "body">,
  frame: { greeting: string; foot: string },
): string {
  return `${frame.greeting}\n\n${withDisclosure("email", m.body)}\n\n${frame.foot}`;
}
/** What was on the screen when the owner said yes: the subject and every word of the email. */
export const shownHash = (subject: string, whole: string): string => sha256(`${subject}\n${whole}`);
export const MESSAGE_DISCLOSURE = (): string => disclosureLabel("email");

/** Each reason's message written if it isn't yet; one that fails doesn't stop the rest. */
export async function prepareMessages(args: {
  profileId: string;
  accountId: string;
  reasons: readonly TodayReason[];
  draftLlm?: DraftLlm;
  limitLlm?: LimitLlm;
  now?: Date;
}): Promise<{ ready: number; failed: number }> {
  let ready = 0;
  let failed = 0;
  for (const reason of args.reasons) {
    try {
      await writeMessage({ ...args, reason });
      ready += 1;
    } catch (error) {
      failed += 1;
      console.error(
        JSON.stringify({
          event: "customer_message_failed",
          account_id: args.accountId,
          reason,
          ...logSafeError(error),
        }),
      );
    }
  }
  return { ready, failed };
}
