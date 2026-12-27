// Phase 4 Session A — P4-01/02/04. What must hold: consent gradations
// are law at the gate (explicit yes; implied, unsure and none refused
// for marketing, each by name); transactional replies ignore consent
// but never suppression; the 6.4b answer sets module posture; and one
// full erasure leaves the row gone, the suppression standing, re-entry
// refused, and a decision-log trail that verifies while holding no PII
// — the rule 7 / GDPR reconciliation, proven rather than promised.

import "dotenv/config";
import { and, eq, inArray, like, or } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { db } from "../../db";
import {
  accounts,
  businessProfiles,
  contactSuppressions,
  contacts,
  decisionLog,
  fieldRecords,
  intakeEvents,
} from "../../db/schema";
import { confidence } from "../core/confidence";
import { createField } from "../core/field";
import { fieldId } from "../core/ids";
import { isoDateTime } from "../core/iso";
import { bootstrapIntake } from "../intake/service";
import { writeField } from "../profile/field-store";
import {
  ContactError,
  addContact,
  canEmailForMarketing,
  canEmailTransactional,
  emailHash,
  eraseContact,
  outboundPosture,
} from "./contacts";
import { importContacts } from "./import";

const created: { account_id: string; profile_id: string }[] = [];

async function fresh() {
  const s = await bootstrapIntake();
  created.push(s);
  return s;
}

const consented = { status: "explicit_consent" as const, source: "test attestation" };

afterAll(async () => {
  const ids = created.map((s) => s.profile_id);
  for (const s of created) {
    await db.delete(contacts).where(eq(contacts.account_id, s.account_id));
    await db.delete(contactSuppressions).where(eq(contactSuppressions.account_id, s.account_id));
  }
  if (ids.length > 0) {
    await db.delete(intakeEvents).where(inArray(intakeEvents.profile_id, ids));
    await db.delete(fieldRecords).where(inArray(fieldRecords.profile_id, ids));
    await db.delete(businessProfiles).where(inArray(businessProfiles.id, ids));
  }
  for (const s of created) {
    await db.delete(accounts).where(eq(accounts.id, s.account_id));
  }
});

describe("P4-01 — the contact spine", () => {
  it("records consent with provenance; refuses a contact with neither identity nor source", async () => {
    const s = await fresh();
    const row = await addContact(s.account_id, {
      email: "  Anna@Example.COM ",
      name: "Anna",
      consent: consented,
    });
    expect(row.email).toBe("anna@example.com"); // normalized at the door
    expect(row.consent_status).toBe("explicit_consent");
    expect(row.consent_source).toBe("test attestation");
    expect(row.consent_captured_at).not.toBeNull();

    await expect(addContact(s.account_id, { consent: consented })).rejects.toThrow(
      /at least an email/,
    );
    await expect(
      addContact(s.account_id, {
        email: "b@example.com",
        consent: { status: "unsure", source: "  " },
      }),
    ).rejects.toThrow(/provenance/);
  });

  it("unique per (account, email); the same address on ANOTHER account is fine; partial contacts are real", async () => {
    const a = await fresh();
    const b = await fresh();
    await addContact(a.account_id, { email: "dup@example.com", consent: consented });
    await expect(
      addContact(a.account_id, { email: "DUP@example.com", consent: consented }),
    ).rejects.toThrow(/already exists/);
    // Accounts are worlds apart:
    const other = await addContact(b.account_id, { email: "dup@example.com", consent: consented });
    expect(other.email).toBe("dup@example.com");
    // And two email-less partial contacts coexist (partial unique index):
    await addContact(a.account_id, { name: "Walk-in one", consent: consented });
    await addContact(a.account_id, { name: "Walk-in two", consent: consented });
  });
});

