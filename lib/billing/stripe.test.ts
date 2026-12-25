// Session I — P1-50. The properties that make payment trustworthy:
// only the verified webhook writes "paid", the signature check rejects
// everything a forger can send, marking is idempotent under Stripe's
// redelivery, and the price stays integer minor units.

import "dotenv/config";
import { createHmac } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { db } from "../../db";
import {
  accounts,
  businessProfiles,
  diagnosisCredits,
  fieldRecords,
  payments,
} from "../../db/schema";
import { bootstrapIntake } from "../intake/service";
import {
  alsoLine,
  checkoutAmounts,
  checkoutSettled,
  extraReportPrice,
  hasPaidReport,
  markCheckoutPaid,
  paidTotal,
  paymentsConfigured,
  reportPrice,
  splitPaid,
  verifyStripeSignature,
} from "./stripe";
import { POST as webhook } from "../../app/api/stripe/webhook/route";

const SECRET = "whsec_test_secret";

function sign(body: string, t = Math.floor(Date.now() / 1000), secret = SECRET): string {
  const v1 = createHmac("sha256", secret).update(`${t}.${body}`).digest("hex");
  return `t=${t},v1=${v1}`;
}

const created: { account_id: string; profile_id: string }[] = [];

afterEach(() => {
  vi.unstubAllEnvs();
});

afterAll(async () => {
  for (const s of created) {
    await db.delete(diagnosisCredits).where(eq(diagnosisCredits.profile_id, s.profile_id));
    await db.delete(payments).where(eq(payments.profile_id, s.profile_id));
    await db.delete(fieldRecords).where(eq(fieldRecords.profile_id, s.profile_id));
    await db.delete(businessProfiles).where(eq(businessProfiles.id, s.profile_id));
    await db.delete(accounts).where(eq(accounts.id, s.account_id));
  }
});

describe("P1-50 — webhook signature", () => {
  const body = '{"type":"checkout.session.completed"}';

  it("accepts a correctly signed body", () => {
    expect(verifyStripeSignature(body, sign(body), SECRET)).toBe(true);
  });

  it("rejects a tampered body — the signature covers every byte", () => {
    expect(verifyStripeSignature(body + " ", sign(body), SECRET)).toBe(false);
  });

  it("rejects the right body signed with the wrong secret", () => {
    expect(verifyStripeSignature(body, sign(body, undefined, "whsec_other"), SECRET)).toBe(false);
  });

  it("rejects a stale timestamp — replaying a captured webhook fails", () => {
    const old = Math.floor(Date.now() / 1000) - 3600;
    expect(verifyStripeSignature(body, sign(body, old), SECRET)).toBe(false);
  });

  it("rejects a missing or mangled header", () => {
    expect(verifyStripeSignature(body, null, SECRET)).toBe(false);
    expect(verifyStripeSignature(body, "t=,v1=", SECRET)).toBe(false);
    expect(verifyStripeSignature(body, "v1=deadbeef", SECRET)).toBe(false);
  });
});

describe("P1-50 — paid state", () => {
  it("marking paid is idempotent, and hasPaidReport follows the row", async () => {
    const s = await bootstrapIntake();
    created.push(s);
    const sessionId = `cs_test_${crypto.randomUUID().slice(0, 12)}`;
    await db.insert(payments).values({
      account_id: s.account_id,
      profile_id: s.profile_id,
      checkout_session_id: sessionId,
      amount_minor: 4900,
      currency: "eur",
    });

    expect(await hasPaidReport(s.profile_id)).toBe(false);
    expect(await markCheckoutPaid(sessionId)).toBe("paid");
    expect(await markCheckoutPaid(sessionId)).toBe("already"); // Stripe redelivers
    expect(await hasPaidReport(s.profile_id)).toBe(true);
  });

  it("a checkout session we never created is 'unknown', not an insert", async () => {
    expect(await markCheckoutPaid("cs_test_never_seen")).toBe("unknown");
  });
});

