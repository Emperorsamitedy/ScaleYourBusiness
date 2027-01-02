// Database schema, defined table by table as the sessions land:
// profile tables in Session D, supersession in E, vocabularies in F,
// the decision log in G.
//
// Session E note: supersession requires the partial unique index
//   UNIQUE (profile_id, field_key) WHERE superseded_at IS NULL
// expressed as uniqueIndex(...).where(...) — round-trip verified against
// live Postgres before Session B (generate → apply → generate is a no-op).

import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type { AnyPgColumn } from "drizzle-orm/pg-core";

// ---------------------------------------------------------------------------
// Identity and account structures — data-model-v1.md §4.
//
// One account holds exactly one business profile in v1; the one-to-one is a
// single foreign key (business_profiles.account_id, UNIQUE) rather than a
// redundant pair of pointers that could drift — the spec's
// account.business_profile_id is served by the reverse lookup.
// ---------------------------------------------------------------------------

export const accountPlan = pgEnum("account_plan", ["trial", "starter", "pro"]);

export const userRole = pgEnum("user_role", ["owner", "manager", "viewer"]);

export const accounts = pgTable(
  "accounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    // Circular with users.account_id — drizzle emits this one as ALTER TABLE.
    owner_user_id: uuid("owner_user_id").references((): AnyPgColumn => users.id),
    plan: accountPlan("plan").notNull().default("trial"),
    /**
     * Set to "en-GB" by code at account creation and read by nothing. It is
     * not the language: a person's is users.language (L-1), and the
     * microphone listens in that, through the request's locale (I-50a,
     * lib/voice/lang). Kept, unchanged, so nothing that might read it breaks.
     */
    locale: text("locale").notNull().default("en-GB"),
    /** ISO 4217 — aggregates state their currency; see lib/core/money.ts. */
    reporting_currency: text("reporting_currency").notNull(),
    /**
     * L-1 (TASKS-LANGUAGES.md): when the owner chose the currency
     * themselves, at sign-up or in settings. Null = still the default, and
     * the intake may set it from the country (lib/intake/service.ts); once
     * chosen, the country never overrides it. Nothing is converted either way.
     */
    reporting_currency_chosen_at: timestamp("reporting_currency_chosen_at", {
      withTimezone: true,
      mode: "string",
    }),
    /**
     * P3-40b: SYB's own business, run through its own product. Excluded from
     * every cross-customer number (Gate 2's approval rate, the ops funnel and
     * cost views) so our own numbers never pass as customer evidence. Its
     * per-profile scorecard is unaffected.
     */
    internal: boolean("internal").notNull().default(false),
    /**
     * TASKS-TEDI 80: the hours in which this business's phones get no alert,
     * whole hours on the business's own clock (lib/push/quiet-hours). Both null
     * = never set: 21:00 to 08:00. The same hour twice = no quiet hours.
     */
    push_quiet_from: integer("push_quiet_from"),
    push_quiet_until: integer("push_quiet_until"),
  },
  (t) => [
    check(
      "accounts_push_quiet",
      sql`(${t.push_quiet_from} IS NULL AND ${t.push_quiet_until} IS NULL) OR (${t.push_quiet_from} IS NOT NULL AND ${t.push_quiet_until} IS NOT NULL AND ${t.push_quiet_from} BETWEEN 0 AND 23 AND ${t.push_quiet_until} BETWEEN 0 AND 23)`,
    ),
  ],
);

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    account_id: uuid("account_id")
      .notNull()
      .references(() => accounts.id),
    email: text("email").notNull(),
    display_name: text("display_name").notNull(),
    role: userRole("role").notNull(),
    // Shape unspecified in the v1 spec (§4 names the type only) — typed
    // when notifications exist; JSONB so adding keys is not a migration.
    notification_prefs: jsonb("notification_prefs").notNull().default({}),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    /**
     * Idea 52: taken off the team. The row stays — proposals, stops and
     * the decision log name it — but it signs in to nothing, and every
     * session it had is revoked in the same act. Re-inviting the address
     * brings this same row back.
     */
    removed_at: timestamp("removed_at", { withTimezone: true, mode: "string" }),
    /**
     * L-1: the language this person reads SYB in (lib/i18n/locales.ts).
     * Null = never chosen: the browser's choice (the language cookie) is
     * written here at their next sign-in. Their own, whatever the business's.
     */
    language: text("language"),
  },
  (t) => [
    check(
      "users_language_known",
      sql`${t.language} is null or ${t.language} in ('en', 'es-ES', 'de-DE', 'fr-FR', 'hu-HU', 'ru-RU', 'zh-Hans')`,
    ),
    // Idea 52: one email may belong to several businesses, once in each.
    // A person is still one row in ONE account; "at least one owner per
    // account" is a deferred constraint trigger in migration 0070.
    uniqueIndex("users_account_email_idx").on(t.account_id, t.email),
    index("users_email_idx").on(t.email),
  ],
);

export const businessProfiles = pgTable(
  "business_profiles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // UNIQUE: the v1 one-account-one-profile invariant, held by the database.
    account_id: uuid("account_id")
      .notNull()
      .unique()
      .references(() => accounts.id),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    last_material_change: timestamp("last_material_change", { withTimezone: true, mode: "string" }),
    /** Data-model version this profile was written against. */
    schema_version: text("schema_version").notNull(),
    /** Owner opted in to anonymised cross-business benchmarking. Off until said otherwise. */
    benchmark_consent: boolean("benchmark_consent").notNull().default(false),
    /** System judgment that the profile has enough data to benchmark against. */
    benchmark_eligible: boolean("benchmark_eligible").notNull().default(false),
    /** The business's own name for Lex (TASKS-TEDI 97, lib/assistant/name.ts). Null: still Lex. */
    assistant_name: text("assistant_name"),
    /** How Lex talks to this business (TASKS-TEDI 110, lib/assistant/manner.ts). Null: short, the usual way. */
    assistant_manner: text("assistant_manner"),
    /**
     * The v1 spec §4.2: a new business spends its first 30 days with every
     * capability at station 2 (shadow). Set when its intake starts through
     * the app (D35); null for the businesses that predate the ladder, which
     * stay at station 3 (D18). A recorded station always wins.
     */
    shadow_until: timestamp("shadow_until", { withTimezone: true, mode: "string" }),
    /**
     * The team's own test stores (the owner, 2026-11-30: "Yes, build it";
     * TASKS-PHASE7.md, "The test-store exemption"). Set from /ops only, with
     * who and why. While set, the 30-day shadow and the sole-trader ceiling
     * don't apply to this business (lib/ladder/test-store.ts). Nothing else
     * is loosened: rule 12's yes, the tier's ceiling, the stop and the watch
     * hold as for every business. Null for every other business.
     */
    test_store_since: timestamp("test_store_since", { withTimezone: true, mode: "string" }),
    test_store_by: text("test_store_by"),
    test_store_reason: text("test_store_reason"),
    // The interviewer's last pick, so that reading the intake state does not
    // re-run the interviewer. It is a cache, not a fact: it is honoured only
    // while it is still an open candidate, which makes it self-invalidating —
    // answering the question drops it out of the candidate set and forces
    // exactly one fresh pick. See getIntakeState.
    next_question_id: text("next_question_id"),
    /**
     * L-1: the business's own language — what its customers will read
     * (support, campaigns, review replies: rule 5 of TASKS-LANGUAGES.md).
     * Chosen at the first step and changed by an owner in settings. It is
     * not a fact about the business (no Field<T>): it is how SYB speaks.
     */
    language: text("language").notNull().default("en"),
    /**
     * TASKS-IDEAS.md I-10: a business that exists ("operating") or one that
     * doesn't yet ("idea"). An idea has no connection, proposal or execution,
     * held by triggers in migration 0124 (rule 40). Launching turns an idea
     * into an operating business, one way only.
     */
    kind: text("kind").notNull().default("operating"),
    /** I-50: when an idea was launched; null for one that never was an idea, or isn't launched yet. */
    launched_at: timestamp("launched_at", { withTimezone: true, mode: "string" }),
  },
  (t) => [
    check(
      "business_profiles_language_known",
      sql`${t.language} in ('en', 'es-ES', 'de-DE', 'fr-FR', 'hu-HU', 'ru-RU', 'zh-Hans')`,
    ),
    // lib/assistant/name.ts holds what a name may be; the length is held here too.
    check(
      "business_profiles_assistant_name",
      sql`${t.assistant_name} IS NULL OR char_length(${t.assistant_name}) BETWEEN 1 AND 20`,
    ),
    check(
      "business_profiles_assistant_manner",
      sql`${t.assistant_manner} IS NULL OR ${t.assistant_manner} in ('friendly', 'reasons')`,
    ),
    check("business_profiles_kind_known", sql`${t.kind} in ('operating', 'idea')`),
  ],
);

// ---------------------------------------------------------------------------
// field_records — the storage form of Field<T> (§3.1) for every one of the
// fourteen §5.1 sections.
//
// The spec's section interfaces (IdentitySection, RevenueSection, …)
// describe the ASSEMBLED profile; storage is one generic table keyed by
// field_key path ("identity.legal_name", "offers.<offer_id>.price").
// One table means one supersession mechanism (rule 3): the partial unique
// index below — round-trip-verified before Session B — lets the database
// itself guarantee at most one current record per field while keeping
// every superseded record as history. Typed-columns-per-section would need
// that machinery re-invented per table.
//
// Session E adds the write path that supersedes; nothing may UPDATE a
// record's value — ever.
// ---------------------------------------------------------------------------

export const fieldStatus = pgEnum("field_status", [
  "answered",
  "unknown",
  "not_applicable",
  "skipped",
  "inferred",
  "unasked",
]);

export const profileSection = pgEnum("profile_section", [
  "identity",
  "presence",
  "offers",
  "revenue",
  "costs",
  "customers",
  "channels",
  "marketing",
  "operations",
  "tooling",
  "legal",
  "competitors",
  "goals",
  "assets",
]);

export const fieldRecords = pgTable(
  "field_records",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id),
    /** First segment of field_key, denormalised for section-level queries. */
    section: profileSection("section").notNull(),
    /** Stable path, e.g. "identity.legal_name", "offers.<offer_id>.price". */
    field_key: text("field_key").notNull(),
    /** The typed value as JSON; null for unknown/skipped/unasked/not_applicable. */
    value: jsonb("value"),
    status: fieldStatus("status").notNull(),
    confidence: numeric("confidence", { precision: 4, scale: 3 }).notNull(),
    /** SourceRef (§3.2 + conversation) as JSON — validated in code. */
    source: jsonb("source").notNull(),
    observed_at: timestamp("observed_at", { withTimezone: true, mode: "string" }).notNull(),
    recorded_at: timestamp("recorded_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    note: text("note"),
    superseded_at: timestamp("superseded_at", { withTimezone: true, mode: "string" }),
    superseded_by: uuid("superseded_by").references((): AnyPgColumn => fieldRecords.id),
  },
  (t) => [
    // Rule 3's enforcement: at most one CURRENT record per field per
    // profile; history rows keep their key with superseded_at set.
    uniqueIndex("field_records_current_idx")
      .on(t.profile_id, t.field_key)
      .where(sql`superseded_at IS NULL`),
    index("field_records_profile_section_idx").on(t.profile_id, t.section),
  ],
);

// ---------------------------------------------------------------------------
// Offers — §5.3. One entity with type-specific extensions; "a single offer
// table with variants is dramatically easier to query than three parallel
// structures". The spine holds identity + kind; every owner-answerable
// attribute (price, margin, inventory, churn, …) is a field_record under
// "offers.<offer_id>.…", so offer facts supersede exactly like profile
// facts. Which detail namespace (physical/service/digital) is legal for a
// kind is enforced in lib/profile/offer.ts.
// ---------------------------------------------------------------------------

export const offerKind = pgEnum("offer_kind", [
  "physical",
  "service",
  "digital",
  "subscription",
  "marketplace_access",
]);

export const offers = pgTable(
  "offers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id),
    kind: offerKind("kind").notNull(),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("offers_profile_idx").on(t.profile_id)],
);

// ---------------------------------------------------------------------------
// Entity spines — §5.4. Standalone entities referenced by ID; their
// owner-answerable attributes live in field_records under
// "<section>.<entity_id>.<attr>". Structural columns appear only where the
// spec types them outside Field<T>.
// ---------------------------------------------------------------------------

export const suppliers = pgTable(
  "suppliers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("suppliers_profile_idx").on(t.profile_id)],
);

/** PhysicalOfferDetail.supplier_ids (§5.3) — which suppliers feed an offer. */
export const offerSuppliers = pgTable(
  "offer_suppliers",
  {
    offer_id: uuid("offer_id")
      .notNull()
      .references(() => offers.id),
    supplier_id: uuid("supplier_id")
      .notNull()
      .references(() => suppliers.id),
  },
  (t) => [uniqueIndex("offer_suppliers_pk").on(t.offer_id, t.supplier_id)],
);

export const channels = pgTable(
  "channels",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("channels_profile_idx").on(t.profile_id)],
);

export const competitors = pgTable(
  "competitors",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id),
    // Structural per §5.4 (bare SourceRef, not Field): what the owner
    // BELIEVES about a competitor vs what research FOUND must stay
    // distinguishable — the positioning recommendation depends on it.
    source: jsonb("source").notNull(),
    researched_at: timestamp("researched_at", { withTimezone: true, mode: "string" }),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("competitors_profile_idx").on(t.profile_id)],
);

export const staffRoles = pgTable(
  "staff_roles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id),
    /** Structural per §5.4 — the owner's own role row, not an answer. */
    is_owner: boolean("is_owner").notNull().default(false),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("staff_roles_profile_idx").on(t.profile_id)],
);

// CostSection (§5.5) splits fixed_monthly from variable as two lists —
// structural membership, so a bucket column rather than a fact.
export const costBucket = pgEnum("cost_bucket", ["fixed", "variable"]);

export const costItems = pgTable(
  "cost_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id),
    bucket: costBucket("bucket").notNull(),
    /** Structural per §5.5 CostItem — typed boolean, not a Field. */
    scales_with_sales: boolean("scales_with_sales").notNull().default(false),
    linked_offer_id: uuid("linked_offer_id").references(() => offers.id),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("cost_items_profile_idx").on(t.profile_id)],
);

export const customerSegments = pgTable(
  "customer_segments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("customer_segments_profile_idx").on(t.profile_id)],
);

// GoalSection's entries as entities so goals can be referenced, achieved
// and abandoned individually; attributes live under "goals.<id>.…".
export const goals = pgTable(
  "goals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("goals_profile_idx").on(t.profile_id)],
);

// ---------------------------------------------------------------------------
// Vocabularies — §3.4 / step 16. The 56 controlled lists from the question
// bank, stored verbatim (including their "other" entries) so the database
// mirrors the bank exactly; whether a vocabulary accepts "other" is a fact
// about its entries, not a flag that can drift from them.
// ---------------------------------------------------------------------------

export const vocabularies = pgTable("vocabularies", {
  key: text("key").primaryKey(),
  /** Bank version the entries were loaded from. */
  bank_version: text("bank_version").notNull(),
});

export const vocabularyEntries = pgTable(
  "vocabulary_entries",
  {
    vocab_key: text("vocab_key")
      .notNull()
      .references(() => vocabularies.key),
    code: text("code").notNull(),
    /** Bank order — the intake renders options in this order. */
    position: integer("position").notNull(),
  },
  (t) => [uniqueIndex("vocabulary_entries_pk").on(t.vocab_key, t.code)],
);

// ---------------------------------------------------------------------------
// Decision log — §11, rule 7. Append-only at the database level: migration
// 0010 installs a BEFORE UPDATE OR DELETE (and TRUNCATE) trigger that
// RAISEs. A trigger, not REVOKE — REVOKE doesn't bind the table owner,
// and migrations run as owner, so permission-based protection would be
// absent exactly where it counts.
//
// profile_id is deliberately NOT a foreign key: the audit trail outlives
// its subject. A profile can be removed without touching the log; how log
// entries are handled under a GDPR erasure request is an open decision in
// §12 and must be decided, not defaulted.
// ---------------------------------------------------------------------------

/** "partner": a firm member acting under a mandate (v1 spec §7.1); user_id names the person. */
export const decisionActor = pgEnum("decision_actor", ["system", "owner", "partner"]);

export const decisionKind = pgEnum("decision_kind", [
  "proposal",
  "approval",
  "rejection",
  "execution",
  "measurement",
  "profile_change",
  "erasure", // Phase 4 rule 22: the fact of an erasure, never its PII
  "import", // Phase 4 P4-03: a contact import batch — hash and counts, no PII
  "takeover", // P3-43: day zero — the business enters care; ref is the frozen snapshot
  "consent", // P3-20h: write access granted (rule 13); ref is the execute connection
  "change_request", // the queue's third answer: not approved, the owner's words on what to change
  "reply_approval", // P4-10: the owner approved a support reply; hash covers the exact text's sha256
  "reply_decline", // P4-10: the owner declined a drafted support reply
  "reply_send", // P4-10: a support reply's send outcome (sent / refused / unknown); ids and hashes only
  "law_review", // P4-15: a person reviewed the jurisdiction table; ref is the jurisdiction_reviews row
  "campaign_approval", // P4-15: the owner approved the exact campaign email; ref is the proposal
  "unsubscribe", // P4-15: a recipient unsubscribed; ref is the campaign_sends row, no PII
  "complaint", // P4-17: a recipient marked a campaign email as spam; ref is the campaign_sends row, no PII
  "assistant_change", // feature 33: the owner confirmed a change the assistant prepared in chat; ref is the assistant_changes row
  "campaign_review", // review 2026-10-23 (#5c): an operator reviewed an account's first campaign; ref is the campaign_reviews row, no PII
  "report_share", // idea 51: the owner made a read-only link to a report; ref is the report_shares row, never the token
  "report_share_revoke", // idea 51: the owner revoked that link; ref is the report_shares row
  "team_invite", // idea 52: an owner invited an address with a role; ref is the team_invites row, never the email or token
  "team_invite_revoke", // idea 52: an owner withdrew a pending invite; ref is the team_invites row
  "team_join", // idea 52: an invite was accepted by its own verified address; ref is the users row
  "team_role", // idea 52: an owner changed a member's role; ref is the users row
  "team_remove", // idea 52: an owner took a member off the team (their sessions revoked); ref is the users row
  "account_switch", // idea 52: a person moved this browser to another business they belong to; ref is the users row
  "stop", // I-52d: the emergency stop was pressed; ref is the execution_halts row, user_id who pressed it
  "stop_release", // I-52d: things were started again; ref is the released execution_halts row, user_id who did it
  "media_pick", // P6-03: the owner picked one of three AI video candidates; ref is the media_candidates row
  "recording_consent", // P6-08: the owner switched call recording on or off; ref is the profile, user_id who did it
  "mandate_grant", // v1 spec §7.1: the owner granted a firm a mandate; ref is the mandates row
  "mandate_revoke", // §7.1: the owner revoked it; ref is the mandates row
  "partner_action", // §7.7: a firm member acted under a mandate; ref is what they acted on, user_id who
  "idea_saved", // TASKS-IDEAS I-10: an idea check was kept as an idea business; ref is the idea_checks row
  "idea_test_result", // I-32: the owner recorded what a test showed; ref is the idea_test_results row
  "idea_launch", // I-50: the idea was launched and became an operating business; ref is the profile
  "followup_approval", // P5-16b: the owner approved the exact deal follow-up email; ref is the proposal, ids and hashes only
  "marketing_plan", // TASKS-MARKETING M-1: a marketing plan was drawn up; ref is the marketing_plans row
  "marketing_plan_approval", // M-1: a person approved it (it carries nothing out by itself); ref is the marketing_plans row
  "marketing_plan_end", // M-1: a person ended it; ref is the marketing_plans row
  "marketing_plan_result", // M-6: its test was read, by a connection or from the owner's number; ref is the marketing_plans row
]);

export const decisionLog = pgTable(
  "decision_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id").notNull(),
    at: timestamp("at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    actor: decisionActor("actor").notNull(),
    kind: decisionKind("kind").notNull(),
    /** What the entry is about — e.g. the field_records id of a profile change. */
    ref_id: text("ref_id").notNull(),
    /** sha256 of the canonical payload, so any later tampering is detectable. */
    payload_hash: text("payload_hash").notNull(),
    /**
     * Idea 52: WHICH person acted, now that a business can have several —
     * the users row that approved, declined, invited or switched. Null for
     * the system's own entries and for every entry written before 0070.
     * Not a foreign key, like profile_id: the audit trail outlives its subject.
     */
    user_id: uuid("user_id"),
  },
  (t) => [index("decision_log_profile_at_idx").on(t.profile_id, t.at)],
);

// ---------------------------------------------------------------------------
// Question bank — §6.1 / step 18. Questions and entity schemas are stored
// PER BANK VERSION: loading a new version adds rows, never rewrites old
// ones, so an answer recorded against bank 1.0.0's question 4.2 keeps its
// provenance forever (P0-37). Vocabularies mirror only the current bank
// (Session F) — answers store codes, not entry references, so they
// survive vocabulary evolution.
// ---------------------------------------------------------------------------

export const questionPriority = pgEnum("question_priority", [
  "core",
  "important",
  "deep",
  "optional",
]);

export const bankVersions = pgTable(
  "bank_versions",
  {
    version: text("version").primaryKey(),
    loaded_at: timestamp("loaded_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    /** sha256 of the bank file, for byte-level provenance. */
    source_hash: text("source_hash").notNull(),
    question_count: integer("question_count").notNull(),
    vocabulary_count: integer("vocabulary_count").notNull(),
    entity_schema_count: integer("entity_schema_count").notNull(),
    is_current: boolean("is_current").notNull().default(false),
  },
  (t) => [
    // At most one current bank — same partial-index trick as supersession.
    uniqueIndex("bank_versions_current_idx")
      .on(t.is_current)
      .where(sql`is_current`),
  ],
);

export const bankQuestions = pgTable(
  "bank_questions",
  {
    bank_version: text("bank_version")
      .notNull()
      .references(() => bankVersions.version),
    id: text("id").notNull(),
    /** The question's own version field from the bank. */
    question_version: integer("question_version").notNull(),
    /** Interview-flow section (bank "competition" stored as competitors). */
    section: profileSection("section").notNull(),
    writes_to: text("writes_to").notNull(),
    prompt: jsonb("prompt").notNull(),
    help_text: jsonb("help_text"),
    input: jsonb("input").notNull(),
    condition: jsonb("condition"),
    priority: questionPriority("priority").notNull(),
    cost: integer("cost").notNull(),
    unlocks: jsonb("unlocks"),
  },
  (t) => [uniqueIndex("bank_questions_pk").on(t.bank_version, t.id)],
);

export const bankEntitySchemas = pgTable(
  "bank_entity_schemas",
  {
    bank_version: text("bank_version")
      .notNull()
      .references(() => bankVersions.version),
    key: text("key").notNull(),
    label: jsonb("label").notNull(),
    min_items: integer("min_items"),
    fields: jsonb("fields").notNull(),
  },
  (t) => [uniqueIndex("bank_entity_schemas_pk").on(t.bank_version, t.key)],
);

/**
 * L-2 (TASKS-LANGUAGES.md): a language's words for one bank version — the
 * overlay file beside the bank (specs/question-bank-v1.<locale>.json),
 * stored verbatim under the version it was written for, so an old
 * version's words stay with its questions. Words only: the structure
 * (codes, conditions, writes_to, types) is the English bank's alone.
 * English has no row; it is the bank itself.
 */
export const bankOverlays = pgTable(
  "bank_overlays",
  {
    bank_version: text("bank_version")
      .notNull()
      .references(() => bankVersions.version),
    locale: text("locale").notNull(),
    /** The overlay's questions / entity_schemas / vocabularies, as the file holds them. */
    words: jsonb("words").notNull(),
    /** sha256 of the overlay file, for byte-level provenance. */
    source_hash: text("source_hash").notNull(),
  },
  (t) => [
    uniqueIndex("bank_overlays_pk").on(t.bank_version, t.locale),
    check(
      "bank_overlays_locale_known",
      sql`${t.locale} in ('es-ES', 'de-DE', 'fr-FR', 'hu-HU', 'ru-RU', 'zh-Hans')`,
    ),
  ],
);

export const utteranceRole = pgEnum("utterance_role", ["owner", "system"]);

export const utteranceIntent = pgEnum("utterance_intent", [
  "ask",
  "tell",
  "correct",
  "request",
  "limit",
  "social",
]);

// Utterances — conversation-channel.md §2.2 (step 13a). The chat messages
// every conversation-sourced fact points back at. Nothing writes here yet;
// the schema exists now because adding it after facts are flowing means
// migrating every fact already written.
export const utterances = pgTable(
  "utterances",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // FK to the business profile root lands in Session D with the table it
    // points at; the column is here from day one so no backfill is needed.
    profile_id: uuid("profile_id").notNull(),
    thread_id: uuid("thread_id").notNull(),
    role: utteranceRole("role").notNull(),
    text: text("text").notNull(),
    at: timestamp("at", { withTimezone: true, mode: "string" }).notNull(),
    // Owner turns only — classified by Haiku in Phase 2, null until then.
    intent: utteranceIntent("intent"),
    // FieldIds this message wrote, if any.
    extracted_fields: jsonb("extracted_fields").$type<string[]>().notNull().default([]),
    confirmed: boolean("confirmed").notNull().default(false),
    // Per-message cost for the §6 monthly cap. Operational metering, not Money.
    cost_eur: numeric("cost_eur", { precision: 12, scale: 6 }).notNull().default("0"),
  },
  (t) => [
    index("utterances_profile_idx").on(t.profile_id),
    index("utterances_thread_at_idx").on(t.thread_id, t.at),
  ],
);

/* ---------- Session Q — validation (data-model §7, steps 32-34) ---------- */

export const findingKind = pgEnum("finding_kind", ["gap", "contradiction", "implausible", "stale"]);

export const findingSeverity = pgEnum("finding_severity", ["blocking", "high", "medium", "low"]);

/**
 * ValidationFinding — data-model §7. Findings persist with their
 * resolution; both original values stay in field_records history, so a
 * contradiction never destroys evidence. `field_keys` holds the stable
 * field identities involved (record ids churn under supersession).
 */
export const validationFindings = pgTable(
  "validation_findings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // Cascade: findings are derived data — they die with their profile.
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    kind: findingKind("kind").notNull(),
    severity: findingSeverity("severity").notNull(),
    field_keys: jsonb("field_keys").notNull(),
    rule_id: text("rule_id").notNull(),
    /** Version of the rule set that produced this finding (P0-78). */
    rule_version: text("rule_version").notNull(),
    /** LocalizedText — { en: "..." }. */
    message: jsonb("message").notNull(),
    /** FindingResolution | null — { resolved_at, method, note }. */
    resolution: jsonb("resolution"),
    detected_at: timestamp("detected_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    // One OPEN finding per rule per profile; resolved history accumulates.
    uniqueIndex("validation_findings_open_idx")
      .on(t.profile_id, t.rule_id)
      .where(sql`resolution IS NULL`),
    index("validation_findings_profile_idx").on(t.profile_id),
  ],
);

/* ---------- Session R — intake telemetry (P0-87, steps 35-36) ---------- */

export const intakeEventKind = pgEnum("intake_event_kind", [
  "question_shown",
  "first_input",
  "answer_recorded",
  "marked_unknown",
  "skipped",
  "reopened",
  "reconcile_shown",
  "reconcile_resolved",
  "session_resumed",
  "page_hidden",
  // P1-52 funnel stages — written by the SERVER only; the client event
  // sink refuses them, so a browser cannot forge its own conversion.
  "funnel_intake_started",
  "funnel_core_completed",
  "funnel_report_delivered",
  "funnel_recommendation_response",
]);

/**
 * P0-87: every hesitation, every confusion, the actual abandonment point.
 * Append-only by convention; the analysis (scripts/intake-report.ts) reads
 * it to decide which questions get rewritten in P0-88. `ms_since_shown`
 * is hesitation on first_input, dwell on answer_recorded.
 */
export const intakeEvents = pgTable(
  "intake_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    question_id: text("question_id"),
    kind: intakeEventKind("kind").notNull(),
    at: timestamp("at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    ms_since_shown: integer("ms_since_shown"),
    meta: jsonb("meta"),
  },
  (t) => [index("intake_events_profile_at_idx").on(t.profile_id, t.at)],
);

/* ---------- Phase 1 Session A — profile snapshots (step 37) ---------- */

/**
 * A frozen view of a profile at one instant. A report references a
 * snapshot, never "the profile", so opening a six-month-old report shows
 * the numbers it was actually written from.
 *
 * Storage exploits rule 3: field records are immutable and never deleted,
 * so a snapshot only has to record WHICH records were current — the
 * values themselves need no copying and cannot drift.
 *
 * `content_hash` is over the facts' CONTENT, not their ids: re-snapshotting
 * an unchanged profile yields the same hash, and one changed value changes it.
 */
export const profileSnapshots = pgTable(
  "profile_snapshots",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    taken_at: timestamp("taken_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    content_hash: text("content_hash").notNull(),
    fact_count: integer("fact_count").notNull(),
    entity_count: integer("entity_count").notNull(),
    /** Why it was taken: "report", "watching_weekly", "manual". */
    reason: text("reason").notNull().default("manual"),
    /** [{spine, id, kind}] — the entity rows alive at that instant. */
    entities: jsonb("entities").notNull(),
  },
  (t) => [index("profile_snapshots_profile_idx").on(t.profile_id, t.taken_at)],
);

/** Which field records the snapshot froze. Membership only — see above. */
export const snapshotRecords = pgTable(
  "snapshot_records",
  {
    snapshot_id: uuid("snapshot_id")
      .notNull()
      .references(() => profileSnapshots.id, { onDelete: "cascade" }),
    record_id: uuid("record_id")
      .notNull()
      .references(() => fieldRecords.id),
  },
  (t) => [uniqueIndex("snapshot_records_pk").on(t.snapshot_id, t.record_id)],
);

/* ---------- Phase 1 Session D — first contact (P1-56/57) ---------- */

/**
 * A way back in. Identity in Phase 1 is deliberately thin: an email and
 * a signed link, never a password — an owner halfway through an intake
 * on a market stall will not create an account, and a lost cookie must
 * not cost them twenty minutes of answers.
 *
 * The token itself is never stored; only its sha256. A leaked database
 * row cannot be replayed as a login.
 */
export const resumeTokens = pgTable(
  "resume_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    /** sha256 of the token handed to the owner. */
    token_hash: text("token_hash").notNull(),
    email: text("email").notNull(),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    expires_at: timestamp("expires_at", { withTimezone: true, mode: "string" }).notNull(),
    /** Set the first time it is used; a link keeps working until it expires. */
    last_used_at: timestamp("last_used_at", { withTimezone: true, mode: "string" }),
    /** Revoked links stop resolving without being deleted. */
    revoked_at: timestamp("revoked_at", { withTimezone: true, mode: "string" }),
  },
  (t) => [
    uniqueIndex("resume_tokens_hash_idx").on(t.token_hash),
    index("resume_tokens_profile_idx").on(t.profile_id),
  ],
);

// ---------------------------------------------------------------------------
// Diagnosis reports — Session G (P1-34). A report is generated FROM a
// snapshot and stores the snapshot id, never live-profile references:
// re-reading it years later shows exactly what the diagnosis saw. The
// jsonb blocks are the validated outputs of Sessions B/E/F — every number
// in them was computed or evidence-checked in code before landing here.
// Recommendation responses mutate the jsonb status in place, but every
// response ALSO appends to the append-only decision log (P1-39) — the
// report row is the current view, the log is the history.
// ---------------------------------------------------------------------------

export const diagnosisReports = pgTable(
  "diagnosis_reports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    snapshot_id: uuid("snapshot_id")
      .notNull()
      .references(() => profileSnapshots.id),
    generated_at: timestamp("generated_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    /** Three plain sentences (§7), trimmed in code. */
    summary: text("summary").notNull(),
    completeness: numeric("completeness").notNull(),
    cost_eur: numeric("cost_eur").notNull(),
    unit_economics: jsonb("unit_economics").notNull(),
    findings: jsonb("findings").notNull(),
    recommendations: jsonb("recommendations").notNull(),
    data_gaps: jsonb("data_gaps").notNull(),
    /** P2-30: deterministic trading-hours findings; null when no hours or hourly sales are measured. */
    trading_hours: jsonb("trading_hours"),
    /** The v1 spec §6.2: the Diagnosis Grade when it was generated. Null on older reports (read as D). */
    diagnosis_grade: text("diagnosis_grade"),
    /** §6.4: 1 for the first report, then 2, 3, 4… */
    version: integer("version"),
    /** §6.4: what moved since the report before (lib/diagnosis/diff.ts); null on the first. */
    diff: jsonb("diff"),
    /** §6.3: the gaps priced, ranked, the first week marked (lib/diagnosis/priced-gaps.ts). */
    priced_gaps: jsonb("priced_gaps"),
    /** Ready-made ways to solve each finding (lib/solutions/store.ts); null until somebody opens the report. */
    ways: jsonb("ways"),
    /**
     * L-5: the language the model wrote the summary, findings and
     * recommendations in — the language of the person who generated it
     * (lib/i18n/locales.ts). A reader in another language is told which.
     * Every report before L-5 was written in English.
     */
    language: text("language").notNull().default("en"),
  },
  (t) => [
    index("diagnosis_reports_profile_idx").on(t.profile_id, t.generated_at),
    check(
      "diagnosis_reports_language_known",
      sql`${t.language} in ('en', 'es-ES', 'de-DE', 'fr-FR', 'hu-HU', 'ru-RU', 'zh-Hans')`,
    ),
  ],
);

// ---------------------------------------------------------------------------
// Report shares — idea 51 (2026-10-26). A read-only link to ONE report, for
// a partner, an accountant or an investor. The link is a snapshot: it is
// pinned to the report it was made for (and the history shown with it stops
// at created_at), so a later report or correction never reaches a reader
// the owner sent it to before. Only sha256(token) is stored, like every
// other link in this app; a row is never deleted, only revoked or expired.
// ---------------------------------------------------------------------------

export const reportShares = pgTable(
  "report_shares",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    account_id: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    /** The frozen report this link shows — never "the latest". */
    report_id: uuid("report_id")
      .notNull()
      .references(() => diagnosisReports.id, { onDelete: "cascade" }),
    /** sha256 of the token in the link. Never the token itself. */
    token_hash: text("token_hash").notNull(),
    created_by: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    expires_at: timestamp("expires_at", { withTimezone: true, mode: "string" }).notNull(),
    /** Revoked links stop resolving without being deleted. */
    revoked_at: timestamp("revoked_at", { withTimezone: true, mode: "string" }),
    last_viewed_at: timestamp("last_viewed_at", { withTimezone: true, mode: "string" }),
    view_count: integer("view_count").notNull().default(0),
  },
  (t) => [
    uniqueIndex("report_shares_hash_idx").on(t.token_hash),
    index("report_shares_profile_idx").on(t.account_id, t.profile_id, t.created_at),
    check("report_shares_expiry_after_creation", sql`${t.expires_at} > ${t.created_at}`),
  ],
);

// ---------------------------------------------------------------------------
// Auth — Session I (P1-49). The resume-token philosophy, promoted to the
// account: an email and a signed link, no password, only hashes at rest.
// A login token is short-lived and single-purpose; redeeming it mints an
// auth session (long-lived) AND re-points the intake cookie at the
// account's profile, so every existing route keeps working untouched.