describe("P4-02 — the consent gate, every gradation at its boundary", () => {
  it("marketing: explicit yes; implied, unsure and none refused BY NAME", async () => {
    const s = await fresh();
    const cases: [
      string,
      "explicit_consent" | "implied_consent" | "no_consent" | "unsure",
      boolean,
    ][] = [
      ["explicit@example.com", "explicit_consent", true],
      ["implied@example.com", "implied_consent", false],
      ["unsure@example.com", "unsure", false],
      ["none@example.com", "no_consent", false],
    ];
    for (const [email, status, allowed] of cases) {
      const contact = await addContact(s.account_id, {
        email,
        consent: { status, source: "test" },
      });
      const verdict = await canEmailForMarketing(contact);
      expect(verdict.allowed, email).toBe(allowed);
      if (!allowed && status !== "explicit_consent") {
        expect(verdict.reason).toContain(status.replace(/_/g, " "));
      }
    }
  });

  it("transactional replies ignore consent gradation but never suppression", async () => {
    const s = await fresh();
    const contact = await addContact(s.account_id, {
      email: "ticket@example.com",
      consent: { status: "no_consent", source: "inbound support email" },
    });
    expect((await canEmailTransactional(contact)).allowed).toBe(true);
    expect((await canEmailForMarketing(contact)).allowed).toBe(false);

    await db.insert(contactSuppressions).values({
      account_id: s.account_id,
      email_hash: emailHash("ticket@example.com"),
      reason: "unsubscribed",
    });
    const afterSuppression = await canEmailTransactional(contact);
    expect(afterSuppression.allowed).toBe(false);
    expect(afterSuppression.reason).toContain("unsubscribed");
  });

  it("the 6.4b answer sets module posture; unanswered is unknown, never permission", async () => {
    const s = await fresh();
    expect(await outboundPosture(s.profile_id)).toBe("unknown");
    const at = isoDateTime(new Date().toISOString());
    for (const [code, posture] of [
      ["no_consent", "disabled"],
      ["unsure", "caution"],
      ["implied_consent", "caution"],
      ["explicit_consent", "enabled"],
    ] as const) {
      await writeField(
        s.profile_id,
        createField<string>({
          id: fieldId("customers.marketing_consent_status"),
          value: code,
          status: "answered",
          confidence: confidence(0.75),
          source: { kind: "owner_input" },
          observed_at: at,
          recorded_at: at,
        }),
      );
      expect(await outboundPosture(s.profile_id), code).toBe(posture);
    }
  });
});

describe("consent posture reads the intake's answer shape", () => {
  it('"Unsure" is an answer: caution, not unknown', async () => {
    const s = await fresh();
    const at = isoDateTime(new Date().toISOString());
    await writeField(
      s.profile_id,
      createField<string>({
        id: fieldId("customers.marketing_consent_status"),
        value: null,
        status: "unknown",
        confidence: confidence(0),
        source: { kind: "owner_input" },
        observed_at: at,
        recorded_at: at,
      }),
    );
    expect(await outboundPosture(s.profile_id)).toBe("caution");
  });

  it("own words are none of the answers: unknown, never read as some consent", async () => {
    const s = await fresh();
    const at = isoDateTime(new Date().toISOString());
    await writeField(
      s.profile_id,
      createField<{ code: string; label_raw: string }>({
        id: fieldId("customers.marketing_consent_status"),
        value: { code: "other", label_raw: "nobody asked them" },
        status: "answered",
        confidence: confidence(0.75),
        source: { kind: "owner_input" },
        observed_at: at,
        recorded_at: at,
      }),
    );
    expect(await outboundPosture(s.profile_id)).toBe("unknown");
  });

  it("reads an intake-written {code} answer, not only a bare string", async () => {
    const s = await fresh();
    const at = isoDateTime(new Date().toISOString());
    await writeField(
      s.profile_id,
      createField<{ code: string }>({
        id: fieldId("customers.marketing_consent_status"),
        value: { code: "explicit_consent" },
        status: "answered",
        confidence: confidence(0.75),
        source: { kind: "owner_input" },
        observed_at: at,
        recorded_at: at,
      }),
    );
    expect(await outboundPosture(s.profile_id)).toBe("enabled");
  });
});

