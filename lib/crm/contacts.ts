// The contact spine — Phase 4 Session A (P4-01/02/04).
//
// Three rules carried in code, not intention:
//
//   Rule 19 — consent is a recorded fact. Every contact lands with a
//   status from the bank's own vocabulary plus provenance (source and
//   when), and the gate below treats the gradations as law: explicit
//   consent emails for marketing; implied, unsure and none do not.
//   The owner's own 6.4b answer sets the module's posture — a profile
//   that said "no consent" has outbound disabled wholesale until the
//   owner's data says otherwise.
//
//   Rule 22 — PII is erasable; the audit trail is not. Erasure deletes
//   the row, leaves a suppression HASH, and writes a decision-log
//   entry that names ids and hashes only. The log stays verifiable
//   forever while holding nothing personal.
//
//   Rule 23 (its foundation) — the suppression list survives
//   everything. Unsubscribes and erasures live as sha256(email);
//   re-adding a suppressed address is refused by name of the reason,
//   forever.
//
// Support contact ≠ marketing consent: nothing in this module infers
// consent from interaction. Only the owner's attestation or the
// customer's own recorded action sets a status.

import { createHash, createHmac } from "node:crypto";
import { cookieEraKey, stableKey } from "../core/derived-key";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import { db } from "../../db";
import { forgetBookingClient } from "../bookings/erase";
import { eraseCartsFor } from "../carts/erase";
import { toE164 } from "../phone/twilio";
import { markRecordingsForErasure, purgeRecordings } from "../phone-recording/recordings";
import { lockSupportWrites } from "../support/support-contact";
import {
  eraseAtService,
  eraseSocialAddress,
  eraseSocialThread,
  eraseWriterOf,
} from "../support-desk/social-erase";
import {
  businessProfiles,
  campaignComparisons,
  campaignSends,
  contactSuppressions,
  contacts,
  decisionLog,
  phoneCalls,
  supportConversations,
  supportEmailMessages,
  supportMessages,
  supportTickets,
  socialMessages,
  socialThreads,
} from "../../db/schema";
import { readCurrentField } from "../profile/field-store";
import { enumCode } from "../core/enum-value";
import { isOwnersAnswer } from "../core/source-ref";

export class ContactError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "ContactError";
    this.status = status;
  }
}

export type ConsentStatus = "explicit_consent" | "implied_consent" | "no_consent" | "unsure";

export type ContactRow = typeof contacts.$inferSelect;

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * What suppression stores for an address: an HMAC under a server key,
 * prefixed "h1:". A plain sha256 of an email can be tested by anyone holding
 * the database ("was owner@x ever a contact?"); a keyed hash can't
 * (security review 2026-10-17).
 */
export function emailHash(email: string): string {
  return `h1:${createHmac("sha256", stableKey(SUPPRESSION_LABEL)).update(normalizeEmail(email)).digest("hex")}`;
}

const SUPPRESSION_LABEL = "syb-suppression-v1";

/**
 * Every form a suppression for this address may be stored under: the
 * current keyed hash, the keyed hash from a time COOKIE_SECRET was set (when
 * it is), and the plain sha256 rows before 2026-10-17 carry. Every check
 * matches all of them, so no unsubscribe or erasure is ever lost.
 */
export function emailHashCandidates(email: string): string[] {
  const cookie = cookieEraKey(SUPPRESSION_LABEL);
  return [
    emailHash(email),
    ...(cookie
      ? [`h1:${createHmac("sha256", cookie).update(normalizeEmail(email)).digest("hex")}`]
      : []),
    legacyEmailHash(email),
  ];
}

/**
 * The form rows written before 2026-10-17 carry: plain sha256. The emails
 * behind them are gone, so they can't be re-hashed. Every check matches
 * both forms, so no earlier unsubscribe or erasure is ever lost.
 */
export function legacyEmailHash(email: string): string {
  return createHash("sha256").update(normalizeEmail(email)).digest("hex");
}

export async function isSuppressed(accountId: string, email: string): Promise<string | null> {
  const [row] = await db
    .select({ reason: contactSuppressions.reason })
    .from(contactSuppressions)
    .where(
      and(
        eq(contactSuppressions.account_id, accountId),
        inArray(contactSuppressions.email_hash, emailHashCandidates(email)),
      ),
    );
  return row?.reason ?? null;
}

