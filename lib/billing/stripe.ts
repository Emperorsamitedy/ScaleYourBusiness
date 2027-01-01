// Payments — Session I (P1-50). Stripe Checkout for the one-off report.
//
// P6-05 moved this from lib/payments to lib/billing: it is SYB billing its
// own customer, not a business's money. lib/payments is now prepared
// payments only, under rule 26's gate (lib/payments/fence.test.ts), which
// allows no call to a payment provider there.
//
// No SDK: Stripe's API is form-encoded HTTP and the webhook signature is
// an HMAC — both are less code than the dependency. The rules that
// matter:
//   · "paid" is only ever written by the VERIFIED webhook. The success
//     redirect proves nothing — any browser can fabricate a URL.
//   · Price comes from the price book (lib/billing/price-book.ts); an
//     operator's REPORT_PRICE_MINOR + REPORT_CURRENCY still override it.
//     Money stays integer.
//   · When STRIPE_SECRET_KEY is absent, payments are NOT configured and
//     the report gate stands down (today's behaviour, logged). The gate
//     arms itself the moment the key exists.
//   · One bill for several businesses (I-52a, owner 2026-10-31: one
//     checkout, the first business at the report price, each extra one
//     at EXTRA_REPORT_PRICE_MINOR, default €29.00). One Checkout Session
//     carries a line per business and a payments row per business, all
//     joined by the session id, and the webhook marks them paid together.
//     I-52e (owner 2026-10-31: "go ahead with I-52e too"): once a person
//     has paid for any business they own, every business in a later
//     checkout is at the extra price, the first included.
//   · A discount code (2026-12-25) is Stripe's own promotion code, typed on
//     Stripe's page and made and limited in its dashboard; none is kept
//     here. What a code took off was never paid, so the webhook writes what
//     the session really took over the list price. A free one is 0.

import { createHmac, timingSafeEqual } from "node:crypto";
import { and, asc, desc, eq, gt, inArray, ne } from "drizzle-orm";
import { db } from "../../db";
import { businessProfiles, payments } from "../../db/schema";
import type { PlanRefusal } from "./price-book";
import { resolvePrice } from "./price-book";

export class PaymentError extends Error {
  readonly status: number;
  readonly reason: PlanRefusal | null;
  constructor(message: string, status = 400, reason: PlanRefusal | null = null) {
    super(message);
    this.name = "PaymentError";
    this.status = status;
    this.reason = reason;
  }
}

export function paymentsConfigured(): boolean {
  return typeof process.env.STRIPE_SECRET_KEY === "string" && process.env.STRIPE_SECRET_KEY !== "";
}

/**
 * The report's price — from the price book (the multi-market spec Part B):
 * the full-diagnosis row for the payer's country, else the default row.
 * REPORT_PRICE_MINOR + REPORT_CURRENCY, when an operator sets them, still
 * override it, as before; no price lives in code.
 */
export async function reportPrice(
  country: string | null = null,
): Promise<{ amount_minor: number; currency: string }> {
  // An empty env var (which hosted env editors happily produce) means
  // unset, not "the empty currency".
  const raw = process.env.REPORT_PRICE_MINOR || "";
  if (raw !== "") {
    const amount = Number.parseInt(raw, 10);
    if (!Number.isInteger(amount) || amount <= 0) {
      throw new PaymentError("REPORT_PRICE_MINOR must be a positive integer of minor units", 500);
    }
    return { amount_minor: amount, currency: (process.env.REPORT_CURRENCY || "eur").toLowerCase() };
  }
  const row = await resolvePrice("full_diagnosis", country ?? "*", today());
  return { amount_minor: row.list_amount_minor, currency: row.currency.toLowerCase() };
}

/**
 * I-52a: each business after the first in one checkout. Same currency as
 * the report; never more than the report price. From the price book's
 * extra-business row unless EXTRA_REPORT_PRICE_MINOR overrides it.
 */