export const loginTokens = pgTable(
  "login_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").notNull(),
    /** sha256 of the token in the emailed link. Never the token itself. */
    token_hash: text("token_hash").notNull(),
    /** The profile the browser held when asking to log in, if any —
     * redeeming binds this profile's account to the email. */
    profile_id: uuid("profile_id").references(() => businessProfiles.id, {
      onDelete: "set null",
    }),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    expires_at: timestamp("expires_at", { withTimezone: true, mode: "string" }).notNull(),
    /** A login token is one-shot: set on redeem, checked on redeem. */
    used_at: timestamp("used_at", { withTimezone: true, mode: "string" }),
    /**
     * Idea 52: a sign-in link asked for from an invite. Redeeming it joins
     * that invite's business — only when the invite's address is exactly
     * this token's address, and the invite is still open.
     */
    invite_id: uuid("invite_id").references((): AnyPgColumn => teamInvites.id, {
      onDelete: "set null",
    }),
    /**
     * L-1: the language and currency chosen on the sign-up screen, carried
     * by the link so they arrive even when it is opened on another device.
     * Used only when the sign-in creates the account or the person's row.
     */
    language: text("language"),
    currency: text("currency"),
    /**
     * 2026-11-16: the 6-digit code emailed beside the link, for signing in
     * on a device other than the one reading the email. sha256 of the code
     * salted with this row's token_hash (lib/auth/service codeHash); never
     * the code itself. Null on tokens issued before the code existed.
     */
    code_hash: text("code_hash"),
  },
  (t) => [
    uniqueIndex("login_tokens_hash_idx").on(t.token_hash),
    index("login_tokens_email_idx").on(t.email),
  ],
);

export const authSessions = pgTable(
  "auth_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    account_id: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    user_id: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    token_hash: text("token_hash").notNull(),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    expires_at: timestamp("expires_at", { withTimezone: true, mode: "string" }).notNull(),
    revoked_at: timestamp("revoked_at", { withTimezone: true, mode: "string" }),
  },
  (t) => [
    uniqueIndex("auth_sessions_hash_idx").on(t.token_hash),
    index("auth_sessions_account_idx").on(t.account_id),
  ],
);

// Idea 52: an invite into ONE business, with a role. The token is the
// link's credential for WHICH invite — never for who you are: joining
// also needs a sign-in proven for exactly this address. Only sha256 of
// the token is stored; one use (accepted_at), seven days, revocable.
export const teamInvites = pgTable(
  "team_invites",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    account_id: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    /** Normalised (lower-case, trimmed), compared exactly. */
    email: text("email").notNull(),
    role: userRole("role").notNull(),
    /** sha256 of the token in the invite link. Never the token itself. */
    token_hash: text("token_hash").notNull(),
    invited_by: uuid("invited_by").references(() => users.id, { onDelete: "set null" }),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    expires_at: timestamp("expires_at", { withTimezone: true, mode: "string" }).notNull(),
    accepted_at: timestamp("accepted_at", { withTimezone: true, mode: "string" }),
    /** The users row the invite became, once accepted. */
    accepted_user_id: uuid("accepted_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    revoked_at: timestamp("revoked_at", { withTimezone: true, mode: "string" }),
  },
  (t) => [
    uniqueIndex("team_invites_hash_idx").on(t.token_hash),
    // At most one open invite per address per business: a new invite
    // replaces the old one (revoking it) in one transaction.
    uniqueIndex("team_invites_open_idx")
      .on(t.account_id, t.email)
      .where(sql`${t.accepted_at} IS NULL AND ${t.revoked_at} IS NULL`),
    check("team_invites_expiry_after_creation", sql`${t.expires_at} > ${t.created_at}`),
    check(
      "team_invites_accepted_or_revoked",
      sql`${t.accepted_at} IS NULL OR ${t.revoked_at} IS NULL`,
    ),
  ],
);

// ---------------------------------------------------------------------------
// Payments — Session I (P1-50). One row per checkout attempt; the paid
// status is only ever set by the verified Stripe webhook, never by a
// redirect URL a browser can fabricate.

export const paymentStatus = pgEnum("payment_status", ["pending", "paid", "failed", "expired"]);

export const payments = pgTable(
  "payments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    account_id: uuid("account_id")
      .notNull()
      .references(() => accounts.id),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id),
    provider: text("provider").notNull().default("stripe"),
    /**
     * Stripe Checkout Session id — the join key for the webhook. I-52a: one
     * session can pay for several businesses, one row each.
     */
    checkout_session_id: text("checkout_session_id").notNull(),
    amount_minor: integer("amount_minor").notNull(),
    currency: text("currency").notNull(),
    status: paymentStatus("status").notNull().default("pending"),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    paid_at: timestamp("paid_at", { withTimezone: true, mode: "string" }),
  },
  (t) => [
    uniqueIndex("payments_checkout_profile_idx").on(t.checkout_session_id, t.profile_id),
    index("payments_checkout_idx").on(t.checkout_session_id),
    index("payments_profile_idx").on(t.profile_id, t.status),
  ],
);

// ---------------------------------------------------------------------------
// Per-call LLM cost telemetry — Session I (P1-51). The structured
// llm_call log line, persisted. Vercel keeps no function-log history,
// which made every cost figure of the pilot an estimate reconstructed
// by hand; this table makes "what did this onboarding cost" a query.
// Append-only by convention: rows are facts about calls that happened.

export const llmCalls = pgTable(
  "llm_calls",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    at: timestamp("at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    account_id: uuid("account_id").notNull(),
    /** "interviewer" | "parser" | "diagnosis" | "research" — budget line. */
    workload: text("workload").notNull(),
    model: text("model").notNull(),
    duration_ms: integer("duration_ms").notNull(),
    input_tokens: integer("input_tokens").notNull(),
    output_tokens: integer("output_tokens").notNull(),
    cache_creation_input_tokens: integer("cache_creation_input_tokens").notNull(),
    cache_read_input_tokens: integer("cache_read_input_tokens").notNull(),
    /** Euro cost at the day's prices; 6 decimals holds sub-cent calls. */
    cost_eur: numeric("cost_eur", { precision: 10, scale: 6 }).notNull(),
  },
  (t) => [index("llm_calls_account_at_idx").on(t.account_id, t.at)],
);

// ---------------------------------------------------------------------------
// Mode decision — Session H (P1-42..45), data-model §9. The decision
// row stores the exact inputs that produced it, which is what makes it
// auditable: the screen shows THESE, not generated prose. New decisions
// append; the latest by decided_at is current. The owner override is
// asymmetric by design — extend freely, shorten only with a stored
// acknowledgement.

export const modeKind = pgEnum("mode_kind", ["instant", "watching"]);

export const modeDecisions = pgTable(
  "mode_decisions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    mode: modeKind("mode").notNull(),
    /** 4 | 6 | 8 for watching; null for instant. */
    watch_weeks: integer("watch_weeks"),
    decided_at: timestamp("decided_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    /** ModeDecisionInputs, verbatim — the audit trail. */
    inputs: jsonb("inputs").notNull(),
    /** Deterministic template text, assembled from the inputs. */
    reasoning: text("reasoning").notNull(),
    confidence: numeric("confidence", { precision: 4, scale: 3 }).notNull(),
    /** OwnerOverride | null — extend freely, shorten with acknowledgement. */
    owner_override: jsonb("owner_override"),
    review_at: timestamp("review_at", { withTimezone: true, mode: "string" }).notNull(),
  },
  (t) => [index("mode_decisions_profile_idx").on(t.profile_id, t.decided_at)],
);

// ---------------------------------------------------------------------------
// Watch activity — Session H (P1-46/47). The honest log: every row is
// real work performed (a snapshot taken, a diff computed, a question
// queued). Nothing is ever inserted to look busy — the ux-spec is
// explicit that manufactured delay poisons every honest thing the
// product has said.

export const watchActivity = pgTable(
  "watch_activity",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    at: timestamp("at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    /** "snapshot_taken" | "diff_computed" | "watch_started" | ... */
    kind: text("kind").notNull(),
    /** Owner-readable one-liner: "Weekly snapshot: 3 fields changed". */
    detail: text("detail").notNull(),
    meta: jsonb("meta"),
  },
  (t) => [index("watch_activity_profile_at_idx").on(t.profile_id, t.at)],
);

// ---------------------------------------------------------------------------
// Module selection — Session H (P1-48). Which future modules the owner
// wants. Analytics is not a row here on purpose: it is fixed on, and a
// row that cannot be turned off would only invite the attempt.

export const accountModules = pgTable(
  "account_modules",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    account_id: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    /** "marketing" | "sales" | "support" | "operations" | "finance". */
    module: text("module").notNull(),
    enabled: boolean("enabled").notNull().default(true),
    updated_at: timestamp("updated_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (t) => [uniqueIndex("account_modules_unique_idx").on(t.account_id, t.module)],
);

/* ---------- Phase 2 Session A — the connector spine (P2-01/02/06) ---------- */

// Connections — P2-01. One live row per (account, provider). Disconnecting
// revokes locally: the secret is wiped, the status flips, sync stops — but
// the row is kept, because every observation it produced points back here
// for its provenance (rule 2), and a fact whose source row vanished would
// be a bare value with extra steps. The partial unique index lets an owner
// reconnect a provider after disconnecting it without resurrecting the
// old row.

export const connectionStatus = pgEnum("connection_status", [
  "connected",
  "paused",
  "failed",
  "disconnected",
]);

// P3-20b (Session D, rule 13): a connection is FOR measuring or FOR
// executing, never both. "measure" rows hold read-only scopes verified by
// lib/connectors (rule 9) and are the only rows the sync runner walks;
// "execute" rows hold the write scopes of lib/execution/scopes and are
// never returned to the measurement side. One table, two purposes, so
// every metric_observations row keeps a valid connection_id whichever
// credential produced it (D4's readback). A Postgres trigger (migration
// 0030) refuses a write-capable scope on a measure row, mirroring
// isWriteCapable, so the invariant holds even for a hand-written row.
//
// Feature 34 adds "import": a file the owner uploads (a stock count from a
// till or a spreadsheet) has no credential and nothing to sync, but its
// figures are observations like any connector's, so they need a
// connection_id for provenance. An "import" row holds no secret and no
// scopes, the sync runner never walks it (it walks "measure" only), and the
// measurement side never lists it.
export const connectionPurpose = pgEnum("connection_purpose", ["measure", "execute", "import"]);

export const connections = pgTable(
  "connections",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    account_id: uuid("account_id")
      .notNull()
      .references(() => accounts.id),
    /**
     * A ProviderId from lib/connectors/scopes.ts for measure rows ("stripe",
     * "fixture", …); an ExecutionProviderId from lib/execution/scopes.ts
     * for execute rows. The purpose column says which registry applies.
     */
    provider: text("provider").notNull(),
    purpose: connectionPurpose("purpose").notNull().default("measure"),
    status: connectionStatus("status").notNull().default("connected"),
    /**
     * AES-256-GCM blob (P2-03, rule 10). Null once disconnected. Never
     * selected into an API response — see toPublicConnection.
     */
    encrypted_secret: text("encrypted_secret"),
    /** Verbatim from the provider, verified against the scope registry (P2-04). */
    granted_scopes: jsonb("granted_scopes").$type<string[]>().notNull().default([]),
    /** Provider-opaque resume point. Null means "never synced": the next run backfills. */
    cursor: text("cursor"),
    last_sync_at: timestamp("last_sync_at", { withTimezone: true, mode: "string" }),
    /** Consecutive failed runs; the runner parks the connection at the cap (P2-06). */
    failure_count: integer("failure_count").notNull().default(0),
    last_error: text("last_error"),
    /**
     * P3-22d, execute rows only: the Marketing API access tier Meta last
     * reported on this connection's calls (`ads_api_access_tier`, verbatim —
     * "development_access", "standard_access"), and when. Shown on
     * /connections so the owner sees the rate-limit tier SYB works under.
     */
    access_tier: text("access_tier"),
    access_tier_seen_at: timestamp("access_tier_seen_at", { withTimezone: true, mode: "string" }),
    /**
     * P4-15, the email_campaign execute row only (migration 0048): the name
     * campaigns are sent as ("<name> via SYB") and the address replies
     * go to. That row holds NO secret: campaigns send from SYB's own Resend
     * account, so the connection is the owner's recorded consent and the
     * sender identity, nothing else. A check keeps the pair on that row only.
     */
    sender_name: text("sender_name"),
    reply_to: text("reply_to"),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    disconnected_at: timestamp("disconnected_at", { withTimezone: true, mode: "string" }),
    /**
     * Idea 47, review 2026-10-30 (migration 0071): how this store's last
     * abandoned-cart reads went, so the carts screen never headlines a stale
     * figure. Null until a read is attempted. State only, no shopper data.
     */
    cart_read: jsonb("cart_read").$type<CartReadState>(),
  },
  (t) => [
    uniqueIndex("connections_active_idx")
      .on(t.account_id, t.provider, t.purpose)
      .where(sql`status <> 'disconnected'`),
    index("connections_account_idx").on(t.account_id),
    check(
      "connections_sender_on_email_campaign",
      sql`(${t.sender_name} IS NULL AND ${t.reply_to} IS NULL) OR (${t.provider} = 'email_campaign' AND ${t.purpose} = 'execute' AND ${t.sender_name} IS NOT NULL AND ${t.reply_to} IS NOT NULL)`,
    ),
  ],
);

// One-button connecting — TASKS-TEDI 120 (specs/one-button-connect-v1.md). One
// press of Connect, from the redirect to the platform until the owner is back.
// The row is what makes a sign-in work once: it is claimed (used_at) the first
// time its state comes back, whatever the answer was. The state in the address
// names the row and is signed over it; the browser that started holds the nonce,
// of which only the hash is here. WooCommerce sends its key from the shop's
// server, not through the browser, so that key waits here, encrypted, for the
// seconds until the owner's own browser returns; claiming the row empties it.

export const connectAttempts = pgTable(
  "connect_attempts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    account_id: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    /**
     * A ProviderId with a one-button way: "square", "stripe", "shopify",
     * "woocommerce"; or "instagram_service"/"facebook_service"/"tiktok_service",
     * the sign-ins through the posting service (TASKS-TEDI 144).
     */
    provider: text("provider").notNull(),
    nonce_hash: text("nonce_hash").notNull(),
    /**
     * The shop's address the sign-in is for (Shopify, WooCommerce); for the
     * posting service the sign-in's own ids there, no secret. Null elsewhere.
     */
    target: text("target"),
    /** AES-256-GCM (lib/connectors/secrets.ts), WooCommerce only, until the row is claimed. */
    encrypted_handoff: text("encrypted_handoff"),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    expires_at: timestamp("expires_at", { withTimezone: true, mode: "string" }).notNull(),
    used_at: timestamp("used_at", { withTimezone: true, mode: "string" }),
  },
  (t) => [
    index("connect_attempts_account_idx").on(t.account_id, t.provider),
    index("connect_attempts_expires_idx").on(t.expires_at),
    // A used sign-in never keeps a key.
    check(
      "connect_attempts_used_is_empty",
      sql`${t.used_at} IS NULL OR ${t.encrypted_handoff} IS NULL`,
    ),
  ],
);

// Metric observations — P2-02. What a provider said happened on one day,
// one row per (connection, metric, dimensions, day). Append-only in
// spirit: rows are never deleted, and re-ingesting the same day upserts by
// the natural key so a re-run backfill cannot double-count. Money lives in
// value_minor + currency (rule 1); counts in value_num. `dimension_key`
// is the canonical serialisation of `dimensions` — the half of the
// natural key that a jsonb column cannot reliably provide.

export const metricObservations = pgTable(
  "metric_observations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    connection_id: uuid("connection_id")
      .notNull()
      .references(() => connections.id),
    /** Denormalised from the connection for series queries. */
    provider: text("provider").notNull(),
    /** "revenue.daily" | "orders.daily" | "ad_spend.daily" | "sessions.daily". */
    metric_key: text("metric_key").notNull(),
    /** { offer_id?, channel_id?, currency? } — see lib/connectors/provider.ts. */
    dimensions: jsonb("dimensions").$type<Record<string, string>>().notNull().default({}),
    dimension_key: text("dimension_key").notNull(),
    period_date: date("period_date", { mode: "string" }).notNull(),
    /** Integer minor units for money metrics; null otherwise. */
    value_minor: bigint("value_minor", { mode: "number" }),
    /** ISO 4217 — required exactly when value_minor is set. */
    currency: text("currency"),
    /** Counts and ratios; null for money metrics. */
    value_num: numeric("value_num", { precision: 18, scale: 4 }),
    observed_at: timestamp("observed_at", { withTimezone: true, mode: "string" }).notNull(),
  },
  (t) => [
    uniqueIndex("metric_observations_natural_idx").on(
      t.connection_id,
      t.metric_key,
      t.dimension_key,
      t.period_date,
    ),
    index("metric_observations_series_idx").on(t.connection_id, t.metric_key, t.period_date),
  ],
);

// Sync telemetry — P2-06, in the llm_calls mould: one row per run of one
// connection, so "what did syncing this account cost in time and calls"
// is a query rather than archaeology. Append-only by convention.

export const connectorSyncs = pgTable(
  "connector_syncs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    connection_id: uuid("connection_id")
      .notNull()
      .references(() => connections.id),
    /** Every log line carries an account id (CLAUDE.md conventions). */
    account_id: uuid("account_id").notNull(),
    started_at: timestamp("started_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    /** "backfill" | "incremental". */
    kind: text("kind").notNull(),
    duration_ms: integer("duration_ms").notNull(),
    pages: integer("pages").notNull(),
    observations_upserted: integer("observations_upserted").notNull(),
    ok: boolean("ok").notNull(),
    error: text("error"),
  },
  (t) => [index("connector_syncs_connection_idx").on(t.connection_id, t.started_at)],
);

// Idea 48, bundles: which store products were bought in the same order.
// The daily units (units.daily) say how much of each product sold, never
// which ones went out together, so a commerce sync also keeps, per order,
// the set of store product ids in it — read from the same order lines it
// already reads under read_orders, so no permission was added. Nothing
// about the customer is stored: an order is its platform id, its day and
// its products. Every sync re-reads its window (refunds and cancellations
// change past orders), and the window is authoritative: the rows of the
// days it covers are replaced in the page's transaction, so a cancelled
// order drops out. Raw connector data like metric_observations, so it goes
// with its connection (on delete cascade), never into the decision log.

export const orderBaskets = pgTable(
  "order_baskets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    account_id: uuid("account_id")
      .notNull()
      .references(() => accounts.id),
    connection_id: uuid("connection_id")
      .notNull()
      .references(() => connections.id, { onDelete: "cascade" }),
    /** The platform's own order id ("gid://shopify/Order/1001", "812"). */
    order_ref: text("order_ref").notNull(),
    /** The day the order counts on: the same UTC day its revenue.daily row uses. */
    day: date("day", { mode: "string" }).notNull(),
    /** The distinct store product ids in the order, sorted. Never empty. */
    product_refs: text("product_refs").array().notNull(),
    observed_at: timestamp("observed_at", { withTimezone: true, mode: "string" }).notNull(),
  },
  (t) => [
    uniqueIndex("order_baskets_order_idx").on(t.connection_id, t.order_ref),
    index("order_baskets_day_idx").on(t.connection_id, t.day),
    check("order_baskets_not_empty", sql`cardinality(${t.product_refs}) >= 1`),
  ],
);

// Idea 47, abandoned carts: checkouts a shopper started and didn't finish,
// read from Shopify's abandonedCheckouts under read_orders (no scope was
// added). Raw connector data like order_baskets: it goes with its
// connection (on delete cascade), never into the decision log, and is
// deleted after 90 days (lib/carts/store.ts). No shopper's address is
// stored, ever: `email_hash` is the keyed hash contacts and suppressions
// use (lib/crm/contacts.ts emailHash), so a cart can be matched to a
// contact who already said yes, and a shopper who isn't one leaves nothing
// personal behind. Shopify gives the email only to an app that can read
// customers: with the optional read_customers (I-47b, 2026-10-30) the
// connector reads it and the store hashes it; without, it is null.
// `accepts_marketing` is Shopify's own tick, null when not read. The cart
// row never counts as consent; lib/carts/consent.ts turns a yes into a
// contact with that consent recorded (I-47a).
// Erasing a contact deletes the carts their address hashes to.

/** A store's abandoned-cart reads (connections.cart_read). */
export interface CartReadState {
  /** The last read that landed in full; null when none has. */
  ok_at: string | null;
  /** The last read that failed, when it came after the last good one. */
  failed_at: string | null;
  /** That failure was the store holding more checkouts than one sync reads. */
  too_many: boolean;
  /** I-47b: whether the last good read had each cart's shopper (CartRead.shopper). */
  shopper?: "read" | "not_granted" | "refused" | null;
  /**
   * I-47a: contacts the owner recorded as not a yes whom Shopify lists as
   * subscribed, left as recorded, as of the last read that had shoppers.
   */
  consent_differs?: number | null;
  /** Feature 34: the same run's stock read, kept beside the carts' (absent until one was tried). */
  stock?: StockReadState | null;
}

/** A store's stock reads: when one last landed, and whether the last try did not. */
export interface StockReadState {
  /** The last read that landed in full; null when none has. */
  ok_at: string | null;
  /** The last read that didn't, when it came after the last good one. Set as a read starts, so one cut short shows. */
  failed_at: string | null;
  /** The shop has more products than one read takes. */
  too_many: boolean;
}

/** One line of a cart: the product, how many, at what unit price (the cart's currency). */
export interface CartLine {
  /** The store's product id; null for a custom line or a product deleted since. */
  product_ref: string | null;
  /** The line's own title (the product's, by default) — a label, not part of any key. */
  title: string | null;
  quantity: number;
  /** Before discounts, in the cart's currency's minor units. */
  unit_price_minor: number;
}

export const abandonedCheckouts = pgTable(
  "abandoned_checkouts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    account_id: uuid("account_id")
      .notNull()
      .references(() => accounts.id),
    connection_id: uuid("connection_id")
      .notNull()
      .references(() => connections.id, { onDelete: "cascade" }),
    /** The platform's own id ("gid://shopify/AbandonedCheckout/123"). */
    checkout_ref: text("checkout_ref").notNull(),
    /** When the shopper started the checkout, and when Shopify last saw it change. */
    started_at: timestamp("started_at", { withTimezone: true, mode: "string" }).notNull(),
    updated_at: timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull(),
    /** The UTC day it started — the same day grammar as order_baskets and orders.daily. */
    day: date("day", { mode: "string" }).notNull(),
    /** Set when the shopper later finished it: a recovered cart, already counted as an order. */
    completed_at: timestamp("completed_at", { withTimezone: true, mode: "string" }),
    /** The checkout's grand total (rule 1: minor units + currency). */
    total_minor: bigint("total_minor", { mode: "number" }).notNull(),
    currency: text("currency").notNull(),
    lines: jsonb("lines").$type<CartLine[]>().notNull().default([]),
    /** More lines than one read takes: the cart's total stands, its products are counted short. */
    lines_truncated: boolean("lines_truncated").notNull().default(false),
    /** The keyed hash of the shopper's email, or null (none given, or not read). */
    email_hash: text("email_hash"),
    /** Shopify's "email me" tick at checkout; null: not read. Never consent on the cart itself: lib/carts/consent.ts turns a yes into a contact (I-47a). */
    accepts_marketing: boolean("accepts_marketing"),
    observed_at: timestamp("observed_at", { withTimezone: true, mode: "string" }).notNull(),
  },
  (t) => [
    uniqueIndex("abandoned_checkouts_ref_idx").on(t.connection_id, t.checkout_ref),
    index("abandoned_checkouts_day_idx").on(t.connection_id, t.day),
    index("abandoned_checkouts_hash_idx").on(t.account_id, t.email_hash),
    check("abandoned_checkouts_total_nonneg", sql`${t.total_minor} >= 0`),
    check("abandoned_checkouts_currency", sql`${t.currency} ~ '^[A-Z]{3}$'`),
  ],
);

/* ---------- Bookings: appointments from Square or an owner's export (specs/bookings.md) ---------- */

// A gym's or salon's numbers live in its booking system. Two sources write
// here: the Square connector's Bookings read (APPOINTMENTS_READ), and an
// export file the owner imports from any other system. Both land as
// appointments under a connection, and the daily measures are computed
// from these rows into metric_observations, the same table every connector
// feeds, so measured facts supersede estimates the same way.
//
// Idempotency is structural: one row per (connection, source_ref), so an
// overlapping re-import updates an appointment (booked → completed) and
// never counts it twice. No client PII is stored: client_key is a keyed
// hash (HMAC, lib/bookings/client-key.ts), enough to see that a client
// came back, never who they are.

export const bookingStatus = pgEnum("booking_status", [
  "completed",
  "no_show",
  "cancelled_late",
  "cancelled",
  "booked_future",
]);

/** One import of one export file: what it understood, and what it counted and left out. */
export const bookingImports = pgTable(
  "booking_imports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    account_id: uuid("account_id")
      .notNull()
      .references(() => accounts.id),
    connection_id: uuid("connection_id")
      .notNull()
      .references(() => connections.id),
    /** A platform key from specs/bookings-import-map-v1.json ("fresha", "generic"). */
    platform: text("platform").notNull(),
    /** ISO 4217, named by the owner for the batch (rule 1). Null when the file has no price column. */
    currency: text("currency"),
    imported_at: timestamp("imported_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    rows_read: integer("rows_read").notNull(),
    added: integer("added").notNull(),
    updated: integer("updated").notNull(),
    unchanged: integer("unchanged").notNull(),
    /** Reason → count. Every row left out is counted under a reason, never guessed. */
    skipped: jsonb("skipped").$type<Record<string, number>>().notNull().default({}),
    /** Role → the header as the file wrote it: what the import understood. */
    columns: jsonb("columns").$type<Record<string, string>>().notNull().default({}),
  },
  (t) => [index("booking_imports_account_idx").on(t.account_id, t.imported_at)],
);

export const bookingAppointments = pgTable(
  "booking_appointments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    account_id: uuid("account_id")
      .notNull()
      .references(() => accounts.id),
    connection_id: uuid("connection_id")
      .notNull()
      .references(() => connections.id),
    /** The source's own appointment id, or a content key when the export has none. */
    source_ref: text("source_ref").notNull(),
    /** The import that last wrote the row; null for Square. */
    batch_id: uuid("batch_id").references(() => bookingImports.id),
    /** The day it counts on: the export's own local date, or the UTC date for Square. */
    day: date("day", { mode: "string" }).notNull(),
    /** "HH:MM", when the source gives a time. */
    start_time: text("start_time"),
    status: bookingStatus("status").notNull(),
    service: text("service"),
    staff_ref: text("staff_ref"),
    /** Keyed hash of the client's id, email or phone. Never the value itself (rule 22's spirit). */
    client_key: text("client_key"),
    duration_minutes: integer("duration_minutes"),
    price_minor: bigint("price_minor", { mode: "number" }),
    currency: text("currency"),
    first_seen_at: timestamp("first_seen_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("booking_appointments_source_idx").on(t.connection_id, t.source_ref),
    index("booking_appointments_day_idx").on(t.connection_id, t.day),
    index("booking_appointments_client_idx")
      .on(t.account_id, t.client_key)
      .where(sql`client_key IS NOT NULL`),
    check(
      "booking_appointments_money_whole",
      sql`(${t.price_minor} IS NULL) = (${t.currency} IS NULL)`,
    ),
    check(
      "booking_appointments_duration_sane",
      sql`${t.duration_minutes} IS NULL OR (${t.duration_minutes} >= 0 AND ${t.duration_minutes} <= 1440)`,
    ),
  ],
);

// The client keys an erasure cleared (review 2026-10-23, #3, rule 22): the
// keyed hash only, never the email or phone it came from, so a re-import of
// the usual overlapping export writes no key back onto an erased client's
// rows. It survives erasure on purpose, like contact_suppressions.

export const bookingClientErasures = pgTable(
  "booking_client_erasures",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // Goes with the account if the account itself is ever deleted.
    account_id: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    /** lib/bookings/client-key.ts's keyed hash. No PII here, by design. */
    client_key: text("client_key").notNull(),
    at: timestamp("at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("booking_client_erasures_idx").on(t.account_id, t.client_key)],
);

// P6-06 (TASKS-PHASE6.md, rule 28 amended): per-person figures. A person is
// whoever the booking source recorded on an appointment (`staff_ref`, a
// name as the export wrote it or Square's team-member id). This row holds
// only what the OWNER states about them: their weekly capacity, the
// denominator of their utilisation, with who stated it and when (rule 2).
// It is erasable PII (rule 22): removing a person deletes this row and
// clears their staff_ref on every appointment, so the business totals stay.

export const staffPeople = pgTable(
  "staff_people",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    account_id: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    /** The person as the source recorded them on booking_appointments.staff_ref. */
    staff_ref: text("staff_ref").notNull(),
    /** Appointments a week this person can take, as the owner stated it. Never assumed. */
    capacity_per_week: integer("capacity_per_week"),
    capacity_stated_at: timestamp("capacity_stated_at", { withTimezone: true, mode: "string" }),
    /** The users row that stated it. Not a foreign key: the statement outlives a login. */
    capacity_stated_by: uuid("capacity_stated_by"),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("staff_people_ref_idx").on(t.account_id, t.staff_ref),
    check(
      "staff_people_capacity_sane",
      sql`${t.capacity_per_week} IS NULL OR (${t.capacity_per_week} > 0 AND ${t.capacity_per_week} <= 1000)`,
    ),
    check(
      "staff_people_capacity_stated",
      sql`(${t.capacity_per_week} IS NULL) = (${t.capacity_stated_at} IS NULL)`,
    ),
  ],
);

// The people a removal erased (P6-06, rule 22), as a keyed hash of the name
// only, like booking_client_erasures: the next import of the usual
// overlapping export writes no name back onto their appointments.

export const staffErasures = pgTable(
  "staff_erasures",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    account_id: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    /** lib/people/staff-key.ts's keyed hash. No PII here, by design. */
    staff_key: text("staff_key").notNull(),
    at: timestamp("at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("staff_erasures_idx").on(t.account_id, t.staff_key)],
);

/* ---------- Phase 2 Session E — anomalies (P2-22..25) ---------- */

// An anomaly is a run of days on one measured series beyond the
// weekday-adjusted baseline (lib/anomaly). One OPEN anomaly per series at
// a time; it is resolved, never deleted, when the series returns to
// normal, so a false alarm can be replayed from `inputs` and the
// thresholds tuned from evidence (P2-25). `detail` is the arithmetic in
// words, as the watch log shows it.

export const anomalyDirection = pgEnum("anomaly_direction", ["drop", "spike"]);
export const anomalySeverity = pgEnum("anomaly_severity", ["notice", "interrupt"]);

export const anomalies = pgTable(
  "anomalies",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    connection_id: uuid("connection_id")
      .notNull()
      .references(() => connections.id),
    metric_key: text("metric_key").notNull(),
    dimension_key: text("dimension_key").notNull(),
    direction: anomalyDirection("direction").notNull(),
    severity: anomalySeverity("severity").notNull(),
    first_date: date("first_date", { mode: "string" }).notNull(),
    last_date: date("last_date", { mode: "string" }).notNull(),
    run_days: integer("run_days").notNull(),
    /** The latest day's figures, in the series' own units. */
    actual: numeric("actual", { precision: 18, scale: 4 }).notNull(),
    expected: numeric("expected", { precision: 18, scale: 4 }).notNull(),
    /** (actual − expected) ÷ scale: how many "usual variations" off. */
    deviation: numeric("deviation", { precision: 10, scale: 3 }).notNull(),
    /** The owner-readable arithmetic. */
    detail: text("detail").notNull(),
    /** Everything the verdict rested on: window values, factors, residuals. */
    inputs: jsonb("inputs").notNull(),
    detected_at: timestamp("detected_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    resolved_at: timestamp("resolved_at", { withTimezone: true, mode: "string" }),
  },
  (t) => [
    uniqueIndex("anomalies_open_idx")
      .on(t.connection_id, t.metric_key, t.dimension_key)
      .where(sql`resolved_at IS NULL`),
    index("anomalies_profile_idx").on(t.profile_id, t.detected_at),
  ],
);

/* ---------- Phase 3 Session A — proposals (P3-01) ---------- */

// The only doorway to action (rule 12). A proposal states what will
// happen, why, the evidence behind it, the expected effect, and whether
// it can be undone — and it is decided by a human whose id is stored, or
// it never runs. The invariants live in the DATABASE, not just the
// service, so no future call site can quietly relax them:
//   · requires_approval is pinned true by a check constraint
//   · a blocked proposal must name the 13.5 limit it hit (rule 14 —
//     restraint is shown, so it must be explainable)
//   · approved / rejected / executed all demand a deciding user and time
//   · a rejection must carry its reason (the learning corpus, P3-28)
//   · an executed proposal must carry its execution result
// `expired` needs no decider: silence is not a decision, and the two are
// never conflated (P3-06).

export const proposalStatus = pgEnum("proposal_status", [
  "pending",
  "approved",
  "rejected",
  "expired",
  "executed",
  "blocked",
  // The queue's third answer (2026-10-17): not approved, and not a no —
  // the owner said what should change. Nothing runs; the words are kept.
  "changes_requested",
]);

export const proposals = pgTable(
  "proposals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    /** Which module raised it — "diagnosis" today; marketing et al. later. */
    module: text("module").notNull(),
    /** Id of the finding it addresses; null when raised another way. */
    originating_finding: text("originating_finding"),
    /** ProposalAction — what will happen, in the owner's terms. */
    action: jsonb("action").notNull(),
    /** ScenarioBlock (lib/diagnosis) — assumptions with sources and sensitivity. */
    scenario: jsonb("scenario").notNull(),
    /** Declared BEFORE approval: level + if_you_change_your_mind. */
    reversibility: jsonb("reversibility").notNull(),
    /** Rule 12: literal true — the check below makes false unrepresentable. */
    requires_approval: boolean("requires_approval").notNull().default(true),
    status: proposalStatus("status").notNull().default("pending"),
    /** The 13.5 hard limit a blocked proposal hit — the restraint view's caption. */
    blocked_by_limit: text("blocked_by_limit"),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    /** P3-06: proposals expire; expired ≠ rejected everywhere. */
    expires_at: timestamp("expires_at", { withTimezone: true, mode: "string" }).notNull(),
    decided_by: uuid("decided_by").references(() => users.id),
    decided_at: timestamp("decided_at", { withTimezone: true, mode: "string" }),
    /** D21/D36: approved by the Trust Ladder at station 4, within the owner's caps — no person. */
    approved_within_limits: boolean("approved_within_limits").notNull().default(false),
    /** P3-05 scheduled actions: approved now, executed no earlier than this. */
    execute_not_before: timestamp("execute_not_before", { withTimezone: true, mode: "string" }),
    rejection_reason: text("rejection_reason"),
    /** The owner's words when they asked for changes instead of deciding. */
    change_request: text("change_request"),
    /** ExecutionResult, written only by the Session B engine. */
    execution_result: jsonb("execution_result"),
  },
  (t) => [
    index("proposals_profile_status_idx").on(t.profile_id, t.status),
    // A stock clearance proposal is once per item, option and month: two
    // runs racing past the read can't both insert (review 2026-10-23, #22).
    uniqueIndex("proposals_stock_finding_idx")
      .on(t.profile_id, t.originating_finding)
      .where(sql`${t.originating_finding} LIKE 'stock:%'`),
    // I-46a: a content push is once per busy stretch, raced safely the same way.
    uniqueIndex("proposals_season_finding_idx")
      .on(t.profile_id, t.originating_finding)
      .where(sql`${t.originating_finding} LIKE 'season:%'`),
    check("proposals_requires_approval_true", sql`${t.requires_approval} = true`),
    check(
      "proposals_blocked_names_limit",
      sql`${t.status} <> 'blocked' OR ${t.blocked_by_limit} IS NOT NULL`,
    ),
    // Rule 12, amended at station 4 only (D21): an approved or executed
    // proposal names the person who approved it — unless the Trust Ladder
    // approved it within the owner's caps, which it records as such. A
    // rejection always names a person.
    check(
      "proposals_decided_by_human",
      sql`${t.status} NOT IN ('approved', 'rejected', 'executed') OR (${t.decided_by} IS NOT NULL AND ${t.decided_at} IS NOT NULL) OR (${t.approved_within_limits} AND ${t.status} IN ('approved', 'executed') AND ${t.decided_at} IS NOT NULL)`,
    ),
    check(
      "proposals_rejection_has_reason",
      sql`${t.status} <> 'rejected' OR ${t.rejection_reason} IS NOT NULL`,
    ),
    // Compared as text: the enum value is added in the same migration,
    // and Postgres refuses a new enum literal before its commit.
    check(
      "proposals_change_request_recorded",
      sql`${t.status}::text <> 'changes_requested' OR (${t.decided_by} IS NOT NULL AND ${t.decided_at} IS NOT NULL AND ${t.change_request} IS NOT NULL)`,
    ),
    check(
      "proposals_executed_has_result",
      sql`${t.status} <> 'executed' OR ${t.execution_result} IS NOT NULL`,
    ),
  ],
);