export interface NewContact {
  email?: string | null;
  name?: string | null;
  phone?: string | null;
  consent: {
    status: ConsentStatus;
    /** How it was obtained, in words — required, not decorative. */
    source: string;
  };
}

/** Add one contact. A suppressed address is refused by its reason. */
export async function addContact(accountId: string, input: NewContact): Promise<ContactRow> {
  if (!input.email && !input.name && !input.phone) {
    throw new ContactError("a contact needs at least an email, a name or a phone", 422);
  }
  if (input.consent.source.trim() === "") {
    throw new ContactError("consent needs its provenance: how was it obtained?", 422);
  }
  const email = input.email ? normalizeEmail(input.email) : null;
  if (email) {
    const suppressed = await isSuppressed(accountId, email);
    if (suppressed) {
      throw new ContactError(
        `that address is permanently suppressed (${suppressed}): it cannot be re-added`,
        409,
      );
    }
  }
  try {
    const [row] = await db
      .insert(contacts)
      .values({
        account_id: accountId,
        email,
        name: input.name?.trim() || null,
        phone: input.phone?.trim() || null,
        consent_status: input.consent.status,
        consent_source: input.consent.source.trim(),
      })
      .returning();
    return row as ContactRow;
  } catch (error) {
    // Drizzle wraps the pg error; the constraint name lives on cause.
    const constraint = (error as { cause?: { constraint?: string } }).cause?.constraint;
    if (constraint === "contacts_account_email_idx") {
      throw new ContactError("a contact with that email already exists", 409);
    }
    throw error;
  }
}

/* ── the consent gate (rule 19) ── */

export interface EmailPermission {
  allowed: boolean;
  reason: string;
}

/** Marketing: explicit consent, an address, and no suppression. Nothing less. */
export async function canEmailForMarketing(contact: ContactRow): Promise<EmailPermission> {
  if (!contact.email) return { allowed: false, reason: "no email address on the contact" };
  const suppressed = await isSuppressed(contact.account_id, contact.email);
  if (suppressed) return { allowed: false, reason: `suppressed (${suppressed})` };
  if (contact.consent_status !== "explicit_consent") {
    return {
      allowed: false,
      reason: `consent is "${contact.consent_status.replace(/_/g, " ")}": marketing needs explicit consent, recorded`,
    };
  }
  return { allowed: true, reason: "explicit consent on record" };
}

/** Transactional (a reply to their own ticket): an address and no suppression. */
export async function canEmailTransactional(contact: ContactRow): Promise<EmailPermission> {
  if (!contact.email) return { allowed: false, reason: "no email address on the contact" };
  const suppressed = await isSuppressed(contact.account_id, contact.email);
  if (suppressed) return { allowed: false, reason: `suppressed (${suppressed})` };
  return { allowed: true, reason: "transactional reply to the contact's own thread" };
}

export type OutboundPosture = "enabled" | "caution" | "disabled" | "unknown";

/**
 * The module posture from the owner's own 6.4b answer
 * (customers.marketing_consent_status). "no_consent" disables outbound
 * wholesale; "unsure"/"implied" run at caution (per-contact explicit
 * consent still decides); explicit enables; unanswered, or an answer that is
 * none of these (own words: "other"), is unknown — treated as caution by
 * callers, never as permission.
 */
export async function outboundPosture(profileId: string): Promise<OutboundPosture> {
  const field = await readCurrentField<unknown>(profileId, "customers.marketing_consent_status");
  // "Unsure" is stored as unknown (rule 5): the owner did answer.
  if (field?.status === "unknown") return "caution";
  const code = isOwnersAnswer(field) ? enumCode(field.value) : null;
  if (code === null) return "unknown";
  if (code === "no_consent") return "disabled";
  if (code === "explicit_consent") return "enabled";
  if (code === "implied_consent" || code === "unsure") return "caution";
  return "unknown";
}

/* ── erasure (rule 22) ── */

/**
 * Erase a contact: the row goes, the suppression hash stays, and the
 * decision log records that an erasure HAPPENED — ids and hashes only,
 * nothing recoverable. Idempotent on the suppression side.
 */