export async function extraReportPrice(
  country: string | null = null,
): Promise<{ amount_minor: number; currency: string }> {
  const full = await reportPrice(country);
  const raw = process.env.EXTRA_REPORT_PRICE_MINOR || "";
  let amount: number;
  if (raw !== "") {
    amount = Number.parseInt(raw, 10);
    if (!Number.isInteger(amount) || amount <= 0) {
      throw new PaymentError(
        "EXTRA_REPORT_PRICE_MINOR must be a positive integer of minor units",
        500,
      );
    }
  } else {
    const row = await resolvePrice("extra_business", country ?? "*", today());
    if (row.currency.toLowerCase() !== full.currency) {
      throw new PaymentError(
        "the extra-business price is in another currency than the report",
        500,
      );
    }
    amount = row.list_amount_minor;
  }
  if (amount > full.amount_minor) {
    throw new PaymentError("EXTRA_REPORT_PRICE_MINOR can't be more than the report price", 500);
  }
  return { amount_minor: amount, currency: full.currency };
}

const today = () => new Date().toISOString().slice(0, 10);

/**
 * Pure: what each of `n` businesses costs in one checkout: the first in
 * full, the rest at the extra price. I-52e: an owner who has already paid
 * for one of their businesses pays the extra price for all of them.
 */
export function checkoutAmounts(
  n: number,
  full: number,
  extra: number,
  paidBefore = false,
): number[] {
  return Array.from({ length: Math.max(0, n) }, (_, i) => (i === 0 && !paidBefore ? full : extra));
}

/** The businesses of `profileIds` already paid for, a free one (a 100% code) included. */
export async function paidProfiles(profileIds: readonly string[]): Promise<Set<string>> {
  if (profileIds.length === 0) return new Set();
  const rows = await db
    .select({ profile_id: payments.profile_id })
    .from(payments)
    .where(and(inArray(payments.profile_id, [...profileIds]), eq(payments.status, "paid")));
  return new Set(rows.map((r) => r.profile_id));
}

/**
 * I-52e: has any of these businesses been paid for with money? A report a
 * 100% code made free opens that business, and earns no lower price.
 */
export async function anyPaidWithMoney(profileIds: readonly string[]): Promise<boolean> {
  if (profileIds.length === 0) return false;
  const [row] = await db
    .select({ id: payments.id })
    .from(payments)
    .where(
      and(
        inArray(payments.profile_id, [...profileIds]),
        eq(payments.status, "paid"),
        gt(payments.amount_minor, 0),
      ),
    )
    .limit(1);
  return row !== undefined;
}

/** Has this profile a verified payment? The report gate's one question. */
export async function hasPaidReport(profileId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: payments.id })
    .from(payments)
    .where(and(eq(payments.profile_id, profileId), eq(payments.status, "paid")))
    .limit(1);
  return row !== undefined;
}

export interface CheckoutStart {
  checkout_url: string;
  checkout_session_id: string;
  /** The whole checkout: every business in it. */
  amount_minor: number;
  currency: string;
  /** I-52a: how many businesses it pays for. */
  businesses: number;
}

/** I-52a: another business the same owner pays for in this checkout. */
export interface AlsoBusiness {
  profile_id: string;
  /** Its own name, for the Stripe line and receipt; null before the interview names it. */
  name: string | null;
}

/** I-52a: at most this many businesses in one checkout. */
export const MAX_CHECKOUT_BUSINESSES = 20;

/**
 * Create a Stripe Checkout Session for this profile's report, and for
 * the `also` businesses' reports in the same payment (I-52a), and record
 * one pending row per business. Repeat calls create new attempts; only a
 * webhook can make any of them paid. The caller decides who may pay for
 * which business; this refuses an `also` business that is this one,
 * repeated, already paid, or not a business.
 */
