// The welcome email (TASKS-TEDI 66): one short email the first time a person
// signs up. What ScaleX does for them, the one next step, and one button to
// carry on where they are.
//
//   · Once per person, ever. A person is their address: the row in
//     welcome_emails is claimed before the provider is called, so two first
//     sign-ins at once send one email, and it is never deleted.
//   · Only for a first account. Whoever creates one asks for it (./sign-in,
//     lib/partners/mandates); an address with any users row before that,
//     removed ones included, is never asked for. Joining a team by invite is
//     not a sign-up and sends nothing.
//   · It never blocks or slows a sign-in: it runs after the response, and
//     whatever goes wrong is logged, never thrown.
//   · A lost answer is tried once more under the same Idempotency-Key, which
//     the provider answers without sending twice. So is a rate limit (429),
//     after a short wait: the limit is a second long and shared with every
//     other email ScaleX sends. Any other refusal is final.
//   · With no key to send with, or no address of the app's own for the
//     button, nothing is claimed and nothing is sent.
// Logs carry the account's id and the outcome, never the address.

import { createHmac } from "node:crypto";
import { eq } from "drizzle-orm";
import { after } from "next/server";
import { db } from "../../db";
import { welcomeEmails } from "../../db/schema";
import { stableKey } from "../core/derived-key";
import { logSafeError } from "../core/log-safe";
import { appUrl } from "../env";
import { personLocale, wordsFor } from "../i18n/recipient";
import { journeyFor } from "../journey/read";
import type { EmailFetch, OwnerEmailOutcome } from "./email";
import { ownerEmailConfigured, sendOwnerEmail } from "./email";
import { welcomeEmailContent, welcomeNext } from "./email-content";

/** The first try, and one more when the provider's answer was lost or it was rate-limited. */
export const WELCOME_MAX_TRIES = 2;

/** Resend counts requests per second, so two seconds is past the burst. Nobody is waiting. */
export const WELCOME_RATE_LIMIT_WAIT_MS = 2_000;

const rateLimited = (o: OwnerEmailOutcome) => o.kind === "refused" && o.status === 429;

export interface NewPerson {
  /** The address they proved, normalised. */
  email: string;
  account_id: string;
  /** Their business. It may hold answers already: the interview opens before a sign-up. */
  profile_id?: string | undefined;
  /** Their language, not yet through the gate. */
  language?: string | null | undefined;
  /** The idea check a sign-in to keep an idea came from: that is where they are. */
  idea_path?: string | undefined;
}

export type WelcomeOutcome = "sent" | "refused" | "unknown" | "already" | "not_configured";

/** The person, as the claim holds them: a keyed hash, so the table can't be tested for an address. */
export function welcomeHash(email: string): string {
  return `h1:${createHmac("sha256", stableKey("syb-welcome-v1")).update(email.trim().toLowerCase()).digest("hex")}`;
}

/** Claim the person and send. Resolves whatever happens; the sign-in is long answered. */
export async function sendWelcome(
  person: NewPerson,
  fetchImpl: EmailFetch = fetch,
  pause: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): Promise<WelcomeOutcome | "failed"> {
  const done = <T extends WelcomeOutcome | "failed">(outcome: T, extra: object = {}): T => {
    console.log(
      JSON.stringify({
        event: "welcome_email",
        account_id: person.account_id,
        outcome,
        ...extra,
      }),
    );
    return outcome;
  };
  try {
    const origin = appUrl()?.replace(/\/+$/, "");
    if (!ownerEmailConfigured() || !origin) return done("not_configured");
    const locale = personLocale(person.language, person);
    const next = person.profile_id
      ? welcomeNext(await journeyFor(person.account_id, person.profile_id))
      : "next";
    const content = welcomeEmailContent(
      { origin, idea_path: person.idea_path, next },
      await wordsFor(locale, "emails.welcome"),
    );
    const hash = welcomeHash(person.email);
    const [claimed] = await db
      .insert(welcomeEmails)
      .values({ email_hash: hash })
      .onConflictDoNothing()
      .returning({ email_hash: welcomeEmails.email_hash });
    if (!claimed) return done("already");

    let outcome: OwnerEmailOutcome = { kind: "unknown", why: "not tried" };
    for (let i = 0; i < WELCOME_MAX_TRIES; i++) {
      if (outcome.kind !== "unknown" && !rateLimited(outcome)) break;
      if (rateLimited(outcome)) await pause(WELCOME_RATE_LIMIT_WAIT_MS);
      outcome = await sendOwnerEmail(
        { to: person.email, ...content, idempotency_key: `welcome-${hash.slice(3)}` },
        fetchImpl,
      );
    }
    await db
      .update(welcomeEmails)
      .set({ outcome: outcome.kind })
      .where(eq(welcomeEmails.email_hash, hash));
    return done(outcome.kind);
  } catch (error) {
    return done("failed", logSafeError(error));
  }
}

/** Send it after the response has gone out. Outside a request (a script, a test) nothing is sent. */
export function scheduleWelcome(person: NewPerson): void {
  try {
    after(() => sendWelcome(person));
  } catch {
    /* not inside a request */
  }
}