describe("P1-50 — configuration", () => {
  it("price comes from the price book's default row, in integer minor units, and env overrides it", async () => {
    vi.stubEnv("REPORT_PRICE_MINOR", "");
    vi.stubEnv("REPORT_CURRENCY", "");
    expect(await reportPrice()).toEqual({ amount_minor: 4900, currency: "eur" });
    vi.stubEnv("REPORT_PRICE_MINOR", "2900");
    vi.stubEnv("REPORT_CURRENCY", "USD");
    expect(await reportPrice()).toEqual({ amount_minor: 2900, currency: "usd" });
  });

  it("a nonsense price refuses to price rather than guessing", async () => {
    vi.stubEnv("REPORT_PRICE_MINOR", "49.00");
    await expect(reportPrice()).resolves.toBeDefined(); // parseInt("49.00") === 49 — integer, allowed
    vi.stubEnv("REPORT_PRICE_MINOR", "-100");
    await expect(reportPrice()).rejects.toThrow();
    vi.stubEnv("REPORT_PRICE_MINOR", "abc");
    await expect(reportPrice()).rejects.toThrow();
  });

  it("the gate is unarmed without a key and armed with one", () => {
    vi.stubEnv("STRIPE_SECRET_KEY", "");
    expect(paymentsConfigured()).toBe(false);
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_x");
    expect(paymentsConfigured()).toBe(true);
  });
});

describe("security review 2026-10-17 — paid means paid", () => {
  async function pending() {
    const s = await bootstrapIntake();
    created.push(s);
    const sessionId = `cs_test_${crypto.randomUUID().slice(0, 12)}`;
    await db.insert(payments).values({
      account_id: s.account_id,
      profile_id: s.profile_id,
      checkout_session_id: sessionId,
      amount_minor: 4900,
      currency: "eur",
    });
    return { ...s, sessionId };
  }
  function deliver(event: unknown) {
    const body = JSON.stringify(event);
    return webhook(
      new Request("http://localhost/api/stripe/webhook", {
        method: "POST",
        headers: { "stripe-signature": sign(body) },
        body,
      }) as never,
    );
  }

  it("THE ATTACK: a completed checkout still awaiting a delayed payment does NOT unlock the report", async () => {
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", SECRET);
    const p = await pending();
    const res = await deliver({
      type: "checkout.session.completed",
      data: { object: { id: p.sessionId, payment_status: "unpaid" } },
    });
    expect(res.status).toBe(200);
    expect(await hasPaidReport(p.profile_id)).toBe(false);

    // The money arriving later is what unlocks it.
    await deliver({
      type: "checkout.session.async_payment_succeeded",
      data: { object: { id: p.sessionId, payment_status: "paid" } },
    });
    expect(await hasPaidReport(p.profile_id)).toBe(true);
  });

  it("a completed, paid checkout unlocks at once", async () => {
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", SECRET);
    const p = await pending();
    await deliver({
      type: "checkout.session.completed",
      data: { object: { id: p.sessionId, payment_status: "paid" } },
    });
    expect(await hasPaidReport(p.profile_id)).toBe(true);
  });
});

// I-52a (owner, 2026-10-31): one checkout, the first business in full and each extra at €29.
describe("I-52a — one bill for several businesses", () => {
  it("prices the first in full and the rest at the extra price", () => {
    expect(checkoutAmounts(1, 4900, 2900)).toEqual([4900]);
    expect(checkoutAmounts(3, 4900, 2900)).toEqual([4900, 2900, 2900]);
    expect(checkoutAmounts(0, 4900, 2900)).toEqual([]);
  });

  // I-52e (owner, 2026-10-31): an owner who already paid for one business pays the extra price for all.
  it("an owner who has paid before pays the extra price for every business, the first too", () => {
    expect(checkoutAmounts(1, 4900, 2900, true)).toEqual([2900]);
    expect(checkoutAmounts(2, 4900, 2900, true)).toEqual([2900, 2900]);
    expect(checkoutAmounts(1, 4900, 2900, false)).toEqual([4900]);
  });

  it("the extra price comes from the price book, follows env, and is never more than the report", async () => {
    vi.stubEnv("REPORT_PRICE_MINOR", "");
    vi.stubEnv("REPORT_CURRENCY", "");
    vi.stubEnv("EXTRA_REPORT_PRICE_MINOR", "");
    expect(await extraReportPrice()).toEqual({ amount_minor: 2900, currency: "eur" });
    vi.stubEnv("EXTRA_REPORT_PRICE_MINOR", "3900");
    expect((await extraReportPrice()).amount_minor).toBe(3900);
    vi.stubEnv("EXTRA_REPORT_PRICE_MINOR", "5000");
    await expect(extraReportPrice()).rejects.toThrow(/more than the report price/);
    vi.stubEnv("EXTRA_REPORT_PRICE_MINOR", "-1");
    await expect(extraReportPrice()).rejects.toThrow();
  });

  it("names the extra business on its line, or says another business", () => {
    expect(alsoLine("Lumen Studio")).toBe("ScaleX business diagnosis: Lumen Studio");
    expect(alsoLine("  ")).toBe("ScaleX business diagnosis: another business");
    expect(alsoLine(null)).toBe("ScaleX business diagnosis: another business");
  });

  it("the webhook's mark pays every business of the session, and only once", async () => {
    const one = await bootstrapIntake();
    const two = await bootstrapIntake();
    created.push(one, two);
    const session = `cs_test_two_${crypto.randomUUID()}`;
    await db.insert(payments).values([
      {
        account_id: one.account_id,
        profile_id: one.profile_id,
        checkout_session_id: session,
        amount_minor: 4900,
        currency: "eur",
      },
      {
        account_id: two.account_id,
        profile_id: two.profile_id,
        checkout_session_id: session,
        amount_minor: 2900,
        currency: "eur",
      },
    ]);
    expect(await markCheckoutPaid(session)).toBe("paid");
    expect(await hasPaidReport(one.profile_id)).toBe(true);
    expect(await hasPaidReport(two.profile_id)).toBe(true);
    expect(await markCheckoutPaid(session)).toBe("already");
  });
});