export async function startCheckout(
  profileId: string,
  appUrl: string,
  also: readonly AlsoBusiness[] = [],
  /** I-52e: the payer has already paid for another business they own (the caller checks). */
  paidBefore = false,
): Promise<CheckoutStart> {
  if (!paymentsConfigured()) throw new PaymentError("payments are not configured", 503);
  const key = process.env.STRIPE_SECRET_KEY as string;
  const price = await reportPrice();
  const extra = also.length > 0 || paidBefore ? await extraReportPrice() : price;

  const ids = [profileId, ...also.map((a) => a.profile_id)];
  if (new Set(ids).size !== ids.length) {
    throw new PaymentError("a business can be in a checkout only once", 400);
  }
  if (ids.length > MAX_CHECKOUT_BUSINESSES) {
    throw new PaymentError(
      `one checkout pays for at most ${MAX_CHECKOUT_BUSINESSES} businesses`,
      400,
    );
  }
  const found = await db
    .select({ id: businessProfiles.id, account_id: businessProfiles.account_id })
    .from(businessProfiles)
    .where(inArray(businessProfiles.id, ids));
  const accountOf = new Map(found.map((p) => [p.id, p.account_id]));
  if (!accountOf.has(profileId)) throw new PaymentError("no such profile", 404);
  if (also.some((a) => !accountOf.has(a.profile_id))) {
    throw new PaymentError("no such business", 404);
  }
  // Review 2026-11-01: this business too, so a direct POST can't charge a paid report again.
  const paid = await paidProfiles(ids);
  if (paid.has(profileId)) throw new PaymentError("this report is already paid for", 409);
  if (paid.size > 0) throw new PaymentError("that business is already paid for", 409);

  const amounts = checkoutAmounts(ids.length, price.amount_minor, extra.amount_minor, paidBefore);
  const params = new URLSearchParams({
    mode: "payment",
    success_url: `${appUrl}/report?checkout=success`,
    cancel_url: `${appUrl}/report?checkout=cancelled`,
    // Stripe's page shows its own code field; the codes live in its dashboard.
    allow_promotion_codes: "true",
    "metadata[profile_id]": profileId,
  });
  const names = ["ScaleX business diagnosis", ...also.map((a) => alsoLine(a.name))];
  names.forEach((name, i) => {
    params.set(`line_items[${i}][price_data][currency]`, price.currency);
    params.set(`line_items[${i}][price_data][unit_amount]`, String(amounts[i]));
    params.set(`line_items[${i}][price_data][product_data][name]`, name);
    params.set(`line_items[${i}][quantity]`, "1");
  });
  if (also.length > 0) params.set("metadata[businesses]", String(ids.length));
  if (paidBefore) params.set("metadata[returning_owner]", "true");

  const res = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: params.toString(),
  });
  const body = (await res.json()) as { id?: string; url?: string; error?: { message?: string } };
  if (!res.ok || !body.id || !body.url) {
    console.error(
      JSON.stringify({
        event: "checkout_create_failed",
        status: res.status,
        message: body.error?.message,
      }),
    );
    throw new PaymentError("could not start the payment", 502);
  }

  const sessionId = body.id;
  await db.insert(payments).values(
    ids.map((id, i) => ({
      account_id: accountOf.get(id)!,
      profile_id: id,
      checkout_session_id: sessionId,
      amount_minor: amounts[i]!,
      currency: price.currency,
    })),
  );

  return {
    checkout_url: body.url,
    checkout_session_id: sessionId,
    amount_minor: amounts.reduce((a, b) => a + b, 0),
    currency: price.currency,
    businesses: ids.length,
  };
}

/** Pure: the Stripe line for another business; its name, else a plain stand-in. */
export function alsoLine(name: string | null): string {
  const n = name?.trim();
  return n
    ? `ScaleX business diagnosis: ${n.slice(0, 80)}`
    : "ScaleX business diagnosis: another business";
}

/** Signature window — Stripe's own recommendation. */
const TOLERANCE_SECONDS = 300;

/**
 * Verify a Stripe webhook signature (t + v1 HMAC-SHA256 over
 * `${t}.${body}`), constant-time. Returns false rather than throwing:
 * the route turns false into a 400 without leaking which part failed.
 */
export function verifyStripeSignature(
  rawBody: string,
  signatureHeader: string | null,
  secret: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): boolean {
  if (!signatureHeader) return false;
  const parts = new Map<string, string[]>();
  for (const piece of signatureHeader.split(",")) {
    const [k, v] = piece.split("=", 2);
    if (!k || v === undefined) continue;
    const list = parts.get(k.trim()) ?? [];
    list.push(v);
    parts.set(k.trim(), list);
  }
  const t = Number.parseInt(parts.get("t")?.[0] ?? "", 10);
  const candidates = parts.get("v1") ?? [];
  if (!Number.isFinite(t) || candidates.length === 0) return false;
  if (Math.abs(nowSeconds - t) > TOLERANCE_SECONDS) return false;

  const expected = createHmac("sha256", secret).update(`${t}.${rawBody}`).digest("hex");
  const expectedBuf = Buffer.from(expected, "utf8");
  return candidates.some((candidate) => {
    const buf = Buffer.from(candidate, "utf8");
    return buf.length === expectedBuf.length && timingSafeEqual(buf, expectedBuf);
  });
}