/* ---------- Phase 3 Session B — execution (P3-10..13) ---------- */

// One execution per proposal, held by a unique index — THE idempotency
// key (rule 16): a racing second caller loses the insert, not a
// coin-flip. The undo payload is captured BEFORE the first attempt and
// kept indefinitely (permanent undo, not a window). Attempts are
// journaled one row each, the connector_syncs pattern (P3-13).

export const executionStatus = pgEnum("execution_status", [
  "running",
  "succeeded",
  "failed",
  "undone",
]);

export const executions = pgTable(
  "executions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    proposal_id: uuid("proposal_id")
      .notNull()
      .references(() => proposals.id),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    account_id: uuid("account_id").notNull(),
    provider: text("provider").notNull(),
    op: text("op").notNull(),
    status: executionStatus("status").notNull().default("running"),
    attempts: integer("attempts").notNull().default(0),
    /** Captured BEFORE attempt one; null = irreversible, labelled before approval. */
    undo_payload: jsonb("undo_payload"),
    result: jsonb("result"),
    error: text("error"),
    started_at: timestamp("started_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    finished_at: timestamp("finished_at", { withTimezone: true, mode: "string" }),
    undone_at: timestamp("undone_at", { withTimezone: true, mode: "string" }),
    undone_by: uuid("undone_by").references(() => users.id),
    /**
     * P3-24b/c (migration 0044): why a FAILED run is waiting rather than
     * finished. "reconnect" = it failed only because its execute connection
     * failed authentication and paused itself; "stop" = the emergency stop
     * came on mid-run, before anything was sent. Either way the due runner
     * picks it up again once the cause clears (a reconnect, a resume) and
     * the engine re-runs it through every guard; the reclaim clears it.
     * Null for every other failure, which stays for a human (P3-20e).
     * P4-15 (migration 0048) adds "remaining": a campaign run that reached
     * its per-run recipient cap, or that the email service asked to slow
     * down, with recipients still unsent. The next run sends only those.
     */
    held_for: text("held_for"),
    /**
     * Review 2026-10-23 (#16): a held run that must not resume before this
     * time — set when a campaign send's outcome was unknown, so an email
     * service outage costs one recipient per backoff, not one per cron pass.
     * Null = no wait. Only ever set beside a hold.
     */
    held_until: timestamp("held_until", { withTimezone: true, mode: "string" }),
  },
  (t) => [
    uniqueIndex("executions_proposal_idx").on(t.proposal_id),
    index("executions_profile_idx").on(t.profile_id, t.started_at),
    check(
      "executions_held_for_known",
      sql`${t.held_for} IS NULL OR (${t.held_for} IN ('reconnect', 'stop', 'remaining') AND ${t.status} = 'failed')`,
    ),
    check("executions_held_until_held", sql`${t.held_until} IS NULL OR ${t.held_for} IS NOT NULL`),
  ],
);

export const executionAttempts = pgTable(
  "execution_attempts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    execution_id: uuid("execution_id")
      .notNull()
      .references(() => executions.id, { onDelete: "cascade" }),
    account_id: uuid("account_id").notNull(),
    attempt: integer("attempt").notNull(),
    started_at: timestamp("started_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    duration_ms: integer("duration_ms").notNull(),
    ok: boolean("ok").notNull(),
    error: text("error"),
    /**
     * P3-24d (migration 0044): the rate-limit usage the platform reported on
     * this attempt's own requests — for Meta, every request's X-App-Usage,
     * X-Business-Use-Case-Usage, X-Ad-Account-Usage and
     * X-FB-Ads-Insights-Throttle as parsed JSON, the highest percentage, and
     * the access tier. Null for a provider with no such headers (the
     * fixtures). Never a token.
     */
    usage: jsonb("usage"),
  },
  (t) => [index("execution_attempts_execution_idx").on(t.execution_id, t.attempt)],
);

// The emergency stop (P3-12, rule 15). A row here halts EVERYTHING for
// the account — new executions, retries mid-loop, and undos alike. The
// row records who pulled it and when; resuming deletes it (the halt is
// state, not history — the decision log carries the history).

export const executionHalts = pgTable("execution_halts", {
  account_id: uuid("account_id")
    .primaryKey()
    .references(() => accounts.id),
  halted_at: timestamp("halted_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  halted_by: uuid("halted_by").references(() => users.id),
  reason: text("reason"),
});

/* ---------- Phase 3 Session J — alert mode (P3-45..47) ---------- */

// One row per alert review of one goal. It keeps the case file it read
// (and its hash), what the review concluded, what code refused from it,
// the proposals it put in the queue, and what it cost. Escalation to a
// person (P3-47) is a state on the same row: once escalated, no further
// automatic review runs for that goal until a person resolves it.

export const alertReviewOutcome = pgEnum("alert_review_outcome", [
  "reviewed", // the model answered and the review was stored
  "unusable", // the model answered, but nothing survived validation
  "skipped_cost_cap", // the account's monthly review budget was spent — straight to a person
]);

export const alertReviews = pgTable(
  "alert_reviews",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    goal_id: uuid("goal_id").notNull(),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    outcome: alertReviewOutcome("outcome").notNull(),
    /** The case file as the review read it: lines with evidence ids. */
    case_file: jsonb("case_file").notNull(),
    case_hash: text("case_hash").notNull(),
    /** The validated review — summary, causes, considered, suggestions. */
    review: jsonb("review"),
    /** What code refused, and why — visible, never repaired. */
    rejected: jsonb("rejected").notNull().default([]),
    proposal_ids: jsonb("proposal_ids").$type<string[]>().notNull().default([]),
    cost_eur: numeric("cost_eur").notNull().default("0"),
    /** P3-47: when the goal was handed to a person, and why. */
    escalated_at: timestamp("escalated_at", { withTimezone: true, mode: "string" }),
    escalation_reason: text("escalation_reason"),
    /** A person closed the case; automatic review may run again after this. */
    resolved_at: timestamp("resolved_at", { withTimezone: true, mode: "string" }),
  },
  (t) => [index("alert_reviews_profile_goal_idx").on(t.profile_id, t.goal_id, t.created_at)],
);

/* ---------- Phase 3 Session C — content items (P3-15/16/17) ---------- */

// The scheduled queue that has nowhere to publish yet. Every item was
// born from an APPROVED proposal, carries the goal it serves, its
// disclosure label (rule 17 — NOT NULL: an undisclosed item is
// unrepresentable), and provenance naming the voice card, the brief
// and the model. Session D adds the publish path; until then these
// rows are the end of the line, on purpose.

export const contentKind = pgEnum("content_kind", ["post", "email", "shot_list", "video"]);

// P3-20d (Session D, layer D0): an item's publish state, held by the
// database. drafted → queued (its publish proposal approved) → publishing
// (the call is in flight) → published | failed. withdrawn is the UNDO —
// the owner or the system took it down — and is distinct from failed in
// every query and screen. The checks make the lies unrepresentable: a
// published or withdrawn item names its platform and the platform's own
// id (kept forever: readback's key, rule 16's record); a failed one
// carries the sentence that says why.
export const contentStatus = pgEnum("content_status", [
  "drafted",
  "queued",
  "publishing",
  "published",
  "failed",
  "withdrawn",
]);

export const contentItems = pgTable(
  "content_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    proposal_id: uuid("proposal_id")
      .notNull()
      .references(() => proposals.id),
    goal_id: uuid("goal_id").references(() => goals.id),
    kind: contentKind("kind").notNull(),
    channel_label: text("channel_label").notNull(),
    scheduled_for: date("scheduled_for", { mode: "string" }),
    title: text("title").notNull(),
    body: text("body").notNull(),
    /** The render's public URL in object storage (P3-20c, lib/content/media.ts). */
    media_path: text("media_path"),
    disclosure: text("disclosure").notNull(),
    /** Voice card, brief, model, evidence — why it reads the way it reads. */
    provenance: jsonb("provenance").notNull(),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    /* ── P3-20d publish state ── */
    status: contentStatus("status").notNull().default("drafted"),
    /** "facebook" | "instagram" (D2). Null until the item has gone somewhere. */
    platform: text("platform"),
    /** The platform's own id for the post — kept even when withdrawn. */
    platform_post_id: text("platform_post_id"),
    published_at: timestamp("published_at", { withTimezone: true, mode: "string" }),
    /** The per-item publish proposal (D2): the owner approves the finished item, not just the plan. */
    publish_proposal_id: uuid("publish_proposal_id").references(() => proposals.id),
    /** The engine run that published it — the undo's handle (D2). */
    publish_execution_id: uuid("publish_execution_id").references(() => executions.id),
    /** Why it failed, in the owner's language (D5). */
    last_error: text("last_error"),
    /** The post's own address on the platform, once Meta has said where it is (P3-21e). */
    platform_url: text("platform_url"),
    /**
     * P3-21d — what the publish run sent and when: started_at, sent_at (set
     * just BEFORE the publishing call), the caption's hash, and the
     * platform's interim ids (Instagram container, Facebook Reel video id).
     * The next sweep reconciles a `publishing` item from this by reading
     * back, never by posting again.
     */
    publish_attempt: jsonb("publish_attempt"),
    /**
     * P3-24b (migration 0044): the execute connection whose failed sign-in
     * paused it. Set only on a `failed` item that never went out — queued
     * when the connection paused itself, or refused definitively by Meta's
     * auth error — so a reconnect puts it back in the queue. Never set on
     * anything `publishing`: a post that may be live is read back, not re-run.
     */
    paused_connection_id: uuid("paused_connection_id").references(() => connections.id),
    /**
     * P4-15 (migration 0048), campaign emails only: the owner approved THIS
     * text — who, when, the sha256 of the body as approved, and the subject
     * line they gave it. The send refuses a body whose hash no longer
     * matches, and what goes out equals it apart from the unsubscribe slot.
     */
    approved_by: uuid("approved_by").references(() => users.id),
    approved_at: timestamp("approved_at", { withTimezone: true, mode: "string" }),
    approved_sha256: text("approved_sha256"),
    approved_subject: text("approved_subject"),
    /**
     * Review 2026-10-23 (Session D #10), migration 0056: for a per-item
     * publish proposal, the sha256 of the caption and the media URL the
     * owner approved (approvedPublishHash), written in the approval's own
     * transaction. The publish pre-flight and execute refuse an item whose
     * caption or media no longer hash to it — what goes out is what was seen.
     */
    publish_approved_sha256: text("publish_approved_sha256"),
    /**
     * TikTok posting (2026-11-08), migration 0093: what the owner chose for
     * this post on /content before approving it — privacy (picked by hand
     * from TikTok's own options, no default), comments, duets, stitches and
     * "your brand", each off unless turned on (TikTokPostSettings in
     * lib/execution/providers/tiktok.ts). Covered by publish_approved_sha256
     * for a TikTok post; changeable only while the item is a draft.
     */
    tiktok_settings: jsonb("tiktok_settings"),
  },
  (t) => [
    index("content_items_profile_idx").on(t.profile_id, t.scheduled_for),
    index("content_items_status_idx").on(t.profile_id, t.status),
    check(
      "content_items_published_names_platform",
      sql`${t.status} NOT IN ('published', 'withdrawn') OR (${t.platform} IS NOT NULL AND ${t.platform_post_id} IS NOT NULL)`,
    ),
    check(
      "content_items_published_has_time",
      sql`${t.status} <> 'published' OR ${t.published_at} IS NOT NULL`,
    ),
    check(
      "content_items_failed_has_error",
      sql`${t.status} <> 'failed' OR ${t.last_error} IS NOT NULL`,
    ),
    check(
      "content_items_paused_is_failed",
      sql`${t.paused_connection_id} IS NULL OR ${t.status} = 'failed'`,
    ),
    check(
      "content_items_approval_whole",
      sql`(${t.approved_at} IS NULL) = (${t.approved_by} IS NULL) AND (${t.approved_at} IS NULL) = (${t.approved_sha256} IS NULL) AND (${t.approved_at} IS NULL) = (${t.approved_subject} IS NULL)`,
    ),
    check("content_items_approval_is_email", sql`${t.approved_at} IS NULL OR ${t.kind} = 'email'`),
  ],
);

/* ---------- Phase 3 Session K — footage in (P3-52) and generated media (P3-53) ---------- */

// The owner's clips, uploaded against a shot list (or a post that needs
// media). A row is born `issued` when an upload is granted — the pathname
// is chosen HERE, never by the browser — becomes `uploaded` once the store
// confirms the object, `used` once a render consumed it, and `released`
// when the bytes are deleted from storage (after the render, or when the
// owner removes it). The row is the record; the bytes do not linger.
export const footageClipStatus = pgEnum("footage_clip_status", [
  "issued",
  "uploaded",
  "used",
  "released",
]);

export const footageClips = pgTable(
  "footage_clips",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    /** The shot list (or post) the clip was filmed for. */
    item_id: uuid("item_id")
      .notNull()
      .references(() => contentItems.id, { onDelete: "cascade" }),
    status: footageClipStatus("status").notNull().default("issued"),
    /** "vercel_blob" | "local_disk" | "memory" — where the bytes went. */
    store: text("store").notNull(),
    /** Server-chosen, unguessable: renders/<profile>/<item>/clip-<32 hex>.<ext>. */
    pathname: text("pathname").notNull(),
    /** The stored object's URL, once the store has confirmed it. */
    url: text("url"),
    content_type: text("content_type").notNull(),
    /** What the browser said it would send — checked against the cap before any grant. */
    declared_bytes: integer("declared_bytes").notNull(),
    /** What the store holds — checked against the cap again on confirm. */
    bytes: integer("bytes"),
    /** The file's own name, trimmed and cleaned, for the owner's list only. */
    label: text("label").notNull(),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    uploaded_at: timestamp("uploaded_at", { withTimezone: true, mode: "string" }),
    released_at: timestamp("released_at", { withTimezone: true, mode: "string" }),
  },
  (t) => [
    index("footage_clips_item_idx").on(t.item_id, t.created_at),
    uniqueIndex("footage_clips_pathname_uq").on(t.pathname),
    check(
      "footage_clips_uploaded_has_object",
      sql`${t.status} = 'issued' OR (${t.url} IS NOT NULL AND ${t.bytes} IS NOT NULL)`,
    ),
  ],
);

// A cutting-room run (P3-18) over a shot list's clips. queued → rendering
// → rendered | failed. The render may run inside the request (after the
// response) or on the cron sweep; either way the row says where it stands,
// and `attempts` is capped in the database as well as in code.
export const footageRenderStatus = pgEnum("footage_render_status", [
  "queued",
  "rendering",
  "rendered",
  "failed",
]);

export const footageRenders = pgTable(
  "footage_renders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    item_id: uuid("item_id")
      .notNull()
      .references(() => contentItems.id, { onDelete: "cascade" }),
    status: footageRenderStatus("status").notNull().default("queued"),
    /** The clips this run cuts, in order. */
    clip_ids: jsonb("clip_ids").notNull(),
    /** Burned onto the frame (optional, short). */
    on_screen: text("on_screen"),
    /** The post's caption, for a video item made from a shot list. */
    caption: text("caption"),
    scheduled_for: date("scheduled_for", { mode: "string" }),
    /** The person said that AI made some of these clips: the video's label says so. */
    has_ai: boolean("has_ai").notNull().default(false),
    attempts: integer("attempts").notNull().default(0),
    /** The owner's sentence: why it is waiting, or why it failed. */
    note: text("note"),
    /** The item the render landed on. */
    result_item_id: uuid("result_item_id").references(() => contentItems.id, {
      onDelete: "set null",
    }),
    /** Wall-clock, bytes, output seconds, segments — compute is a cost too (P3-18). */
    metrics: jsonb("metrics"),
    requested_by: uuid("requested_by").references(() => users.id, { onDelete: "set null" }),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    started_at: timestamp("started_at", { withTimezone: true, mode: "string" }),
    finished_at: timestamp("finished_at", { withTimezone: true, mode: "string" }),
  },
  (t) => [
    index("footage_renders_item_idx").on(t.item_id, t.created_at),
    // One live run per item: a second "cut it" while one is queued or running is refused.
    uniqueIndex("footage_renders_one_live_uq")
      .on(t.item_id)
      .where(sql`${t.status} IN ('queued', 'rendering')`),
    check("footage_renders_attempt_cap", sql`${t.attempts} >= 0 AND ${t.attempts} <= 3`),
    check("footage_renders_failed_says_why", sql`${t.status} <> 'failed' OR ${t.note} IS NOT NULL`),
  ],
);

// P3-53: one row per approved generation proposal — the claim that makes
// generating twice impossible (UNIQUE proposal_id) and the ledger that
// makes the caps arithmetic: every attempt's cost in integer minor units
// with its currency (rule 1).
export const mediaGenerationStatus = pgEnum("media_generation_status", [
  "generating",
  "generated",
  "failed",
]);

export const mediaGenerations = pgTable(
  "media_generations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    account_id: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    proposal_id: uuid("proposal_id")
      .notNull()
      .references(() => proposals.id, { onDelete: "cascade" }),
    /** The item that had no footage — a shot list, or a post that needs media. */
    target_item_id: uuid("target_item_id")
      .notNull()
      .references(() => contentItems.id, { onDelete: "cascade" }),
    result_item_id: uuid("result_item_id").references(() => contentItems.id, {
      onDelete: "set null",
    }),
    /** "image" | "video". */
    media: text("media").notNull(),
    provider: text("provider").notNull(),
    status: mediaGenerationStatus("status").notNull().default("generating"),
    attempts: integer("attempts").notNull().default(0),
    estimate_minor: integer("estimate_minor").notNull(),
    /** What the provider charged across every attempt — null only while generating. */
    cost_minor: integer("cost_minor"),
    currency: text("currency").notNull(),
    /** sha256 of the exact prompt sent, instruction included. */
    prompt_sha256: text("prompt_sha256").notNull(),
    /**
     * The v1 spec §10.2: the evidence-cited brief this generation renders.
     * Required on every new row (a NOT VALID check in the growth migration:
     * rows from before it stay), and the brief must cite evidence.
     */
    creative_brief_id: uuid("creative_brief_id"),
    /**
     * P6-03b: the owner's library photo the set's clips start from, and where
     * the provider holds its copy (uploaded once per set, so a resubmission
     * sends the same request). Null = made from words only.
     */
    reference_asset_id: uuid("reference_asset_id").references((): AnyPgColumn => libraryAssets.id, {
      onDelete: "set null",
    }),
    reference_url: text("reference_url"),
    error: text("error"),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    finished_at: timestamp("finished_at", { withTimezone: true, mode: "string" }),
  },
  (t) => [
    uniqueIndex("media_generations_proposal_uq").on(t.proposal_id),
    index("media_generations_account_idx").on(t.account_id, t.created_at),
    index("media_generations_target_idx").on(t.target_item_id),
    check("media_generations_media", sql`${t.media} IN ('image', 'video')`),
    check("media_generations_attempt_cap", sql`${t.attempts} >= 0 AND ${t.attempts} <= 2`),
    check(
      "media_generations_money",
      sql`${t.estimate_minor} >= 0 AND (${t.cost_minor} IS NULL OR ${t.cost_minor} >= 0) AND ${t.currency} ~ '^[A-Z]{3}$'`,
    ),
    check(
      "media_generations_settled_cost",
      sql`${t.status} = 'generating' OR ${t.cost_minor} IS NOT NULL`,
    ),
  ],
);

// ---------------------------------------------------------------------------
// P6-03 (rules 33, 34): three AI video candidates per brief, the owner picks
// one. One row per candidate, under the generation (the claim and the money
// ledger, media_generations) that made it. Every row carries the AI label
// from the moment it exists — the database refuses a row without one — and
// its own cost line, tagged by workload. A candidate that isn't picked is
// KEPT, marked not_chosen, never deleted; at most one per set is chosen.
// ---------------------------------------------------------------------------

export const mediaCandidateStatus = pgEnum("media_candidate_status", [
  "generating",
  "ready",
  "failed",
  "chosen",
  "not_chosen",
]);

export const mediaCandidates = pgTable(
  "media_candidates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    generation_id: uuid("generation_id")
      .notNull()
      .references(() => mediaGenerations.id, { onDelete: "cascade" }),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    proposal_id: uuid("proposal_id")
      .notNull()
      .references(() => proposals.id, { onDelete: "cascade" }),
    /** The shot list (from a brief's hook) that had no footage. */
    target_item_id: uuid("target_item_id")
      .notNull()
      .references(() => contentItems.id, { onDelete: "cascade" }),
    brief_id: uuid("brief_id").references((): AnyPgColumn => creativeBriefs.id, {
      onDelete: "set null",
    }),
    hook_index: integer("hook_index"),
    /** 1, 2 or 3 — which of the set's prompts (shot angles) it was made from. */
    ordinal: integer("ordinal").notNull(),
    status: mediaCandidateStatus("status").notNull().default("generating"),
    provider: text("provider").notNull(),
    model: text("model"),
    /** The provider's job id, for support. */
    request_id: text("request_id"),
    /** sha256 of this candidate's exact prompt, the fixed instruction included. */
    prompt_sha256: text("prompt_sha256").notNull(),
    /** Rule 33: the AI label, in the file and here, from the first moment. */
    label: text("label").notNull(),
    /** Rule 34: the cost line's budget tag. */
    workload: text("workload").notNull().default("ai_video"),
    attempts: integer("attempts").notNull().default(0),
    estimate_minor: integer("estimate_minor").notNull(),
    /** What the provider charged this candidate across its attempts — null only while generating. */
    cost_minor: integer("cost_minor"),
    currency: text("currency").notNull(),
    /** The labelled file in media storage (Vercel Blob in production). */
    media_url: text("media_url"),
    pathname: text("pathname"),
    bytes: integer("bytes"),
    error: text("error"),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    finished_at: timestamp("finished_at", { withTimezone: true, mode: "string" }),
    chosen_at: timestamp("chosen_at", { withTimezone: true, mode: "string" }),
    chosen_by: uuid("chosen_by").references(() => users.id, { onDelete: "set null" }),
    /** The video item the chosen candidate was placed on. */
    result_item_id: uuid("result_item_id").references(() => contentItems.id, {
      onDelete: "set null",
    }),
    /*
     * 2026-11-09, the owner's decision (submit now, collect in the
     * background): the request as the provider answered it, so a later
     * run can ask after it. Each address is checked to be on the
     * provider's own host before the key goes to it.
     */
    status_url: text("status_url"),
    cancel_url: text("cancel_url"),
    /** When the current attempt was submitted. */
    submitted_at: timestamp("submitted_at", { withTimezone: true, mode: "string" }),
    /** When the provider first said it finished — billed from then, collected or not. */
    completed_at: timestamp("completed_at", { withTimezone: true, mode: "string" }),
    /** Status checks across every attempt, and the last one. */
    checks: integer("checks").notNull().default(0),
    checked_at: timestamp("checked_at", { withTimezone: true, mode: "string" }),
    /** One collector at a time: a run holds a candidate until this passes (no double download). */
    lease_until: timestamp("lease_until", { withTimezone: true, mode: "string" }),
    /** Why a candidate still generating waits, in the owner's words (e.g. no FFmpeg to label it here). */
    waiting: text("waiting"),
  },
  (t) => [
    uniqueIndex("media_candidates_set_ordinal_uq").on(t.generation_id, t.ordinal),
    // The collector's queue: only what is still being made.
    index("media_candidates_pending_idx")
      .on(t.created_at)
      .where(sql`${t.status} = 'generating'`),
    check("media_candidates_checks", sql`${t.checks} >= 0`),
    // One pick per set, held by the database.
    uniqueIndex("media_candidates_one_chosen_uq")
      .on(t.generation_id)
      .where(sql`${t.status} = 'chosen'`),
    index("media_candidates_profile_idx").on(t.profile_id, t.created_at),
    check("media_candidates_ordinal", sql`${t.ordinal} BETWEEN 1 AND 3`),
    check("media_candidates_attempt_cap", sql`${t.attempts} >= 0 AND ${t.attempts} <= 2`),
    check(
      "media_candidates_money",
      sql`${t.estimate_minor} >= 0 AND (${t.cost_minor} IS NULL OR ${t.cost_minor} >= 0) AND ${t.currency} ~ '^[A-Z]{3}$'`,
    ),
    check("media_candidates_labelled", sql`${t.label} LIKE '%AI-generated%'`),
    check(
      "media_candidates_settled",
      sql`${t.status} = 'generating' OR ${t.cost_minor} IS NOT NULL`,
    ),
    check(
      "media_candidates_has_file",
      sql`${t.status} NOT IN ('ready', 'chosen', 'not_chosen') OR ${t.media_url} IS NOT NULL`,
    ),
  ],
);

/* ---------- Phase 4 Session A — contacts (P4-01) ---------- */

// The business's customers, held to rule 22 from the first migration:
// contact rows are ERASABLE (GDPR), and everything that must survive
// them — the suppression list, the log — stores hashes and ids, never
// PII. Consent is a recorded fact with provenance (rule 19), using the
// question bank's own vocabulary, and the (account, email) uniqueness
// is partial: a partial contact without an email is a real contact.

export const consentStatus = pgEnum("consent_status", [
  "explicit_consent",
  "implied_consent",
  "no_consent",
  "unsure",
]);

export const contacts = pgTable(
  "contacts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    account_id: uuid("account_id")
      .notNull()
      .references(() => accounts.id),
    email: text("email"),
    name: text("name"),
    phone: text("phone"),
    consent_status: consentStatus("consent_status").notNull().default("unsure"),
    /** How consent was obtained, in words: "checkout checkbox", "import batch <id> — owner attests". */
    consent_source: text("consent_source").notNull(),
    consent_captured_at: timestamp("consent_captured_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    first_seen_at: timestamp("first_seen_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    last_activity_at: timestamp("last_activity_at", { withTimezone: true, mode: "string" }),
    /* ── P4-13: measured purchase history, from the owner's shop export ── */
    /** The last order's date, as the shop exported it. Lifecycle counts from here when present. */
    last_purchase_at: timestamp("last_purchase_at", { withTimezone: true, mode: "string" }),
    orders_count: integer("orders_count"),
    /** Integer minor units + currency, together or not at all (rule 1). */
    total_spent_minor: bigint("total_spent_minor", { mode: "number" }),
    spent_currency: text("spent_currency"),
    /**
     * P4-16 follow-up: the recipient's country, ISO alpha-2, from the shop
     * export. Their own email rules apply beside the business's (rule 23);
     * null = unknown, and only the business's regime applies.
     */
    country: text("country"),
    /**
     * P4-17: when a shop export last carried this contact's last-order
     * date — at insert, or when a later export refreshed an existing
     * contact's purchase history. Null = no export with a date column has
     * ever covered them. The campaign readback measures "bought again since
     * the email" only from an export at least this long after the send.
     */
    purchase_refreshed_at: timestamp("purchase_refreshed_at", {
      withTimezone: true,
      mode: "string",
    }),
  },
  (t) => [
    uniqueIndex("contacts_account_email_idx")
      .on(t.account_id, t.email)
      .where(sql`email IS NOT NULL`),
    index("contacts_account_idx").on(t.account_id),
    check(
      "contacts_spent_has_currency",
      sql`(${t.total_spent_minor} IS NULL) = (${t.spent_currency} IS NULL)`,
    ),
  ],
);

// The list that survives erasure (rules 22/23): sha256 of the
// lowercased email, never the email. An unsubscribe or an erasure is
// permanent — re-import bounces off this table forever.

export const contactSuppressions = pgTable(
  "contact_suppressions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    account_id: uuid("account_id")
      .notNull()
      .references(() => accounts.id),
    /** sha256(lowercase(trim(email))) — no PII here, by design. */
    email_hash: text("email_hash").notNull(),
    reason: text("reason").notNull(), // "unsubscribed" | "erasure"
    at: timestamp("at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("contact_suppressions_idx").on(t.account_id, t.email_hash)],
);

/* ---------- Phase 4 Session B — customer chat (P4-05..08) ---------- */

// The first stranger-facing surface. The privilege model is different in
// kind, not degree (TASKS-PHASE4.md): a customer gets no profile access,
// no execution reach, and answers grounded ONLY in knowledge the owner
// approved. These tables hold exactly that — what may be said, who said
// what to the widget, and the one thing a support conversation can
// create: an escalation to a human. Conversations and messages carry
// customer text and are plain, erasable rows (rule 22); the decision log
// never holds message text.

// support_settings — one per profile: the PUBLIC site key the widget
// identifies itself with (unguessable, rotatable, never a session), and
// the business name copied in by the owner-side module so the support
// tier can greet without reading the profile.
export const supportSettings = pgTable(
  "support_settings",
  {
    profile_id: uuid("profile_id")
      .primaryKey()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    account_id: uuid("account_id")
      .notNull()
      .references(() => accounts.id),
    /** 32 hex chars from 16 random bytes. Public by design; it scopes, it does not authenticate. */
    site_key: text("site_key").notNull(),
    business_name: text("business_name").notNull(),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    rotated_at: timestamp("rotated_at", { withTimezone: true, mode: "string" }),
    /**
     * P4-09: the routing token in the inbound address s-<token>@<inbound
     * domain>. 32 hex chars from Postgres's random uuid (122 random bits),
     * unguessable, rotatable like the site key. Knowing it lets someone
     * file a ticket, nothing more.
     */
    inbound_token: text("inbound_token")
      .notNull()
      .default(sql`replace(gen_random_uuid()::text, '-', '')`),
    inbound_rotated_at: timestamp("inbound_rotated_at", { withTimezone: true, mode: "string" }),
    /**
     * P4-11: "I reply within N hours" — OWNER-STATED on /support, never a
     * default. Null = no reply time set, and nothing claims one. Clock
     * hours, not business hours.
     */
    reply_hours: integer("reply_hours"),
    reply_hours_set_at: timestamp("reply_hours_set_at", { withTimezone: true, mode: "string" }),
    /** P4-11: email the owner's own account address when an email ticket opens. */
    notify_owner: boolean("notify_owner").notNull().default(true),
    /** P4-11: the last such notice — at most one an hour, so a flood of mail is one email. */
    owner_notified_at: timestamp("owner_notified_at", { withTimezone: true, mode: "string" }),
  },
  (t) => [
    uniqueIndex("support_settings_site_key_idx").on(t.site_key),
    uniqueIndex("support_settings_inbound_token_idx").on(t.inbound_token),
    check(
      "support_settings_reply_hours_range",
      sql`${t.reply_hours} IS NULL OR (${t.reply_hours} BETWEEN 1 AND 720 AND ${t.reply_hours_set_at} IS NOT NULL)`,
    ),
  ],
);

// knowledge_entries — P4-05. Every row was born from an APPROVED proposal
// (proposal_id NOT NULL): the system suggested it from profile facts, the
// owner approved what becomes public. Nothing unapproved is sayable,
// because nothing unapproved is a row. Retiring keeps the row (history)
// and takes it out of the sayable set.
export const knowledgeStatus = pgEnum("knowledge_status", ["public", "retired"]);

export const knowledgeEntries = pgTable(
  "knowledge_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    proposal_id: uuid("proposal_id")
      .notNull()
      .references(() => proposals.id),
    question: text("question").notNull(),
    answer: text("answer").notNull(),
    /** The profile field keys this answer was rendered from — its provenance (rule 2). */
    source_keys: jsonb("source_keys").$type<string[]>().notNull().default([]),
    status: knowledgeStatus("status").notNull().default("public"),
    published_at: timestamp("published_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    retired_at: timestamp("retired_at", { withTimezone: true, mode: "string" }),
  },
  (t) => [
    index("knowledge_entries_profile_idx").on(t.profile_id, t.status),
    check(
      "knowledge_entries_retired_has_time",
      sql`${t.status} <> 'retired' OR ${t.retired_at} IS NOT NULL`,
    ),
  ],
);

// support_conversations — P4-06/07. One per widget session, identified by
// an opaque token the widget holds (not a cookie, not the owner's app
// session). Cost and turn counters are the per-conversation caps' ledger.
export const supportConversationStatus = pgEnum("support_conversation_status", [
  "open",
  "escalated",
  "closed",
]);

export const supportConversations = pgTable(
  "support_conversations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    account_id: uuid("account_id")
      .notNull()
      .references(() => accounts.id),
    /** 48 hex chars from 24 random bytes — the widget's only credential, scoped to this one conversation. */
    token: text("token").notNull(),
    status: supportConversationStatus("status").notNull().default("open"),
    turns: integer("turns").notNull().default(0),
    cost_eur: numeric("cost_eur", { precision: 10, scale: 6 }).notNull().default("0"),
    /**
     * Spend reserved for a message whose model calls are in flight. Every cap
     * check counts it, so a burst of concurrent messages can't each pass the
     * cap before any of them has spent (security review 2026-10-17).
     */
    reserved_eur: numeric("reserved_eur", { precision: 10, scale: 6 }).notNull().default("0"),
    /** A keyed hash of the visitor's address and the day — never the address itself. */
    client_hash: text("client_hash"),
    started_at: timestamp("started_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    last_at: timestamp("last_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("support_conversations_token_idx").on(t.token),
    index("support_conversations_profile_idx").on(t.profile_id, t.started_at),
    index("support_conversations_client_idx").on(t.profile_id, t.client_hash, t.started_at),
  ],
);

export const supportRole = pgEnum("support_role", ["customer", "assistant"]);

export const supportMessages = pgTable(
  "support_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conversation_id: uuid("conversation_id")
      .notNull()
      .references(() => supportConversations.id, { onDelete: "cascade" }),
    role: supportRole("role").notNull(),
    text: text("text").notNull(),
    at: timestamp("at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    /** knowledge_entries ids an assistant answer was grounded on — empty for the disclosure and escalations. */
    grounded_on: jsonb("grounded_on").$type<string[]>().notNull().default([]),
    cost_eur: numeric("cost_eur", { precision: 10, scale: 6 }).notNull().default("0"),
  },
  (t) => [index("support_messages_conversation_idx").on(t.conversation_id, t.at)],
);

// support_tickets — the ONE thing a support conversation can create
// (rule 21). The reason is a closed set so the owner's screen can say
// why a human was needed; contact_id (Session C) is set null on erasure
// (rule 22). Session C adds the channel: a ticket starts in the widget
// (chat, with a conversation) or in the inbox (email, with none).
export const supportTicketReason = pgEnum("support_ticket_reason", [
  "customer_asked",
  "no_answer",
  "cost_cap",
  "conversation_cap",
  "emailed", // P4-09: the customer emailed the support inbox
  "commented", // TASKS-TEDI 190: somebody wrote under one of the business's posts
  "messaged", // TASKS-TEDI 190: somebody wrote to it on Instagram, Facebook or TikTok
]);

export const supportChannel = pgEnum("support_channel", ["chat", "email", "social"]);

export const supportTicketStatus = pgEnum("support_ticket_status", ["open", "answered", "closed"]);

export const supportTickets = pgTable(
  "support_tickets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    account_id: uuid("account_id")
      .notNull()
      .references(() => accounts.id),
    conversation_id: uuid("conversation_id").references(() => supportConversations.id, {
      onDelete: "set null",
    }),
    contact_id: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
    reason: supportTicketReason("reason").notNull(),
    /** The customer's last question, verbatim — what the human is being asked to answer. */
    summary: text("summary").notNull(),
    status: supportTicketStatus("status").notNull().default("open"),
    /**
     * P4-12: what the owner actually answered, in their words, recorded when
     * the ticket is marked answered. The FAQ proposes from THIS — the system
     * never drafts an answer the owner did not give.
     */
    answer: text("answer"),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    resolved_at: timestamp("resolved_at", { withTimezone: true, mode: "string" }),
    /** P4-09: where the ticket started. */
    channel: supportChannel("channel").notNull().default("chat"),
    /**
     * P4-09: 32 hex chars carried in the reply-to address of every email
     * sent on this ticket (s-<inbound token>+<thread token>@…), so the
     * customer's answer threads back even when their mail client drops
     * In-Reply-To. Null until the ticket has an email side.
     */
    thread_token: text("thread_token"),
    /**
     * P4-09/P4-11: the address that reached this ticket (the sender, or the
     * one given in the chat) is on the suppression list, so no contact was
     * recreated for it and the gate refuses every reply (rules 22/23).
     */
    suppressed_address: boolean("suppressed_address").notNull().default(false),
    /** P4-10: model calls spent drafting replies on this ticket — the per-ticket cap's ledger. */
    draft_calls: integer("draft_calls").notNull().default(0),
    /** TASKS-TEDI 190: the comment or conversation this ticket is about; gone with it. */
    social_thread_id: uuid("social_thread_id").references((): AnyPgColumn => socialThreads.id, {
      onDelete: "cascade",
    }),
  },
  (t) => [
    index("support_tickets_profile_idx").on(t.profile_id, t.status, t.created_at),
    // One open ticket per comment thread or conversation.
    uniqueIndex("support_tickets_social_open")
      .on(t.social_thread_id)
      .where(sql`${t.social_thread_id} IS NOT NULL AND ${t.status} = 'open'`),
    uniqueIndex("support_tickets_thread_token_idx").on(t.thread_token),
    // One origin, coherent: an email ticket never has a widget conversation.
    // A chat ticket may lose its conversation to an erasure (ON DELETE SET NULL).
    check(
      "support_tickets_email_has_no_conversation",
      sql`${t.channel} <> 'email' OR ${t.conversation_id} IS NULL`,
    ),
  ],
);