describe("P4-04 — erasure: the row goes, the trail stays clean (rule 22)", () => {
  it("erases, suppresses forever, refuses re-entry, and the log holds no PII", async () => {
    const s = await fresh();
    const email = "erase-me-p4@example.com";
    const contact = await addContact(s.account_id, {
      email,
      name: "Erase Me",
      phone: "+36 30 555 0000",
      consent: consented,
    });

    await eraseContact(s.account_id, contact.id);

    // The row is gone.
    const remaining = await db.select().from(contacts).where(eq(contacts.id, contact.id));
    expect(remaining).toHaveLength(0);

    // The suppression stands, as a hash with its reason.
    const [suppression] = await db
      .select()
      .from(contactSuppressions)
      .where(
        and(
          eq(contactSuppressions.account_id, s.account_id),
          eq(contactSuppressions.email_hash, emailHash(email)),
        ),
      );
    expect(suppression?.reason).toBe("erasure");

    // Re-entry is refused by the reason, forever.
    await expect(addContact(s.account_id, { email, consent: consented })).rejects.toThrow(
      /suppressed \(erasure\)/,
    );

    // The decision log recorded the FACT of the erasure…
    const entries = await db
      .select()
      .from(decisionLog)
      .where(and(eq(decisionLog.profile_id, s.profile_id), eq(decisionLog.kind, "erasure")));
    expect(entries).toHaveLength(1);
    expect(entries[0]?.ref_id).toBe(contact.id);

    // …and NOTHING in the log for this profile contains the PII.
    const leaked = await db
      .select({ id: decisionLog.id })
      .from(decisionLog)
      .where(
        and(
          eq(decisionLog.profile_id, s.profile_id),
          or(like(decisionLog.ref_id, `%${email}%`), like(decisionLog.payload_hash, `%${email}%`)),
        ),
      );
    expect(leaked).toHaveLength(0);

    // Erasing a contact that never existed is a 404, not a crash.
    await expect(eraseContact(s.account_id, crypto.randomUUID())).rejects.toThrow(ContactError);
  });
});

describe("P4-03 — import under attestation", () => {
  it("imports with the attestation as every row's provenance; every line gets an outcome", async () => {
    const s = await fresh();
    // Seed a suppression (an earlier erasure) and an existing contact.
    await addContact(s.account_id, { email: "existing@example.com", consent: consented });
    const erased = await addContact(s.account_id, {
      email: "gone@example.com",
      consent: consented,
    });
    await eraseContact(s.account_id, erased.id);

    const csv = [
      "Email Address,Full Name,Phone",
      "anna.import@example.com,Anna,+36301112222",
      '"quoted@example.com","Kovács, Anna",',
      "ANNA.IMPORT@example.com,Duplicate,",
      "existing@example.com,Already Here,",
      "gone@example.com,Should Bounce,",
      "not-an-email,No At Sign,",
      ",,",
    ].join("\n");

    const result = await importContacts(s.account_id, csv, {
      status: "explicit_consent",
      statement: "newsletter checkbox at checkout since 2024",
    });

    expect(result.imported).toBe(2);
    // The fully blank ",," line never reaches the outcome loop — the
    // parser drops all-empty rows, so only the no-@ row counts invalid.
    expect(result.skipped).toEqual({
      suppressed: 1,
      already_exists: 1,
      duplicate_in_batch: 1,
      invalid: 1,
    });
    const suppressedRow = result.rows.find((r) => r.outcome === "suppressed");
    expect(suppressedRow && "reason" in suppressedRow && suppressedRow.reason).toBe("erasure");

    // Provenance: batch id + the owner's words on every imported row,
    // and the quoted comma-name parsed intact.
    const [quoted] = await db
      .select()
      .from(contacts)
      .where(and(eq(contacts.account_id, s.account_id), eq(contacts.email, "quoted@example.com")));
    expect(quoted?.name).toBe("Kovács, Anna");
    expect(quoted?.consent_source).toContain(result.batch_id);
    expect(quoted?.consent_source).toContain("newsletter checkbox at checkout since 2024");
    expect(quoted?.consent_status).toBe("explicit_consent");

    // One log entry for the batch — and no PII anywhere in it.
    const entries = await db
      .select()
      .from(decisionLog)
      .where(and(eq(decisionLog.profile_id, s.profile_id), eq(decisionLog.kind, "import")));
    expect(entries).toHaveLength(1);
    expect(entries[0]?.ref_id).toBe(result.batch_id);
    const blob = JSON.stringify(entries);
    expect(blob).not.toContain("anna.import@example.com");
    expect(blob).not.toContain("quoted@example.com");
  });

  it("refuses an import with no attestation statement, and a headerless file", async () => {
    const s = await fresh();
    await expect(
      importContacts(s.account_id, "email\na@example.com", {
        status: "explicit_consent",
        statement: "   ",
      }),
    ).rejects.toThrow(/attestation/);
    await expect(
      importContacts(s.account_id, "colour,size\nred,large", {
        status: "unsure",
        statement: "trade fair fishbowl",
      }),
    ).rejects.toThrow(/no usable columns/);
  });
});