/** The parts of a Checkout Session the webhook reads to settle it. */
export interface SettledSession {
  payment_status?: string | null;
  /** What was really charged, after any code, in minor units. */
  amount_total?: number | null;
  currency?: string | null;
}

/**
 * Pure: does this verified event mean the checkout is settled? Paid means
 * PAID: "completed" also fires with payment_status "unpaid" for delayed
 * methods (SEPA, bank transfer), whose money may never arrive; those settle
 * on async_payment_succeeded (the security review of 2026-10-17). A code
 * that takes everything off completes with nothing to collect:
 * "no_payment_required" and a total of 0, both of which are asked for.
 */
export function checkoutSettled(eventType: string | undefined, session: SettledSession): boolean {
  if (eventType === "checkout.session.async_payment_succeeded") return true;
  if (eventType !== "checkout.session.completed") return false;
  return (
    session.payment_status === "paid" ||
    (session.payment_status === "no_payment_required" && session.amount_total === 0)
  );
}

/**
 * Pure: what each business paid, when the checkout took `total` for lines
 * listed at `list`: each its share of the total, whole minor units, the odd
 * ones to the largest remainders, so the parts add up to `total` exactly.
 */
export function splitPaid(total: number, list: readonly number[]): number[] {
  const sum = list.reduce((a, b) => a + b, 0);
  if (sum <= 0) return list.map((_, i) => (i === 0 ? total : 0));
  const shares = list.map((amount, i) => {
    const exact = BigInt(total) * BigInt(amount);
    return { i, whole: Number(exact / BigInt(sum)), rest: Number(exact % BigInt(sum)) };
  });
  let left = total - shares.reduce((a, s) => a + s.whole, 0);
  const parts = shares.map((s) => s.whole);
  for (const s of [...shares].sort((a, b) => b.rest - a.rest || a.i - b.i)) {
    if (left <= 0) break;
    parts[s.i]! += 1;
    left -= 1;
  }
  return parts;
}

/**
 * Pure: the session's total, when it can be recorded against rows in
 * `currency`. Null keeps the list price: no total was sent, or it is in
 * another currency (never converted, rule 1). Nothing is nothing in any
 * currency.
 */
export function paidTotal(session: SettledSession, currency: string): number | null {
  const total = session.amount_total;
  if (typeof total !== "number" || !Number.isSafeInteger(total) || total < 0) return null;
  if (total === 0) return 0;
  const same = !session.currency || session.currency.toLowerCase() === currency.toLowerCase();
  return same ? total : null;
}

/**
 * Mark a checkout session paid: every business it paid for (I-52a), in one
 * transaction, each row with its share of what was really paid. Idempotent:
 * Stripe retries webhooks, and a second delivery of the same event must
 * change nothing.
 */
export async function markCheckoutPaid(
  checkoutSessionId: string,
  session: SettledSession = {},
): Promise<"paid" | "already" | "unknown"> {
  return db.transaction(async (tx) => {
    // Locked, so two deliveries at once can't both split it. The order only
    // decides which business takes an odd cent, the same one every time.
    const rows = await tx
      .select()
      .from(payments)
      .where(eq(payments.checkout_session_id, checkoutSessionId))
      .orderBy(desc(payments.amount_minor), asc(payments.id))
      .for("update");
    if (rows.length === 0) return "unknown";
    if (rows.every((r) => r.status === "paid")) return "already";
    const total = paidTotal(session, rows[0]!.currency);
    if (total === null && typeof session.amount_total === "number") {
      console.error(
        JSON.stringify({
          event: "checkout_total_not_recorded",
          session: checkoutSessionId,
          currency: session.currency ?? null,
        }),
      );
    }
    const list = rows.map((r) => r.amount_minor);
    const parts = total === null ? list : splitPaid(total, list);
    const paid_at = new Date().toISOString();
    for (const [i, row] of rows.entries()) {
      await tx
        .update(payments)
        .set({ status: "paid", paid_at, amount_minor: parts[i]! })
        .where(and(eq(payments.id, row.id), ne(payments.status, "paid")));
    }
    return "paid";
  });
}
