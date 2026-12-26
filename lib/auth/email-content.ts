// What ScaleX's own account emails say: the sign-in link, the welcome, a team
// invite and a firm's request, each a subject, a text part and an HTML part.
// Pure: the senders (./email, ./welcome) and the samples page
// (scripts/email-samples) call the same functions, and nothing here reaches
// the database or the email service.

import { codeSentence, emailPage, headingOf, list, paragraph, text } from "../email/layout";
import type { Words } from "../i18n/recipient";
import { englishWords } from "../i18n/recipient";
import type { Journey } from "../journey/stage";
import type { InviteEmail, MandateRequestEmail } from "./email";
import { INVITE_TTL_DAYS, LOGIN_TTL_MINUTES } from "./ttl";

/** What an email of ScaleX's own is made of, before it has an address. */
export interface EmailContent {
  subject: string;
  text: string;
  html: string;
}

/** Pure: the sign-in email in one language. */
export function loginEmailContent(
  link: string,
  w: Words = englishWords("emails.signIn"),
  code?: string,
): EmailContent {
  // Spaced "123 456" so it reads at a glance; the screen accepts it either way.
  const spaced = code ? `${code.slice(0, 3)} ${code.slice(3)}` : null;
  const codeLine = spaced ? w.t("code", { code: spaced }) : null;
  const subject = w.t("subject");
  const expiry = w.t("expiry", { minutes: LOGIN_TTL_MINUTES });
  return {
    subject,
    text: `${w.t("intro")}\n\n${link}\n\n${codeLine ? `${codeLine}\n\n` : ""}${expiry}`,
    html: emailPage({
      locale: w.locale,
      title: subject,
      heading: headingOf(subject),
      preview: expiry,
      body: [],
      button: { href: link, label: w.t("button") },
      after: spaced && codeLine ? [codeSentence(codeLine, spaced)] : [],
      foot: [text(expiry)],
    }),
  };
}

/** Where a new person already is: somebody may answer the questions first and sign up after. */
type WelcomeNext = "next" | "nextStarted" | "nextDiagnosis" | "nextReady";

/** Pure: the welcome's next-step sentence for where this business stands (lib/journey). */
export function welcomeNext(
  journey: Pick<Journey, "steps" | "set_up" | "interview_started" | "core_done">,
): WelcomeNext {
  if (journey.set_up) return "nextReady";
  if (journey.steps.some((s) => s.step === "interview" && s.done)) return "nextDiagnosis";
  // The core questions done and more still open (TASKS-TEDI 63) is going on, never starting.
  return journey.interview_started || journey.core_done ? "nextStarted" : "next";
}

/**
 * Pure: the welcome in one language. `idea_path` null is a business, else the
 * idea check to go back to; `next` is a business's own next step.
 */
export function welcomeEmailContent(
  args: { origin: string; idea_path?: string | null | undefined; next?: WelcomeNext },
  w: Words = englishWords("emails.welcome"),
): EmailContent {
  const subject = w.t("subject");
  const intro = w.t("intro");
  const next = w.t(args.idea_path ? "nextIdea" : (args.next ?? "next"));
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

/** Pure: the invite email in one language. */
export function inviteEmailContent(
  mail: Pick<InviteEmail, "to" | "link" | "business" | "role">,
  w: Words = englishWords("emails.invite"),
): EmailContent {
  const named = mail.business !== null;
  const business = mail.business ?? "";
  const subject = named ? w.t("subject", { business }) : w.t("subjectUnnamed");
  const intro = named
    ? w.t("intro", { business, role: mail.role })
    : w.t("introUnnamed", { role: mail.role });
  const expiry = w.t("expiry", { days: INVITE_TTL_DAYS, email: mail.to });
  return {
    subject,
    text: `${intro}\n\n${w.t("open")}\n\n${mail.link}\n\n${expiry}`,
    html: emailPage({
      locale: w.locale,
      title: subject,
      heading: subject,
      preview: intro,
      body: [paragraph(text(intro))],
      button: { href: mail.link, label: w.t("button") },
      foot: [text(expiry)],
    }),
  };
}

/**
 * Pure: the mandate request's email. The words are the "partner.mail"
 * catalogue; the scopes are listed as the client will grant them.
 */
export function mandateEmailContent(
  mail: Pick<MandateRequestEmail, "firm" | "business" | "link" | "scopes">,
  w: Words = englishWords("partner"),
): EmailContent {
  const subject = w.t("mail.subject", { firm: mail.firm });
  const intro = w.t("mail.intro", { firm: mail.firm, business: mail.business });
  const scopes = mail.scopes.map((s) => w.t(`scope.${s}`));
  return {
    subject,
    text:
      `${intro}\n\n${scopes.map((s) => `• ${s}`).join("\n")}\n\n` +
      `${w.t("mail.open")}\n\n${mail.link}\n\n${w.t("mail.after")}`,
    html: emailPage({
      locale: w.locale,
      title: subject,
      heading: subject,
      preview: intro,
      body: [
        paragraph(text(intro)),
        list(scopes.map((s) => ({ line: text(s) }))),
        paragraph(text(w.t("mail.noAccount"))),
      ],
      button: { href: mail.link, label: w.t("mail.button") },
      foot: [text(w.t("mail.after"))],
    }),
  };
}
