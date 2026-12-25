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
//     the provider answers without sending twice. A refusal is final.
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
import { emailPage, paragraph, text } from "../email/layout";
import { appUrl } from "../env";
import type { Words } from "../i18n/recipient";
import { englishWords, personLocale, wordsFor } from "../i18n/recipient";
import type { EmailContent, EmailFetch, OwnerEmailOutcome } from "./email";
import { ownerEmailConfigured, sendOwnerEmail } from "./email";

/** The first try, and one more when the provider's answer was lost. */
export const WELCOME_MAX_TRIES = 2;

export interface NewPerson {
  /** The address they proved, normalised. */
  email: string;
  account_id: string;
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

/** Pure: the email in one language. `idea_path` null is a business, else the idea check to go back to. */
export function welcomeEmailContent(
  args: { origin: string; idea_path?: string | null | undefined },
  w: Words = englishWords("emails.welcome"),
): EmailContent {
  const subject = w.t("subject");
  const intro = w.t("intro");
  const next = w.t(args.idea_path ? "nextIdea" : "next");
  const button = w.t("button");
  const why = w.t("why");
  // Home decides by itself: the first step not done, or the day's Home once set up.
  const href = `${args.origin}${args.idea_path ?? "/home"}`;
  return {
    subject,
    text: `${intro}\n\n${next}\n\n${button}: ${href}\n\n${why}`,
    html: emailPage({
      locale: w.locale,
      title: subject,
      heading: subject,
      preview: intro,
      body: [paragraph(text(intro)), paragraph(text(next))],
      button: { href, label: button },
      foot: [text(why)],
    }),
  };
}

/** Claim the person and send. Resolves whatever happens; the sign-in is long answered. */
export async function sendWelcome(
  person: NewPerson,
  fetchImpl: EmailFetch = fetch,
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
    const content = welcomeEmailContent(
      { origin, idea_path: person.idea_path },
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
    for (let i = 0; i < WELCOME_MAX_TRIES && outcome.kind === "unknown"; i++) {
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
