// Contact import — Phase 4 Session A (P4-03), extended in Session E (P4-13).
//
// A CSV never comes in without the owner standing behind it: every
// batch requires an ATTESTATION — the consent status these contacts
// hold and, in the owner's own words, how it was obtained ("checkout
// checkbox since 2024", "signed forms in the drawer"). The statement
// lands on every imported contact as its consent provenance, so a
// year from now any single row can say which batch it rode in on and
// what the owner claimed at the time (rule 19).
//
// The suppression list outranks the owner: an address that was erased
// or unsubscribed is refused re-entry by its reason, whatever the CSV
// says (rules 22/23). And the decision log records the BATCH — id,
// counts, a hash — never a contact's PII.
//
// Session E: a shop's customer export carries purchase history — last
// order date, order count, total spent — and that is the "measured
// data" lifecycle and segments compute from (P4-13). Money lands as
// integer minor units plus the batch's currency (rule 1); a value that
// cannot be read is left null and counted, never guessed.
//
// The parser is deliberately small and deterministic: quoted fields,
// escaped quotes, flexible header names. No model anywhere near it —
// reading a spreadsheet is not inference (cost rule).

import { countryCode } from "../hours/timezone";
import { createHash } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import type { PgUpdateSetSource } from "drizzle-orm/pg-core";
import { db } from "../../db";
import { parseMoneyMinor } from "../core/money";
import { businessProfiles, contactVisits, contacts, decisionLog } from "../../db/schema";
import type { ConsentStatus } from "./contacts";
import { ContactError, isSuppressed, normalizeEmail } from "./contacts";

const MAX_ROWS = 10_000;
const MAX_BYTES = 2_000_000;

/* ── a small, honest CSV parser ── */

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      if (row.some((c) => c.trim() !== "")) rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  row.push(field);
  if (row.some((c) => c.trim() !== "")) rows.push(row);
  return rows;
}

interface Columns {
  email: number;
  name: number;
  phone: number;
  last_purchase: number;
  orders: number;
  spent: number;
  country: number;
  /** One row per order (a shop's orders export): the day of each. -1 for a customers export. */
  order_date: number;
  /** Set when that order didn't stand: a cancelled or refunded one is no visit. */
  order_status: number;
  order_cancelled: number;
}

const NOT_AN_ORDER = /^(?:cancell?ed|voided|refunded|failed)$/i;
/** A column only an orders export has: "Created at" beside one of them is an order's date, not a customer's. */
const ORDER_MARKS = ["financialstatus", "lineitemname", "ordernumber", "orderid", "orderno"];

/** Header → column role, tolerant of the spellings spreadsheets (and shop exports) grow. */
function mapHeader(header: string[]): Columns {
  const find = (...names: string[]) =>
    header.findIndex((h) =>
      names.includes(
        h
          .trim()
          .toLowerCase()
          .replace(/[\s_-]+/g, ""),
      ),
    );
  const named = find("orderdate", "orderedat", "dateoforder", "purchasedate", "purchasedat");
  const order_date =
    named !== -1 || find(...ORDER_MARKS) === -1 ? named : find("createdat", "paidat", "date");
  const buyer = order_date === -1 ? -1 : find("billingname", "shippingname", "customername");
  return {
    order_date,
    order_status: order_date === -1 ? -1 : find("financialstatus", "orderstatus", "status"),
    order_cancelled: order_date === -1 ? -1 : find("cancelledat", "canceledat"),
    email: find("email", "emailaddress", "e-mail", "mail", "billingemail", "customeremail"),
    // In an orders export "Name" is the order's own number.
    name: buyer !== -1 ? buyer : find("name", "fullname", "contactname", "customer"),
    phone: find("phone", "phonenumber", "tel", "telephone", "mobile"),
    last_purchase: find(
      "lastpurchase",
      "lastpurchaseat",
      "lastpurchasedate",
      "lastorder",
      "lastorderat",
      "lastorderdate",
      "lastordered",
    ),
    orders: find("orders", "orderscount", "ordercount", "totalorders", "numberoforders"),
    spent: find("totalspent", "totalspend", "spent", "spend", "lifetimevalue", "ltv"),
    country: find(
      "country",
      "countrycode",
      "billingcountry",
      "shippingcountry",
      "countryregion",
      "defaultaddresscountry",
      "defaultaddresscountrycode",
    ),
  };
}

/**
 * A country as an ISO alpha-2 code: the names owners' exports carry (the
 * shared country table), or any bare two-letter code. Anything else is
 * null and counted, never guessed.
 */
export function parseCountry(raw: string): string | null {
  const v = raw.trim();
  if (v === "") return null;
  const known = countryCode(v);
  if (known) return known;
  return /^[A-Za-z]{2}$/.test(v) ? v.toUpperCase() : null;
}