export async function eraseContact(accountId: string, contactId: string): Promise<void> {
  const [contact] = await db
    .select()
    .from(contacts)
    .where(and(eq(contacts.id, contactId), eq(contacts.account_id, accountId)));
  if (!contact) throw new ContactError("no such contact", 404);

  const hash = contact.email ? emailHash(contact.email) : null;
  const [profile] = await db
    .select({ id: businessProfiles.id })
    .from(businessProfiles)
    .where(eq(businessProfiles.account_id, accountId));

  // Review 2026-10-23 (#19): the affected tickets and conversations are
  // found INSIDE the transaction, after taking the support tier's per-account
  // lock (lib/support's inbound filing takes the same one), so an email
  // committing mid-erasure is either seen and erased here, or filed after
  // the suppression exists — never left behind with its PII.
  const { conversationIds, emailTicketIds, recordingIds } = await db.transaction(async (tx) => {
    await lockSupportWrites(tx, accountId);
    // Their support traces go too (the security review of 2026-10-17 found
    // erasure left every ticket and widget transcript behind): the tickets
    // tied to the contact, the conversations behind them, and any widget
    // conversation in which the customer typed their own email address.
    const ticketConversations = await tx
      .select({ id: supportTickets.conversation_id })
      .from(supportTickets)
      .where(
        and(eq(supportTickets.contact_id, contactId), eq(supportTickets.account_id, accountId)),
      );
    const emailConversations = contact.email
      ? await tx
          .selectDistinct({ id: supportMessages.conversation_id })
          .from(supportMessages)
          .innerJoin(
            supportConversations,
            eq(supportConversations.id, supportMessages.conversation_id),
          )
          .where(
            and(
              eq(supportConversations.account_id, accountId),
              sql`position(${contact.email.toLowerCase()} in lower(${supportMessages.text})) > 0`,
            ),
          )
      : [];
    // P4-09: every email ticket this address wrote or was written to — a
    // suppressed sender's tickets carry no contact_id, so the address finds them.
    const emailTickets = contact.email
      ? await tx
          .selectDistinct({ id: supportEmailMessages.ticket_id })
          .from(supportEmailMessages)
          .where(
            and(
              eq(supportEmailMessages.account_id, accountId),
              or(
                eq(supportEmailMessages.from_address, normalizeEmail(contact.email)),
                sql`${supportEmailMessages.to_addresses} ? ${normalizeEmail(contact.email)}`,
              ),
            ),
          )
      : [];
    const emailTicketIds = emailTickets.map((r) => r.id);
    const conversationIds = [
      ...new Set(
        [...ticketConversations, ...emailConversations]
          .map((r) => r.id)
          .filter((id): id is string => id !== null),
      ),
    ];

    if (hash) {
      await tx
        .insert(contactSuppressions)
        .values({ account_id: accountId, email_hash: hash, reason: "erasure" })
        .onConflictDoNothing();
    }
    // The tickets go whole — their email messages and replies with them
    // (ON DELETE CASCADE) — rather than surviving with contact_id nulled:
    // a ticket's summary is the customer's own words (review 2026-10-17).
    await tx
      .delete(supportTickets)
      .where(
        and(
          eq(supportTickets.account_id, accountId),
          or(
            eq(supportTickets.contact_id, contactId),
            ...(conversationIds.length > 0
              ? [inArray(supportTickets.conversation_id, conversationIds)]
              : []),
            ...(emailTicketIds.length > 0 ? [inArray(supportTickets.id, emailTicketIds)] : []),
          ),
        ),
      );
    if (conversationIds.length > 0) {
      // Messages go with their conversation (ON DELETE CASCADE).
      await tx
        .delete(supportConversations)
        .where(
          and(
            eq(supportConversations.account_id, accountId),
            inArray(supportConversations.id, conversationIds),
          ),
        );
    }
    // P4-15: their campaign sends keep their status and the address's keyed
    // hash (the suppression's own form, so counts stay true and their
    // unsubscribe link keeps working), but lose the contact and Resend's id
    // for the email — through which SYB's own key could look the address up.
    await tx
      .update(campaignSends)
      .set({ contact_id: null, provider_message_id: null })
      .where(and(eq(campaignSends.account_id, accountId), eq(campaignSends.contact_id, contactId)));
    // P4-17: a readback comparison row keeps only its proposal and time.
    await tx
      .update(campaignComparisons)
      .set({ contact_id: null })
      .where(
        and(
          eq(campaignComparisons.account_id, accountId),
          eq(campaignComparisons.contact_id, contactId),
        ),
      );
    // Their bookings stop being linkable to them, in the same transaction
    // (review 2026-10-23, #11): the keyed client hash their email or phone
    // produced is cleared and remembered (specs/bookings.md §3).
    await forgetBookingClient(accountId, { email: contact.email, phone: contact.phone }, tx);
    // P6-02: the calls their number made to the phone line go too — number,
    // transcript and message (rule 22). Turns go with their call (CASCADE).
    // P6-08: their recordings are marked here, before the calls go, and
    // deleted from storage and at Twilio once this commits.
    let recordingIds: string[] = [];
    if (contact.phone) {
      const numbers = [...new Set([contact.phone.trim(), toE164(contact.phone) ?? ""])].filter(
        (n) => n !== "",
      );
      const calls = await tx
        .select({ id: phoneCalls.id })
        .from(phoneCalls)
        .where(
          and(eq(phoneCalls.account_id, accountId), inArray(phoneCalls.caller_number, numbers)),
        );
      recordingIds = await markRecordingsForErasure(
        calls.map((c) => c.id),
        tx,
      );
      await tx
        .delete(phoneCalls)
        .where(
          and(eq(phoneCalls.account_id, accountId), inArray(phoneCalls.caller_number, numbers)),
        );
    }
    // Idea 47: the carts their address hashes to go too, in the same transaction.
    if (contact.email) {
      await eraseCartsFor(accountId, emailHashCandidates(contact.email), tx);
    }
    // TASKS-TEDI 190: a comment or message in which the address was written, and
    // everything else that person wrote to the business there.
    if (contact.email) await eraseSocialAddress(tx, accountId, contact.email, new Date());
    await tx.delete(contacts).where(eq(contacts.id, contactId));
    if (profile) {
      await tx.insert(decisionLog).values({
        profile_id: profile.id,
        actor: "owner",
        kind: "erasure",
        ref_id: contactId,
        payload_hash: createHash("sha256")
          .update(
            JSON.stringify({ account_id: accountId, contact_id: contactId, email_hash: hash }),
          )
          .digest("hex"),
      });
    }
    return { conversationIds, emailTicketIds, recordingIds };
  });
  // P6-08: both copies of their call recordings. What fails stays marked
  // (unplayable) and the daily upkeep finishes it.
  const recordingsGone = await purgeRecordings(recordingIds);
  // The posting service's own copy, now and once more tomorrow (the hourly check).
  await eraseAtService({ accountId });
  console.log(
    JSON.stringify({
      event: "contact_erased",
      account_id: accountId,
      contact_id: contactId,
      conversations_erased: conversationIds.length,
      email_tickets_erased: emailTicketIds.length,
      recordings_erased: recordingsGone,
      recordings_pending: recordingIds.length - recordingsGone,
    }),
  );
}

