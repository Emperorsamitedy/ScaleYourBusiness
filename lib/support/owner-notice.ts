// What the owner's "a customer emailed you" notice says (./notify-owner sends
// it). Pure, and it takes no word of the customer's.

import { emailPage, headingOf, paragraph, text } from "../email/layout";
import type { Words } from "../i18n/recipient";
import { englishWords } from "../i18n/recipient";

/** Pure: the notice in one language (L-6; English by default, as before), text and HTML alike. */
export function ownerNoticeContent(
  business: string,
  origin: string,
  w: Words = englishWords("emails.supportNotice"),
): { subject: string; text: string; html: string } {
  const waiting = origin
    ? w.t("waiting", { business, url: `${origin}/support` })
    : w.t("waitingNoLink", { business });
  const subject = w.t("subject");
  return {
    subject,
    text: `${waiting}\n\n${w.t("nothingSent")}\n\n${w.t("atMost")}`,
    html: emailPage({
      locale: w.locale,
      title: subject,
      heading: headingOf(subject),
      preview: w.t("waitingNoLink", { business }),
      body: [
        paragraph(text(w.t("waitingNoLink", { business }))),
        paragraph(text(w.t("nothingSent"))),
      ],
      button: origin ? { href: `${origin}/support`, label: w.t("button") } : null,
      foot: [text(w.t("atMost"))],
    }),
  };
}
