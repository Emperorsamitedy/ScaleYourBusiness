// Warnings sent at once: the email — pure. One short email the first time a
// warning that looks ahead appears: the warning in the watch's own sentence,
// a way to its screen, why it came and where to stop it. Same input, same
// bytes. lib/warnings/alerts decides whether it goes (the owner's switch, a
// key to send with) and claims it before the provider is called.
//
// The subject is the phone alert's fixed phrase (no figure: a subject shows
// on a lock screen too). The body carries the sentence as logged, figures
// included: it is the owner's own inbox, as the weekly summary's is.

import type { OwnerEmail } from "../auth/email";
import { emailPage, joined, link, paragraph, text as words } from "../email/layout";
import type { Words } from "../i18n/recipient";
import { englishWords } from "../i18n/recipient";
import type { WarningKind } from "../push/plan";
import { WARNING_SCREEN } from "../push/plan";

export interface WarningEmailInput {
  kind: WarningKind;
  /**
   * The warnings as the watch logged them, already read in the owner's
   * language: one for the cash forecast, one per item for stock that runs low
   * in the same run of the watch. Never empty.
   */
  sentences: readonly string[];
  /** The warning's screen as the menu names it ("Cash flow"). */
  screen: string;
  /** The settings screen that holds the switch, as the menu names it. */
  settings: string;
  /** The app's own address, with no slash at its end. */
  origin: string;
  to: string;
  /** The first alert's id: what makes a second send of the same warnings a duplicate. */
  alert_id: string;
  /** W-6: the owner's signed stop token (./switch), for a stop link that needs no sign-in. */
  stop_token?: string;
}

const ENGLISH = (): Words => englishWords("emails.warning");
const PUSH_ENGLISH = (): Words => englishWords("warningPush");

/**
 * The whole email. `w` is the owner's words for "emails.warning" and `pw`
 * theirs for "warningPush", whose fixed phrase is the subject.
 */
export function composeWarningEmail(
  input: WarningEmailInput,
  w: Words = ENGLISH(),
  pw: Words = PUSH_ENGLISH(),
): OwnerEmail {
  // One warning says what it is about; several are counted. Fixed words either way.
  const subject =
    input.sentences.length === 1
      ? pw.t(`one.${input.kind}`)
      : pw.t("many", { count: input.sentences.length });
  const screenUrl = `${input.origin}${WARNING_SCREEN[input.kind]}`;
  const settingsUrl = `${input.origin}/settings/alerts`;
  const open = w.t("open", { screen: input.screen });
  const stop = w.t("stop", { settings: input.settings });
  // W-6: GET shows a page with one button; only a POST switches anything off.
  const token = input.stop_token ? encodeURIComponent(input.stop_token) : null;
  const stopPage = token ? `${input.origin}/warnings/stop/${token}` : null;
  const oneClick = token ? `${input.origin}/api/warnings/stop/${token}` : null;
  const stopLink = w.t("stopLink");
  const text = [
    ...input.sentences,
    "",
    `${open}: ${screenUrl}`,
    "",
    w.t("why"),
    `${stop} ${settingsUrl}`,
    ...(stopPage ? [`${stopLink}: ${stopPage}`] : []),
  ].join("\n");
  const html = emailPage({
    locale: w.locale,
    title: subject,
    heading: subject,
    body: input.sentences.map((line) => paragraph(words(line))),
    button: { href: screenUrl, label: open },
    foot: [
      words(w.t("why")),
      joined(words(`${stop} `), link(settingsUrl, input.settings)),
      ...(stopPage ? [link(stopPage, stopLink)] : []),
    ],
  });
  return {
    to: input.to,
    subject,
    text,
    html,
    // RFC 8058: a mail client's own "unsubscribe" POSTs here and it's done.
    ...(oneClick
      ? {
          headers: {
            "List-Unsubscribe": `<${oneClick}>`,
            "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
          },
        }
      : {}),
    idempotency_key: `warning-${input.alert_id}`,
  };
}