/**
 * Erase one widget conversation and its ticket — the GDPR path for a
 * visitor who never became a contact. The transcript goes; the decision
 * log records that an erasure happened, by id only (rule 22).
 */
export async function eraseConversation(accountId: string, conversationId: string): Promise<void> {
  const [conversation] = await db
    .select({ id: supportConversations.id, profile_id: supportConversations.profile_id })
    .from(supportConversations)
    .where(
      and(
        eq(supportConversations.id, conversationId),
        eq(supportConversations.account_id, accountId),
      ),
    );
  if (!conversation) throw new ContactError("no such conversation", 404);
  await db.transaction(async (tx) => {
    await tx
      .delete(supportTickets)
      .where(
        and(
          eq(supportTickets.account_id, accountId),
          eq(supportTickets.conversation_id, conversationId),
        ),
      );
    await tx.delete(supportConversations).where(eq(supportConversations.id, conversationId));
    await tx.insert(decisionLog).values({
      profile_id: conversation.profile_id,
      actor: "owner",
      kind: "erasure",
      ref_id: conversationId,
      payload_hash: createHash("sha256")
        .update(JSON.stringify({ account_id: accountId, conversation_id: conversationId }))
        .digest("hex"),
    });
  });
  console.log(
    JSON.stringify({
      event: "conversation_erased",
      account_id: accountId,
      conversation_id: conversationId,
    }),
  );
}