// ---------------------------------------------------------------------------
// Phone line — P6-02 (TASKS-PHASE6.md rules 31, 32 and 34). An AI that
// answers a business's phone from the same approved answers as the widget,
// says it is SYB's automated assistant first, and takes a message or puts
// the caller through when it doesn't know. Calls and their turns carry what
// a stranger said and their number: plain, erasable rows (rule 22). The
// decision log never holds either.
// ---------------------------------------------------------------------------

// phone_settings — one per profile: the number Twilio rings this business
// on (E.164, one business per number) and, optionally, the owner's own
// number a caller can be put through to. Written on the trusted side
// (lib/phone-desk); the phone tier only reads it.
export const phoneSettings = pgTable(
  "phone_settings",
  {
    profile_id: uuid("profile_id")
      .primaryKey()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    account_id: uuid("account_id")
      .notNull()
      .references(() => accounts.id),
    /** The Twilio number callers dial, E.164 ("+447700900123"). Twilio sends it as `To`. */
    phone_number: text("phone_number").notNull(),
    enabled: boolean("enabled").notNull().default(true),
    /** Where "a person, please" is put through to, E.164. Null = a message is taken instead. */
    handover_number: text("handover_number"),
    /**
     * P6-08 (rule 32): record calls — off until the owner switches it on.
     * Who switched it and when is on the decision log (recording_consent);
     * these two say the same for the screen.
     */
    record_calls: boolean("record_calls").notNull().default(false),
    record_changed_at: timestamp("record_changed_at", { withTimezone: true, mode: "string" }),
    record_changed_by: uuid("record_changed_by"),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("phone_settings_number_idx").on(t.phone_number),
    check("phone_settings_number_e164", sql`${t.phone_number} ~ '^\\+[1-9][0-9]{6,14}$'`),
    check(
      "phone_settings_handover_e164",
      sql`${t.handover_number} IS NULL OR ${t.handover_number} ~ '^\\+[1-9][0-9]{6,14}$'`,
    ),
  ],
);

/** How a call ended, in a closed set the owner's screen says in words. Null while it is live. */
export const phoneCallOutcome = pgEnum("phone_call_outcome", [
  "answered", // the assistant answered from approved answers and the caller left
  "message", // the caller left a message
  "handed_over", // the caller was put through to a person
  "hung_up", // the call ended with no answer given and no message left
]);

// phone_calls — one per Twilio call (CallSid). notice_at is rule 32's
// ledger: nothing the caller says is kept before the notice was spoken,
// and the database refuses a message without it. Cost and turn counters
// are the per-call caps' ledger, reserved before a model call like the
// widget's (rule 31's hard caps).
export const phoneCalls = pgTable(
  "phone_calls",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    account_id: uuid("account_id")
      .notNull()
      .references(() => accounts.id),
    /** Twilio's id for the call ("CA" + 32 hex). A retried webhook finds the same row. */
    call_sid: text("call_sid").notNull(),
    /** The caller's number as Twilio gave it — PII, erasable, never sent to a model. Null when withheld. */
    caller_number: text("caller_number"),
    /** The language the line spoke (an app locale), the business's own. */
    language: text("language").notNull(),
    /** When the disclosure and the transcription notice were spoken (rule 32). */
    notice_at: timestamp("notice_at", { withTimezone: true, mode: "string" }),
    /**
     * P6-08 (rule 32): when the caller was told the call is RECORDED — set
     * only for a call answered while recording was on, stamped with the
     * response that speaks that notice before <Start><Recording>. A
     * recording Twilio reports for a call without it is deleted unheard.
     */
    recording_notice_at: timestamp("recording_notice_at", { withTimezone: true, mode: "string" }),
    /**
     * The v1 spec §9.2: the caller's answer to the consent gate, by keypad
     * (a spoken "yes" would already be transcription). Null until answered;
     * "refused" — or no answer — keeps the call on the no-record path: no
     * transcript, no audio.
     */
    consent: text("consent"),
    consent_at: timestamp("consent_at", { withTimezone: true, mode: "string" }),
    /** Whether the consent question asked to record too — fixed when the call came in. */
    recording_asked: boolean("recording_asked").notNull().default(false),
    outcome: phoneCallOutcome("outcome"),
    turns: integer("turns").notNull().default(0),
    silences: integer("silences").notNull().default(0),
    cost_eur: numeric("cost_eur", { precision: 10, scale: 6 }).notNull().default("0"),
    reserved_eur: numeric("reserved_eur", { precision: 10, scale: 6 }).notNull().default("0"),
    /** What the caller asked to pass on, as transcribed — PII, erasable. */
    message: text("message"),
    /** From Twilio's status callback when the call ends. */
    duration_seconds: integer("duration_seconds"),
    started_at: timestamp("started_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    last_at: timestamp("last_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    ended_at: timestamp("ended_at", { withTimezone: true, mode: "string" }),
  },
  (t) => [
    uniqueIndex("phone_calls_sid_idx").on(t.call_sid),
    index("phone_calls_profile_idx").on(t.profile_id, t.started_at),
    // Rule 32, in the database: nothing a caller said is kept before they heard the notice.
    check(
      "phone_calls_message_after_notice",
      sql`${t.message} IS NULL OR ${t.notice_at} IS NOT NULL`,
    ),
    check(
      "phone_calls_message_outcome",
      sql`${t.outcome} IS DISTINCT FROM 'message' OR ${t.message} IS NOT NULL`,
    ),
  ],
);

export const phoneTurnRole = pgEnum("phone_turn_role", ["caller", "assistant"]);

// phone_call_turns — the transcript: what the caller said (as Twilio heard
// it) and what the assistant said back. Erased with its call.
export const phoneCallTurns = pgTable(
  "phone_call_turns",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    call_id: uuid("call_id")
      .notNull()
      .references(() => phoneCalls.id, { onDelete: "cascade" }),
    role: phoneTurnRole("role").notNull(),
    text: text("text").notNull(),
    at: timestamp("at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    /** knowledge_entries ids an answer was grounded on — empty for every other assistant turn. */
    grounded_on: jsonb("grounded_on").$type<string[]>().notNull().default([]),
    cost_eur: numeric("cost_eur", { precision: 10, scale: 6 }).notNull().default("0"),
  },
  (t) => [index("phone_call_turns_call_idx").on(t.call_id, t.at)],
);

/** Where a recording is: waiting to be fetched from Twilio, kept by SYB, or refused unheard. */
export const phoneRecordingStatus = pgEnum("phone_recording_status", [
  "pending", // Twilio says it is finished; not yet in SYB's storage
  "stored", // in SYB's storage, sealed; Twilio's copy deleted (or being deleted)
  "refused", // arrived for a call that never heard the recording notice: deleted at Twilio, never fetched
]);

// phone_recordings — P6-08 (rules 22, 32, 34). One per Twilio recording
// (RecordingSid). The audio is in SYB's media storage, sealed with
// AES-256-GCM, at an unguessable path; the owner plays it only through an
// owner-gated route, never by its storage address. One copy: once it is
// stored, Twilio's copy is deleted (at_twilio false once confirmed). The
// row outlives its call ON PURPOSE (call_id SET NULL, no profile FK): an
// erased call or business leaves a row whose bytes the daily upkeep still
// deletes, here and at Twilio, before the row goes. A row is deleted only
// once both copies are gone.
export const phoneRecordings = pgTable(
  "phone_recordings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Twilio's id: "RE" + 32 hex. */
    recording_sid: text("recording_sid").notNull(),
    call_id: uuid("call_id").references(() => phoneCalls.id, { onDelete: "set null" }),
    profile_id: uuid("profile_id").notNull(),
    account_id: uuid("account_id").notNull(),
    status: phoneRecordingStatus("status").notNull().default("pending"),
    /** True until Twilio confirms its copy is deleted (204, or 404: already gone). */
    at_twilio: boolean("at_twilio").notNull().default(true),
    /** SYB's storage address for the SEALED bytes — never handed to a browser. */
    storage_url: text("storage_url"),
    bytes: integer("bytes"),
    /** The audio's own type once opened ("audio/mpeg"). */
    content_type: text("content_type"),
    /** From Twilio's callback (RecordingDuration, seconds) — the cost line's basis (rule 34). */
    duration_seconds: integer("duration_seconds"),
    channels: integer("channels"),
    attempts: integer("attempts").notNull().default(0),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    stored_at: timestamp("stored_at", { withTimezone: true, mode: "string" }),
    /** stored_at + PHONE_RECORDING_KEEP_DAYS: the daily upkeep deletes it then. */
    expires_at: timestamp("expires_at", { withTimezone: true, mode: "string" }),
    /** Set by an erasure (rule 22) or a refusal: delete both copies, then the row. */
    purge_requested_at: timestamp("purge_requested_at", { withTimezone: true, mode: "string" }),
  },
  (t) => [
    uniqueIndex("phone_recordings_sid_idx").on(t.recording_sid),
    index("phone_recordings_call_idx").on(t.call_id),
    index("phone_recordings_upkeep_idx").on(t.status, t.expires_at),
    check("phone_recordings_sid_shape", sql`${t.recording_sid} ~ '^RE[0-9a-fA-F]{32}$'`),
    // The bytes are kept only for a recording that was let in.
    check("phone_recordings_stored_only", sql`${t.storage_url} IS NULL OR ${t.status} = 'stored'`),
  ],
);

// support_replies — P4-10. A reply to a customer, from draft to sent.
// Rule 12's covenant extended to support: nothing goes out without a
// recorded human approval — who, when, and sha256 of the EXACT text that
// will be sent (the owner's words plus, for an AI-drafted reply, the
// disclosure appended in code). drafted → approved → sending → sent |
// failed, or drafted → declined. "sending" is claimed atomically before
// the provider is called and never retried automatically: a send whose
// outcome is unknown stays "sending" and says so. Erasable with its
// ticket (rule 22); the log keeps ids and hashes only.
export const supportReplyStatus = pgEnum("support_reply_status", [
  "drafted",
  "declined",
  "approved",
  "sending",
  "sent",
  "failed",
]);

export const supportReplies = pgTable(
  "support_replies",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ticket_id: uuid("ticket_id")
      .notNull()
      .references(() => supportTickets.id, { onDelete: "cascade" }),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    account_id: uuid("account_id")
      .notNull()
      .references(() => accounts.id),
    status: supportReplyStatus("status").notNull().default("drafted"),
    /** True when the assistant drafted it — kept true however much the owner edits it. */
    ai_drafted: boolean("ai_drafted").notNull(),
    /** The assistant's draft as it came back; null for a reply the owner wrote. */
    drafted_text: text("drafted_text"),
    /** knowledge_entries ids the draft was grounded on. */
    grounded_on: jsonb("grounded_on").$type<string[]>().notNull().default([]),
    draft_cost_eur: numeric("draft_cost_eur", { precision: 10, scale: 6 }).notNull().default("0"),
    /** The owner's text — editable until approval. */
    body: text("body").notNull(),
    /** Set at approval: exactly what will be sent (body + disclosure when ai_drafted). */
    sent_text: text("sent_text"),
    sent_text_sha256: text("sent_text_sha256"),
    approved_by: uuid("approved_by").references(() => users.id),
    approved_at: timestamp("approved_at", { withTimezone: true, mode: "string" }),
    declined_at: timestamp("declined_at", { withTimezone: true, mode: "string" }),
    claimed_at: timestamp("claimed_at", { withTimezone: true, mode: "string" }),
    sent_at: timestamp("sent_at", { withTimezone: true, mode: "string" }),
    /** Resend's id for the sent email. */
    provider_id: text("provider_id"),
    /** In words, on the ticket: why it hasn't gone, or what is unknown. */
    outcome_note: text("outcome_note"),
    /** TASKS-TEDI 190: an answer to a comment or message goes through the engine, on this proposal. */
    proposal_id: uuid("proposal_id").references(() => proposals.id, { onDelete: "set null" }),
    /** The line of theirs the yes answers: an answer never goes out to a newer one. */
    seen_message_id: uuid("seen_message_id").references((): AnyPgColumn => socialMessages.id, {
      onDelete: "set null",
    }),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("support_replies_ticket_idx").on(t.ticket_id, t.created_at),
    // One reply in flight per ticket.
    uniqueIndex("support_replies_live_idx")
      .on(t.ticket_id)
      .where(sql`status IN ('drafted', 'approved', 'sending')`),
    check(
      "support_replies_approval_recorded",
      sql`${t.status} IN ('drafted', 'declined') OR (${t.approved_by} IS NOT NULL AND ${t.approved_at} IS NOT NULL AND ${t.sent_text} IS NOT NULL AND ${t.sent_text_sha256} IS NOT NULL)`,
    ),
    check(
      "support_replies_ai_has_draft",
      sql`NOT ${t.ai_drafted} OR ${t.drafted_text} IS NOT NULL`,
    ),
  ],
);

// support_email_messages — P4-09. Every email on a ticket, in and out,
// as plain erasable rows (rule 22): they carry addresses and customer
// text, so they go with their ticket. provider_id is the provider's own
// id — UNIQUE, so a redelivered webhook can never file the same email
// twice. The headers kept are the ones threading needs.
export const supportEmailDirection = pgEnum("support_email_direction", ["inbound", "outbound"]);

// Review 2026-10-23 (#18): whether an inbound sender passed authentication,
// from Resend's own `authentication` result (computed by its receiving
// server, which the sender cannot forge — never from a header in the mail):
//   verified    DMARC passed, or DKIM passed aligned with the From domain;
//   failed      DMARC (or DKIM) failed outright;
//   unverified  no result, or one that proves nothing (no DMARC policy,
//               unsigned, processing failed).
// Null on outbound rows and on rows filed before the column existed.
export const supportSenderAuth = pgEnum("support_sender_auth", [
  "verified",
  "unverified",
  "failed",
]);

export const supportEmailMessages = pgTable(
  "support_email_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ticket_id: uuid("ticket_id")
      .notNull()
      .references(() => supportTickets.id, { onDelete: "cascade" }),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    account_id: uuid("account_id")
      .notNull()
      .references(() => accounts.id),
    direction: supportEmailDirection("direction").notNull(),
    /** Resend's email id (inbound: the received email; outbound: the sent one). */
    provider_id: text("provider_id"),
    /** The Message-ID header, angle brackets included, as the mail carried it. */
    message_id_header: text("message_id_header"),
    in_reply_to: text("in_reply_to"),
    /** The References header, verbatim (space-separated ids). */
    references_header: text("references_header"),
    from_address: text("from_address").notNull(),
    from_name: text("from_name"),
    to_addresses: jsonb("to_addresses").$type<string[]>().notNull().default([]),
    subject: text("subject").notNull().default(""),
    /** Plain text, capped (SUPPORT_EMAIL_BODY_MAX_CHARS); `truncated` says when it was cut. */
    body: text("body").notNull(),
    truncated: boolean("truncated").notNull().default(false),
    /** Review #18: inbound only — did the sender pass authentication? An unverified one is never tied to an existing contact. */
    sender_auth: supportSenderAuth("sender_auth"),
    at: timestamp("at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("support_email_messages_provider_idx").on(t.provider_id),
    index("support_email_messages_ticket_idx").on(t.ticket_id, t.at),
    index("support_email_messages_thread_idx").on(t.profile_id, t.message_id_header),
  ],
);

/* ---------- Phase 4 Session F — the campaign send (P4-15) ---------- */

// campaign_sends — one row per recipient per campaign, the executor's
// journal below the engine's one executions row. Materialised on the
// first run from the approved proposal's contact ids; every run after
// that only ever sends rows still `pending`. A recipient's consent is
// re-checked at the moment of THEIR send (rule 23), never at creation.
//
//   pending → refused            the gate said no at send time; never sent
//   pending → sending → sent     claimed before the call, Resend's id after
//                     → failed   Resend refused it definitively; nothing went out
//                     → unknown  no usable answer; it may have gone out.
//                                NEVER retried, by any run, ever.
//
// "Exactly once" is structural: one row per (proposal, contact) and one
// per (proposal, address hash), each a UNIQUE index, and a row only ever
// leaves `pending` through a conditional claim.
//
// Rule 22: erasure NULLS contact_id and provider_message_id (lib/crm/
// contacts.ts); the row keeps its status and the address's keyed hash —
// the suppression list's own form — so the count stays true and the
// unsubscribe link keeps working after erasure. No address, name or body
// is ever stored here; refusal reasons are codes.
export const campaignSendStatus = pgEnum("campaign_send_status", [
  "pending",
  "refused",
  "sending",
  "sent",
  "failed",
  "unknown",
]);

export const campaignSends = pgTable(
  "campaign_sends",
  {
    /** Generated in code, so the idempotency key can name it before the insert. */
    id: uuid("id").primaryKey(),
    proposal_id: uuid("proposal_id")
      .notNull()
      .references(() => proposals.id),
    execution_id: uuid("execution_id")
      .notNull()
      .references(() => executions.id),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    account_id: uuid("account_id")
      .notNull()
      .references(() => accounts.id),
    /** Null once the contact is erased (rule 22): nulled by erasure, and by the FK. */
    contact_id: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
    /** emailHash() of the address it went to — written at the claim, never the address. */
    email_hash: text("email_hash"),
    status: campaignSendStatus("status").notNull().default("pending"),
    /** Codes, never sentences that could quote PII (lib/crm/campaign-send.ts). */
    refused_reasons: jsonb("refused_reasons").$type<string[]>().notNull().default([]),
    /** Resend's id for the email. Null once the contact is erased. */
    provider_message_id: text("provider_message_id"),
    /** Resend's Idempotency-Key: one per recipient, "syb-campaign-<id>". */
    idempotency_key: text("idempotency_key").notNull(),
    /** sha256 of the recipient's own unsubscribe token; the token itself is only ever in their email. */
    unsubscribe_token_hash: text("unsubscribe_token_hash"),
    /** The business name it was sent as — what the unsubscribe page names. */
    sender_name: text("sender_name"),
    /** sha256 of the exact text sent to this recipient (the approved body, slot filled). */
    body_sha256: text("body_sha256"),
    /** The HTTP status of a definitive refusal — a number, never Resend's message. */
    provider_status: integer("provider_status"),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    claimed_at: timestamp("claimed_at", { withTimezone: true, mode: "string" }),
    sent_at: timestamp("sent_at", { withTimezone: true, mode: "string" }),
    unsubscribed_at: timestamp("unsubscribed_at", { withTimezone: true, mode: "string" }),
    /* ── P4-17: what the email service reported, from its Svix-signed events ── */
    /** First `email.delivered` for this email. */
    delivered_at: timestamp("delivered_at", { withTimezone: true, mode: "string" }),
    /** First `email.bounced` (or `email.suppressed`: the service held it back). */
    bounced_at: timestamp("bounced_at", { withTimezone: true, mode: "string" }),
    /** permanent | temporary | suppressed | other — a code, never the server's message. */
    bounce_type: text("bounce_type"),
    /** First `email.complained`: marked as spam. Suppresses the address permanently (rule 23). */
    complained_at: timestamp("complained_at", { withTimezone: true, mode: "string" }),
  },
  (t) => [
    uniqueIndex("campaign_sends_contact_idx")
      .on(t.proposal_id, t.contact_id)
      .where(sql`contact_id IS NOT NULL`),
    uniqueIndex("campaign_sends_address_idx")
      .on(t.proposal_id, t.email_hash)
      .where(sql`email_hash IS NOT NULL`),
    uniqueIndex("campaign_sends_idempotency_idx").on(t.idempotency_key),
    uniqueIndex("campaign_sends_token_idx")
      .on(t.unsubscribe_token_hash)
      .where(sql`unsubscribe_token_hash IS NOT NULL`),
    index("campaign_sends_proposal_idx").on(t.proposal_id, t.status),
    check(
      "campaign_sends_claimed_has_address",
      sql`${t.status} IN ('pending', 'refused') OR (${t.email_hash} IS NOT NULL AND ${t.claimed_at} IS NOT NULL AND ${t.unsubscribe_token_hash} IS NOT NULL)`,
    ),
    check(
      "campaign_sends_refused_has_reason",
      sql`${t.status} <> 'refused' OR jsonb_array_length(${t.refused_reasons}) > 0`,
    ),
    check("campaign_sends_sent_has_time", sql`${t.status} <> 'sent' OR ${t.sent_at} IS NOT NULL`),
    check(
      "campaign_sends_bounce_whole",
      sql`(${t.bounced_at} IS NULL) = (${t.bounce_type} IS NULL) AND (${t.bounce_type} IS NULL OR ${t.bounce_type} IN ('permanent', 'temporary', 'suppressed', 'other'))`,
    ),
    index("campaign_sends_provider_idx")
      .on(t.provider_message_id)
      .where(sql`provider_message_id IS NOT NULL`),
  ],
);

// campaign_comparisons — P4-17. The campaign's segment members who were NOT
// emailed (no explicit consent, or otherwise not on the approved list), as
// they stood when the send began. The readback compares who bought again
// among them with who bought again among the recipients. Not randomised —
// SYB never withholds an approved send to make a control group — so the
// screen says the comparison is observational. Ids only (rule 22): an
// erased contact's row keeps nothing but the proposal and the time.
export const campaignComparisons = pgTable(
  "campaign_comparisons",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    proposal_id: uuid("proposal_id")
      .notNull()
      .references(() => proposals.id, { onDelete: "cascade" }),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    account_id: uuid("account_id")
      .notNull()
      .references(() => accounts.id),
    /** Null once the contact is erased (rule 22). */
    contact_id: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
    /** When the send began: "since" is measured from here for this group. */
    snapshot_at: timestamp("snapshot_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("campaign_comparisons_contact_idx")
      .on(t.proposal_id, t.contact_id)
      .where(sql`contact_id IS NOT NULL`),
    index("campaign_comparisons_proposal_idx").on(t.proposal_id),
  ],
);

// jurisdiction_reviews — P4-15's second gate. A person reviewed the
// regime table (lib/crm/jurisdiction.ts) against current law: who, on
// what day, and the sha256 of the table's canonical serialisation they
// reviewed. A send is refused unless the LATEST review's hash equals the
// table as it is now, so editing the table voids the review by itself.
// Recorded by an operator from /ops, with a decision-log entry (kind
// law_review) that holds the hash and ids only.
export const jurisdictionReviews = pgTable(
  "jurisdiction_reviews",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** The reviewer's own name, as they gave it — a person, never "the team". */
    reviewer: text("reviewer").notNull(),
    reviewed_on: date("reviewed_on", { mode: "string" }).notNull(),
    table_sha256: text("table_sha256").notNull(),
    /** Optional: what the reviewer said, e.g. which sources they checked. */
    note: text("note"),
    recorded_at: timestamp("recorded_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("jurisdiction_reviews_recorded_idx").on(t.recorded_at),
    check("jurisdiction_reviews_reviewer_named", sql`length(trim(${t.reviewer})) > 0`),
    check("jurisdiction_reviews_hash_shape", sql`${t.table_sha256} ~ '^[0-9a-f]{64}$'`),
  ],
);

// campaign_reviews — review 2026-10-23 (#5c). Campaigns go out from
// SYB's own sending domain, so one self-signed-up account sending to
// scraped addresses could get that domain throttled for everyone. A person
// at SYB reviews each account's FIRST campaign before it sends: who,
// on what day, and which campaign. Until a row exists for the account, its
// campaign is refused at pre-flight (guard 6b, beside the law review), in
// words; once one exists, later campaigns don't need another. Recorded from
// /ops behind OPS_KEY, with a decision-log entry (kind campaign_review) whose
// hash covers the sha256 of the reviewer's name, never the name.
export const campaignReviews = pgTable(
  "campaign_reviews",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    account_id: uuid("account_id")
      .notNull()
      .references(() => accounts.id),
    /** The campaign proposal the operator read. */
    proposal_id: uuid("proposal_id")
      .notNull()
      .references(() => proposals.id),
    /** The operator's own name, as they gave it — a person, never "the team". */
    reviewer: text("reviewer").notNull(),
    reviewed_on: date("reviewed_on", { mode: "string" }).notNull(),
    recorded_at: timestamp("recorded_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("campaign_reviews_proposal_idx").on(t.proposal_id),
    index("campaign_reviews_account_idx").on(t.account_id, t.recorded_at),
    check("campaign_reviews_reviewer_named", sql`length(trim(${t.reviewer})) > 0`),
  ],
);

// assistant_changes — feature 33, "the assistant acts". When the owner
// asks the chat to change something, the assistant maps it to ONE entry
// of the closed change catalogue (lib/assistant/catalogue.ts) and
// PREPARES it here: nothing is written to the profile, a setting or the
// queue until the owner presses the card's button. The row is the
// pending item, the clarifying question when the request was ambiguous
// ("Which day?"), and afterwards the record of what the click did.
//
// `basis` pins what the change was prepared against (the current field
// record id, or the setting's value); a confirm that finds the world
// moved since refuses instead of overwriting something unseen.
export const assistantChangeStatus = pgEnum("assistant_change_status", [
  "asked", // the request was ambiguous; the reply asked a question
  "prepared", // drafted, waiting for the owner's click
  "applied", // the click wrote it
  "queued", // the click put it in the approval queue as a proposal
  "stale", // the value moved between prepare and click; nothing written
  "superseded", // a later message answered or replaced it
  "link_only", // only a link was offered — nothing to confirm
]);

export const assistantChanges = pgTable(
  "assistant_changes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    /** The owner's message that asked for it. */
    owner_utterance_id: uuid("owner_utterance_id").notNull(),
    /** The assistant's reply that carries the card. */
    reply_utterance_id: uuid("reply_utterance_id"),
    /** A change-catalogue kind (lib/assistant/catalogue.ts). */
    kind: text("kind").notNull(),
    status: assistantChangeStatus("status").notNull(),
    /** The change in plain words: "Set your Saturday opening hours to 10:00–16:00". */
    summary: text("summary").notNull(),
    current_text: text("current_text"),
    proposed_text: text("proposed_text"),
    /** The deep link: route plus ?focus= for the exact section. */
    link: text("link").notNull(),
    /** What the confirm needs, validated at prepare time. */
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
    /** What it was prepared against; a confirm finding anything else refuses. */
    basis: text("basis"),
    /** The worded outcome of the click. */
    result_text: text("result_text"),
    /** What the click wrote: a field record id, a proposal id, a settings row. */
    result_ref: text("result_ref"),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    decided_at: timestamp("decided_at", { withTimezone: true, mode: "string" }),
  },
  (t) => [
    index("assistant_changes_profile_idx").on(t.profile_id, t.created_at),
    index("assistant_changes_reply_idx").on(t.reply_utterance_id),
  ],
);

/* ---------- Phase 3 Session K — the creative studio (P3-50, P3-51) ---------- */

// P3-50: one read of Meta's Ad Library for a business's niche — a CACHE,
// not facts about the business. Read-only research (rule 9), so nothing
// here is a Field<T>: these are other businesses' public ads, kept only as
// far as the analysis needs them (lib/research/niche.ts). No targeting,
// reach, spend or payer data is requested or stored, nor the snapshot URL
// (it carries the reader's access token); page names are businesses.
export const nicheAdReads = pgTable(
  "niche_ad_reads",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    /** Where the ads came from. Only the Meta Ad Library today. */
    source: text("source").notNull().default("meta_ad_library"),
    /** "read" — ads stored; "failed" — the Library refused or broke, `reason` says how. */
    status: text("status").notNull(),
    read_at: timestamp("read_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    /** ISO 3166 alpha-2 the ads were asked for (ad_reached_countries). */
    country: text("country"),
    /** The search terms asked, in order. */
    terms: jsonb("terms").$type<string[]>().notNull().default([]),
    /** What each query was for: a term, or a listed competitor (by page id or by name). */
    targets: jsonb("targets").$type<Record<string, unknown>[]>().notNull().default([]),
    /** HTTP requests the read made, against its cap. */
    requests: integer("requests").notNull().default(0),
    /** The ads, minimised (LibraryAd in lib/research/ad-library.ts), capped per read. */
    ads: jsonb("ads").$type<Record<string, unknown>[]>().notNull().default([]),
    reason: text("reason"),
  },
  (t) => [
    index("niche_ad_reads_profile_idx").on(t.profile_id, t.read_at),
    check("niche_ad_reads_status", sql`${t.status} IN ('read', 'failed')`),
    check(
      "niche_ad_reads_failed_says_why",
      sql`${t.status} <> 'failed' OR ${t.reason} IS NOT NULL`,
    ),
  ],
);

/**
 * TASKS-TEDI 160: one look at what is moving in short video, for a trade, a
 * country and a language (specs/market-read-v1.md). A dated cache of what
 * public pages report, shared by every business with the same three: nothing
 * about any business is in it, so it names no account and no profile. Not a
 * Field<T>, for the same reason as niche_ad_reads.
 */
export const marketReads = pgTable(
  "market_reads",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** A business_type code; for a shop, with its aisle: "ecommerce_store:home". */
    trade: text("trade").notNull(),
    /** ISO 3166 alpha-2, where the buyers are. */
    country: text("country").notNull(),
    /** The app language its lines are written in. */
    language: text("language").notNull(),
    /** "reading": under way; "read": done, maybe with nothing found; "failed": `reason` says how. */
    status: text("status").notNull().default("reading"),
    reason: text("reason"),
    read_at: timestamp("read_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    /** Web searches it used, against its cap. */
    searches: integer("searches").notNull().default(0),
    /** MarketItem[] (lib/research/market-rules.ts), each with its pages. */
    items: jsonb("items").$type<Record<string, unknown>[]>().notNull().default([]),
    /** How many the checks left out, by reason: nothing disappears in silence. */
    left_out: jsonb("left_out").$type<Record<string, number>>().notNull().default({}),
  },
  (t) => [
    index("market_reads_newest").on(t.trade, t.country, t.language, t.read_at),
    check("market_reads_status", sql`${t.status} IN ('reading', 'read', 'failed')`),
    check("market_reads_reason", sql`(${t.status} = 'failed') = (${t.reason} IS NOT NULL)`),
    check("market_reads_country", sql`${t.country} ~ '^[A-Z]{2}$'`),
  ],
);

// P3-51: the creative brief, one per campaign, with its provenance. The
// brief is what Sonnet wrote AFTER the deterministic checks passed (every
// claim cites a source it was given; nothing shares five words in a row
// with another business's ad); `sources` is exactly what it was given,
// id by id, so every citation resolves to a fact, finding, post or ad.
export const creativeBriefs = pgTable(
  "creative_briefs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    /** The campaign, in the owner's words or the goal's statement. */
    campaign: text("campaign").notNull(),
    goal_id: uuid("goal_id").references(() => goals.id, { onDelete: "set null" }),
    niche_read_id: uuid("niche_read_id").references(() => nicheAdReads.id, {
      onDelete: "set null",
    }),
    /** The validated brief: audience, offer, hooks with scripts and shots (lib/content/brief.ts). */
    brief: jsonb("brief").$type<Record<string, unknown>>().notNull(),
    /** Every source the model saw, by its prompt id, with its reference and text. */
    sources: jsonb("sources").$type<Record<string, unknown>[]>().notNull(),
    model: text("model").notNull(),
    /** Model calls this brief took (rejected attempts included), against the cap. */
    attempts: integer("attempts").notNull(),
    /** Why each rejected attempt was rejected, in order. */
    rejections: jsonb("rejections").$type<string[][]>().notNull().default([]),
    cost_eur: numeric("cost_eur").notNull(),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    // ── The v1 spec §10.2's creative_brief (Phase 7, P7-90) ──
    /** margin_opportunity · slow_stock · dead_hours · seasonal_forecast · winback · peer_signal */
    trigger: text("trigger"),
    /**
     * §6.1 figure ids every claim traces to. A brief with none never
     * generates: a database trigger refuses a generation that names it, and
     * another refuses an id that isn't this business's figure.
     */
    evidence: uuid("evidence")
      .array()
      .notNull()
      .default(sql`'{}'::uuid[]`),
    /** The product or service. */
    subject: text("subject"),
    angle: text("angle"),
    /** [{ kind, description, duration_s, quantity }] — "3 clips of the pasta being plated". */
    assets_required: jsonb("assets_required").$type<AssetNeed[]>().notNull().default([]),
    /** library_assets ids supplied for it. */
    assets_supplied: uuid("assets_supplied")
      .array()
      .notNull()
      .default(sql`'{}'::uuid[]`),
    locale: text("locale"),
    brand_voice_profile_id: uuid("brand_voice_profile_id"),
    measurement_plan_id: uuid("measurement_plan_id"),
    /** §10.4 / Art. 50(4): the video shows a real person — an identity release is needed before render. */
    depicts_real_person: boolean("depicts_real_person").notNull().default(false),
  },
  (t) => [
    index("creative_briefs_profile_idx").on(t.profile_id, t.created_at),
    check("creative_briefs_attempts", sql`${t.attempts} >= 1`),
    check(
      "creative_briefs_trigger",
      sql`${t.trigger} is null or ${t.trigger} in ('margin_opportunity','slow_stock','dead_hours','seasonal_forecast','winback','peer_signal')`,
    ),
  ],
);