/** ISO-ish dates and the common day-month-year spellings; anything else is null, never guessed. */
export function parseDate(raw: string): string | null {
  const v = raw.trim();
  if (v === "") return null;
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(v);
  if (iso) {
    const t = Date.parse(v.length === 10 ? `${v}T00:00:00Z` : v);
    return Number.isNaN(t) ? null : new Date(t).toISOString();
  }
  const dmy = /^(\d{1,2})[./](\d{1,2})[./](\d{4})$/.exec(v);
  if (dmy) {
    const t = Date.UTC(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1]));
    return Number.isNaN(t) ? null : new Date(t).toISOString();
  }
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}

export function parseCount(raw: string): number | null {
  const v = raw.trim().replace(/[\s,]/g, "");
  if (!/^\d+$/.test(v)) return null;
  return Number.parseInt(v, 10);
}

// Shared with the bookings import (lib/bookings/rows.ts), so it lives in core.
export { parseMoneyMinor };

/* ── the import ── */

export interface ImportAttestation {
  status: ConsentStatus;
  /** The owner's words: what these contacts consented to, and how. */
  statement: string;
}

export interface ImportOptions {
  /** ISO 4217 for the spent column. Required when the CSV carries one; the column is ignored otherwise. */
  currency?: string;
}

export type RowOutcome =
  | { outcome: "imported"; contact_id: string }
  | { outcome: "suppressed"; reason: string }
  | { outcome: "already_exists"; refreshed?: true }
  | { outcome: "duplicate_in_batch" }
  /** An orders export: one more order of someone already read from this file. */
  | { outcome: "another_order" }
  | { outcome: "invalid"; reason: string };

export interface ImportResult {
  batch_id: string;
  imported: number;
  skipped: {
    suppressed: number;
    already_exists: number;
    duplicate_in_batch: number;
    invalid: number;
  };
  /**
   * Purchase columns present in the header, values that could not be read
   * (left null), and — P4-17 — how many contacts already here had their
   * purchase history refreshed from this file (consent never moves).
   */
  purchase: { columns: string[]; unreadable: number; refreshed: number };
  /** Whether the file had a country column, and how many values could not be read (left null). */
  country: { column: boolean; unreadable: number };
  rows: RowOutcome[];
}

/**
 * Import a CSV of contacts under one attestation. Row-level honesty:
 * every line gets an outcome, nothing is silently dropped, and the
 * batch is one decision-log entry with counts and a hash — no PII.
 */
