// Giving a Google sign-in back (task 120). ScaleX's own copy is wiped first,
// always, by whoever calls this; then Google is asked to revoke.
//
// Google's page says revoking takes back everything the person gave the Google
// project, through every client in it (specs/google-one-button-v1.md). Which
// project a client is in can't be asked, so Google is asked only when no other
// Google sign-in is still connected for the same people, Ads and Business
// Profile included:
// disconnecting Search Console must not stop Analytics, and one business must
// not stop another its owner also runs. What isn't revoked here is told to the
// caller, and the owner can always take it away in their Google Account.
//
// Never throws: a connection is disconnected whatever Google answers.

import { and, eq, inArray, ne } from "drizzle-orm";
import { db } from "../../../db";
import { connections, users } from "../../../db/schema";
import { logSafeError } from "../../core/log-safe";
import { decryptSecret } from "../secrets";
import type { FetchLike } from "./client";
import { GoogleDataError, revokeAtGoogle } from "./client";
import { refreshTokenIn } from "./grant";

export type Released = "revoked" | "still_used" | "not_revoked";

/** Whether anything else live for these people was given by signing in with Google. */
async function stillUsed(accountId: string): Promise<boolean> {
  const people = db
    .select({ email: users.email })
    .from(users)
    .where(eq(users.account_id, accountId));
  const theirs = await db
    .selectDistinct({ id: users.account_id })
    .from(users)
    .where(inArray(users.email, people));
  const accounts = [...new Set([accountId, ...theirs.map((a) => a.id)])];
  const rows = await db
    .select({ provider: connections.provider, secret: connections.encrypted_secret })
    .from(connections)
    .where(
      and(
        inArray(connections.account_id, accounts),
        inArray(connections.provider, [
          "ga4",
          "search_console",
          "google_ads",
          "google_business_reviews",
        ]),
        ne(connections.status, "disconnected"),
      ),
    );
  return rows.some((row) => {
    if (row.provider === "google_ads" || row.provider === "google_business_reviews") return true;
    if (row.secret === null) return false;
    try {
      return refreshTokenIn(decryptSecret(row.secret)) !== null;
    } catch {
      // It can't be read, so it can't be ruled out.
      return true;
    }
  });
}

export async function releaseGrant(args: {
  accountId: string;
  /** A refresh token, or an access token where Google gave no other. */
  token: string;
  fetchImpl?: FetchLike;
}): Promise<Released> {
  let outcome: Released = "not_revoked";
  try {
    if (await stillUsed(args.accountId)) outcome = "still_used";
    else {
      await revokeAtGoogle(args.token, args.fetchImpl);
      outcome = "revoked";
    }
  } catch (error) {
    // Google answers 400 for an access that already ended: there is nothing left to give back.
    if (error instanceof GoogleDataError && error.status === 400) outcome = "revoked";
    else if (!(error instanceof GoogleDataError)) {
      console.error(
        JSON.stringify({
          event: "google_data_release_failed",
          account_id: args.accountId,
          ...logSafeError(error),
        }),
      );
    }
  }
  console.log(
    JSON.stringify({ event: "google_data_release", account_id: args.accountId, outcome }),
  );
  return outcome;
}