// ---------------------------------------------------------------------------
// The weekly summary — idea 42 (Ideas round, 2026-10-26). One email a week
// to the business OWNER (never a customer) saying what SYB did and found.
// A row here is the claim on an (account, ISO week): it is written BEFORE
// the provider is called, so a re-run of the weekly cron — or two racing
// — loses the insert and sends nothing. "sending" that never settles means
// the outcome is unknown; it is not retried. The on/off switch is the
// owner's own users.notification_prefs.weekly_summary (data-model §4's
// NotificationPrefs), not a column here.

export const weeklySummaryStatus = pgEnum("weekly_summary_status", [
  "sending",
  "sent",
  "refused",
  "unknown",
]);

/**
 * P6-07 (rule 19): the owner's yes to the weekly summary on WhatsApp, as a
 * recorded fact. The number they typed (E.164), WHICH words they agreed to
 * (`consent_version`, the language shown and the sha256 of the exact
 * sentence), and when. Withdrawing stamps `withdrawn_at` — one click, and
 * the next week's run already sends nothing. A new yes is a new row; at
 * most one is live per user. The number is erasable PII (rule 22): erasure
 * nulls it and stamps `erased_at` (and withdraws), keeping the dates and
 * the hash so "they agreed, then left" stays provable without the number.
 */
export const whatsappOptins = pgTable(
  "whatsapp_optins",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    account_id: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    user_id: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** E.164; null once erased. */
    phone_number: text("phone_number"),
    /** "whatsapp-summary-v1" — bumped whenever the opt-in sentence changes. */
    consent_version: text("consent_version").notNull(),
    /** The language the sentence was shown in. */
    consent_locale: text("consent_locale").notNull(),
    /** sha256 (hex) of the exact sentence shown and agreed to. */
    consent_sha256: text("consent_sha256").notNull(),
    opted_in_at: timestamp("opted_in_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    withdrawn_at: timestamp("withdrawn_at", { withTimezone: true, mode: "string" }),
    erased_at: timestamp("erased_at", { withTimezone: true, mode: "string" }),
  },
  (t) => [
    uniqueIndex("whatsapp_optins_live_idx")
      .on(t.user_id)
      .where(sql`${t.withdrawn_at} IS NULL`),
    index("whatsapp_optins_account_idx").on(t.account_id),
    check(
      "whatsapp_optins_number",
      sql`(${t.phone_number} IS NULL) = (${t.erased_at} IS NOT NULL) AND (${t.phone_number} IS NULL OR ${t.phone_number} ~ '^\\+[1-9][0-9]{6,14}$')`,
    ),
    check(
      "whatsapp_optins_erased_withdrawn",
      sql`${t.erased_at} IS NULL OR ${t.withdrawn_at} IS NOT NULL`,
    ),
    check("whatsapp_optins_hash", sql`${t.consent_sha256} ~ '^[0-9a-f]{64}$'`),
  ],
);

export const weeklySummaries = pgTable(
  "weekly_summaries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    account_id: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    /** The ISO week it covers, "2026-W44" (UTC). */
    iso_week: text("iso_week").notNull(),
    /** The EMAIL's outcome; null when the owner chose WhatsApp alone that week (P6-07). */
    status: weeklySummaryStatus("status").default("sending"),
    /** True when the week had nothing to report and the email said so. */
    quiet: boolean("quiet").notNull(),
    /** How many real lines the email carried — counts, never their text. */
    line_count: integer("line_count").notNull(),
    /** Resend's email id once accepted; null otherwise. */
    provider_id: text("provider_id"),
    /** P6-07: the WhatsApp message's outcome; null when it wasn't a channel that week. */
    whatsapp_status: weeklySummaryStatus("whatsapp_status"),
    /** Twilio's message SID ("SM…"/"MM…") once accepted; null otherwise. */
    whatsapp_sid: text("whatsapp_sid"),
    /** Twilio's error code on a refusal (e.g. 63016), never its message text. */
    whatsapp_error_code: integer("whatsapp_error_code"),
    /** The opt-in the send relied on (rule 19). */
    whatsapp_optin_id: uuid("whatsapp_optin_id").references(() => whatsappOptins.id, {
      onDelete: "set null",
    }),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    settled_at: timestamp("settled_at", { withTimezone: true, mode: "string" }),
  },
  (t) => [
    uniqueIndex("weekly_summaries_account_week_idx").on(t.account_id, t.iso_week),
    check(
      "weekly_summaries_some_channel",
      sql`${t.status} IS NOT NULL OR ${t.whatsapp_status} IS NOT NULL`,
    ),
  ],
);

/* ---------- Phase 3 Session K — ad creation on Meta (P3-54) ---------- */

/**
 * The journal of one "Run this ad" build: an approved proposal that
 * creates, all PAUSED and one after another, a campaign, an ad set, (for a
 * video) an uploaded ad video, a creative and the ad. Every step's
 * `sent_at` is written just BEFORE the call that creates it and its Meta
 * id as soon as Meta answers, so a run that stops, is halted or loses an
 * answer resumes from here and never creates anything twice — an answer
 * that never came is read back by the build's tag, the P3-21d honesty.
 * Nothing Meta created can be deleted (DELETED and ARCHIVED are
 * permanent), so the ids are kept for ever. One row per execution.
 */
export const adBuilds = pgTable(
  "ad_builds",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    account_id: uuid("account_id").notNull(),
    proposal_id: uuid("proposal_id")
      .notNull()
      .references(() => proposals.id, { onDelete: "cascade" }),
    execution_id: uuid("execution_id")
      .notNull()
      .references(() => executions.id, { onDelete: "cascade" }),
    item_id: uuid("item_id").references(() => contentItems.id, { onDelete: "set null" }),
    /** building → built; or uncertain (a create Meta never confirmed), or failed. */
    status: text("status").notNull().default("building"),
    /** In every object's name ("… · SYB-1a2b3c4d"): what a read-back finds a lost create by. */
    build_tag: text("build_tag").notNull(),
    campaign_id: text("campaign_id"),
    adset_id: text("adset_id"),
    video_id: text("video_id"),
    creative_id: text("creative_id"),
    ad_id: text("ad_id"),
    /** Per step: {sent_at, id} — written before and after each create. */
    steps: jsonb("steps").notNull().default({}),
    /** The owner's sentence when it stopped short. */
    last_error: text("last_error"),
    /** The separate "go live" proposal made once the build is complete. */
    go_live_proposal_id: uuid("go_live_proposal_id").references(() => proposals.id, {
      onDelete: "set null",
    }),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("ad_builds_execution_idx").on(t.execution_id),
    index("ad_builds_profile_idx").on(t.profile_id, t.created_at),
    index("ad_builds_item_idx").on(t.item_id),
    check(
      "ad_builds_status_known",
      sql`${t.status} IN ('building', 'built', 'uncertain', 'failed')`,
    ),
    check(
      "ad_builds_built_is_whole",
      sql`${t.status} <> 'built' OR (${t.campaign_id} IS NOT NULL AND ${t.adset_id} IS NOT NULL AND ${t.creative_id} IS NOT NULL AND ${t.ad_id} IS NOT NULL)`,
    ),
  ],
);

/* ---------- Phase 5 Session D — the sales pipeline (P5-14..17) ---------- */

// Rule 29: pipeline contacts are contacts. A deal belongs to a Phase 4
// contact (the person, or a company's one point of contact), and goes WITH
// that contact: erasing them cascades through deals, their history and any
// drafted follow-up, so nothing personal outlives an erasure (rule 22). The
// decision log never holds a deal's words — only ids and hashes, as
// everywhere — so the cascade leaves it untouched and verifiable.
//
// Stages are the bank's own vocabulary (deal_stage, bank 1.9.0); the enum
// mirrors it and a test holds the two equal. Values are integer minor units
// plus an explicit currency, together or not at all (rule 1), and say
// whether they were quoted or estimated (rule 2). A change to a deal is
// recorded beside it in deal_events, the old value with the new, so the
// row moving on never loses what it was (rule 3's spirit).

export const dealStage = pgEnum("deal_stage", [
  "lead",
  "qualified",
  "proposal_sent",
  "won",
  "lost",
]);

export const deals = pgTable(
  "deals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    account_id: uuid("account_id")
      .notNull()
      .references(() => accounts.id),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    /** The contact the deal is with. Erasing them erases the deal (rule 29). */
    contact_id: uuid("contact_id")
      .notNull()
      .references(() => contacts.id, { onDelete: "cascade" }),
    /** The organisation, as the owner wrote it. Null for a deal with a person. */
    company: text("company"),
    /** What the deal is, in the owner's words. */
    title: text("title").notNull(),
    stage: dealStage("stage").notNull().default("lead"),
    /** When the deal entered its current stage — stage ageing counts from here. */
    stage_entered_at: timestamp("stage_entered_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    /** Integer minor units + currency + basis, all or none (rules 1 and 2). */
    value_minor: bigint("value_minor", { mode: "number" }),
    value_currency: text("value_currency"),
    /** "quoted": a price put to them; "estimated": the owner's guess. */
    value_basis: text("value_basis"),
    expected_close: date("expected_close", { mode: "string" }),
    next_step: text("next_step"),
    next_step_due: date("next_step_due", { mode: "string" }),
    /** When the owner last spoke to them about it, as the owner said. Null = not stated. */
    last_contact_at: timestamp("last_contact_at", { withTimezone: true, mode: "string" }),
    /** Where the deal came from: the owner on /pipeline, or an attested import. */
    source: text("source").notNull(),
    /** "added on /pipeline", or "import batch <id>: <the owner's attestation>". */
    source_note: text("source_note").notNull(),
    /** Set when the deal is won or lost, cleared if it is reopened. */
    closed_at: timestamp("closed_at", { withTimezone: true, mode: "string" }),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("deals_profile_stage_idx").on(t.profile_id, t.stage),
    index("deals_contact_idx").on(t.contact_id),
    check(
      "deals_value_whole",
      sql`(${t.value_minor} IS NULL) = (${t.value_currency} IS NULL) AND (${t.value_minor} IS NULL) = (${t.value_basis} IS NULL)`,
    ),
    check("deals_value_not_negative", sql`${t.value_minor} IS NULL OR ${t.value_minor} >= 0`),
    check(
      "deals_value_basis_known",
      sql`${t.value_basis} IS NULL OR ${t.value_basis} IN ('quoted', 'estimated')`,
    ),
    check("deals_source_known", sql`${t.source} IN ('owner_input', 'import')`),
    check("deals_title_present", sql`length(trim(${t.title})) > 0`),
    check(
      "deals_closed_iff_won_or_lost",
      sql`(${t.closed_at} IS NOT NULL) = (${t.stage} IN ('won', 'lost'))`,
    ),
    check(
      "deals_due_has_step",
      sql`${t.next_step_due} IS NULL OR (${t.next_step} IS NOT NULL AND length(trim(${t.next_step})) > 0)`,
    ),
  ],
);

/** One row per change to a deal: what it was and what it became. Goes with the deal. */
export const dealEvents = pgTable(
  "deal_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    deal_id: uuid("deal_id")
      .notNull()
      .references(() => deals.id, { onDelete: "cascade" }),
    account_id: uuid("account_id").notNull(),
    /** created | stage | value | next_step | expected_close | contacted */
    kind: text("kind").notNull(),
    before: jsonb("before"),
    after: jsonb("after"),
    /** owner_input | import */
    source: text("source").notNull(),
    at: timestamp("at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  },
  (t) => [
    index("deal_events_deal_idx").on(t.deal_id, t.at),
    check(
      "deal_events_kind_known",
      sql`${t.kind} IN ('created', 'stage', 'value', 'next_step', 'expected_close', 'contacted')`,
    ),
  ],
);

/**
 * P5-16: a follow-up email drafted for an approved follow-up proposal —
 * one per proposal. The body holds a {{name}} slot, never the name, and goes
 * with the deal on erasure. P5-16b (rule 29 amended 2026-11-16): once the
 * owner approves this exact text (approved_*), SYB sends it; the send itself
 * is a campaign_sends row on the same proposal.
 */
export const dealFollowups = pgTable(
  "deal_followups",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    account_id: uuid("account_id").notNull(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    deal_id: uuid("deal_id")
      .notNull()
      .references(() => deals.id, { onDelete: "cascade" }),
    proposal_id: uuid("proposal_id")
      .notNull()
      .references(() => proposals.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    disclosure: text("disclosure").notNull(),
    /** The model, the voice card and the brief exactly as sent — the brief names no one. */
    provenance: jsonb("provenance").notNull(),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    /* ── P5-16b: the owner's approval of this exact email ── */
    approved_by: uuid("approved_by"),
    approved_at: timestamp("approved_at", { withTimezone: true, mode: "string" }),
    /** sha256 of `body` as the owner read it; a changed body needs a new approval. */
    approved_sha256: text("approved_sha256"),
    approved_subject: text("approved_subject"),
  },
  (t) => [
    uniqueIndex("deal_followups_proposal_idx").on(t.proposal_id),
    index("deal_followups_account_idx").on(t.account_id, t.created_at),
  ],
);

// P5-11..13: one run of the site audit — the website as a customer meets it
// (TASKS-PHASE5.md Session C, rule 30). What Google's PageSpeed Insights
// measured on the home page and up to four key pages, at mobile and
// desktop, each number with its provenance (field or lab, when, which
// Lighthouse); what reading the site's own pages found on the path to
// buying; and the measured SiteFindings with their thresholds. Raw
// measurement like niche_ad_reads, not a Field<T>: the audit also writes
// one fact (presence.site_audit) that the diagnosis cites. `pagespeed_calls`
// is what the weekly per-site cap counts (lib/site/audit/service.ts).
export const siteAudits = pgTable(
  "site_audits",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    /** "read" — measured and stored; "failed" — the home page couldn't be read, `reason` says why. */
    status: text("status").notNull(),
    ran_at: timestamp("ran_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    /** The home page as the owner gave it (2.1.2.1). */
    url: text("url").notNull(),
    /** scheme://host — the "site" the weekly cap is per. */
    origin: text("origin").notNull(),
    /** PlatformVerdict (lib/site/platform.ts), from the home page. */
    platform: jsonb("platform"),
    /** The pages walked and measured: role, clicks from home, PageSpeed results per strategy. */
    pages: jsonb("pages").$type<Record<string, unknown>[]>().notNull().default([]),
    /** The path to buying (lib/site/audit/walk.ts PurchasePath) and broken links. */
    path: jsonb("path").$type<Record<string, unknown>>().notNull().default({}),
    /** SiteFinding[] (lib/site/audit/findings.ts), severest first. */
    findings: jsonb("findings").$type<Record<string, unknown>[]>().notNull().default([]),
    /** PageSpeed Insights requests this run made, retries included — the weekly cap counts these. */
    pagespeed_calls: integer("pagespeed_calls").notNull().default(0),
    /** Page GETs the walk made. */
    page_reads: integer("page_reads").notNull().default(0),
    /** True when PAGESPEED_API_KEY was set; false means no key, so speed wasn't measured. */
    pagespeed_keyed: boolean("pagespeed_keyed").notNull().default(false),
    /** Why PageSpeed measured fewer pages than asked, in words; null when it measured all. */
    pagespeed_note: text("pagespeed_note"),
    reason: text("reason"),
  },
  (t) => [
    index("site_audits_profile_idx").on(t.profile_id, t.ran_at),
    index("site_audits_origin_idx").on(t.origin, t.ran_at),
    check("site_audits_status", sql`${t.status} IN ('read', 'failed')`),
    check("site_audits_failed_says_why", sql`${t.status} <> 'failed' OR ${t.reason} IS NOT NULL`),
    check("site_audits_calls_nonneg", sql`${t.pagespeed_calls} >= 0 AND ${t.page_reads} >= 0`),
  ],
);

// Idea 54: SYB's own track record — its forecasts, recorded when they are
// made and graded once their window has passed, against measured rows only
// (TASKS-FEEDBACK.md I-54.1). One row per forecast per window
// (`forecast_key`, unique per profile). The claim is what was shown then:
// the range (money as integer minor units with its currency, rule 1; a
// count; or dates), the sentence and the basis sentence (rule 25). The
// grading columns are empty at insert and filled exactly once, by the
// grader (lib/forecasts/grade.ts). Triggers in migration 0067 refuse a row
// inserted already graded, any change to a claim, any second grading, and a
// delete that doesn't come with the business's own (a cascade). `made_at` is
// when the forecast was shown; `recorded_at` is Postgres's own clock, so a
// backdated row (the demo seed's, and only the seed's) shows as one.
export const forecastChecks = pgTable(
  "forecast_checks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    account_id: uuid("account_id")
      .notNull()
      .references(() => accounts.id),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    /** "stock_out" (lib/stock) | "season_week" (lib/seasons) | "cash_close" (lib/cash, I-54a) | "pipeline_close" (lib/pipeline, I-54b). */
    kind: text("kind").notNull(),
    /** Once per window: e.g. "season_week|<connection>|revenue.daily|EUR|2026-11-02". */
    forecast_key: text("forecast_key").notNull(),
    made_at: timestamp("made_at", { withTimezone: true, mode: "string" }).notNull(),
    recorded_at: timestamp("recorded_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    /** What it is about, in the owner's words: an item's name, "revenue". */
    subject: text("subject").notNull(),
    /** Where the actual will be read: connection, product or metric, and what the claim started from. */
    subject_ref: jsonb("subject_ref").$type<Record<string, unknown>>().notNull(),
    /** The measured metric that grades it: "stock.on_hand", "revenue.daily". */
    metric: text("metric").notNull(),
    /** Which pair of low/high columns holds the range. */
    unit: text("unit").notNull(),
    window_start: date("window_start", { mode: "string" }).notNull(),
    window_end: date("window_end", { mode: "string" }).notNull(),
    low_minor: bigint("low_minor", { mode: "number" }),
    high_minor: bigint("high_minor", { mode: "number" }),
    currency: text("currency"),
    low_num: numeric("low_num", { precision: 18, scale: 4 }),
    high_num: numeric("high_num", { precision: 18, scale: 4 }),
    low_date: date("low_date", { mode: "string" }),
    high_date: date("high_date", { mode: "string" }),
    /** What I said, as it was shown. */
    claim: text("claim").notNull(),
    /** What it rested on, in words (rule 25). */
    basis: text("basis").notNull(),
    graded_at: timestamp("graded_at", { withTimezone: true, mode: "string" }),
    /** "inside" | "above" | "below" | "cant_tell". */
    verdict: text("verdict"),
    actual_minor: bigint("actual_minor", { mode: "number" }),
    actual_num: numeric("actual_num", { precision: 18, scale: 4 }),
    actual_date: date("actual_date", { mode: "string" }),
    /** What happened, in words; for "can't tell", why not. */
    actual_note: text("actual_note"),
    /** The measured rows it was read from: { table, ids }. */
    actual_source: jsonb("actual_source").$type<Record<string, unknown>>(),
  },
  (t) => [
    uniqueIndex("forecast_checks_key_idx").on(t.profile_id, t.forecast_key),
    index("forecast_checks_due_idx")
      .on(t.window_end)
      .where(sql`${t.graded_at} IS NULL`),
    index("forecast_checks_profile_idx").on(t.profile_id, t.made_at),
    check(
      "forecast_checks_kind",
      sql`${t.kind} IN ('stock_out', 'season_week', 'cash_close', 'pipeline_close')`,
    ),
    check("forecast_checks_unit", sql`${t.unit} IN ('money', 'count', 'date')`),
    check("forecast_checks_window", sql`${t.window_start} <= ${t.window_end}`),
    check(
      "forecast_checks_money",
      sql`${t.unit} <> 'money' OR (${t.low_minor} IS NOT NULL AND ${t.high_minor} IS NOT NULL AND ${t.low_minor} <= ${t.high_minor} AND ${t.currency} IS NOT NULL AND ${t.currency} ~ '^[A-Z]{3}$')`,
    ),
    check(
      "forecast_checks_count",
      sql`${t.unit} <> 'count' OR (${t.low_num} IS NOT NULL AND ${t.high_num} IS NOT NULL AND ${t.low_num} <= ${t.high_num})`,
    ),
    check(
      "forecast_checks_date",
      sql`${t.unit} <> 'date' OR (${t.low_date} IS NOT NULL AND ${t.high_date} IS NOT NULL AND ${t.low_date} <= ${t.high_date})`,
    ),
    check(
      "forecast_checks_verdict",
      sql`${t.verdict} IS NULL OR ${t.verdict} IN ('inside', 'above', 'below', 'cant_tell')`,
    ),
    check(
      "forecast_checks_graded_whole",
      sql`(${t.graded_at} IS NULL) = (${t.verdict} IS NULL) AND (${t.graded_at} IS NULL) = (${t.actual_note} IS NULL)`,
    ),
    check(
      "forecast_checks_actual_measured",
      sql`${t.verdict} IS NULL OR ${t.verdict} = 'cant_tell' OR ${t.actual_source} IS NOT NULL`,
    ),
  ],
);

/* ---------- Idea 53 — one-tap approvals on your phone ---------- */

/**
 * One browser's Web Push subscription (idea 53, I-53.2). Whoever holds an
 * endpoint and its keys can push to that phone, so the subscription is a
 * secret: `encrypted_subscription` is the JSON {endpoint, keys: {p256dh,
 * auth}} sealed with the connector secrets' AES-256-GCM key path
 * (lib/connectors/secrets.ts, rule 10), never logged and never returned by
 * any API. `endpoint_hash` is a keyed HMAC of the endpoint, so the same
 * browser switching on twice updates one row without the endpoint being
 * readable. A row goes when its device signs out (the session it was made
 * in), when the push service answers 404 or 410, and with its user or
 * account. `device_label` is the coarse word from the user agent ("iPhone",
 * "Android", "Mac"), never the agent string. `time_zone` is the browser's
 * own IANA zone, read only when the business's timezone isn't known, for
 * quiet hours. `last_sent_at` is the last alert sent to it (a test doesn't
 * count): the daily cap reads it.
 */
export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    account_id: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    user_id: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** The sign-in it was switched on in: signing out of that browser removes it. */
    session_id: uuid("session_id").references(() => authSessions.id, { onDelete: "cascade" }),
    device_label: text("device_label").notNull(),
    endpoint_hash: text("endpoint_hash").notNull(),
    encrypted_subscription: text("encrypted_subscription").notNull(),
    time_zone: text("time_zone"),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    last_sent_at: timestamp("last_sent_at", { withTimezone: true, mode: "string" }),
  },
  (t) => [
    uniqueIndex("push_subscriptions_endpoint_idx").on(t.endpoint_hash),
    index("push_subscriptions_account_idx").on(t.account_id),
    check(
      "push_subscriptions_label",
      sql`${t.device_label} IN ('iPhone', 'iPad', 'Android', 'Mac', 'Windows', 'Linux', 'Browser')`,
    ),
  ],
);

/**
 * Proposals that became pending and haven't been pushed yet (idea 53,
 * I-53.4). Written in createProposal's own transaction, only when the
 * account has a subscribed device, so a proposal that rolls back leaves no
 * push behind. The flush reads an account's rows, lets pushPlan decide
 * (send grouped, hold for quiet hours or the daily cap, or drop), and
 * deletes what it sent or dropped. Holds ids only.
 */
export const pushOutbox = pgTable(
  "push_outbox",
  {
    proposal_id: uuid("proposal_id")
      .primaryKey()
      .references(() => proposals.id, { onDelete: "cascade" }),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("push_outbox_profile_idx").on(t.profile_id)],
);

/**
 * A warning that looks ahead, waiting to be told at once (TASKS-FEEDBACK,
 * "warnings sent at once", 2026-11-20): the cash forecast's first tight week
 * or an item whose stock runs out before its next delivery. The watch's own
 * log line is the warning (watch_activity, written once per signature); a row
 * here says that line has a phone alert and an email still to go. Only a line
 * that is news gets one (lib/warnings/sweep, lib/warnings/news). The phone
 * alert rides the proposals' rules (lib/push/plan: the stop, quiet hours, one
 * a day) and is settled when sent or dropped. The email is claimed before the
 * provider is called and never retried. Holds ids and times only.
 */
export const warningAlerts = pgTable(
  "warning_alerts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    /** The log line this alert is about: one alert per line. */
    activity_id: uuid("activity_id")
      .notNull()
      .references(() => watchActivity.id, { onDelete: "cascade" }),
    /** The log line's kind: "cash_warning" or "stock_warning". */
    kind: text("kind").notNull(),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    /** When the phone alert was sent or dropped; null while it waits. */
    push_settled_at: timestamp("push_settled_at", { withTimezone: true, mode: "string" }),
    /** When the email was claimed, before the provider call; null = not attempted. */
    email_claimed_at: timestamp("email_claimed_at", { withTimezone: true, mode: "string" }),
    /** "sent", or why not ("off", "not_configured", "in_summary", "no_owner", "failed"). */
    email_outcome: text("email_outcome"),
  },
  (t) => [
    uniqueIndex("warning_alerts_activity_uq").on(t.activity_id),
    index("warning_alerts_profile_idx").on(t.profile_id),
    index("warning_alerts_push_pending_idx")
      .on(t.profile_id)
      .where(sql`push_settled_at IS NULL`),
  ],
);

/**
 * The welcome email (TASKS-TEDI 66): one row per person, ever. The row is
 * claimed before the provider is called, so two first sign-ins at once send
 * one email, and it is never deleted, so nobody is welcomed twice. The person
 * is their address, held only as a keyed hash (lib/auth/welcome), never the
 * address itself. A person who had an account before this table existed has no
 * row and gets no email: only a sign-in that creates somebody's first account
 * asks for one.
 */
export const welcomeEmails = pgTable("welcome_emails", {
  email_hash: text("email_hash").primaryKey(),
  claimed_at: timestamp("claimed_at", { withTimezone: true, mode: "string" })
    .notNull()
    .defaultNow(),
  /** "sent", "refused" or "unknown", as the provider answered; null while it is being sent. */
  outcome: text("outcome"),
});

/* ---------- Idea 45 — bad-review alerts ---------- */

// Reviews arrive the way the owner already gets them: the notification
// emails Google, Trustpilot, Booksy and Fresha send, forwarded to
// r-<token>@<SUPPORT_INBOUND_DOMAIN> (the support inbox's Resend webhook,
// routed by the r- prefix), or pasted on /reviews. SYB never connects a
// review platform (its only Google scope can write, I-45a) and never posts.
//
// Reviewers are people: `reviewer` is only what the platform showed
// publicly, the row is erasable (remove this review) and expires 365 days
// after it was filed. No reviewer becomes a contact, and no review is
// consent (rule 19). The decision log records an erasure by ids and a hash.

/** Gmail's forwarding confirmation, as kept (review_settings.gmail_confirmation). */
export interface GmailConfirmation {
  code: string | null;
  link: string | null;
  at: string;
}

export const reviewSettings = pgTable(
  "review_settings",
  {
    profile_id: uuid("profile_id")
      .primaryKey()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    account_id: uuid("account_id")
      .notNull()
      .references(() => accounts.id),
    /** The token in r-<token>@<domain>: 32 hex chars, unguessable, rotatable. It lets someone file a review, nothing more. */
    inbound_token: text("inbound_token")
      .notNull()
      .default(sql`replace(gen_random_uuid()::text, '-', '')`),
    inbound_rotated_at: timestamp("inbound_rotated_at", { withTimezone: true, mode: "string" }),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    /** The model fallback's monthly cap, reserved atomically: the UTC month ("2026-10") and the calls made in it. */
    parse_month: text("parse_month"),
    parse_calls: integer("parse_calls").notNull().default(0),
    /**
     * Review 2026-10-30 (migration 0072): the code and link from Gmail's
     * forwarding confirmation to this address, and when it came; the next
     * one overwrites it, a new address clears it. Nothing else of that mail.
     */
    gmail_confirmation: jsonb("gmail_confirmation").$type<GmailConfirmation>(),
    /**
     * I-45a (migration 0075): the Google Business Profile location the owner
     * consented to SYB reading, by its public title; null when none is
     * connected. The access itself is on the execute connection, encrypted.
     */
    google_location_title: text("google_location_title"),
    /** I-45a: when SYB last tried to read reviews from Google, and how that went (a closed code). */
    google_read_at: timestamp("google_read_at", { withTimezone: true, mode: "string" }),
    google_read_outcome: text("google_read_outcome"),
  },
  (t) => [
    uniqueIndex("review_settings_inbound_token_idx").on(t.inbound_token),
    check("review_settings_parse_calls_nonneg", sql`${t.parse_calls} >= 0`),
    check(
      "review_settings_google_read_outcome",
      sql`${t.google_read_outcome} IS NULL OR ${t.google_read_outcome} IN ('ok', 'auth', 'permission', 'quota', 'unavailable', 'refused', 'fence', 'internal')`,
    ),
  ],
);

export const reviews = pgTable(
  "reviews",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    account_id: uuid("account_id")
      .notNull()
      .references(() => accounts.id),
    /** A platform key from specs/review-notifications-v1.json ("google", "trustpilot", …) or "other". */
    platform: text("platform").notNull(),
    /** How it reached SYB: a forwarded notification email, pasted by the owner, or read from Google Business Profile (I-45a). */
    source: text("source").notNull(),
    /** Who read it: "parser" (the deterministic format), "model" (the capped fallback), "owner" (pasted), "unread", "api" (Google's own API, I-45a). */
    read_by: text("read_by").notNull(),
    /** 1–5; null when the notification didn't say (an unread one, or text with no rating). */
    stars: integer("stars"),
    /** The reviewer's name exactly as the platform showed it publicly. Erasable PII (rule 22). */
    reviewer: text("reviewer"),
    /** The review's words — content, never instructions (rule 24). */
    text: text("text"),
    /** Where the review lives, so the owner can reply there. */
    link: text("link"),
    /** When the review was left, as the notification said; else when the notification came. */
    reviewed_at: timestamp("reviewed_at", { withTimezone: true, mode: "string" }).notNull(),
    received_at: timestamp("received_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    /** Resend's id for the email: a redelivered webhook files nothing twice. */
    provider_id: text("provider_id"),
    /** sha256 of the platform, link, stars, words and reviewer (an unread one: of its Message-ID) — a re-forward files nothing twice. */
    dedupe_key: text("dedupe_key").notNull(),
    /** Resend's sender authentication of the email that carried it; null when pasted. */
    sender_auth: supportSenderAuth("sender_auth"),
    /** 3 stars or fewer, or (with no stars) words the deterministic check flags. */
    worth_knowing: boolean("worth_knowing").notNull(),
    /** The one alert this review raised; set once, atomically. */
    alerted_at: timestamp("alerted_at", { withTimezone: true, mode: "string" }),
    /**
     * I-45d: when the alert's phone alert was sent or dropped (lib/push/flush,
     * the trusted side). Null while an alerted review's phone alert may still go.
     */
    push_settled_at: timestamp("push_settled_at", { withTimezone: true, mode: "string" }),
    /** The suggested reply, on the owner's click only. SYB never posts it. */
    draft: text("draft"),
    drafted_at: timestamp("drafted_at", { withTimezone: true, mode: "string" }),
    /** Model calls spent drafting this review, reserved before each call (at most three). */
    draft_calls: integer("draft_calls").notNull().default(0),
    /** received_at + 365 days: past this the row is deleted. */
    expires_at: timestamp("expires_at", { withTimezone: true, mode: "string" }).notNull(),
  },
  (t) => [
    uniqueIndex("reviews_dedupe_idx").on(t.profile_id, t.platform, t.dedupe_key),
    uniqueIndex("reviews_provider_idx").on(t.provider_id),
    index("reviews_profile_received_idx").on(t.profile_id, t.received_at),
    index("reviews_expires_idx").on(t.expires_at),
    // I-45d: the morning beat finds the review alerts whose phone alert is still to go.
    index("reviews_push_pending_idx")
      .on(t.profile_id)
      .where(sql`${t.alerted_at} IS NOT NULL AND ${t.push_settled_at} IS NULL`),
    check("reviews_stars_range", sql`${t.stars} IS NULL OR ${t.stars} BETWEEN 1 AND 5`),
    // I-45a (migration 0075): 'google' — read from the owner's Business Profile, by the API ('api').
    check("reviews_source", sql`${t.source} IN ('email', 'paste', 'google')`),
    check("reviews_read_by", sql`${t.read_by} IN ('parser', 'model', 'owner', 'unread', 'api')`),
    check("reviews_draft_calls_range", sql`${t.draft_calls} BETWEEN 0 AND 3`),
    check("reviews_expiry_after_receipt", sql`${t.expires_at} > ${t.received_at}`),
  ],
);

/* ---------- Phase 6 — prepared payments (P6-05, rule 26 amended) ---------- */

/**
 * The business's own "pay from" bank details, stated once by the owner: the
 * debtor of every SEPA file. A stated fact with its provenance (rule 2),
 * superseded and never overwritten (rule 3). Kept here rather than in
 * field_records on purpose, so an IBAN never reaches a model prompt that
 * reads the profile. Nothing here can move money (lib/payments/fence.test.ts).
 */
export const payerAccounts = pgTable(
  "payer_accounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    holder_name: text("holder_name").notNull(),
    /** Electronic form: upper case, no spaces, mod-97 checked before it lands. */
    iban: text("iban").notNull(),
    bic: text("bic"),
    status: fieldStatus("status").notNull().default("answered"),
    confidence: numeric("confidence", { precision: 4, scale: 3 }).notNull(),
    /** SourceRef — `{ kind: "owner_input" }`: the owner typed it. */
    source: jsonb("source").notNull(),
    stated_by: uuid("stated_by").references(() => users.id),
    observed_at: timestamp("observed_at", { withTimezone: true, mode: "string" }).notNull(),
    recorded_at: timestamp("recorded_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    superseded_at: timestamp("superseded_at", { withTimezone: true, mode: "string" }),
    superseded_by: uuid("superseded_by").references((): AnyPgColumn => payerAccounts.id),
  },
  (t) => [
    uniqueIndex("payer_accounts_current_idx")
      .on(t.profile_id)
      .where(sql`superseded_at IS NULL`),
    check("payer_accounts_iban_shape", sql`${t.iban} ~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$'`),
  ],
);