export async function importContacts(
  accountId: string,
  csv: string,
  attestation: ImportAttestation,
  options: ImportOptions = {},
): Promise<ImportResult> {
  if (attestation.statement.trim() === "") {
    throw new ContactError(
      "an import needs your attestation: what did these contacts consent to, and how?",
      422,
    );
  }
  if (csv.length > MAX_BYTES) {
    throw new ContactError("that file is too large for one import: split it", 413);
  }
  const parsed = parseCsv(csv);
  if (parsed.length < 2) {
    throw new ContactError("the CSV needs a header row and at least one contact", 422);
  }
  if (parsed.length - 1 > MAX_ROWS) {
    throw new ContactError(`one import takes up to ${MAX_ROWS} rows: split the file`, 413);
  }
  const columns = mapHeader(parsed[0] as string[]);
  if (columns.email === -1 && columns.name === -1 && columns.phone === -1) {
    throw new ContactError(
      "no usable columns found: the header needs at least one of: email, name, phone",
      422,
    );
  }
  const currency = options.currency?.trim().toUpperCase() ?? "";
  if (columns.spent !== -1 && !/^[A-Z]{3}$/.test(currency)) {
    throw new ContactError(
      "the file has a spent column: say which currency it is in (three letters, e.g. EUR)",
      422,
    );
  }
  const orderFile = columns.order_date !== -1;
  const purchaseColumns = (["last_purchase", "orders", "spent"] as const).filter(
    (c) => columns[c] !== -1 || (c === "last_purchase" && orderFile),
  );
  let unreadable = 0;
  // The days each address bought on (TASKS-TEDI 125): every order of an orders
  // export, or the one last order a customers export gives.
  const days = new Map<string, Set<string>>();
  for (const raw of parsed.slice(1)) {
    const cell = (i: number) => (i >= 0 ? (raw[i] ?? "").trim() : "");
    const email = cell(columns.email);
    if (!email.includes("@")) continue;
    if (cell(columns.order_cancelled) !== "" || NOT_AN_ORDER.test(cell(columns.order_status)))
      continue;
    for (const v of [cell(columns.order_date), cell(columns.last_purchase)]) {
      if (v === "") continue;
      const at = parseDate(v);
      if (at === null) {
        if (v === cell(columns.order_date)) unreadable++;
        continue;
      }
      const key = normalizeEmail(email);
      days.set(key, (days.get(key) ?? new Set()).add(at.slice(0, 10)));
    }
  }

  const batchId = crypto.randomUUID();
  const source = `import batch ${batchId}: "${attestation.statement.trim()}"`;
  const seenInBatch = new Set<string>();
  const rows: RowOutcome[] = [];
  const counts = { suppressed: 0, already_exists: 0, duplicate_in_batch: 0, invalid: 0 };
  let imported = 0;
  let refreshed = 0;
  let countryUnreadable = 0;
  const hasCountry = columns.country !== -1;

  for (const raw of parsed.slice(1)) {
    const cell = (i: number) => (i >= 0 ? (raw[i] ?? "").trim() : "");
    const email = cell(columns.email);
    const named = cell(columns.name);
    const name = orderFile && /^#?\d+$/.test(named) ? "" : named;
    const phone = cell(columns.phone);

    if (!email && !name && !phone) {
      counts.invalid++;
      rows.push({ outcome: "invalid", reason: "empty row" });
      continue;
    }
    if (email && !email.includes("@")) {
      counts.invalid++;
      rows.push({ outcome: "invalid", reason: "not an email address" });
      continue;
    }
    const normalized = email ? normalizeEmail(email) : null;
    if (normalized) {
      if (orderFile && seenInBatch.has(normalized)) {
        rows.push({ outcome: "another_order" });
        continue;
      }
      if (seenInBatch.has(normalized)) {
        counts.duplicate_in_batch++;
        rows.push({ outcome: "duplicate_in_batch" });
        continue;
      }
      seenInBatch.add(normalized);
    }
    const suppressed = normalized ? await isSuppressed(accountId, normalized) : null;

    // Purchase history: read what can be read, count what cannot, invent nothing.
    const lastPurchaseRaw = cell(columns.last_purchase);
    const ordersRaw = cell(columns.orders);
    const spentRaw = cell(columns.spent);
    const bought = orderFile && normalized ? [...(days.get(normalized) ?? [])].sort() : [];
    const lastPurchase = orderFile
      ? bought.length > 0
        ? `${bought.at(-1)}T00:00:00.000Z`
        : null
      : lastPurchaseRaw
        ? parseDate(lastPurchaseRaw)
        : null;
    // Days, not rows: an export has a row per item, and two orders in a day are one visit.
    const orders = ordersRaw ? parseCount(ordersRaw) : bought.length > 0 ? bought.length : null;
    const spent = spentRaw ? parseMoneyMinor(spentRaw, currency) : null;
    if (!orderFile && lastPurchaseRaw && lastPurchase === null) unreadable++;
    if (ordersRaw && orders === null) unreadable++;
    if (spentRaw && spent === null) unreadable++;
    const countryRaw = cell(columns.country);
    const country = countryRaw ? parseCountry(countryRaw) : null;
    if (countryRaw && country === null) countryUnreadable++;

    // P4-17: a file with a last-order column measures purchases as of now.
    const at = new Date().toISOString();
    const hasDates = columns.last_purchase !== -1 || orderFile;
    const refresh = (email: string) =>
      purchaseColumns.length > 0
        ? refreshPurchases(accountId, email, {
            lastPurchase,
            orders,
            ordersAtLeast: !ordersRaw,
            spent,
            currency,
            at: hasDates ? at : null,
          })
        : Promise.resolve(false);

    if (normalized && suppressed) {
      // Never re-added (rules 22/23). An unsubscribed customer who is still
      // on the books has their purchases refreshed all the same — what they
      // bought is not marketing, and the campaign readback would otherwise
      // lose exactly the recipients who said no. An erased one has no row.
      counts.suppressed++;
      if (await refresh(normalized)) refreshed++;
      rows.push({ outcome: "suppressed", reason: suppressed });
      continue;
    }
    try {
      const [inserted] = await db
        .insert(contacts)
        .values({
          account_id: accountId,
          email: normalized,
          name: name || null,
          phone: phone || null,
          consent_status: attestation.status,
          consent_source: source,
          last_purchase_at: lastPurchase,
          last_activity_at: lastPurchase,
          orders_count: orders,
          total_spent_minor: spent,
          spent_currency: spent === null ? null : currency,
          country,
          purchase_refreshed_at: hasDates ? at : null,
        })
        .returning({ id: contacts.id });
      imported++;
      rows.push({ outcome: "imported", contact_id: inserted!.id });
    } catch (error) {
      const constraint = (error as { cause?: { constraint?: string } }).cause?.constraint;
      if (constraint === "contacts_account_email_idx") {
        counts.already_exists++;
        // P4-17: the shop's later export refreshes what it measures — the
        // purchase history, and nothing else. Consent, name, phone and
        // country stay as recorded; an unreadable or empty cell leaves the
        // stored value alone; the last order date never moves backwards (an
        // older file can't un-happen a purchase).
        const did = normalized !== null && (await refresh(normalized));
        if (did) refreshed++;
        rows.push(
          did ? { outcome: "already_exists", refreshed: true } : { outcome: "already_exists" },
        );
        continue;
      }
      throw error;
    }
  }

  await keepVisits(accountId, days);

  // The batch on the record — counts and a hash, no PII (rule 22).
  const [profile] = await db
    .select({ id: businessProfiles.id })
    .from(businessProfiles)
    .where(eq(businessProfiles.account_id, accountId));
  if (profile) {
    await db.insert(decisionLog).values({
      profile_id: profile.id,
      actor: "owner",
      kind: "import",
      ref_id: batchId,
      payload_hash: createHash("sha256")
        .update(
          JSON.stringify({
            account_id: accountId,
            batch_id: batchId,
            attestation_status: attestation.status,
            attestation_statement: attestation.statement.trim(),
            imported,
            ...counts,
            purchase_columns: purchaseColumns,
            purchase_refreshed: refreshed,
            country_column: hasCountry,
          }),
        )
        .digest("hex"),
    });
  }
  console.log(
    JSON.stringify({
      event: "contacts_imported",
      account_id: accountId,
      batch_id: batchId,
      imported,
      ...counts,
      purchase_columns: purchaseColumns,
      purchase_refreshed: refreshed,
      unreadable,
      country_column: hasCountry,
      country_unreadable: countryUnreadable,
    }),
  );
  return {
    batch_id: batchId,
    imported,
    skipped: counts,
    purchase: { columns: purchaseColumns, unreadable, refreshed },
    country: { column: hasCountry, unreadable: countryUnreadable },
    rows,
  };
}