/**
 * Erase one ticket — the GDPR path for an emailer who never became a
 * contact (a suppressed address, P4-09) or whose ticket alone must go. Its
 * email messages and replies go with it (ON DELETE CASCADE), and so does a
 * widget conversation behind it. A comment thread or a conversation on a
 * platform goes whole, whoever wrote in it. The log records the fact, by id
 * (rule 22).
 */
export async function eraseTicket(accountId: string, ticketId: string): Promise<void> {
  const [ticket] = await db
    .select({
      id: supportTickets.id,
      profile_id: supportTickets.profile_id,
      conversation_id: supportTickets.conversation_id,
      social_thread_id: supportTickets.social_thread_id,
    })
    .from(supportTickets)
    .where(and(eq(supportTickets.id, ticketId), eq(supportTickets.account_id, accountId)));
  if (!ticket) throw new ContactError("no such ticket", 404);
  await db.transaction(async (tx) => {
    // One at a time with whatever is being filed for the business just now.
    await lockSupportWrites(tx, accountId);
    if (ticket.social_thread_id) {
      const [thread] = await tx
        .select()
        .from(socialThreads)
        .where(eq(socialThreads.id, ticket.social_thread_id));
      if (thread) await eraseSocialThread(tx, thread, new Date());
    }
    await tx.delete(supportTickets).where(eq(supportTickets.id, ticketId));
    if (ticket.conversation_id) {
      await tx
        .delete(supportTickets)
        .where(
          and(
            eq(supportTickets.account_id, accountId),
            eq(supportTickets.conversation_id, ticket.conversation_id),
          ),
        );
      await tx
        .delete(supportConversations)
        .where(eq(supportConversations.id, ticket.conversation_id));
    }
    await tx.insert(decisionLog).values({
      profile_id: ticket.profile_id,
      actor: "owner",
      kind: "erasure",
      ref_id: ticketId,
      payload_hash: createHash("sha256")
        .update(JSON.stringify({ account_id: accountId, ticket_id: ticketId }))
        .digest("hex"),
    });
  });
  console.log(
    JSON.stringify({ event: "ticket_erased", account_id: accountId, ticket_id: ticketId }),
  );
  if (ticket.social_thread_id) await eraseAtService({ accountId });
}

/**
 * Erase the person who wrote one comment or message: everything they wrote to
 * this business on that platform, with the business's own answers to it. What
 * other people wrote in the same threads stays (TASKS-TEDI 190). The log
 * records the fact, by ScaleX's own row id (rule 22).
 */
export async function erasePerson(
  accountId: string,
  profileId: string,
  messageId: string,
): Promise<void> {
  const erased = await db.transaction(async (tx) => {
    await lockSupportWrites(tx, accountId);
    const [line] = await tx
      .select({ id: socialMessages.id })
      .from(socialMessages)
      .where(
        and(
          eq(socialMessages.id, messageId),
          eq(socialMessages.profile_id, profileId),
          eq(socialMessages.direction, "in"),
        ),
      );
    const threads = line ? await eraseWriterOf(tx, accountId, line.id, new Date()) : 0;
    if (threads === 0) return 0;
    await tx.insert(decisionLog).values({
      profile_id: profileId,
      actor: "owner",
      kind: "erasure",
      ref_id: messageId,
      payload_hash: createHash("sha256")
        .update(JSON.stringify({ account_id: accountId, social_message_id: messageId }))
        .digest("hex"),
    });
    return threads;
  });
  if (erased === 0) throw new ContactError("no such ticket", 404);
  console.log(
    JSON.stringify({
      event: "social_person_erased",
      account_id: accountId,
      social_message_id: messageId,
      threads: erased,
    }),
  );
  await eraseAtService({ accountId });
}

/** The account's contacts, newest first. */
export async function listContacts(accountId: string): Promise<ContactRow[]> {
  return db
    .select()
    .from(contacts)
    .where(eq(contacts.account_id, accountId))
    .orderBy(contacts.first_seen_at);
}
