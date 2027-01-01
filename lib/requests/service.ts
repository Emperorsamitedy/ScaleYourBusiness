// "Missing something?" (TASKS-TEDI 137): somebody at a business asks for what
// ScaleX doesn't do yet, the team answers on /ops with a price, and an owner
// says yes or no. A yes is kept for the team and charges nothing.

import { and, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { db } from "../../db";
import { featureRequests, users } from "../../db/schema";
import { currencyRow } from "../core/currency-table";
import { isIsoCurrency, parseMoneyMinor } from "../core/money";

export const REQUEST_RULES = {
  max_words: 1000,
  max_answer: 1000,
  /** Requests one business can have waiting for an answer. */
  max_open: 10,
  /** The newest ones a screen lists. */
  shown: 10,
} as const;

export interface FeatureRequest {
  id: string;
  words: string;
  asked_at: string;
  answer: string | null;
  price: { amount_minor: number; currency: string; every: "once" | "month" } | null;
  accepted: boolean | null;
}

export type AskOutcome = "kept" | "empty" | "long" | "full";

/** Keep what was asked for. Asking again in the same words while it waits keeps the first. */
export async function askForFeature(args: {
  accountId: string;
  userId: string | null;
  words: string;
}): Promise<AskOutcome> {
  const words = args.words.trim();
  if (words === "") return "empty";
  if (words.length > REQUEST_RULES.max_words) return "long";
  return db.transaction(async (tx) => {
    // Two presses at once are one request.
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${`feature-request:${args.accountId}`}, 0))`,
    );
    const open = await tx
      .select({ words: featureRequests.words })
      .from(featureRequests)
      .where(
        and(eq(featureRequests.account_id, args.accountId), isNull(featureRequests.answered_at)),
      );
    if (open.some((r) => r.words === words)) return "kept";
    if (open.length >= REQUEST_RULES.max_open) return "full";
    await tx
      .insert(featureRequests)
      .values({ account_id: args.accountId, asked_by: args.userId, words });
    return "kept";
  });
}

type Row = typeof featureRequests.$inferSelect;

function asRequest(r: Row): FeatureRequest {
  return {
    id: r.id,
    words: r.words,
    asked_at: r.created_at,
    answer: r.answer,
    price:
      r.price_minor !== null && r.price_currency !== null && r.price_every !== null
        ? {
            amount_minor: r.price_minor,
            currency: r.price_currency,
            every: r.price_every === "month" ? "month" : "once",
          }
        : null,
    accepted: r.accepted,
  };
}

export async function requestsOf(accountId: string): Promise<FeatureRequest[]> {
  const rows = await db
    .select()
    .from(featureRequests)
    .where(eq(featureRequests.account_id, accountId))
    // A price that waits for a yes is never pushed off the list by newer requests, and
    // what was just answered or decided on stays in sight.
    .orderBy(
      sql`(${featureRequests.price_minor} IS NOT NULL AND ${featureRequests.decided_at} IS NULL) DESC`,
      sql`coalesce(${featureRequests.decided_at}, ${featureRequests.answered_at}, ${featureRequests.created_at}) DESC`,
    )
    .limit(REQUEST_RULES.shown);
  return rows.map(asRequest);
}

/** The owner's yes or no to a price. Once: the first answer stands. */
export async function decideRequest(args: {
  accountId: string;
  id: string;
  accept: boolean;
}): Promise<boolean> {
  const done = await db
    .update(featureRequests)
    .set({ accepted: args.accept, decided_at: new Date().toISOString() })
    .where(
      and(
        eq(featureRequests.id, args.id),
        eq(featureRequests.account_id, args.accountId),
        isNotNull(featureRequests.price_minor),
        isNull(featureRequests.decided_at),
      ),
    )
    .returning({ id: featureRequests.id });
  return done.length > 0;
}

/** The smallest step a price shows in: a forint price has no fillér. */
function roundingStep(currency: string): number {
  try {
    return currencyRow(currency).rounding_increment_minor;
  } catch {
    return 1;
  }
}

export class RequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RequestError";
  }
}

/** The team's answer, from /ops. Once: a price can't change between an owner reading it and saying yes. */
export async function answerRequest(args: {
  id: string;
  answer: string;
  /** As typed; empty for an answer with no price. */
  price: string;
  currency: string;
  every: string;
  actor: string;
}): Promise<void> {
  const answer = args.answer.trim();
  if (args.actor.trim() === "") throw new RequestError("say who is answering");
  if (answer === "") throw new RequestError("write the answer");
  if (answer.length > REQUEST_RULES.max_answer) throw new RequestError("the answer is too long");
  let price: Pick<Row, "price_minor" | "price_currency" | "price_every"> = {
    price_minor: null,
    price_currency: null,
    price_every: null,
  };
  if (args.price.trim() !== "") {
    const currency = args.currency.trim().toUpperCase();
    if (!isIsoCurrency(currency)) throw new RequestError("the currency is three letters, like EUR");
    const minor = parseMoneyMinor(args.price, currency);
    if (minor === null || minor < 0) throw new RequestError("the price can't be read");
    if (minor % roundingStep(currency) !== 0) {
      throw new RequestError(`the price is in whole ${currency}: that is how it shows`);
    }
    if (args.every !== "once" && args.every !== "month") {
      throw new RequestError("say whether the price is once or every month");
    }
    price = { price_minor: minor, price_currency: currency, price_every: args.every };
  }
  const done = await db
    .update(featureRequests)
    .set({
      ...price,
      answer,
      answered_by: args.actor.trim(),
      answered_at: new Date().toISOString(),
    })
    .where(and(eq(featureRequests.id, args.id), isNull(featureRequests.answered_at)))
    .returning({ id: featureRequests.id });
  if (done.length === 0)
    throw new RequestError("that request isn't there, or has its answer already");
}

export interface OpsRequest extends FeatureRequest {
  email: string | null;
}

/** For /ops: what waits for an answer, then what an owner said yes to, newest first. */
export async function requestsForOps(): Promise<OpsRequest[]> {
  const rows = await db
    .select({ r: featureRequests, email: users.email })
    .from(featureRequests)
    .leftJoin(users, eq(users.id, featureRequests.asked_by))
    .where(sql`${featureRequests.answered_at} IS NULL OR ${featureRequests.accepted}`)
    .orderBy(sql`${featureRequests.answered_at} IS NOT NULL`, desc(featureRequests.created_at))
    .limit(100);
  return rows.map(({ r, email }) => ({ ...asRequest(r), email }));
}