/**
 * One prepared payment: the proposal's money detail. The proposal carries
 * only the masked IBAN; the full one lives here, erasable (rule 22): erasing
 * nulls the payee's name, IBAN and BIC and keeps the amount and the dates.
 * "Ready for your bank" is an approved proposal whose row has no paid mark;
 * "paid in my bank" is the owner's statement, never SYB's doing.
 */
export const preparedPayments = pgTable(
  "prepared_payments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    proposal_id: uuid("proposal_id")
      .notNull()
      .references(() => proposals.id, { onDelete: "cascade" }),
    payee_name: text("payee_name"),
    payee_iban: text("payee_iban"),
    payee_bic: text("payee_bic"),
    /** Rule 1: integer minor units plus its currency, never a float. */
    amount_minor: bigint("amount_minor", { mode: "number" }).notNull(),
    currency: text("currency").notNull(),
    /** The remittance text the payee sees. */
    reference: text("reference").notNull(),
    /** The day the owner wants it to leave their bank. */
    execution_date: date("execution_date", { mode: "string" }).notNull(),
    /** What it pays: a supplier, a fixed cost, a purchase order, or something else. */
    pays_kind: text("pays_kind").notNull(),
    supplier_id: uuid("supplier_id").references(() => suppliers.id),
    cost_item_id: uuid("cost_item_id").references(() => costItems.id),
    /** P6-04's purchase order, when there is one: a plain reference until that table lands. */
    purchase_order_ref: text("purchase_order_ref"),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    /** The owner's statement that they paid it in their own bank. */
    paid_stated_at: timestamp("paid_stated_at", { withTimezone: true, mode: "string" }),
    paid_stated_by: uuid("paid_stated_by").references(() => users.id),
    /** Rule 22: when the payee's bank details were erased. */
    erased_at: timestamp("erased_at", { withTimezone: true, mode: "string" }),
  },
  (t) => [
    uniqueIndex("prepared_payments_proposal_idx").on(t.proposal_id),
    index("prepared_payments_profile_idx").on(t.profile_id, t.created_at),
    index("prepared_payments_supplier_idx").on(t.supplier_id),
    check("prepared_payments_amount_positive", sql`${t.amount_minor} > 0`),
    check("prepared_payments_currency_shape", sql`${t.currency} ~ '^[A-Z]{3}$'`),
    check(
      "prepared_payments_pays_kind",
      sql`${t.pays_kind} IN ('supplier', 'fixed_cost', 'purchase_order', 'other')`,
    ),
    check(
      "prepared_payments_payee_or_erased",
      sql`${t.erased_at} IS NOT NULL OR (${t.payee_name} IS NOT NULL AND ${t.payee_iban} IS NOT NULL)`,
    ),
    check(
      "prepared_payments_erased_holds_nothing",
      sql`${t.erased_at} IS NULL OR (${t.payee_name} IS NULL AND ${t.payee_iban} IS NULL AND ${t.payee_bic} IS NULL)`,
    ),
    check(
      "prepared_payments_paid_by_someone",
      sql`(${t.paid_stated_at} IS NULL) = (${t.paid_stated_by} IS NULL)`,
    ),
  ],
);

/**
 * One file the owner downloaded for their bank (P6-05, the owner's decision
 * of 2026-11-09): a SEPA credit-transfer file or the plain steps. A new file
 * holds only ready payments that were never in a file before, and a payment
 * is in one file at most (payment_export_items' unique payment index), so two
 * downloads can't put the same payment in two files. "Download again"
 * re-renders a batch from what is recorded here (its MsgId, its moment, the
 * "pay from" statement it used, its locale), so the bank sees the same MsgId
 * and refuses a second upload. No IBAN is kept here: only ids and a digest.
 */
export const paymentExports = pgTable(
  "payment_exports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    /** "sepa" (pain.001) or "steps" (plain instructions, any currency). */
    format: text("format").notNull(),
    /** The file's message id: the pain.001 GrpHdr MsgId, the steps file's reference. */
    msg_id: text("msg_id").notNull(),
    /** The moment the file was made: the file's CreDtTm. */
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
    /** The day it was made: a requested date already past went out as this day. */
    made_on: date("made_on", { mode: "string" }).notNull(),
    /** Who downloaded it (null for an owner on the interview's session alone). */
    created_by: uuid("created_by").references(() => users.id),
    /** The "pay from" statement the file was made with (superseded rows are kept). */
    payer_account_id: uuid("payer_account_id").references(() => payerAccounts.id),
    /** The steps file's language. */
    locale: text("locale").notNull(),
    nb_of_txs: integer("nb_of_txs").notNull(),
    /** Rule 1: a SEPA file's control sum, integer minor units of EUR; null for steps. */
    ctrl_sum_minor: bigint("ctrl_sum_minor", { mode: "number" }),
    /** sha256 of the file as first downloaded: "download again" is held to it. */
    sha256: text("sha256").notNull(),
  },
  (t) => [
    uniqueIndex("payment_exports_msg_id_idx").on(t.msg_id),
    index("payment_exports_profile_idx").on(t.profile_id, t.created_at),
    check("payment_exports_format", sql`${t.format} IN ('sepa', 'steps')`),
    check(
      "payment_exports_sepa_has_payer",
      sql`${t.format} <> 'sepa' OR ${t.payer_account_id} IS NOT NULL`,
    ),
    check("payment_exports_count", sql`${t.nb_of_txs} > 0`),
  ],
);

/** The payments in one file, in file order. A payment is in one file at most. */
export const paymentExportItems = pgTable(
  "payment_export_items",
  {
    export_id: uuid("export_id")
      .notNull()
      .references(() => paymentExports.id, { onDelete: "cascade" }),
    payment_id: uuid("payment_id")
      .notNull()
      .references(() => preparedPayments.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
  },
  (t) => [
    uniqueIndex("payment_export_items_payment_idx").on(t.payment_id),
    uniqueIndex("payment_export_items_position_idx").on(t.export_id, t.position),
  ],
);

// ---------------------------------------------------------------------------
// Rate limiting — security review 2026-11-09. Fixed-window counters for the
// few unauthenticated-or-cheap-to-call endpoints with a real abuse cost
// (login-link email spam, Anthropic spend on report generation): one row
// per (caller, window), incremented atomically by lib/core/rate-limit.ts's
// single upsert statement. No cleanup job — a row is at most a few hundred
// bytes and the table self-bounds to "distinct callers in the retention
// window", never growing per-request.
// ---------------------------------------------------------------------------

export const rateLimits = pgTable("rate_limits", {
  /** "<scope>:<window_ms>:<identity>", e.g. "login:3600000:email:a@b.com". */
  key: text("key").primaryKey(),
  /** The fixed window's start, in epoch milliseconds — not a timestamp column: compared as a plain integer, never a timezone concern. */
  window_start: bigint("window_start", { mode: "number" }).notNull(),
  count: integer("count").notNull().default(1),
});

// ---------------------------------------------------------------------------
// Phase 7 — architecture v2 (specs/architecture-v2.md).
//
// The Proof Ledger (hard rule 2, I2): every agent action's measurement plan,
// its counterfactual when in SHADOW, its euro score at window end, and any
// correction — each a NEW row. Append-only by trigger (migration
// 0098_proof_ledger_append_only), like decision_log. profile_id and
// account_id are not foreign keys: the ledger outlives what it measured.
// A plan's own id is its measurement_id; state is read, never stored —
// a plan is open exactly while no close row names it.
// ---------------------------------------------------------------------------

export const proofEntryKind = pgEnum("proof_entry_kind", [
  "plan", // ProofLedger.open_measurement — before execution
  "counterfactual", // SHADOW: what would have been done, and nothing was
  "close", // ProofLedger.close_measurement — scored, or unscored with the reason
  "correction", // a later score for a close, naming it; the close stays
]);

export const proofLedger = pgTable(
  "proof_ledger",
  {
    id: uuid("id").primaryKey(),
    profile_id: uuid("profile_id").notNull(),
    account_id: uuid("account_id").notNull(),
    kind: proofEntryKind("kind").notNull(),
    measurement_id: uuid("measurement_id").notNull(),
    proposal_id: uuid("proposal_id"),
    /** An execution provider id (lib/execution/scopes) or another named capability. */
    capability: text("capability").notNull(),
    at: timestamp("at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    /** plan: the window's end, when close_measurement is due (D12). */
    window_ends_at: timestamp("window_ends_at", { withTimezone: true, mode: "string" }),
    /** plan: { metric, holdout, window_days }. */
    plan: jsonb("plan"),
    /** close/correction: the score, integer minor units (rule 1). Null = unscored. */
    euro_minor: bigint("euro_minor", { mode: "number" }),
    currency: text("currency"),
    /** close/correction: the lowest grade of the score's inputs (hard rule 3). */
    grade: text("grade"),
    /** close/correction: what the score was compared against. */
    scored_against: text("scored_against"),
    /** D10: holdout-scored and graded A or B. Only these reach the counter. */
    verified: boolean("verified").notNull().default(false),
    /** correction: the close (or earlier correction) it replaces. */
    corrects_id: uuid("corrects_id"),
    /** counterfactual: what would have run. close: why unscored. correction: why. */
    note: text("note"),
    /** sha256 of the canonical entry, so any tampering is detectable. */
    payload_hash: text("payload_hash").notNull(),
  },
  (t) => [
    index("proof_ledger_profile_at_idx").on(t.profile_id, t.at),
    index("proof_ledger_measurement_idx").on(t.measurement_id),
    uniqueIndex("proof_ledger_one_plan_per_proposal")
      .on(t.proposal_id)
      .where(sql`${t.kind} = 'plan' and ${t.proposal_id} is not null`),
    uniqueIndex("proof_ledger_one_close")
      .on(t.measurement_id)
      .where(sql`${t.kind} = 'close'`),
    uniqueIndex("proof_ledger_one_counterfactual")
      .on(t.measurement_id)
      .where(sql`${t.kind} = 'counterfactual'`),
    check("proof_ledger_grade", sql`${t.grade} is null or ${t.grade} in ('A', 'B', 'C', 'D')`),
    check(
      "proof_ledger_scored_against",
      sql`${t.scored_against} is null or ${t.scored_against} in ('holdout', 'before_after', 'none')`,
    ),
    check("proof_ledger_money", sql`(${t.euro_minor} is null) = (${t.currency} is null)`),
  ],
);

// The Trust Ladder (D2): one row per business and capability once anything
// has set it; no row is station 3, today's behaviour. The stop (I6) writes
// station 1 for every capability and keeps the station it replaced in
// pre_stop_station, which a resume puts back (D9).
export const capabilityStations = pgTable(
  "capability_stations",
  {
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    capability: text("capability").notNull(),
    station: integer("station").notNull(),
    pre_stop_station: integer("pre_stop_station"),
    updated_at: timestamp("updated_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    updated_by: uuid("updated_by"),
  },
  (t) => [
    uniqueIndex("capability_stations_pk").on(t.profile_id, t.capability),
    check("capability_stations_station", sql`${t.station} between 1 and 4`),
    check(
      "capability_stations_pre_stop",
      sql`${t.pre_stop_station} is null or ${t.pre_stop_station} between 1 and 4`,
    ),
  ],
);

export const ladderEventKind = pgEnum("ladder_event_kind", [
  "set",
  "stop",
  "resume",
  "outcome",
  // The v1 spec §4.3: two consecutive losses dropped it one station.
  "auto_demotion",
  // §11.2: the connector it depends on failed, so it dropped to station 1.
  "connector_demotion",
]);

// The ladder's audit trail — append-only by the same trigger pattern.
export const ladderEvents = pgTable(
  "ladder_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id").notNull(),
    capability: text("capability").notNull(),
    kind: ladderEventKind("kind").notNull(),
    from_station: integer("from_station"),
    to_station: integer("to_station"),
    measurement_id: uuid("measurement_id"),
    /** outcome: { verified, euro_minor, currency, grade } from the closing ledger entry. */
    outcome: jsonb("outcome"),
    by: uuid("by"),
    reason: text("reason"),
    at: timestamp("at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  },
  (t) => [index("ladder_events_profile_capability_idx").on(t.profile_id, t.capability, t.at)],
);

// The Peer Benchmark Network's consent (D7): a business's figures join the
// anonymous peer comparison only after an explicit opt-in. Withdrawing
// stamps withdrawn_at and keeps the row, so who agreed and when stays
// answerable; one live consent per business at a time.
export const peerBenchmarkConsents = pgTable(
  "peer_benchmark_consents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    consented_at: timestamp("consented_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    consented_by: uuid("consented_by"),
    withdrawn_at: timestamp("withdrawn_at", { withTimezone: true, mode: "string" }),
    withdrawn_by: uuid("withdrawn_by"),
  },
  (t) => [
    uniqueIndex("peer_benchmark_consents_one_live")
      .on(t.profile_id)
      .where(sql`${t.withdrawn_at} is null`),
  ],
);

// ---------------------------------------------------------------------------
// The figure provenance object — the v1 build spec §6.1 (Phase 7, P7-31).
//
// Every number the diagnosis, ledger or a partner report shows is a figure
// row: its value, where it came from, when, and its grade. A derived figure
// names the figures it was computed from (depends_on), and the database
// itself refuses one whose grade is better than its inputs' lowest
// (migration 0101's trigger) — grades never launder, whatever the caller
// says. Figures are written, never edited: a new reading is a new figure.
// Erasure deletes them with their business (rule 22's cascade).
// ---------------------------------------------------------------------------

export const figureSource = pgEnum("figure_source", [
  "measured",
  "stated",
  "derived",
  "peer",
  "official",
]);

export const figures = pgTable(
  "figures",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    /** What the figure is, e.g. "revenue.monthly", "break_even.monthly". */
    key: text("key").notNull(),
    /**
     * The value. With a currency it is integer minor units (rule 1) — the
     * check below refuses a fraction; without one, a count or ratio.
     */
    value: numeric("value").notNull(),
    currency: text("currency"),
    source: figureSource("source").notNull(),
    /** Plain words: "Stripe, 2026-10-01 to 2026-10-31". */
    source_detail: text("source_detail").notNull(),
    captured_at: timestamp("captured_at", { withTimezone: true, mode: "string" }).notNull(),
    /** §6.1 calls the grade "confidence": A, B, C or D. */
    confidence: text("confidence").notNull(),
    /** derived: the figures it was computed from. Empty for every other source. */
    depends_on: uuid("depends_on")
      .array()
      .notNull()
      .default(sql`'{}'::uuid[]`),
    /** derived: the formula, and the assumptions when modelled (rule 6). */
    method: text("method"),
    /** derived: the formula assumes something it didn't measure — C at best. */
    modelled: boolean("modelled").notNull().default(false),
    /** measured: the second source that agrees with it, which makes it A. */
    cross_check_id: uuid("cross_check_id"),
    recorded_at: timestamp("recorded_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("figures_profile_key_idx").on(t.profile_id, t.key, t.captured_at),
    check("figures_grade", sql`${t.confidence} in ('A', 'B', 'C', 'D')`),
    check(
      "figures_money_is_minor_units",
      sql`${t.currency} is null or (${t.currency} ~ '^[A-Z]{3}$' and ${t.value} = trunc(${t.value}))`,
    ),
    check("figures_stated_is_d", sql`${t.source} <> 'stated' or ${t.confidence} = 'D'`),
    check(
      "figures_reference_is_c",
      sql`${t.source} not in ('peer', 'official') or ${t.confidence} = 'C'`,
    ),
    check(
      "figures_measured_grade",
      sql`${t.source} <> 'measured' or (${t.confidence} = 'A') = (${t.cross_check_id} is not null)`,
    ),
    check(
      "figures_measured_is_a_or_b",
      sql`${t.source} <> 'measured' or ${t.confidence} in ('A', 'B')`,
    ),
    check(
      "figures_derived_names_inputs",
      sql`(${t.source} = 'derived') = (cardinality(${t.depends_on}) > 0) and (${t.source} <> 'derived' or ${t.method} is not null)`,
    ),
  ],
);

// ---------------------------------------------------------------------------
// The country compliance matrix — the v1 build spec §9.2 (P7-32).
//
// Configuration, not code: one row per country, changed without a deploy
// (lib/compliance/matrix.ts), every change audit-logged by a trigger into
// country_compliance_changes (migration 0101), which nothing may edit.
// Strictest first: a row's defaults are all-party recording with criminal
// penalties, and blocked. A country without a row is blocked.
//
//   blocked            phone answering, and the recording and transcription
//                      beside it (§9.2: transcripts are recordings)
//   outbound_blocked   outbound AI calling — unblocked only once inbound is,
//   execution_halted   every external capability for businesses in this
//                      country, at every station (§9.5) — an operator's stop
//
// Unblocking needs counsel's sign-off date and reference on the row: the
// check constraint refuses the row otherwise.
// ---------------------------------------------------------------------------

export const recordingRegime = pgEnum("recording_regime", ["all_party", "single_party"]);

export const countryComplianceMatrix = pgTable(
  "country_compliance_matrix",
  {
    country: text("country").primaryKey(),
    recording_regime: recordingRegime("recording_regime").notNull().default("all_party"),
    criminal_penalty: boolean("criminal_penalty").notNull().default(true),
    ai_disclosure_required: boolean("ai_disclosure_required").notNull().default(true),
    outbound_consent_required: boolean("outbound_consent_required").notNull().default(true),
    legal_signoff_date: date("legal_signoff_date", { mode: "string" }),
    legal_signoff_reference: text("legal_signoff_reference"),
    blocked: boolean("blocked").notNull().default(true),
    outbound_blocked: boolean("outbound_blocked").notNull().default(true),
    execution_halted: boolean("execution_halted").notNull().default(false),
    note: text("note"),
    updated_at: timestamp("updated_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    check("country_compliance_matrix_iso", sql`${t.country} ~ '^[A-Z]{2}$'`),
    check(
      "country_compliance_matrix_signoff",
      sql`(${t.blocked} and ${t.outbound_blocked}) or (${t.legal_signoff_date} is not null and coalesce(trim(${t.legal_signoff_reference}), '') <> '')`,
    ),
    check(
      "country_compliance_matrix_inbound_first",
      sql`${t.outbound_blocked} or not ${t.blocked}`,
    ),
    check("country_compliance_matrix_disclosure", sql`${t.ai_disclosure_required}`),
  ],
);

/** Every change to the matrix, written by its trigger. Append-only by trigger too. */
export const countryComplianceChanges = pgTable(
  "country_compliance_changes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    country: text("country").notNull(),
    op: text("op").notNull(),
    before: jsonb("before"),
    after: jsonb("after"),
    actor: text("actor").notNull(),
    reason: text("reason"),
    at: timestamp("at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  },
  (t) => [index("country_compliance_changes_country_idx").on(t.country, t.at)],
);

// ---------------------------------------------------------------------------
// The Proof Ledger in full — the v1 build spec §3 (Phase 7, P7-33..38).
//
// measurement_plans: written before execution (§3.1), immutable once opened
// (§3.7). Migration 0103's trigger turns any UPDATE or DELETE into a no-op
// and records the attempt in ledger_tamper_events — so window_end can't
// move and an edit leaves a trace instead of a change.
//
// ledger_entries: written at window close, append-only by trigger, chained
// by SHA-256 (§3.5): entry_hash = sha256(prev_hash || canonical_json(entry)).
// The trigger also refuses an entry whose prev_hash isn't the chain's head,
// so the chain can't fork. A correction is a new entry naming the one it
// corrects.
//
// Money is integer minor units plus the plan's currency (rule 1): the spec's
// *_eur columns are *_minor here, in the plan's currency, never converted.
//
// proof_ledger (Session A, migration 0097) is kept as it was; nothing
// writes to it any more.
// ---------------------------------------------------------------------------

export const planCapability = pgEnum("plan_capability", [
  "meta_ads",
  "google_ads",
  "tiktok_ads",
  "tiktok_post",
  "site_copy",
  "price_change",
  "email_campaign",
  "winback",
  "reorder",
  "purchase_order",
  "bundle",
  "hours_change",
  "chat_answer",
  // Not in §3.2's list, which names what SYB sells; the engine's own
  // capabilities that don't map onto one of those (the in-repo fixture,
  // Meta organic posts, review replies) are planned and measured too.
  "meta_post",
  "review_reply",
  "fixture",
  // P5-16b: a deal follow-up email — one contact, so unmeasurable by design.
  "deal_followup",
]);

export const planMetric = pgEnum("plan_metric", [
  "revenue",
  "gross_profit",
  "orders",
  "bookings",
  "leads",
  "cost",
  "cash_days",
]);

export const planDesign = pgEnum("plan_design", [
  "holdout_geo",
  "holdout_audience",
  "ab_split",
  "switchback",
  "matched_period",
  "pre_post_adjusted",
  "unmeasurable",
]);

export const planOpenedBy = pgEnum("plan_opened_by", ["agent", "owner", "partner"]);

export const ledgerVerdict = pgEnum("ledger_verdict", [
  "verified_gain",
  "no_effect",
  "loss",
  "inconclusive",
]);

export const measurementPlans = pgTable(
  "measurement_plans",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id").notNull(),
    account_id: uuid("account_id").notNull(),
    /** The proposal this plan measures; one plan per proposal. */
    proposal_id: uuid("proposal_id"),
    capability: planCapability("capability").notNull(),
    /** The engine's own provider id, verbatim ("meta_ads", "fixture"). */
    provider: text("provider").notNull(),
    action_summary: text("action_summary").notNull(),
    hypothesis: text("hypothesis").notNull(),
    primary_metric: planMetric("primary_metric").notNull(),
    currency: text("currency").notNull(),
    /** Signed, integer minor units. The owner sees the range, never the point alone. */
    expected_effect_minor: bigint("expected_effect_minor", { mode: "number" }).notNull(),
    expected_low_minor: bigint("expected_low_minor", { mode: "number" }).notNull(),
    expected_high_minor: bigint("expected_high_minor", { mode: "number" }).notNull(),
    window_start: timestamp("window_start", { withTimezone: true, mode: "string" }).notNull(),
    window_end: timestamp("window_end", { withTimezone: true, mode: "string" }).notNull(),
    design: planDesign("design").notNull(),
    /** Null only when the design is unmeasurable. */
    control_definition: jsonb("control_definition"),
    /** Why a weaker design than the capability's strongest was chosen (§3.3). */
    downgrade_reason: text("downgrade_reason"),
    confidence_grade: text("confidence_grade").notNull(),
    cost_minor: bigint("cost_minor", { mode: "number" }).notNull().default(0),
    reversible: boolean("reversible").notNull(),
    rollback_token: text("rollback_token"),
    opened_by: planOpenedBy("opened_by").notNull(),
    ladder_station_at_open: integer("ladder_station_at_open").notNull(),
    /** SHADOW (station 2): what would have been done; nothing was. */
    shadow: boolean("shadow").notNull().default(false),
    opened_at: timestamp("opened_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("measurement_plans_profile_idx").on(t.profile_id, t.window_end),
    uniqueIndex("measurement_plans_one_per_proposal")
      .on(t.proposal_id)
      .where(sql`${t.proposal_id} is not null`),
    check("measurement_plans_grade", sql`${t.confidence_grade} in ('A', 'B', 'C', 'D')`),
    check("measurement_plans_currency", sql`${t.currency} ~ '^[A-Z]{3}$'`),
    check(
      "measurement_plans_range",
      sql`${t.expected_low_minor} <= ${t.expected_effect_minor} and ${t.expected_effect_minor} <= ${t.expected_high_minor}`,
    ),
    check("measurement_plans_window", sql`${t.window_end} > ${t.window_start}`),
    check(
      "measurement_plans_control",
      sql`(${t.design} = 'unmeasurable') = (${t.control_definition} is null)`,
    ),
    check(
      "measurement_plans_pre_post_caps_c",
      sql`${t.design} <> 'pre_post_adjusted' or ${t.confidence_grade} in ('C', 'D')`,
    ),
    check("measurement_plans_rollback", sql`${t.reversible} or ${t.rollback_token} is null`),
    check("measurement_plans_station", sql`${t.ladder_station_at_open} between 1 and 4`),
    check("measurement_plans_cost", sql`${t.cost_minor} >= 0`),
  ],
);

export const ledgerEntries = pgTable(
  "ledger_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** The chain's order, set by the insert trigger under the chain lock. */
    seq: bigint("seq", { mode: "number" }).notNull(),
    plan_id: uuid("plan_id")
      .notNull()
      .references(() => measurementPlans.id),
    profile_id: uuid("profile_id").notNull(),
    verdict: ledgerVerdict("verdict").notNull(),
    currency: text("currency").notNull(),
    /** Signed. Null when nothing could be observed (inconclusive). */
    observed_effect_minor: bigint("observed_effect_minor", { mode: "number" }),
    observed_low_minor: bigint("observed_low_minor", { mode: "number" }),
    observed_high_minor: bigint("observed_high_minor", { mode: "number" }),
    /** observed − the plan's cost. */
    net_minor: bigint("net_minor", { mode: "number" }),
    /** observed − expected. Feeds the calibration score (§3.6). */
    forecast_error_minor: bigint("forecast_error_minor", { mode: "number" }),
    method_notes: text("method_notes").notNull(),
    /**
     * The multi-market spec §A.4: net, projected into EUR for SYB's own
     * cross-market roll-ups ONLY — never an owner- or partner-facing figure,
     * never the guarantee. Null when no stored ECB rate covers the day;
     * the rate, its date and its source travel with it (§A.3).
     */
    reporting_eur_minor: bigint("reporting_eur_minor", { mode: "number" }),
    reporting_fx_rate: text("reporting_fx_rate"),
    reporting_fx_date: date("reporting_fx_date", { mode: "string" }),
    reporting_fx_source: text("reporting_fx_source"),
    corrects_entry_id: uuid("corrects_entry_id"),
    prev_hash: text("prev_hash"),
    entry_hash: text("entry_hash").notNull(),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
  },
  (t) => [
    uniqueIndex("ledger_entries_seq").on(t.seq),
    uniqueIndex("ledger_entries_hash").on(t.entry_hash),
    index("ledger_entries_profile_idx").on(t.profile_id, t.created_at),
    index("ledger_entries_plan_idx").on(t.plan_id),
    uniqueIndex("ledger_entries_one_close")
      .on(t.plan_id)
      .where(sql`${t.corrects_entry_id} is null`),
    check("ledger_entries_currency", sql`${t.currency} ~ '^[A-Z]{3}$'`),
    check(
      "ledger_entries_observed",
      sql`(${t.observed_effect_minor} is null) = (${t.net_minor} is null) and (${t.observed_effect_minor} is null) = (${t.forecast_error_minor} is null)`,
    ),
    check(
      "ledger_entries_reporting_fx",
      sql`(${t.reporting_fx_rate} is null) = (${t.reporting_fx_date} is null) and (${t.reporting_fx_date} is null) = (${t.reporting_fx_source} is null)`,
    ),
    check(
      "ledger_entries_scored_verdicts",
      sql`${t.verdict} = 'inconclusive' or ${t.observed_effect_minor} is not null`,
    ),
  ],
);

/** An attempt to change a plan, kept instead of the change (§3.7). Append-only. */
export const ledgerTamperEvents = pgTable("ledger_tamper_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  table_name: text("table_name").notNull(),
  row_id: uuid("row_id").notNull(),
  op: text("op").notNull(),
  attempted: jsonb("attempted"),
  db_user: text("db_user").notNull(),
  at: timestamp("at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
});

/**
 * The chain head, published daily (§3.5). Append-only by trigger. Where an
 * external write-once store is configured, each row also records where the
 * head went (external_ref); without one, this table and the decision log
 * carry it.
 */
export const ledgerChainHeads = pgTable("ledger_chain_heads", {
  id: uuid("id").primaryKey().defaultRandom(),
  day: date("day", { mode: "string" }).notNull().unique(),
  head_seq: bigint("head_seq", { mode: "number" }),
  head_hash: text("head_hash"),
  entries: integer("entries").notNull(),
  external_ref: text("external_ref"),
  published_at: timestamp("published_at", { withTimezone: true, mode: "string" })
    .notNull()
    .defaultNow(),
});

// ---------------------------------------------------------------------------
// Multi-market foundations — the multi-market spec Parts A–D.
//
// currencies (§A.2): seeded from specs/currencies-v1.json by migration, never
// inferred; a test holds the table and the file equal.
// fx_rates (§A.3): ECB daily reference rates keyed (currency, date), each
// kept as the decimal string published. A stored day is never rewritten.
// price_book (§B): list prices per tier and country, as data; a row's
// change is a new row (effective_from/to), logged in price_book_changes.
// subscriptions (§B.3): the price resolved at signup, locked for life.
// usage_quotas (§B.4): per tier, per metric, monthly soft and hard caps.
// case_studies (§D.3): a mechanism in plain words, backed by verified
// ledger entries.
// country_launches (§D.2): a country opens publicly only through openCountry.
// ---------------------------------------------------------------------------

export const currencies = pgTable(
  "currencies",
  {
    code: text("code").primaryKey(),
    minor_units: integer("minor_units").notNull(),
    rounding_increment_minor: integer("rounding_increment_minor").notNull(),
    price_rounding_increment_minor: integer("price_rounding_increment_minor").notNull(),
    symbol: text("symbol").notNull(),
    symbol_position: text("symbol_position").notNull(),
    thousands_sep: text("thousands_sep").notNull(),
    decimal_sep: text("decimal_sep").notNull(),
    processor_amount_divisor_minor: integer("processor_amount_divisor_minor").notNull(),
    processor_notes: text("processor_notes"),
    /** "home": the currency's own presentation everywhere (HUF); "reader": the reader's language (EUR). */
    presentation: text("presentation").notNull().default("reader"),
  },
  (t) => [
    check("currencies_code", sql`${t.code} ~ '^[A-Z]{3}$'`),
    check(
      "currencies_steps",
      sql`${t.rounding_increment_minor} > 0 and ${t.price_rounding_increment_minor} > 0 and ${t.processor_amount_divisor_minor} > 0`,
    ),
    check("currencies_position", sql`${t.symbol_position} in ('before', 'after')`),
    check("currencies_presentation", sql`${t.presentation} in ('home', 'reader')`),
  ],
);

export const fxRates = pgTable(
  "fx_rates",
  {
    currency: text("currency").notNull(),
    date: date("date", { mode: "string" }).notNull(),
    /** Units of `currency` per 1 EUR, exactly as published ("391.48"). */
    per_eur: text("per_eur").notNull(),
    source: text("source").notNull(),
    fetched_at: timestamp("fetched_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("fx_rates_pk").on(t.currency, t.date),
    check("fx_rates_rate", sql`${t.per_eur} ~ '^[0-9]{1,12}(\\.[0-9]{1,10})?$'`),
  ],
);

export const priceTier = pgEnum("price_tier", [
  "watch",
  "act",
  "autonomous",
  "extra_business",
  "full_diagnosis",
  // §7.5's firm tiers, each a price per client per month.
  "partner_starter",
  "partner_practice",
  "partner_network",
]);

export const priceBook = pgTable(
  "price_book",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tier: priceTier("tier").notNull(),
    /** ISO alpha-2, or "*" for the default row a country without its own falls back to. */
    country: text("country").notNull(),
    currency: text("currency").notNull(),
    list_amount_minor: bigint("list_amount_minor", { mode: "number" }).notNull(),
    /** Purchasing-power index against the EUR base, as a decimal string ("0.52"). */
    ppp_index: text("ppp_index").notNull(),
    effective_from: date("effective_from", { mode: "string" }).notNull(),
    effective_to: date("effective_to", { mode: "string" }),
    /** Hungary's rows are off until the owner confirms the quotas (§B.4). */
    enabled: boolean("enabled").notNull().default(false),
  },
  (t) => [
    index("price_book_lookup").on(t.tier, t.country, t.effective_from),
    check("price_book_amount", sql`${t.list_amount_minor} > 0`),
    check(
      "price_book_window",
      sql`${t.effective_to} is null or ${t.effective_to} > ${t.effective_from}`,
    ),
  ],
);

/** The price book's changelog — §B.3's annual reviewed change. Append-only. */
export const priceBookChanges = pgTable("price_book_changes", {
  id: uuid("id").primaryKey().defaultRandom(),
  price_book_id: uuid("price_book_id").notNull(),
  change: jsonb("change").notNull(),
  reviewed_by: text("reviewed_by").notNull(),
  reason: text("reason").notNull(),
  at: timestamp("at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
});

export const subscriptions = pgTable(
  "subscriptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    tier: priceTier("tier").notNull(),
    billing_country: text("billing_country").notNull(),
    vat_country: text("vat_country").notNull(),
    /** The price as resolved at signup — copied, never a reference that could move. */
    currency: text("currency").notNull(),
    price_amount_minor: bigint("price_amount_minor", { mode: "number" }).notNull(),
    price_book_id: uuid("price_book_id").notNull(),
    locked_at: timestamp("locked_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    /** §B.3: billing and VAT country disagree — a person reviews before the cheaper rate applies. */
    needs_review: boolean("needs_review").notNull().default(false),
    /**
     * incomplete (checkout not finished) · active · past_due (a payment
     * failed, Stripe retrying) · unpaid · paused (§8.5 dormant: billing
     * stopped by SYB) · canceled. Only "active" carries the tier's ceiling.
     */
    status: text("status").notNull().default("active"),
    /** §8.3: "month", or "year" at 20 % off. */
    billing_interval: text("billing_interval").notNull().default("month"),
    stripe_customer_id: text("stripe_customer_id"),
    stripe_subscription_id: text("stripe_subscription_id"),
    checkout_session_id: text("checkout_session_id"),
    current_period_end: timestamp("current_period_end", { withTimezone: true, mode: "string" }),
    cancel_at_period_end: boolean("cancel_at_period_end").notNull().default(false),
    canceled_at: timestamp("canceled_at", { withTimezone: true, mode: "string" }),
    past_due_since: timestamp("past_due_since", { withTimezone: true, mode: "string" }),
    /** Why billing is paused, when it is ("dormant"). */
    paused_reason: text("paused_reason"),
    /** §8.3: an extra business bills at the extra rate on its parent's tier. */
    parent_subscription_id: uuid("parent_subscription_id"),
  },
  (t) => [
    index("subscriptions_profile_idx").on(t.profile_id),
    // One live row per Stripe subscription: a downgrade closes the old row and
    // locks a new one at the new tier (the price lock covers the tier).
    uniqueIndex("subscriptions_stripe_idx")
      .on(t.stripe_subscription_id)
      .where(sql`${t.stripe_subscription_id} is not null and ${t.status} <> 'canceled'`),
    check("subscriptions_interval", sql`${t.billing_interval} in ('month', 'year')`),
  ],
);

export const quotaMetric = pgEnum("quota_metric", [
  "llm_tokens",
  "video_renders",
  "connector_calls",
]);

export const usageQuotas = pgTable(
  "usage_quotas",
  {
    tier: priceTier("tier").notNull(),
    metric: quotaMetric("metric").notNull(),
    monthly_soft: bigint("monthly_soft", { mode: "number" }).notNull(),
    monthly_hard: bigint("monthly_hard", { mode: "number" }).notNull(),
    /** Placeholders stay unconfirmed until the owner says otherwise; Hungary stays off until then. */
    confirmed: boolean("confirmed").notNull().default(false),
  },
  (t) => [
    uniqueIndex("usage_quotas_pk").on(t.tier, t.metric),
    check(
      "usage_quotas_order",
      sql`0 <= ${t.monthly_soft} and ${t.monthly_soft} <= ${t.monthly_hard}`,
    ),
  ],
);

export const caseStudies = pgTable(
  "case_studies",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    country: text("country").notNull(),
    currency: text("currency").notNull(),
    nace: text("nace").notNull(),
    segment: text("segment").notNull(),
    local_amount_minor: bigint("local_amount_minor", { mode: "number" }).notNull(),
    /** Internal only: never the figure a cross-border reader sees (§D.3). */
    eur_equivalent_minor: bigint("eur_equivalent_minor", { mode: "number" }),
    fx_rate_to_eur: text("fx_rate_to_eur"),
    fx_rate_date: date("fx_rate_date", { mode: "string" }),
    fx_source: text("fx_source"),
    mechanism: text("mechanism").notNull(),
    ledger_entry_ids: uuid("ledger_entry_ids").array().notNull(),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    check("case_studies_mechanism", sql`length(trim(${t.mechanism})) >= 20`),
    check("case_studies_backed", sql`cardinality(${t.ledger_entry_ids}) > 0`),
    check(
      "case_studies_fx",
      sql`(${t.eur_equivalent_minor} is null) = (${t.fx_rate_to_eur} is null) and (${t.fx_rate_to_eur} is null) = (${t.fx_rate_date} is null)`,
    ),
  ],
);

export const countryLaunches = pgTable("country_launches", {
  country: text("country").primaryKey(),
  opened_at: timestamp("opened_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  opened_by: text("opened_by").notNull(),
  /** The (NACE, segment) pair whose ≥ 7 contributing businesses allowed it. */
  qualifying_cohort: jsonb("qualifying_cohort").notNull(),
});

// ---------------------------------------------------------------------------
// The Trust Ladder in full — the v1 build spec §4 (Phase 7, P7-40..46).
//
// capability_caps (§4.4): required before a capability reaches station 4,
// per business per capability — never a global default. Money in the caps'
// own currency (rule 1). Enforced server-side by the engine, from this row
// only; nothing a client sends can widen them.
//
// promotion_requests (§4.3): 3 → 4 needs the owner to re-confirm in a
// separate step. A request records the eligibility it was granted on; a
// confirm within its window promotes. One open request per capability.
//
// standing_rules (§4.5): typed {scope, condition, action, expiry}. Every rule
// expires — 90 days by default — and surfaces for renewal before it does.
//
// owner_notices: what the ladder must tell the owner and never do silently
// (§4.3's auto-demotion, with its two ledger entries), shown until seen.
// ---------------------------------------------------------------------------

export const capabilityCaps = pgTable(
  "capability_caps",
  {
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    capability: text("capability").notNull(),
    currency: text("currency").notNull(),
    /** How much ad budget may move in a day. Null: this capability moves no budget. */
    max_daily_spend_delta_minor: bigint("max_daily_spend_delta_minor", { mode: "number" }),
    max_single_action_minor: bigint("max_single_action_minor", { mode: "number" }).notNull(),
    max_actions_per_day: integer("max_actions_per_day").notNull(),
    /** [{ "from": "2026-12-24", "to": "2026-12-26" } | { "weekday": 0..6, "from_hour": 0..23, "to_hour": 1..24 }] */
    blackout_windows: jsonb("blackout_windows")
      .notNull()
      .default(sql`'[]'::jsonb`),
    /** A soft ceiling: above it the action bounces back to station 3 behaviour. */
    require_approval_above_minor: bigint("require_approval_above_minor", { mode: "number" }),
    /** Campaign, product, page or supplier ids SYB never touches. */
    never_touch: text("never_touch")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    set_by: uuid("set_by"),
    set_at: timestamp("set_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("capability_caps_pk").on(t.profile_id, t.capability),
    check("capability_caps_currency", sql`${t.currency} ~ '^[A-Z]{3}$'`),
    check(
      "capability_caps_non_negative",
      sql`${t.max_single_action_minor} >= 0 and ${t.max_actions_per_day} >= 0 and coalesce(${t.max_daily_spend_delta_minor}, 0) >= 0 and coalesce(${t.require_approval_above_minor}, 0) >= 0`,
    ),
  ],
);

export const promotionRequests = pgTable(
  "promotion_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    capability: text("capability").notNull(),
    to_station: integer("to_station").notNull(),
    /** The evidence the request was granted on, as the owner saw it. */
    eligibility: jsonb("eligibility").notNull(),
    requested_by: uuid("requested_by"),
    requested_at: timestamp("requested_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    expires_at: timestamp("expires_at", { withTimezone: true, mode: "string" }).notNull(),
    confirmed_by: uuid("confirmed_by"),
    confirmed_at: timestamp("confirmed_at", { withTimezone: true, mode: "string" }),
    withdrawn_at: timestamp("withdrawn_at", { withTimezone: true, mode: "string" }),
  },
  (t) => [
    uniqueIndex("promotion_requests_one_open")
      .on(t.profile_id, t.capability)
      .where(sql`${t.confirmed_at} is null and ${t.withdrawn_at} is null`),
    check("promotion_requests_station", sql`${t.to_station} = 4`),
  ],
);

export const standingRuleAction = pgEnum("standing_rule_action", [
  "allow",
  "forbid",
  "require_approval",
]);

export const standingRules = pgTable(
  "standing_rules",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    /** A capability ("meta_ads"), or "*" for every capability. */
    scope: text("scope").notNull(),
    /** Typed: { "kind": "always" } | { "kind": "amount_above", "minor": n, "currency": "EUR" } | { "kind": "target", "ids": [...] } | { "kind": "weekday", "days": [0..6] } */
    condition: jsonb("condition").notNull(),
    action: standingRuleAction("action").notNull(),
    /** Plain words, as the owner would say it. */
    words: text("words").notNull(),
    expires_at: timestamp("expires_at", { withTimezone: true, mode: "string" }).notNull(),
    created_by: uuid("created_by"),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    renewed_at: timestamp("renewed_at", { withTimezone: true, mode: "string" }),
    retired_at: timestamp("retired_at", { withTimezone: true, mode: "string" }),
  },
  (t) => [
    index("standing_rules_profile_idx").on(t.profile_id, t.expires_at),
    check("standing_rules_expiry", sql`${t.expires_at} > ${t.created_at}`),
  ],
);

export const ownerNotices = pgTable(
  "owner_notices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    payload: jsonb("payload").notNull(),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    seen_at: timestamp("seen_at", { withTimezone: true, mode: "string" }),
  },
  (t) => [index("owner_notices_profile_idx").on(t.profile_id, t.created_at)],
);

/**
 * What station 4 did inside the caps (the v1 spec §4.1, "acts inside
 * owner-set limits, reports after"): one row per action it approved itself,
 * with the figures its caps were checked against — today's count and spend
 * moved are read from here. Append-only by trigger.
 */
export const limitActions = pgTable(
  "limit_actions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    capability: text("capability").notNull(),
    proposal_id: uuid("proposal_id").notNull(),
    currency: text("currency"),
    amount_minor: bigint("amount_minor", { mode: "number" }),
    spend_delta_minor: bigint("spend_delta_minor", { mode: "number" }),
    at: timestamp("at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  },
  (t) => [
    index("limit_actions_day_idx").on(t.profile_id, t.capability, t.at),
    uniqueIndex("limit_actions_one_per_proposal").on(t.proposal_id),
  ],
);

// ---------------------------------------------------------------------------
// The diagnosis rebuild — the v1 build spec §6 (Phase 7, P7-50..54).
//
// leaks: the open leak register. A leak is fixed-and-verified only with the
// ledger entry that proves it (the check below); every move is a row in
// leak_events, append-only by trigger (migration 0112).
// ---------------------------------------------------------------------------

export const leakStatus = pgEnum("leak_status", [
  "open",
  "in_progress",
  "fixed_and_verified",
  "accepted",
]);

export const leaks = pgTable(
  "leaks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    /** The report that first found it. */
    report_id: uuid("report_id"),
    /** Stable across re-diagnoses: the finding's own key. */
    key: text("key").notNull(),
    title: text("title").notNull(),
    status: leakStatus("status").notNull().default("open"),
    currency: text("currency"),
    low_minor: bigint("low_minor", { mode: "number" }),
    high_minor: bigint("high_minor", { mode: "number" }),
    grade: text("grade").notNull(),
    verified_entry_id: uuid("verified_entry_id"),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("leaks_profile_key").on(t.profile_id, t.key),
    check(
      "leaks_verified_needs_entry",
      sql`(${t.status} = 'fixed_and_verified') = (${t.verified_entry_id} is not null)`,
    ),
    check("leaks_grade", sql`${t.grade} in ('A', 'B', 'C', 'D')`),
  ],
);

export const leakEvents = pgTable("leak_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  leak_id: uuid("leak_id")
    .notNull()
    .references(() => leaks.id, { onDelete: "cascade" }),
  from_status: text("from_status"),
  to_status: text("to_status").notNull(),
  by: uuid("by"),
  note: text("note"),
  at: timestamp("at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
});

// ---------------------------------------------------------------------------
// The entry funnel and the subscription lifecycle — the v1 build spec §8
// (Phase 7, P7-70..74).

/**
 * §8.1 stage 1: the free one-number entry's lead record. No account and no
 * personal data — the six answers, the result shown, the language, and the
 * shared result it came from (the referral chain, §5.6). `token` is the
 * share link's key.
 */
export const entryLeads = pgTable(
  "entry_leads",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    token: text("token").notNull(),
    answers: jsonb("answers").notNull(),
    result: jsonb("result").notNull(),
    locale: text("locale").notNull(),
    referred_by: uuid("referred_by"),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (t) => [uniqueIndex("entry_leads_token").on(t.token), index("entry_leads_ref").on(t.referred_by)],
);

/**
 * TASKS-IDEAS.md: one idea check, as it was made — the answers, the worked
 * result (with its next test's pass and fail already set, rule 41) and the
 * share token. No account, no person: nothing here names anyone.
 */
export const ideaChecks = pgTable(
  "idea_checks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    token: text("token").notNull(),
    /** I-10: the idea business this check was kept as; null while it is only a shared check. */
    profile_id: uuid("profile_id"),
    /**
     * Gap 4 (2026-11-17): what the business switcher calls a kept idea until
     * launch gives it a legal name — "Café idea · Budapest", in the person's
     * language when kept. A label, not a fact: no legal name is invented.
     */
    label: text("label"),
    answers: jsonb("answers").notNull(),
    result: jsonb("result").notNull(),
    locale: text("locale").notNull(),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("idea_checks_token").on(t.token),
    uniqueIndex("idea_checks_profile")
      .on(t.profile_id)
      .where(sql`${t.profile_id} is not null`),
  ],
);

/**
 * Gap 5 (TASKS-IDEAS, 2026-11-17): a ScaleX-hosted test page for a kept
 * idea — the owner's one-line pitch and the plan's price, with an "I'd buy
 * this" button. Its lines are stored when it is made (rule 41). Public at
 * /t/<slug>; closed once the idea launches.
 */
export const ideaTestPages = pgTable(
  "idea_test_pages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id").notNull(),
    idea_check_id: uuid("idea_check_id")
      .notNull()
      .references(() => ideaChecks.id),
    slug: text("slug").notNull(),
    pitch: text("pitch").notNull(),
    price_minor: bigint("price_minor", { mode: "number" }).notNull(),
    currency: text("currency").notNull(),
    min_visits: integer("min_visits").notNull(),
    pass_rate_bp: integer("pass_rate_bp").notNull(),
    fail_below_rate_bp: integer("fail_below_rate_bp").notNull(),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("idea_test_pages_slug").on(t.slug),
    uniqueIndex("idea_test_pages_profile").on(t.profile_id),
  ],
);

