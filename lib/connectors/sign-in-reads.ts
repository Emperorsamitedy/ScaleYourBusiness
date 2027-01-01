// Reading a platform the owner signed in to, now — TASKS-TEDI 159.
//
// Google Ads, TikTok Ads and Google Business Profile hold a write consent
// (purpose "execute"), so the "Read now" of the reading connections
// (service.ts ownedConnection: measure rows only) never reaches them. Nor the
// accounts ScaleX posts to through the posting service (TASKS-TEDI 189). This is
// their own way in: the account's own live connection to one of exactly these
// platforms, read through the same fenced readers as the daily run. Once right
// after connecting, and again when asked. A read already under way is left to
// finish. Nothing here can write anywhere but ScaleX's own tables.

import { after } from "next/server";
import { logSafeError } from "../core/log-safe";
import { activeExecutionConnection } from "../execution/connections";
import { isExecutionProviderId } from "../execution/scopes";
import { SERVICE_PROVIDER, isPostingServiceProvider } from "../execution/posting-service-route";
import { GOOGLE_PROVIDER } from "../google-business/consent";
import { runGoogleReviewReads } from "../google-business/read";
import { readSocialAccount } from "../social/account-read";
import { EXECUTE_READ_PROVIDERS } from "./execute-reads";
import { syncConnection } from "./sync";

/** The sign-ins ScaleX reads from. */
export const SIGN_IN_READS: readonly string[] = [
  ...EXECUTE_READ_PROVIDERS,
  GOOGLE_PROVIDER,
  ...Object.values(SERVICE_PROVIDER),
];

/** How it went: read, still being read by another run, didn't work, or not connected. */
export type SignInRead = "read" | "reading" | "failed" | "not_connected";

/** Read this account's own connection to `provider`. How a failure went is on the connection. */
export async function readSignIn(accountId: string, provider: string): Promise<SignInRead> {
  if (!SIGN_IN_READS.includes(provider) || !isExecutionProviderId(provider)) {
    return "not_connected";
  }
  const row = await activeExecutionConnection(accountId, provider);
  if (row === null || row.status !== "connected") return "not_connected";
  if (provider === GOOGLE_PROVIDER) {
    const run = await runGoogleReviewReads({ accountIds: [accountId] });
    if (!run.configured) return "failed";
    return run.ok > 0 ? "read" : run.failed > 0 ? "failed" : "reading";
  }
  if (isPostingServiceProvider(provider)) {
    const { stopped } = await readSocialAccount({ connectionId: row.id, asked: true });
    if (stopped === "reading" || stopped === "not_connected") return stopped;
    // Used up its calls: what it read is kept, and the next run goes on.
    return stopped === null || stopped === "budget" ? "read" : "failed";
  }
  // The owner pressed for it, or has just connected: a failure is kept and shown, never
  // counted towards stopping the connection (sync.ts). Only the daily run counts.
  const outcome = await syncConnection(row.id, new Date(), { asked: true });
  if (outcome.skipped === "locked") return "reading";
  return outcome.ok ? "read" : outcome.skipped === null ? "failed" : "not_connected";
}

/** The first read, straight after connecting: it runs on once the owner has their answer. */
export function scheduleFirstRead(accountId: string, provider: string): void {
  try {
    after(async () => {
      try {
        await readSignIn(accountId, provider);
      } catch (error) {
        console.error(
          JSON.stringify({
            event: "first_read_failed",
            account_id: accountId,
            provider,
            ...logSafeError(error),
          }),
        );
      }
    });
  } catch {
    // Not inside a request (a script, a test).
  }
}