// 2026-12-25: Stripe's promotion codes. A code that takes everything off
// opens the report, and what is recorded is what was really paid.
describe("discount codes: the report opens, and only real money is recorded", () => {
  async function checkout(lists: number[]) {
    const session = `cs_test_code_${crypto.randomUUID()}`;
    const businesses = [];
    for (const amount_minor of lists) {
      const s = await bootstrapIntake();
      created.push(s);
      businesses.push(s);
      await db.insert(payments).values({
        account_id: s.account_id,
        profile_id: s.profile_id,
        checkout_session_id: session,
        amount_minor,
        currency: "eur",
      });
    }
    return { session, businesses };
  }
  async function deliver(object: Record<string, unknown>, type = "checkout.session.completed") {
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", SECRET);
    const body = JSON.stringify({ type, data: { object: { mode: "payment", ...object } } });
    const res = await webhook(
      new Request("http://localhost/api/stripe/webhook", {
        method: "POST",
        headers: { "stripe-signature": sign(body) },
        body,
      }) as never,
    );
    expect(res.status).toBe(200);
  }
  const rowsOf = async (session: string) =>
    (await db.select().from(payments).where(eq(payments.checkout_session_id, session))).sort(
      (a, b) => b.amount_minor - a.amount_minor,
    );
  const creditsOf = (profileId: string) =>
    db.select().from(diagnosisCredits).where(eq(diagnosisCredits.profile_id, profileId));

  it("a 100% code opens the report, records 0 and leaves nothing to credit", async () => {
    const { session, businesses } = await checkout([4900]);
    const free = {
      id: session,
      payment_status: "no_payment_required",
      amount_total: 0,
      currency: "eur",
    };
    await deliver(free);
    expect(await hasPaidReport(businesses[0]!.profile_id)).toBe(true);
    const first = await rowsOf(session);
    expect(first).toMatchObject([{ status: "paid", amount_minor: 0 }]);
    expect(await creditsOf(businesses[0]!.profile_id)).toEqual([]);
    await deliver(free); // Stripe redelivers
    expect(await rowsOf(session)).toEqual(first);
    expect(await creditsOf(businesses[0]!.profile_id)).toEqual([]);
  });

  it("a full payment records and credits the whole price, once", async () => {
    const { session, businesses } = await checkout([4900]);
    const paid = { id: session, payment_status: "paid", amount_total: 4900, currency: "eur" };
    await deliver(paid);
    const first = await rowsOf(session);
    expect(first).toMatchObject([{ status: "paid", amount_minor: 4900 }]);
    expect(await creditsOf(businesses[0]!.profile_id)).toMatchObject([{ amount_minor: 4900 }]);
    await deliver(paid);
    expect(await rowsOf(session)).toEqual(first);
    expect(await creditsOf(businesses[0]!.profile_id)).toHaveLength(1);
  });

  it("a part discount records and credits the smaller amount", async () => {
    const { session, businesses } = await checkout([4900]);
    await deliver({ id: session, payment_status: "paid", amount_total: 2450, currency: "eur" });
    expect(await rowsOf(session)).toMatchObject([{ status: "paid", amount_minor: 2450 }]);
    expect(await creditsOf(businesses[0]!.profile_id)).toMatchObject([{ amount_minor: 2450 }]);
  });

  it("fails: an unpaid session opens nothing and keeps its price, whatever its total", async () => {
    const { session, businesses } = await checkout([4900]);
    await deliver({ id: session, payment_status: "unpaid", amount_total: 2450, currency: "eur" });
    await deliver({ id: session, payment_status: "no_payment_required", amount_total: 4900 });
    expect(await hasPaidReport(businesses[0]!.profile_id)).toBe(false);
    expect(await rowsOf(session)).toMatchObject([{ status: "pending", amount_minor: 4900 }]);
  });

  it("two businesses in one checkout share what was paid, to the cent", async () => {
    const { session, businesses } = await checkout([4900, 2900]);
    await deliver({ id: session, payment_status: "paid", amount_total: 3901, currency: "eur" });
    const rows = await rowsOf(session);
    expect(rows.map((r) => r.amount_minor)).toEqual([2451, 1450]);
    expect(rows.every((r) => r.status === "paid")).toBe(true);
    for (const b of businesses) {
      expect(await hasPaidReport(b.profile_id)).toBe(true);
      expect(await creditsOf(b.profile_id)).toHaveLength(1);
    }
  });

  it("two businesses made free by one code both open, with no credit", async () => {
    const { session, businesses } = await checkout([4900, 2900]);
    await deliver({ id: session, payment_status: "no_payment_required", amount_total: 0 });
    expect((await rowsOf(session)).map((r) => r.amount_minor)).toEqual([0, 0]);
    for (const b of businesses) {
      expect(await hasPaidReport(b.profile_id)).toBe(true);
      expect(await creditsOf(b.profile_id)).toEqual([]);
    }
  });

  it("two deliveries at once split it once", async () => {
    const { session } = await checkout([4900, 2900]);
    const settled = { payment_status: "paid", amount_total: 3900, currency: "eur" };
    const outcomes = await Promise.all([
      markCheckoutPaid(session, settled),
      markCheckoutPaid(session, settled),
    ]);
    expect(outcomes.sort()).toEqual(["already", "paid"]);
    expect((await rowsOf(session)).map((r) => r.amount_minor)).toEqual([2450, 1450]);
  });

  it("settles on paid, on free, and on a delayed payment arriving; never on unpaid", () => {
    const done = "checkout.session.completed";
    expect(checkoutSettled(done, { payment_status: "paid", amount_total: 4900 })).toBe(true);
    expect(checkoutSettled(done, { payment_status: "paid", amount_total: 0 })).toBe(true);
    expect(checkoutSettled(done, { payment_status: "no_payment_required", amount_total: 0 })).toBe(
      true,
    );
    expect(checkoutSettled("checkout.session.async_payment_succeeded", {})).toBe(true);
    expect(checkoutSettled(done, { payment_status: "unpaid", amount_total: 0 })).toBe(false);
    expect(checkoutSettled(done, { payment_status: "no_payment_required" })).toBe(false);
    expect(checkoutSettled(done, {})).toBe(false);
    expect(checkoutSettled("checkout.session.expired", { payment_status: "paid" })).toBe(false);
  });

  it("the parts always add up to what was paid", () => {
    expect(splitPaid(7800, [4900, 2900])).toEqual([4900, 2900]);
    expect(splitPaid(0, [4900, 2900])).toEqual([0, 0]);
    expect(splitPaid(100, [2900, 2900, 2900])).toEqual([34, 33, 33]);
    for (const total of [1, 2, 99, 3901, 7799]) {
      const parts = splitPaid(total, [4900, 2900, 2900]);
      expect(parts.reduce((a, b) => a + b, 0)).toBe(total);
      expect(parts.every((p) => Number.isInteger(p) && p >= 0)).toBe(true);
    }
  });

  it("a total in another currency, or none, keeps the list price; it is never converted", () => {
    expect(paidTotal({ amount_total: 2450, currency: "EUR" }, "eur")).toBe(2450);
    expect(paidTotal({ amount_total: 0, currency: "huf" }, "eur")).toBe(0);
    expect(paidTotal({ amount_total: 990_000, currency: "huf" }, "eur")).toBeNull();
    expect(paidTotal({}, "eur")).toBeNull();
    expect(paidTotal({ amount_total: -1 }, "eur")).toBeNull();
  });
});