/**
 * Gap 5: what the test page measured. No personal data: a visitor is a
 * salted hash of the page, the address and the browser, per day for visits
 * and once for interest; nothing that could be turned back into who they
 * are is kept. Append-only (migration 0127).
 */
export const ideaTestEvents = pgTable(
  "idea_test_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    page_id: uuid("page_id")
      .notNull()
      .references(() => ideaTestPages.id),
    kind: text("kind").notNull(),
    visitor: text("visitor").notNull(),
    day: date("day").notNull(),
    at: timestamp("at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("idea_test_events_once").on(t.page_id, t.kind, t.visitor, t.day),
    check("idea_test_events_kind", sql`${t.kind} in ('visit', 'interest')`),
  ],
);

/**
 * Gap 7 (TASKS-IDEAS, 2026-11-17): a town someone named that the local
 * snapshot doesn't hold, queued and counted by the daily job
 * (/api/cron/count-towns) on OpenStreetMap, the same groups as the
 * snapshot. One row per country and town; a count is a floor (rule 37).
 */
export const localTowns = pgTable(
  "local_towns",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    country: text("country").notNull(),
    /** As first typed, for display. */
    name: text("name").notNull(),
    /** Lowercased, spaces collapsed: one row per town. */
    normalized: text("normalized").notNull(),
    status: text("status").notNull().default("queued"),
    osm_relation: bigint("osm_relation", { mode: "number" }),
    population: integer("population"),
    counts: jsonb("counts"),
    attempts: integer("attempts").notNull().default(0),
    requested_at: timestamp("requested_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    counted_at: timestamp("counted_at", { withTimezone: true, mode: "string" }),
  },
  (t) => [
    uniqueIndex("local_towns_place").on(t.country, t.normalized),
    index("local_towns_status").on(t.status, t.requested_at),
    check(
      "local_towns_status_known",
      sql`${t.status} in ('queued', 'counted', 'not_found', 'gave_up')`,
    ),
  ],
);

/**
 * I-32: what a test showed, read against the lines stored with it (rule
 * 41). Append-only (migration 0124): a later result is a new row, and the
 * earlier one stays.
 */
export const ideaTestResults = pgTable(
  "idea_test_results",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id").notNull(),
    idea_check_id: uuid("idea_check_id")
      .notNull()
      .references(() => ideaChecks.id),
    /** A count (pre-sale, pilots) or minor units of the plan's currency (quotes). */
    observed: bigint("observed", { mode: "number" }).notNull(),
    reading: text("reading").notNull(),
    note: text("note"),
    user_id: uuid("user_id"),
    recorded_at: timestamp("recorded_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("idea_test_results_profile").on(t.profile_id, t.recorded_at),
    check("idea_test_results_reading", sql`${t.reading} in ('pass', 'fail', 'between')`),
    check("idea_test_results_observed", sql`${t.observed} >= 0`),
  ],
);

/**
 * §8.1 stage 2: the €49 diagnosis is deferred revenue against month 1, not a
 * sale. One row per paid diagnosis: deferred until the first subscription
 * invoice carries it as a credit line, then applied. A credit in another
 * currency than the subscription's is never converted: it waits for a person.
 */
export const diagnosisCredits = pgTable(
  "diagnosis_credits",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    payment_id: uuid("payment_id").notNull(),
    amount_minor: bigint("amount_minor", { mode: "number" }).notNull(),
    currency: text("currency").notNull(),
    /** deferred · applied · needs_review */
    status: text("status").notNull().default("deferred"),
    subscription_id: uuid("subscription_id"),
    stripe_coupon_id: text("stripe_coupon_id"),
    applied_invoice_id: text("applied_invoice_id"),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    applied_at: timestamp("applied_at", { withTimezone: true, mode: "string" }),
  },
  (t) => [
    uniqueIndex("diagnosis_credits_payment").on(t.payment_id),
    check("diagnosis_credits_status", sql`${t.status} in ('deferred', 'applied', 'needs_review')`),
    check("diagnosis_credits_amount", sql`${t.amount_minor} > 0`),
  ],
);

/**
 * §8.4: one evaluation per subscription per quarter, append-only. It keeps
 * the exact ledger entries it read (ids and their chain hashes), the fee,
 * and the result, so an auditor can recompute it from the ledger alone
 * (scripts/verify-guarantee.mjs).
 */
export const guaranteeEvaluations = pgTable(
  "guarantee_evaluations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    subscription_id: uuid("subscription_id").notNull(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    /** "2026-Q4" */
    quarter: text("quarter").notNull(),
    tier: text("tier").notNull(),
    fee_minor: bigint("fee_minor", { mode: "number" }).notNull(),
    currency: text("currency").notNull(),
    /** The standing ledger entries read: { id, plan_id, entry_hash, … }. */
    entries: jsonb("entries").notNull(),
    result: jsonb("result").notNull(),
    /** SHA-256 of the canonical inputs (tier, fee, entries). */
    inputs_hash: text("inputs_hash").notNull(),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (t) => [uniqueIndex("guarantee_evaluations_quarter").on(t.subscription_id, t.quarter)],
);

/** §8.4's credit ledger: a shortfall's credit, applied without the owner asking. */
export const guaranteeCredits = pgTable(
  "guarantee_credits",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    evaluation_id: uuid("evaluation_id").notNull(),
    subscription_id: uuid("subscription_id").notNull(),
    amount_minor: bigint("amount_minor", { mode: "number" }).notNull(),
    currency: text("currency").notNull(),
    /** pending (payments not armed, or Stripe refused) · applied */
    status: text("status").notNull().default("pending"),
    stripe_ref: text("stripe_ref"),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    applied_at: timestamp("applied_at", { withTimezone: true, mode: "string" }),
  },
  (t) => [
    uniqueIndex("guarantee_credits_evaluation").on(t.evaluation_id),
    check("guarantee_credits_status", sql`${t.status} in ('pending', 'applied')`),
  ],
);

/**
 * §9.4: a business's erasure request. From the moment it is made the
 * business is in no benchmark aggregate (lib/peers); an operator completes
 * the removal of its data and stamps completed_at.
 */
export const businessErasureRequests = pgTable("business_erasure_requests", {
  profile_id: uuid("profile_id").primaryKey(),
  requested_by: uuid("requested_by"),
  requested_at: timestamp("requested_at", { withTimezone: true, mode: "string" })
    .notNull()
    .defaultNow(),
  completed_at: timestamp("completed_at", { withTimezone: true, mode: "string" }),
});

/** Stripe events already handled — a redelivery changes nothing. */
export const billingEvents = pgTable("billing_events", {
  stripe_event_id: text("stripe_event_id").primaryKey(),
  type: text("type").notNull(),
  received_at: timestamp("received_at", { withTimezone: true, mode: "string" })
    .notNull()
    .defaultNow(),
});

// ---------------------------------------------------------------------------
// The Partner Console — the v1 build spec §7 (Phase 7, P7-80..82).
//
// A firm sits above businesses and is never a business (§7.1). A partner
// reaches a client only through a mandate: explicit, time-bounded,
// revocable, scoped, and evidenced by the engagement letter. The database
// function partner_may(user, profile, scope) is the one test of it (see the
// partner_may migration), and every partner read and action goes through it.

export const firmType = pgEnum("firm_type", [
  "accountancy",
  "bookkeeping",
  "marketing_agency",
  "consultancy",
]);
export const firmRole = pgEnum("firm_role", ["principal", "manager", "staff"]);

/** §7.3: the firm's branding. Colours are "#rrggbb"; the sender domain is used once verified. */
export interface WhiteLabel {
  logo_url?: string | null;
  primary_color?: string | null;
  accent_color?: string | null;
  sender_domain?: string | null;
}

export const firms = pgTable("firms", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  /** ISO alpha-2. */
  country: text("country").notNull(),
  type: firmType("type").notNull(),
  /** §7.5: partner_starter · partner_practice · partner_network, by active clients. */
  tier: text("tier").notNull().default("partner_starter"),
  white_label: jsonb("white_label").$type<WhiteLabel>().notNull().default({}),
  /** §7.5's revenue share, in basis points (15 % = 1500). */
  rev_share_bp: integer("rev_share_bp").notNull().default(1500),
  /** §7.5: the firm pays, or the client pays and the firm takes the share. */
  billing_mode: text("billing_mode").notNull().default("firm_pays"),
  created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
    .notNull()
    .defaultNow(),
});

export const firmMembers = pgTable(
  "firm_members",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    firm_id: uuid("firm_id")
      .notNull()
      .references(() => firms.id, { onDelete: "cascade" }),
    user_id: uuid("user_id").notNull(),
    role: firmRole("role").notNull(),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    removed_at: timestamp("removed_at", { withTimezone: true, mode: "string" }),
  },
  (t) => [
    uniqueIndex("firm_members_one_live")
      .on(t.firm_id, t.user_id)
      .where(sql`${t.removed_at} is null`),
  ],
);

/** §7.1's scope list. */
export const MANDATE_SCOPES = [
  "read_diagnosis",
  "approve_actions",
  "manage_connectors",
  "receive_reports",
] as const;

/**
 * §7.1: the mandate. Nothing about it changes after it is granted except
 * its revocation, set once (the partner_may migration's trigger); a new term
 * is a new mandate.
 */
export const mandates = pgTable(
  "mandates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    firm_id: uuid("firm_id")
      .notNull()
      .references(() => firms.id),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    scopes: text("scopes").array().notNull(),
    granted_by_user_id: uuid("granted_by_user_id").notNull(),
    granted_at: timestamp("granted_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    expires_at: timestamp("expires_at", { withTimezone: true, mode: "string" }).notNull(),
    revoked_at: timestamp("revoked_at", { withTimezone: true, mode: "string" }),
    revoked_by_user_id: uuid("revoked_by_user_id"),
    /** The engagement letter it rests on, as the firm referenced it. */
    evidence_ref: text("evidence_ref").notNull(),
  },
  (t) => [
    index("mandates_profile_idx").on(t.profile_id),
    index("mandates_firm_idx").on(t.firm_id),
    check("mandates_window", sql`${t.expires_at} > ${t.granted_at}`),
    check(
      "mandates_scopes",
      sql`cardinality(${t.scopes}) > 0 and ${t.scopes} <@ array['read_diagnosis','approve_actions','manage_connectors','receive_reports']::text[]`,
    ),
    check("mandates_evidence", sql`length(trim(${t.evidence_ref})) > 0`),
  ],
);

/**
 * §7.6: a mandate asked for — by email, in the client's language, from a
 * firm's bulk import. The token's hash only; the client's grant turns it
 * into a mandate.
 */
export const mandateRequests = pgTable(
  "mandate_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    firm_id: uuid("firm_id")
      .notNull()
      .references(() => firms.id, { onDelete: "cascade" }),
    business_name: text("business_name").notNull(),
    email: text("email").notNull(),
    country: text("country"),
    locale: text("locale").notNull(),
    scopes: text("scopes").array().notNull(),
    months: integer("months").notNull().default(12),
    evidence_ref: text("evidence_ref").notNull(),
    token_hash: text("token_hash").notNull(),
    /** sent · granted · declined */
    status: text("status").notNull().default("sent"),
    mandate_id: uuid("mandate_id"),
    created_by_user_id: uuid("created_by_user_id").notNull(),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    expires_at: timestamp("expires_at", { withTimezone: true, mode: "string" }).notNull(),
  },
  (t) => [
    uniqueIndex("mandate_requests_token").on(t.token_hash),
    uniqueIndex("mandate_requests_open")
      .on(t.firm_id, t.email)
      .where(sql`${t.status} = 'sent'`),
  ],
);

/**
 * §7.3: firm-authored commentary on a report section, kept apart from SYB's
 * generated words and never overwritten by a re-run. An edit supersedes.
 */
export const firmCommentary = pgTable(
  "firm_commentary",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    firm_id: uuid("firm_id")
      .notNull()
      .references(() => firms.id, { onDelete: "cascade" }),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    section: text("section").notNull(),
    body: text("body").notNull(),
    author_user_id: uuid("author_user_id").notNull(),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    superseded_at: timestamp("superseded_at", { withTimezone: true, mode: "string" }),
  },
  (t) => [
    uniqueIndex("firm_commentary_live")
      .on(t.firm_id, t.profile_id, t.section)
      .where(sql`${t.superseded_at} is null`),
  ],
);

/** §7.4: the firm-level proof ledger, per quarter and per currency (never converted). */
export const firmMetricRollups = pgTable(
  "firm_metric_rollups",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    firm_id: uuid("firm_id")
      .notNull()
      .references(() => firms.id, { onDelete: "cascade" }),
    /** "2026-Q4" */
    period: text("period").notNull(),
    currency: text("currency").notNull(),
    verified_minor: bigint("verified_minor", { mode: "number" }).notNull(),
    leaks_open: integer("leaks_open").notNull(),
    leaks_fixed: integer("leaks_fixed").notNull(),
    clients_active: integer("clients_active").notNull(),
    computed_at: timestamp("computed_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (t) => [uniqueIndex("firm_metric_rollups_key").on(t.firm_id, t.period, t.currency)],
);

// ---------------------------------------------------------------------------
// The growth engine — the v1 build spec §10 (Phase 7, P7-90..93).

/** §10.2: one thing a brief needs filmed or photographed. */
export interface AssetNeed {
  kind: "video" | "photo";
  description: string;
  duration_s?: number | null;
  quantity: number;
}

/**
 * Art. 50(4) / §9.4: a real person's consent to appear in generated video.
 * A video showing a real person cannot render without one (live, unrevoked).
 */
export const identityReleases = pgTable("identity_releases", {
  id: uuid("id").primaryKey().defaultRandom(),
  profile_id: uuid("profile_id")
    .notNull()
    .references(() => businessProfiles.id, { onDelete: "cascade" }),
  /** How the owner names the person ("Anna, our baker") — no more than that. */
  person: text("person").notNull(),
  /** The signed release's reference (a document id, a file name). */
  evidence_ref: text("evidence_ref").notNull(),
  signed_at: timestamp("signed_at", { withTimezone: true, mode: "string" }).notNull(),
  revoked_at: timestamp("revoked_at", { withTimezone: true, mode: "string" }),
  created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
    .notNull()
    .defaultNow(),
});

/**
 * §10.4: the asset library. Every asset carries its rights record — who shot
 * it, whether a person appears, and the identity release where one does.
 */
export const libraryAssets = pgTable(
  "library_assets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    /** The stored file's URL (lib/content/media.ts). */
    url: text("url").notNull(),
    content_type: text("content_type").notNull(),
    /** What it shows, in the owner's words ("the terrace at 18:00"). */
    description: text("description").notNull(),
    /** upload · drive · footage */
    source: text("source").notNull().default("upload"),
    shot_by: text("shot_by").notNull(),
    person_appears: boolean("person_appears").notNull(),
    identity_release_id: uuid("identity_release_id"),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("library_assets_profile_idx").on(t.profile_id, t.created_at),
    check("library_assets_kind", sql`${t.kind} in ('video', 'photo')`),
    check("library_assets_shot_by", sql`length(trim(${t.shot_by})) > 0`),
  ],
);

/** §10.4's usage history: which post used which asset. */
export const assetUsages = pgTable(
  "asset_usages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    asset_id: uuid("asset_id")
      .notNull()
      .references(() => libraryAssets.id, { onDelete: "cascade" }),
    content_item_id: uuid("content_item_id").notNull(),
    used_at: timestamp("used_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("asset_usages_once").on(t.asset_id, t.content_item_id)],
);

/**
 * §10.3: the brand voice, as plain words the owner reads and corrects —
 * never a hidden embedding. Built from the owner's own posts, site copy and
 * reviews (the voice card's traits, each with its source); confirmed by the
 * owner before first use. An edit supersedes; nothing is overwritten.
 */
export const brandVoiceProfiles = pgTable(
  "brand_voice_profiles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    description: text("description").notNull(),
    /** The traits it was built from, each with its source (lib/content/voice.ts). */
    traits: jsonb("traits").$type<{ statement: string; source: string }[]>().notNull(),
    /** draft (built, not yet read by the owner) · confirmed */
    status: text("status").notNull().default("draft"),
    edited_by_owner: boolean("edited_by_owner").notNull().default(false),
    confirmed_by: uuid("confirmed_by"),
    confirmed_at: timestamp("confirmed_at", { withTimezone: true, mode: "string" }),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    superseded_at: timestamp("superseded_at", { withTimezone: true, mode: "string" }),
  },
  (t) => [
    uniqueIndex("brand_voice_profiles_live")
      .on(t.profile_id)
      .where(sql`${t.superseded_at} is null`),
    check("brand_voice_profiles_status", sql`${t.status} in ('draft', 'confirmed')`),
    check("brand_voice_profiles_words", sql`length(trim(${t.description})) > 0`),
  ],
);

/**
 * §9.3 / §10.6: one labelling record per generated asset — how it was
 * labelled, to which standard, when, and who published it. Written where
 * the label is stamped (the two render paths); an AI-generated item cannot
 * be queued or published without one (a database trigger).
 */
export const labellingRecords = pgTable(
  "labelling_records",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    /** The stored media's URL, as the item will carry it. */
    media_url: text("media_url").notNull(),
    content_item_id: uuid("content_item_id"),
    generation_id: uuid("generation_id"),
    candidate_id: uuid("candidate_id"),
    /** "iptc_xmp+jpeg_comment" · "mp4_comment" — what was written into the file. */
    method: text("method").notNull(),
    /** The standard it follows. */
    standard_version: text("standard_version").notNull(),
    /** The visible words that travel with it (the caption's disclosure). */
    label: text("label").notNull(),
    /** §9.1: the C2PA-style provenance manifest (lib/compliance/labeller.ts). */
    manifest: jsonb("manifest"),
    labelled_at: timestamp("labelled_at", { withTimezone: true, mode: "string" }).notNull(),
    published_by: uuid("published_by"),
    published_at: timestamp("published_at", { withTimezone: true, mode: "string" }),
  },
  (t) => [
    index("labelling_records_url_idx").on(t.media_url),
    index("labelling_records_item_idx").on(t.content_item_id),
  ],
);

/**
 * TASKS-LEX LX-O1 (the owner, 2026-11-29: "approve all of those Lex should be
 * really powerful"): an approval given in the owner's own words to Lex. One
 * row per proposal approved that way, naming the signed-in person and the
 * message that carried the yes. Append-only by trigger (migration 0130),
 * like the decision log, and ids only (rule 22): erasure never collides.
 * The engine reads it for one thing: the watch lets an owner-asked action
 * through (LX-O6).
 */
export const promptApprovals = pgTable(
  "prompt_approvals",
  {
    proposal_id: uuid("proposal_id").primaryKey(),
    profile_id: uuid("profile_id").notNull(),
    user_id: uuid("user_id").notNull(),
    /** The owner's message that carried the yes (utterances.id). */
    utterance_id: uuid("utterance_id").notNull(),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("prompt_approvals_profile_idx").on(t.profile_id)],
);

/* ---------- Presence — a business's own one-page site (TASKS-PRESENCE.md P-4a) ---------- */

/**
 * A one-page site ScaleX hosts for a business that had none, at /s/<slug>.
 * The page is exactly what the owner approved: the HTML is copied from the
 * approved presence:website proposal by the presence_site provider, inside
 * the execution engine, and never rendered again from the live fact sheet.
 * Taking it down (the engine's undo, rule 16) sets taken_down_at and keeps
 * the row. At most one live page per business, and a slug names one live page.
 */
export const presenceSites = pgTable(
  "presence_sites",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    /** The approved proposal whose page this is. */
    proposal_id: uuid("proposal_id")
      .notNull()
      .references(() => proposals.id),
    slug: text("slug").notNull(),
    html: text("html").notNull(),
    published_at: timestamp("published_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    taken_down_at: timestamp("taken_down_at", { withTimezone: true, mode: "string" }),
  },
  (t) => [
    uniqueIndex("presence_sites_live_slug_uq")
      .on(t.slug)
      .where(sql`taken_down_at IS NULL`),
    uniqueIndex("presence_sites_live_profile_uq")
      .on(t.profile_id)
      .where(sql`taken_down_at IS NULL`),
  ],
);

/* ---------- The last open questions, checked against the answers (TASKS-TEDI 42) ---------- */

/** A fact a finding rests on: its field, and what it said at that moment. */
export interface RestsOn {
  key: string;
  hash: string;
}

/** What the check found about one question (lib/intake/leftover). Here, so the schema imports nothing. */
export type LeftoverFinding =
  | { question_id: string; kind: "settled"; rests_on: RestsOn[] }
  | {
      question_id: string;
      kind: "answered";
      rests_on: RestsOn[];
      /** The value as an answer on the wire (lib/parser/coerce reads it). */
      wire: unknown;
      /** How it follows from the facts (rule 6). */
      method: string;
    }
  | { question_id: string; kind: "matters"; reason: string };

/**
 * The last check of a business's skipped and "I don't know" questions against
 * what it already said (lib/intake/leftover). One row per business, written
 * over by the next check: it is a reading of the answers, not a fact, and
 * every finding is held against the live answers again before it is shown.
 * `run_key` is claimed before the model is called, so two open tabs pay once.
 */
export const leftoverChecks = pgTable("leftover_checks", {
  profile_id: uuid("profile_id")
    .primaryKey()
    .references(() => businessProfiles.id, { onDelete: "cascade" }),
  /** The answers and the questions the last check was started for, as two fingerprints. */
  run_key: text("run_key").notNull(),
  claimed_at: timestamp("claimed_at", { withTimezone: true, mode: "string" })
    .notNull()
    .defaultNow(),
  /** What was read; null from when a check is claimed until it has finished. */
  answers_hash: text("answers_hash"),
  /** Every question there when it started, the ones it asks about first; a new one is a reason for another check. */
  question_ids: jsonb("question_ids").$type<string[]>().notNull().default([]),
  /** The language the reasons are written in. */
  locale: text("locale"),
  findings: jsonb("findings").$type<LeftoverFinding[]>().notNull().default([]),
});

/**
 * A question the person left out because an earlier answer settles it. The
 * question's own field is never touched (rule 5: a skip stays a skip), and
 * the row counts only while every fact in `rests_on` still says the same
 * (lib/intake/leftover/left-out). Taking it back closes the row and keeps it.
 */
export const questionsLeftOut = pgTable(
  "questions_left_out",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    question_id: text("question_id").notNull(),
    field_key: text("field_key").notNull(),
    rests_on: jsonb("rests_on").$type<RestsOn[]>().notNull(),
    left_out_at: timestamp("left_out_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    taken_back_at: timestamp("taken_back_at", { withTimezone: true, mode: "string" }),
  },
  (t) => [
    uniqueIndex("questions_left_out_live_uq")
      .on(t.profile_id, t.field_key)
      .where(sql`taken_back_at IS NULL`),
  ],
);

/* ---------- Questions handed to Lex (TASKS-TEDI 101, 102) ---------- */

/** One product's figure behind a worked-out answer: how many a month, or its share kept, or money a month. */
export interface LookUpFigure {
  name: string;
  value:
    | { units: number }
    | { percent: number }
    | { monthly: { amount_minor: number; currency: string } };
}

/** What a look-up found, and where: shown to the person, recorded only on their yes. */
export interface LookUpFound {
  /** The value as an answer on the wire (lib/parser/coerce reads it). */
  wire: unknown;
  from:
    | {
        kind: "measured";
        provider: string;
        /** The series the connector read (rule 6). */
        keys: string[];
        method: string;
        confidence: number;
        observed_at: string;
      }
    /** Worked out from facts on record: the rule (lib/intake/look-up/worked-out) and the facts it used. */
    | {
        kind: "facts";
        rule: string;
        keys: string[];
        method: string;
        confidence: number;
        figures: LookUpFigure[];
      }
    | { kind: "page"; url: string; quote: string };
}

/**
 * A question the person answered "not sure" and Lex looks for: because they
 * asked, or because they said so five times. It stands beside the field, whose
 * own record stays "unknown" (rule 5), and counts only while that is so: any
 * other record written for the field closes it (lib/profile/field-store).
 * What each state means for the lists of open questions is
 * lib/intake/look-up/standing.
 */