describe("security review 2026-10-17 — erasure takes the support traces too (rule 22)", () => {
  it("THE GAP: the contact's tickets, their conversations, and any widget chat naming their email all go", async () => {
    const { supportConversations, supportMessages, supportTickets } =
      await import("../../db/schema");
    const { eraseConversation } = await import("./contacts");
    const s = await fresh();
    const email = `erase-${crypto.randomUUID().slice(0, 8)}@example.com`;
    const c = await addContact(s.account_id, {
      email,
      name: "Erin Erasable",
      consent: { status: "explicit_consent", source: "checkout" },
    });
    const conversation = async (text: string) => {
      const [conv] = await db
        .insert(supportConversations)
        .values({
          profile_id: s.profile_id,
          account_id: s.account_id,
          token: crypto.randomUUID().replace(/-/g, ""),
        })
        .returning({ id: supportConversations.id });
      await db
        .insert(supportMessages)
        .values({ conversation_id: conv!.id, role: "customer", text });
      return conv!.id;
    };
    const linked = await conversation("Where is my order?");
    await db.insert(supportTickets).values({
      profile_id: s.profile_id,
      account_id: s.account_id,
      conversation_id: linked,
      contact_id: c.id,
      reason: "no_answer",
      summary: "Where is my order?",
    });
    const typed = await conversation(`Hi, it's Erin, you can reach me at ${email.toUpperCase()}`);
    const someoneElse = await conversation("Do you ship to Austria?");

    await eraseContact(s.account_id, c.id);

    const left = await db
      .select({ id: supportConversations.id })
      .from(supportConversations)
      .where(eq(supportConversations.account_id, s.account_id));
    expect(left.map((r) => r.id)).toEqual([someoneElse]); // only the stranger's chat remains
    expect(
      await db
        .select()
        .from(supportMessages)
        .where(inArray(supportMessages.conversation_id, [linked, typed])),
    ).toHaveLength(0);
    expect(
      await db.select().from(supportTickets).where(eq(supportTickets.account_id, s.account_id)),
    ).toHaveLength(0);

    // A visitor who never became a contact can be erased by their conversation.
    await eraseConversation(s.account_id, someoneElse);
    expect(
      await db
        .select()
        .from(supportConversations)
        .where(eq(supportConversations.account_id, s.account_id)),
    ).toHaveLength(0);
    // And never another account's.
    const other = await fresh();
    await expect(eraseConversation(other.account_id, linked)).rejects.toMatchObject({
      status: 404,
    });
  });
});

describe("security review 2026-10-17 — suppression hashes are keyed, and old ones still bind", () => {
  it("THE GAP: a new suppression is an HMAC, so a database reader can't test an address against it", async () => {
    const { createHash } = await import("node:crypto");
    const h = emailHash("Someone@Example.com ");
    expect(h).toMatch(/^h1:[0-9a-f]{64}$/);
    expect(h).not.toContain(createHash("sha256").update("someone@example.com").digest("hex"));
    expect(emailHash("someone@example.com")).toBe(h); // normalised the same way
  });

  it("a suppression written before the change (plain sha256) still refuses the address, forever", async () => {
    const { isSuppressed, legacyEmailHash } = await import("./contacts");
    const s = await fresh();
    const email = `legacy-${crypto.randomUUID().slice(0, 8)}@example.com`;
    await db.insert(contactSuppressions).values({
      account_id: s.account_id,
      email_hash: legacyEmailHash(email),
      reason: "unsubscribed",
    });
    expect(await isSuppressed(s.account_id, email)).toBe("unsubscribed");
    await expect(
      addContact(s.account_id, {
        email,
        consent: { status: "explicit_consent", source: "checkout" },
      }),
    ).rejects.toThrow(/unsubscribed/);
  });
});