/** The days bought, on the contacts these addresses belong to now. A day already there is one visit. */
async function keepVisits(
  accountId: string,
  days: ReadonlyMap<string, ReadonlySet<string>>,
): Promise<void> {
  const STEP = 500;
  const emails = [...days.keys()];
  for (let i = 0; i < emails.length; i += STEP) {
    const found = await db
      .select({ id: contacts.id, email: contacts.email })
      .from(contacts)
      .where(
        and(eq(contacts.account_id, accountId), inArray(contacts.email, emails.slice(i, i + STEP))),
      );
    const rows = found.flatMap((c) =>
      [...(days.get(c.email!) ?? [])].map((day) => ({
        account_id: accountId,
        contact_id: c.id,
        day,
      })),
    );
    for (let j = 0; j < rows.length; j += STEP) {
      await db
        .insert(contactVisits)
        .values(rows.slice(j, j + STEP))
        .onConflictDoNothing();
    }
  }
}

/**
 * P4-17: refresh an existing contact's purchase history from a later shop
 * export. Only readable values are written; the last order date is the
 * later of the stored and the exported one. `at` (set when the file has a
 * last-order column) records that the export measured this contact now.
 * Returns whether anything was written.
 */
async function refreshPurchases(
  accountId: string,
  email: string,
  v: {
    lastPurchase: string | null;
    orders: number | null;
    /** Counted from the orders in a file, which may hold only some of them: never lowers what is stored. */
    ordersAtLeast: boolean;
    spent: number | null;
    currency: string;
    at: string | null;
  },
): Promise<boolean> {
  const set: PgUpdateSetSource<typeof contacts> = {};
  if (v.lastPurchase !== null) {
    set.last_purchase_at = sql`GREATEST(${contacts.last_purchase_at}, ${v.lastPurchase}::timestamptz)`;
    set.last_activity_at = sql`GREATEST(${contacts.last_activity_at}, ${v.lastPurchase}::timestamptz)`;
  }
  if (v.orders !== null) {
    set.orders_count = v.ordersAtLeast
      ? sql`GREATEST(${contacts.orders_count}, ${v.orders}::int)`
      : v.orders;
  }
  if (v.spent !== null) {
    set.total_spent_minor = v.spent;
    set.spent_currency = v.currency;
  }
  if (v.at !== null) set.purchase_refreshed_at = v.at;
  if (Object.keys(set).length === 0) return false;
  const rows = await db
    .update(contacts)
    .set(set)
    .where(and(eq(contacts.account_id, accountId), eq(contacts.email, email)))
    .returning({ id: contacts.id });
  return rows.length === 1;
}