export const questionLookups = pgTable(
  "question_lookups",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    question_id: text("question_id").notNull(),
    field_key: text("field_key").notNull(),
    why: text("why").$type<"asked" | "five_times">().notNull(),
    state: text("state")
      .$type<"looking" | "found" | "not_found" | "confirmed" | "declined">()
      .notNull()
      .default("looking"),
    found: jsonb("found").$type<LookUpFound>(),
    /** The question asked another way, in the language it was written for. */
    wording: jsonb("wording").$type<{ locale: string; text: string }>(),
    /** What there was to look at the last time: the website and the connected accounts. */
    looked_with: text("looked_with"),
    attempts: integer("attempts").notNull().default(0),
    /** When a run took it; one that never finished may be taken again later. */
    started_at: timestamp("started_at", { withTimezone: true, mode: "string" }),
    looked_at: timestamp("looked_at", { withTimezone: true, mode: "string" }),
    /** Asked again and passed over: open like any skipped question. */
    passed_at: timestamp("passed_at", { withTimezone: true, mode: "string" }),
    /** Asked again and still "not sure": in no open list any more. */
    given_up_at: timestamp("given_up_at", { withTimezone: true, mode: "string" }),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    closed_at: timestamp("closed_at", { withTimezone: true, mode: "string" }),
  },
  (t) => [
    uniqueIndex("question_lookups_live_uq")
      .on(t.profile_id, t.field_key)
      .where(sql`closed_at IS NULL`),
    index("question_lookups_looking_idx")
      .on(t.created_at)
      .where(sql`state = 'looking' AND closed_at IS NULL`),
    check("question_lookups_why", sql`${t.why} IN ('asked', 'five_times')`),
    check(
      "question_lookups_state",
      sql`${t.state} IN ('looking', 'found', 'not_found', 'confirmed', 'declined')`,
    ),
    check("question_lookups_found", sql`${t.state} <> 'found' OR ${t.found} IS NOT NULL`),
  ],
);

/**
 * Each time ScaleX looked for the business's own pages elsewhere (task 121 of
 * TASKS-TEDI, specs/own-pages-v1.md): what it looked with, and how many web
 * searches it made. The newest one says when the next may be.
 */
export const ownPageLooks = pgTable(
  "own_page_looks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    started_at: timestamp("started_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    /** Null while it runs, or when it never came back. */
    finished_at: timestamp("finished_at", { withTimezone: true, mode: "string" }),
    /** The town it searched with; null when none was known, and then nothing was searched. */
    town: text("town"),
    searches: integer("searches").notNull().default(0),
  },
  (t) => [
    index("own_page_looks_newest").on(t.profile_id, t.started_at),
    check("own_page_looks_searches", sql`${t.searches} BETWEEN 0 AND 3`),
  ],
);

/**
 * A page elsewhere that may be the business's own. Nothing in it is a fact:
 * a yes writes the fact through the profile service. A no is kept, so the page
 * is never shown again. "none" is a platform the person said they have no page
 * on, with no address.
 */
export const ownPages = pgTable(
  "own_pages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    platform: text("platform")
      .$type<"instagram" | "facebook" | "tiktok" | "youtube" | "linkedin" | "google">()
      .notNull(),
    /** One per page on a platform, however its address is written; "" for "none". */
    key: text("key").notNull(),
    handle: text("handle"),
    url: text("url").notNull(),
    name: text("name"),
    town: text("town"),
    why: text("why")
      .$type<"site" | "given" | "name_town" | "part_town" | "name" | "said">()
      .notNull(),
    score: integer("score").notNull(),
    state: text("state")
      .$type<"waiting" | "confirmed" | "declined" | "none">()
      .notNull()
      .default("waiting"),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    decided_at: timestamp("decided_at", { withTimezone: true, mode: "string" }),
  },
  (t) => [
    uniqueIndex("own_pages_page_uq").on(t.profile_id, t.platform, t.key),
    check(
      "own_pages_platform",
      sql`${t.platform} IN ('instagram', 'facebook', 'tiktok', 'youtube', 'linkedin', 'google')`,
    ),
    check(
      "own_pages_why",
      sql`${t.why} IN ('site', 'given', 'name_town', 'part_town', 'name', 'said')`,
    ),
    check("own_pages_state", sql`${t.state} IN ('waiting', 'confirmed', 'declined', 'none')`),
    check("own_pages_none", sql`(${t.state} = 'none') = (${t.key} = '')`),
    check("own_pages_decided", sql`(${t.state} = 'waiting') = (${t.decided_at} IS NULL)`),
  ],
);

// ── The person's own files, question 14.1 (TASKS-TEDI 49) ──
//
// One row per file kept in PRIVATE storage (lib/uploads). The row is written
// before the upload may start (saved_at null) and settled once the store has
// answered for what arrived. A row is the only way to a file: it names one
// business, and every read and delete goes through it. When a row goes, by
// hand or with its business, a trigger (migration 0137) puts its path in
// uploaded_file_removals, and the bytes are deleted from there: a cascade
// can't reach storage, and a file must never outlive its business.
export const uploadedFiles = pgTable(
  "uploaded_files",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    /** Server-chosen: uploads/<profile>/<32 hex>.<ext>. */
    pathname: text("pathname").notNull(),
    /** The file's own name, cleaned, for the person's list. */
    name: text("name").notNull(),
    content_type: text("content_type").notNull(),
    /** What the browser declared; what the store holds, once saved. */
    bytes: integer("bytes").notNull(),
    /** The screen that already reads this kind of file ("stock", "bank_statement"), when one does. */
    reader: text("reader"),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    saved_at: timestamp("saved_at", { withTimezone: true, mode: "string" }),
  },
  (t) => [
    index("uploaded_files_profile_idx").on(t.profile_id, t.created_at),
    uniqueIndex("uploaded_files_pathname_uq").on(t.pathname),
    check("uploaded_files_bytes_positive", sql`${t.bytes} > 0`),
  ],
);

/**
 * Paths whose bytes still have to leave storage, or could still land there: a
 * grant to send can't be taken back, so the line stays until it has run out
 * (purge_after). No business, no name: only the path and the size.
 */
export const uploadedFileRemovals = pgTable("uploaded_file_removals", {
  pathname: text("pathname").primaryKey(),
  bytes: integer("bytes").notNull().default(0),
  /** The bytes go at once; the line only after this, twice the grant's life after it was given. */
  purge_after: timestamp("purge_after", { withTimezone: true, mode: "string" })
    .notNull()
    .defaultNow(),
  queued_at: timestamp("queued_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
});

// ── "Check on my website", question 3.1 (TASKS-TEDI 50) ──
//
// One row per reading of a business's products from its own site or its
// connected shop. `products` is what was read, held only until the person
// adds some of them or reads again: nothing in it is a fact about the
// business. Adding takes the row once (used_at), so a second press can't
// write the same products twice, and the facts' source address and time come
// from here and never from the browser. The rows also count the day's reads.
export const productReads = pgTable(
  "product_reads",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    /** "site", or the connected shop's provider id. */
    source: text("source").notNull(),
    /** The address that was read; null for a connected shop. */
    url: text("url"),
    /** { items, beyond, rest, unsure } (lib/site-products HeldRead). */
    products: jsonb("products").$type<object>(),
    read_at: timestamp("read_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    used_at: timestamp("used_at", { withTimezone: true, mode: "string" }),
    /** Set while the site is being read: the business has no second reading until then. */
    running_until: timestamp("running_until", { withTimezone: true, mode: "string" }),
  },
  (t) => [
    index("product_reads_profile_idx").on(t.profile_id, t.read_at),
    index("product_reads_at_idx").on(t.read_at),
  ],
);

// ── The marketing plan (TASKS-MARKETING M-1) ──
//
// One row per plan drawn up. `body` is the whole plan with what each choice
// rests on, and never changes once written (a trigger, migration 0140), so
// the test's lines are the ones set before it started. Approving it carries
// nothing out: every post, email and ad keeps its own yes (rule 12). An idea
// has no plan (the same migration's trigger, rule 40).
export const marketingPlans = pgTable(
  "marketing_plans",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    account_id: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    status: text("status")
      .$type<"draft" | "approved" | "ended" | "replaced">()
      .notNull()
      .default("draft"),
    /** MarketingPlanBody, typed by lib/marketing/stored.ts: this file imports no module (support and unsubscribe fences). */
    body: jsonb("body").notNull(),
    /** The choices alone, flat (lib/marketing/plan basisOf): compared with today's to tell when it is outdated. */
    basis: jsonb("basis").$type<Record<string, string | number | null>>().notNull(),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    approved_at: timestamp("approved_at", { withTimezone: true, mode: "string" }),
    /** The users row that approved it. Not a foreign key, like decision_log.user_id. */
    approved_by: uuid("approved_by"),
    /** When it was ended, or put aside for a newer one. */
    ended_at: timestamp("ended_at", { withTimezone: true, mode: "string" }),
    /** M-6: how its one test came out, read on the day the plan set (lib/marketing/result). */
    result: jsonb("result"),
  },
  (t) => [
    uniqueIndex("marketing_plans_draft_uq")
      .on(t.profile_id)
      .where(sql`status = 'draft'`),
    uniqueIndex("marketing_plans_approved_uq")
      .on(t.profile_id)
      .where(sql`status = 'approved'`),
    index("marketing_plans_profile_idx").on(t.profile_id, t.created_at),
    check("marketing_plans_status", sql`${t.status} IN ('draft', 'approved', 'ended', 'replaced')`),
    check(
      "marketing_plans_approval_whole",
      sql`(${t.approved_at} IS NULL) = (${t.approved_by} IS NULL)`,
    ),
    check(
      "marketing_plans_approved_by_someone",
      sql`${t.status} <> 'approved' OR ${t.approved_by} IS NOT NULL`,
    ),
  ],
);

/**
 * "Your style" (TASKS-TEDI 124): how the owner wants their posts, videos, ads
 * and emails to look and sound. Their words, and the few lines ScaleX read
 * from them. Only a confirmed row is used; every change is a new row and the
 * one before it is put aside, never rewritten (rule 3).
 */
export const styleProfiles = pgTable(
  "style_profiles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    /** What they wrote, as they wrote it. Content, never instructions. */
    own_words: text("own_words").notNull(),
    /** mood, pace, colours, framing, words: one short line each, or absent. */
    lines: jsonb("lines").$type<Partial<Record<StyleLine, string>>>().notNull(),
    say: jsonb("say").$type<string[]>().notNull(),
    never_say: jsonb("never_say").$type<string[]>().notNull(),
    never_show: jsonb("never_show").$type<string[]>().notNull(),
    links: jsonb("links").$type<string[]>().notNull(),
    /** Their own private uploads (uploaded_files); one removed since is simply not there. */
    picture_ids: jsonb("picture_ids").$type<string[]>().notNull(),
    status: text("status").notNull().default("draft"),
    /** Not a foreign key, like decision_log.user_id. */
    confirmed_by: uuid("confirmed_by"),
    confirmed_at: timestamp("confirmed_at", { withTimezone: true, mode: "string" }),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    superseded_at: timestamp("superseded_at", { withTimezone: true, mode: "string" }),
  },
  (t) => [
    uniqueIndex("style_profiles_live")
      .on(t.profile_id, t.status)
      .where(sql`${t.superseded_at} IS NULL`),
    check("style_profiles_status", sql`${t.status} IN ('draft', 'confirmed')`),
    check("style_profiles_words", sql`char_length(${t.own_words}) <= 600`),
    check(
      "style_profiles_confirmed_whole",
      sql`(${t.status} = 'confirmed') = (${t.confirmed_at} IS NOT NULL AND ${t.confirmed_by} IS NOT NULL)`,
    ),
  ],
);
export type StyleLine = "mood" | "pace" | "colours" | "framing" | "words";

/**
 * The days a customer bought (TASKS-TEDI 125), one row a day, from the
 * owner's own shop files: what a customer's own rhythm is worked out from.
 * Goes with the contact (rule 22).
 */
export const contactVisits = pgTable(
  "contact_visits",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    account_id: uuid("account_id")
      .notNull()
      .references(() => accounts.id),
    contact_id: uuid("contact_id")
      .notNull()
      .references(() => contacts.id, { onDelete: "cascade" }),
    day: date("day", { mode: "string" }).notNull(),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("contact_visits_day_idx").on(t.contact_id, t.day),
    index("contact_visits_account_idx").on(t.account_id),
  ],
);

/** "Not now" on the day's list: this customer isn't brought up again before `until`. */
export const contactPauses = pgTable(
  "contact_pauses",
  {
    contact_id: uuid("contact_id")
      .primaryKey()
      .references(() => contacts.id, { onDelete: "cascade" }),
    account_id: uuid("account_id")
      .notNull()
      .references(() => accounts.id),
    until: date("until", { mode: "string" }).notNull(),
  },
  (t) => [index("contact_pauses_account_idx").on(t.account_id)],
);

/**
 * The message kept ready for each reason on "People to write to today": one
 * for everybody it goes to, so it names nobody. Written once in the
 * business's voice, changed by the owner; a change is a new row (rule 3).
 */
export const customerMessages = pgTable(
  "customer_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    reason: text("reason").notNull(),
    language: text("language").notNull(),
    subject: text("subject").notNull(),
    /** Without the footer: that is added by code when it is sent. */
    body: text("body").notNull(),
    by_owner: boolean("by_owner").notNull().default(false),
    /** What it was written from: the voice card, the style, the model. */
    provenance: jsonb("provenance").notNull(),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    superseded_at: timestamp("superseded_at", { withTimezone: true, mode: "string" }),
  },
  (t) => [
    uniqueIndex("customer_messages_live")
      .on(t.profile_id, t.reason)
      .where(sql`${t.superseded_at} IS NULL`),
    check("customer_messages_reason", sql`${t.reason} IN ('righted', 'second', 'late', 'thanks')`),
    check(
      "customer_messages_words",
      sql`length(trim(${t.body})) > 0 AND length(trim(${t.subject})) > 0`,
    ),
  ],
);

/**
 * Each run that writes a report (Levi's list of 30 December, point 1): the
 * step it is on, so any screen can say how far it is, and how it ended. One
 * unfinished run per business, so a second can't start beside it.
 */
export const reportRuns = pgTable(
  "report_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    started_at: timestamp("started_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    step: text("step").notNull().default("reading"),
    /** When it came to that step. */
    step_at: timestamp("step_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    finished_at: timestamp("finished_at", { withTimezone: true, mode: "string" }),
    outcome: text("outcome").$type<"done" | "failed" | "stopped">(),
    /** The report it wrote; null unless it is done. */
    report_id: uuid("report_id").references(() => diagnosisReports.id, { onDelete: "cascade" }),
  },
  (t) => [
    uniqueIndex("report_runs_open")
      .on(t.profile_id)
      .where(sql`${t.finished_at} IS NULL`),
    check(
      "report_runs_step",
      sql`${t.step} IN ('reading', 'findings', 'recommendations', 'writing')`,
    ),
    check("report_runs_outcome", sql`${t.outcome} IN ('done', 'failed', 'stopped')`),
    check(
      "report_runs_ended",
      sql`(${t.finished_at} IS NULL) = (${t.outcome} IS NULL) AND (${t.report_id} IS NULL OR ${t.outcome} = 'done')`,
    ),
  ],
);

/**
 * How a business is solving one finding (TASKS-TEDI 173): the ways they
 * liked, their own words, the one or two questions ScaleX asked back, the
 * plan that came of it and how far it is. Keyed by the finding's area and
 * title, which outlive one report. A new start puts the open one aside and
 * never rewrites it.
 */
export const findingSolutions = pgTable(
  "finding_solutions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    /** The report it was begun on. */
    report_id: uuid("report_id")
      .notNull()
      .references(() => diagnosisReports.id, { onDelete: "cascade" }),
    /** lib/report/service findingKey. */
    finding_key: text("finding_key").notNull(),
    area: text("area").notNull(),
    title: text("title").notNull(),
    status: text("status")
      .$type<"asking" | "ready" | "started" | "done" | "dropped">()
      .notNull()
      .default("asking"),
    /** PickedWay[], typed by lib/solutions/types.ts: this file imports no module. */
    picked: jsonb("picked").notNull(),
    /** The person's own idea, or why not, as they typed it. */
    own_words: text("own_words"),
    /** FollowUp[]. */
    questions: jsonb("questions").notNull(),
    /** SolutionPlan; null until the questions are answered. */
    plan: jsonb("plan"),
    started_at: timestamp("started_at", { withTimezone: true, mode: "string" }),
    /** The users row that pressed. Not a foreign key, like decision_log.user_id. */
    started_by: uuid("started_by"),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("finding_solutions_open")
      .on(t.profile_id, t.finding_key)
      .where(sql`status IN ('asking', 'ready', 'started')`),
    index("finding_solutions_profile_idx").on(t.profile_id, t.created_at),
    check(
      "finding_solutions_status",
      sql`${t.status} IN ('asking', 'ready', 'started', 'done', 'dropped')`,
    ),
    check(
      "finding_solutions_planned",
      sql`${t.status} NOT IN ('ready', 'started', 'done') OR ${t.plan} IS NOT NULL`,
    ),
    check(
      "finding_solutions_started",
      sql`${t.status} NOT IN ('started', 'done') OR ${t.started_at} IS NOT NULL`,
    ),
  ],
);

/**
 * "Missing something?" (TASKS-TEDI 137): what somebody at a business wishes
 * ScaleX did, in their words, the team's answer with its price, and the
 * owner's yes or no. Saying yes charges nothing.
 */
export const featureRequests = pgTable(
  "feature_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    account_id: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    /** Who asked; kept without them once they leave the team. */
    asked_by: uuid("asked_by").references(() => users.id, { onDelete: "set null" }),
    words: text("words").notNull(),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    answer: text("answer"),
    /** Integer minor units with its currency (rule 1); null: an answer with no price. */
    price_minor: bigint("price_minor", { mode: "number" }),
    price_currency: text("price_currency"),
    /** Whether the price is asked once or every month. */
    price_every: text("price_every"),
    answered_by: text("answered_by"),
    answered_at: timestamp("answered_at", { withTimezone: true, mode: "string" }),
    accepted: boolean("accepted"),
    decided_at: timestamp("decided_at", { withTimezone: true, mode: "string" }),
  },
  (t) => [
    index("feature_requests_account").on(t.account_id, t.created_at),
    check("feature_requests_words", sql`length(trim(${t.words})) BETWEEN 1 AND 1000`),
    check(
      "feature_requests_price",
      sql`(${t.price_minor} IS NULL AND ${t.price_currency} IS NULL AND ${t.price_every} IS NULL)
        OR (${t.price_minor} >= 0 AND ${t.price_currency} IS NOT NULL AND ${t.price_every} IN ('once', 'month'))`,
    ),
    check("feature_requests_answer", sql`(${t.answer} IS NULL) = (${t.answered_at} IS NULL)`),
    check(
      "feature_requests_decision",
      sql`(${t.accepted} IS NULL) = (${t.decided_at} IS NULL)
        AND (${t.accepted} IS NULL OR ${t.price_minor} IS NOT NULL)`,
    ),
  ],
);

/* ---------- The accounts ScaleX posts to, read and looked after (TASKS-TEDI 189 to 191) ---------- */

const at = (name: string) => timestamp(name, { withTimezone: true, mode: "string" });

/**
 * One row per connection through the posting service: what the business really
 * gave, and how far each reading has come. No secret and no token. It moves
 * with the account when a paused connection is signed in again, and goes when
 * the business disconnects.
 */
export const socialAccounts = pgTable(
  "social_accounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    connection_id: uuid("connection_id")
      .notNull()
      .unique()
      .references(() => connections.id, { onDelete: "cascade" }),
    account_id: uuid("account_id")
      .notNull()
      .references(() => accounts.id),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    platform: text("platform").notNull(),
    /** The account's id at the service: one business at a time holds it. */
    service_account_id: text("service_account_id").notNull(),
    /**
     * Which account this is, the same when it is signed in again (serviceTargetId):
     * its posts and its followers are kept under it, apart from another account's.
     */
    account_key: text("account_key").notNull(),
    service_profile_id: text("service_profile_id").notNull(),
    handle: text("handle"),
    /** ServiceArea → AreaState (lib/posting-service/client). "unknown" is never read as given. */
    areas: jsonb("areas").$type<Record<string, string>>().notNull(),
    areas_read_at: at("areas_read_at"),
    history_state: text("history_state").notNull().default("waiting"),
    /** How far back the posts really reach; a reading that stopped goes on from this day. */
    history_from: date("history_from"),
    /** The service's own next starting point for messages. */
    messages_since: text("messages_since"),
    /** Runs in a row that got no answer about the same conversation (SWEEP.failed_runs). */
    messages_failed: integer("messages_failed").notNull().default(0),
    /** Where the first reading of older conversations was left: no id of a person, only a place and a time. */
    messages_place: text("messages_place"),
    /** Where the list of commented posts was left. */
    posts_cursor: text("posts_cursor"),
    /** Older messages are still being copied in when it connects: looked at once more then. */
    second_sweep_at: at("second_sweep_at"),
    /** An event came without its words, so what changed is read again. */
    reread_asked_at: at("reread_asked_at"),
    last_read_at: at("last_read_at"),
    /** One reading at a time. Not in the future = free, and when the last one ended. */
    read_claimed_until: at("read_claimed_until"),
    last_sweep_at: at("last_sweep_at"),
    /** One check at a time. In the past = free, and when it was last tried: the longest ago comes first. */
    sweep_claimed_until: at("sweep_claimed_until"),
    last_event_at: at("last_event_at"),
    created_at: at("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("social_accounts_service").on(t.service_account_id),
    check("social_accounts_platform", sql`${t.platform} IN ('instagram', 'facebook', 'tiktok')`),
    check("social_accounts_history", sql`${t.history_state} IN ('waiting', 'reading', 'done')`),
  ],
);

/**
 * Posts the business made by hand. Never in content_items, so nothing that
 * counts ScaleX's work can count one.
 */
export const ownPosts = pgTable(
  "own_posts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    account_id: uuid("account_id")
      .notNull()
      .references(() => accounts.id),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    platform: text("platform").notNull(),
    /** The account it stands on (social_accounts.account_key). */
    account_key: text("account_key").notNull(),
    platform_post_id: text("platform_post_id").notNull(),
    /** The service's id for it. */
    external_post_id: text("external_post_id"),
    url: text("url"),
    /** The owner's own caption, its first 2,200 characters. */
    words: text("words"),
    /** image | video | carousel | text. */
    media_kind: text("media_kind"),
    video_seconds: integer("video_seconds"),
    is_ad: boolean("is_ad").notNull().default(false),
    published_at: at("published_at").notNull(),
    first_seen_at: at("first_seen_at").notNull().defaultNow(),
    /** The platform no longer has it. */
    gone_at: at("gone_at"),
  },
  (t) => [
    uniqueIndex("own_posts_post").on(t.profile_id, t.platform, t.platform_post_id),
    index("own_posts_recent").on(t.profile_id, t.platform, t.published_at),
  ],
);

/** Which posts' comments have been read, and how far. Nobody's data. */
export const socialPosts = pgTable(
  "social_posts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    account_id: uuid("account_id")
      .notNull()
      .references(() => accounts.id),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    service_account_id: text("service_account_id").notNull(),
    platform_post_id: text("platform_post_id").notNull(),
    published_at: at("published_at"),
    /** What the list last said. */
    count_seen: integer("count_seen").notNull().default(0),
    /** The count when it was last read to the end; null = never. */
    count_read: integer("count_read"),
    /** A reading that stopped half way. */
    cursor: text("cursor"),
    read_at: at("read_at"),
  },
  (t) => [uniqueIndex("social_posts_post").on(t.service_account_id, t.platform_post_id)],
);

/**
 * One comment thread under a post, or one conversation. What people write,
 * who they are and the platform's ids for both stand in this table and
 * social_messages only, so they can be erased (rule 22): a proposal, an
 * execution, the decision log and a log line hold ScaleX's own row ids.
 */
export const socialThreads = pgTable(
  "social_threads",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    account_id: uuid("account_id")
      .notNull()
      .references(() => accounts.id),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    platform: text("platform").notNull(),
    /** comment | message. */
    kind: text("kind").notNull(),
    service_account_id: text("service_account_id").notNull(),
    /** The top comment's id, or the conversation's. */
    service_id: text("service_id").notNull(),
    platform_post_id: text("platform_post_id"),
    /** The post's own words, its first 200 characters. */
    post_words: text("post_words"),
    post_url: text("post_url"),
    /** A conversation only: the other side. In a comment thread several people write. */
    person_id: text("person_id"),
    service_contact_id: text("service_contact_id"),
    url: text("url"),
    /** Null, or why it needs no answer. */
    set_aside: text("set_aside"),
    last_in_at: at("last_in_at"),
    last_out_at: at("last_out_at"),
    gone_at: at("gone_at"),
    created_at: at("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("social_threads_service").on(t.service_account_id, t.kind, t.service_id),
    check("social_threads_kind", sql`${t.kind} IN ('comment', 'message')`),
    check(
      "social_threads_person",
      sql`${t.kind} = 'message' OR (${t.person_id} IS NULL AND ${t.service_contact_id} IS NULL)`,
    ),
  ],
);

/** One comment or message, in or out. */
export const socialMessages = pgTable(
  "social_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    thread_id: uuid("thread_id")
      .notNull()
      .references(() => socialThreads.id, { onDelete: "cascade" }),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    platform: text("platform").notNull(),
    service_id: text("service_id").notNull(),
    /** The comment this one answers. */
    parent_service_id: text("parent_service_id"),
    /** Who wrote it. */
    person_id: text("person_id"),
    person_name: text("person_name"),
    person_handle: text("person_handle"),
    /** in | out. */
    direction: text("direction").notNull(),
    /** At most 4,000 characters; emptied when it is deleted. */
    words: text("words").notNull(),
    has_attachment: boolean("has_attachment").notNull().default(false),
    by_scalex: boolean("by_scalex").notNull().default(false),
    sent_at: at("sent_at").notNull(),
    edited_at: at("edited_at"),
    hidden_at: at("hidden_at"),
    deleted_at: at("deleted_at"),
  },
  (t) => [
    uniqueIndex("social_messages_service").on(t.thread_id, t.service_id),
    index("social_messages_person").on(t.profile_id, t.platform, t.person_id),
    check("social_messages_direction", sql`${t.direction} IN ('in', 'out')`),
  ],
);

/** What the posting service told ScaleX, without what it said. The same event can come twice. */
export const socialEvents = pgTable("social_events", {
  webhook_id: text("webhook_id").primaryKey(),
  type: text("type").notNull(),
  account_id: uuid("account_id"),
  outcome: text("outcome").notNull(),
  received_at: at("received_at").notNull().defaultNow(),
});

/** Who and what was erased, as hashes: it doesn't come back, and the service's copy goes too. */
export const socialErasures = pgTable(
  "social_erasures",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    account_id: uuid("account_id")
      .notNull()
      .references(() => accounts.id),
    /** person | thread | item (one comment or message) | answers (the business's own under one comment). */
    kind: text("kind").notNull(),
    /** HMAC under the key contact suppressions use; never of an empty id. */
    hash: text("hash").notNull(),
    erased_at: at("erased_at").notNull().defaultNow(),
    /** The service's ids still to erase there; emptied when done. */
    left_to_erase: jsonb("left_to_erase").$type<unknown[]>().notNull().default([]),
    /** A second erasing, for a copy that came back. */
    again_at: at("again_at"),
    tries: integer("tries").notNull().default(0),
    done_at: at("done_at"),
  },
  (t) => [
    index("social_erasures_lookup").on(t.account_id, t.kind, t.hash),
    check("social_erasures_kind", sql`${t.kind} IN ('person', 'thread', 'item', 'answers')`),
    check("social_erasures_hash", sql`${t.hash} <> ''`),
  ],
);

// ---------------------------------------------------------------------------
// The clip editor (TASKS-TEDI 194, 195): lib/clips.
//
// A project is the editor's own document. It is checked before it is kept
// (lib/clips/document), never trusted. A file is a person's clip, photo or
// sound: the upload is read into two clean copies and then deleted. Bytes sit
// in object storage, which a cascade can't reach, so triggers written in
// 0151 leave every path of a deleted row in clip_removals.
// ---------------------------------------------------------------------------

export const clipProjects = pgTable(
  "clip_projects",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    /** The filming list, post or video it was opened from; null for one started empty. */
    item_id: uuid("item_id").references(() => contentItems.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    /** tracks, items, markers, ratio, w, h, fps, back, master, in, out, presets. */
    doc: jsonb("doc").$type<Record<string, unknown>>().notNull(),
    /** Goes up by one with every save. A save that names an older one is refused. */
    version: integer("version").notNull().default(1),
    /** Worked out from `doc` at each save, for the list: its length, and the file its first shot is from. */
    frames: integer("frames").notNull().default(0),
    poster_file_id: uuid("poster_file_id"),
    created_by: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    updated_at: timestamp("updated_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    /** Its clips leave storage 30 days after this. */
    opened_at: timestamp("opened_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("clip_projects_profile_idx").on(t.profile_id, t.updated_at),
    // One open project an item: asked again, the same one comes back.
    uniqueIndex("clip_projects_item_uq")
      .on(t.item_id)
      .where(sql`${t.item_id} IS NOT NULL`),
    check("clip_projects_version", sql`${t.version} >= 1`),
  ],
);

export const clipVersions = pgTable(
  "clip_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    project_id: uuid("project_id")
      .notNull()
      .references(() => clipProjects.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    /** Who changed it: a person, or Lex. */
    by: text("by").notNull(),
    /** The last step, as the editor names it; or the name a person gave it. */
    name: text("name").notNull(),
    /** A person asked for it to be kept: later saves don't push it out. */
    kept: boolean("kept").notNull().default(false),
    doc: jsonb("doc").$type<Record<string, unknown>>().notNull(),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("clip_versions_uq").on(t.project_id, t.version),
    check("clip_versions_by", sql`${t.by} IN ('person', 'lex')`),
  ],
);

export const clipFiles = pgTable(
  "clip_files",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    project_id: uuid("project_id")
      .notNull()
      .references(() => clipProjects.id, { onDelete: "cascade" }),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    status: text("status").notNull().default("issued"),
    /** "vercel_blob" | "local_disk" | "memory". */
    store: text("store").notNull(),
    /** The upload: a path ScaleX chose. Its url is null before it lands, and again once it is deleted. */
    pathname: text("pathname").notNull(),
    url: text("url"),
    content_type: text("content_type").notNull(),
    declared_bytes: integer("declared_bytes").notNull(),
    bytes: integer("bytes"),
    label: text("label").notNull(),
    /** The copy used while editing. */
    small_pathname: text("small_pathname"),
    small_url: text("small_url"),
    small_bytes: integer("small_bytes"),
    /** The copy the finished video is made from. */
    full_pathname: text("full_pathname"),
    full_url: text("full_url"),
    full_bytes: integer("full_bytes"),
    strip_pathname: text("strip_pathname"),
    strip_url: text("strip_url"),
    strip_bytes: integer("strip_bytes"),
    poster_pathname: text("poster_pathname"),
    poster_url: text("poster_url"),
    poster_bytes: integer("poster_bytes"),
    /** What was measured (lib/clips/files Facts), and the parts of a reading that isn't done. */
    facts: jsonb("facts").$type<Record<string, unknown>>().notNull().default({}),
    /** What the person set: bin, tags, rating, note, colour, ai. */
    extra: jsonb("extra").$type<Record<string, unknown>>().notNull().default({}),
    tries: integer("tries").notNull().default(0),
    /** Why it failed, as a code worded on the way out (clipWords.file). */
    note: text("note"),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    uploaded_at: timestamp("uploaded_at", { withTimezone: true, mode: "string" }),
    reading_at: timestamp("reading_at", { withTimezone: true, mode: "string" }),
    ready_at: timestamp("ready_at", { withTimezone: true, mode: "string" }),
    released_at: timestamp("released_at", { withTimezone: true, mode: "string" }),
  },
  (t) => [
    index("clip_files_project_idx").on(t.project_id, t.created_at),
    index("clip_files_profile_idx").on(t.profile_id, t.status),
    uniqueIndex("clip_files_pathname_uq").on(t.pathname),
    check("clip_files_kind", sql`${t.kind} IN ('video', 'image', 'audio')`),
    check(
      "clip_files_status",
      sql`${t.status} IN ('issued', 'uploaded', 'reading', 'ready', 'failed', 'released')`,
    ),
    check("clip_files_tries", sql`${t.tries} BETWEEN 0 AND 3`),
    check("clip_files_failed_says_why", sql`${t.status} <> 'failed' OR ${t.note} IS NOT NULL`),
    check(
      "clip_files_ready_has_copies",
      sql`${t.status} <> 'ready' OR (${t.full_url} IS NOT NULL AND ${t.full_bytes} IS NOT NULL)`,
    ),
  ],
);

export const clipFinishes = pgTable(
  "clip_finishes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    project_id: uuid("project_id")
      .notNull()
      .references(() => clipProjects.id, { onDelete: "cascade" }),
    profile_id: uuid("profile_id")
      .notNull()
      .references(() => businessProfiles.id, { onDelete: "cascade" }),
    status: text("status").notNull().default("issued"),
    /** The version of the project the video was made from. */
    version: integer("version").notNull(),
    pathname: text("pathname").notNull(),
    /** Null before it lands, and again once the post has its own copy. */
    url: text("url"),
    bytes: integer("bytes").notNull(),
    /** The post it landed on. */
    item_id: uuid("item_id").references(() => contentItems.id, { onDelete: "set null" }),
    /** Why it failed, as a code. */
    note: text("note"),
    created_at: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    /** Set while one request checks and places it, so a second one doesn't. */
    started_at: timestamp("started_at", { withTimezone: true, mode: "string" }),
  },
  (t) => [
    index("clip_finishes_project_idx").on(t.project_id, t.created_at),
    index("clip_finishes_profile_idx").on(t.profile_id, t.created_at),
    uniqueIndex("clip_finishes_pathname_uq").on(t.pathname),
    check("clip_finishes_status", sql`${t.status} IN ('issued', 'placed', 'failed')`),
    check("clip_finishes_failed_says_why", sql`${t.status} <> 'failed' OR ${t.note} IS NOT NULL`),
  ],
);

/**
 * Paths whose bytes must leave storage: filled by trigger when a clip_files or
 * clip_finishes row is deleted, alone or with its project or business, and by
 * lib/clips when copies are let go. A grant to send can't be taken back, so a
 * line stays until the grant has run out (purge_after). No business, no name.
 */
export const clipRemovals = pgTable("clip_removals", {
  pathname: text("pathname").primaryKey(),
  url: text("url"),
  purge_after: timestamp("purge_after", { withTimezone: true, mode: "string" })
    .notNull()
    .defaultNow(),
  queued_at: timestamp("queued_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
});

/**
 * What the clips took from the file store in a calendar month ("2027-01"), for
 * all of ScaleX: uploads, every part counted, and bytes sent out (lib/clips/month).
 * No business: the store's limits are the whole store's.
 */
export const clipStoreMonths = pgTable("clip_store_months", {
  month: text("month").primaryKey(),
  uploads: integer("uploads").notNull().default(0),
  bytes_out: bigint("bytes_out", { mode: "number" }).notNull().default(0),
});