describe("P4-09 — erasure takes the contact's email tickets, and the trail stays clean (rule 22)", () => {
  it("their email tickets and messages go; the log verifies with no PII; a later email cannot recreate them", async () => {
    const { supportEmailMessages, supportTickets } = await import("../../db/schema");
    const { ensureSupportSettings } = await import("./support-settings");
    const { inboundAddress, receiveInboundEmail } = await import("../support/email-tickets");
    const { eraseTicket } = await import("./contacts");
    const s = await fresh();
    const settings = await ensureSupportSettings(s.profile_id);
    const domain = "inbound.syb.test";
    const email = `mail-erase-${crypto.randomUUID().slice(0, 8)}@example.com`;
    const mail = (subject: string) => ({
      provider_id: crypto.randomUUID(),
      from: { address: email, name: "Mara Mailer" },
      to: [inboundAddress(settings.inbound_token, domain)],
      subject,
      text: `Hello, this is Mara (${email}), phone +36 30 555 0101.`,
      truncated: false,
      message_id: `<${crypto.randomUUID()}@mail.example.com>`,
      in_reply_to: null,
      references: null,
      received_at: new Date().toISOString(),
      sender_auth: "verified" as const,
    });
    const filed = await receiveInboundEmail(mail("A broken bowl"), domain);
    if (filed.kind !== "filed") throw new Error("not filed");
    const [ticket] = await db
      .select()
      .from(supportTickets)
      .where(eq(supportTickets.id, filed.ticket_id));
    const contactId = ticket!.contact_id!;

    await eraseContact(s.account_id, contactId);

    expect(
      await db.select().from(supportTickets).where(eq(supportTickets.id, filed.ticket_id)),
    ).toHaveLength(0);
    expect(
      await db
        .select()
        .from(supportEmailMessages)
        .where(eq(supportEmailMessages.account_id, s.account_id)),
    ).toHaveLength(0);
    const log = await db.select().from(decisionLog).where(eq(decisionLog.profile_id, s.profile_id));
    // The log verifies: the erasure entry's hash recomputes from ids and the suppression hash alone.
    const { createHash } = await import("node:crypto");
    const erasure = log.find((e) => e.kind === "erasure" && e.ref_id === contactId);
    expect(erasure?.payload_hash).toBe(
      createHash("sha256")
        .update(
          JSON.stringify({
            account_id: s.account_id,
            contact_id: contactId,
            email_hash: emailHash(email),
          }),
        )
        .digest("hex"),
    );
    const text = JSON.stringify(log);
    for (const pii of [email, "Mara", "+36 30 555 0101", "broken bowl"])
      expect(text).not.toContain(pii);
    for (const e of log) expect(e.payload_hash).toMatch(/^[0-9a-f]{64}$/);

    // They write again: the suppression outranks the email — no contact comes back.
    const again = await receiveInboundEmail(mail("Me again"), domain);
    if (again.kind !== "filed") throw new Error("not filed");
    expect(await db.select().from(contacts).where(eq(contacts.email, email))).toHaveLength(0);
    const [second] = await db
      .select()
      .from(supportTickets)
      .where(eq(supportTickets.id, again.ticket_id));
    expect(second).toMatchObject({ contact_id: null, suppressed_address: true });

    // And that ticket, too, is erasable on its own — never another account's.
    const other = await fresh();
    await expect(eraseTicket(other.account_id, again.ticket_id)).rejects.toMatchObject({
      status: 404,
    });
    await eraseTicket(s.account_id, again.ticket_id);
    expect(
      await db
        .select()
        .from(supportEmailMessages)
        .where(eq(supportEmailMessages.account_id, s.account_id)),
    ).toHaveLength(0);
    await db.delete(supportTickets).where(eq(supportTickets.account_id, s.account_id));
    const { supportSettings } = await import("../../db/schema");
    await db.delete(supportSettings).where(eq(supportSettings.profile_id, s.profile_id));
  });
});
