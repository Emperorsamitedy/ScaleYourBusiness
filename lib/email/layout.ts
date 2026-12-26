// The one layout of every email ScaleX itself sends (TASKS-TEDI 67): the
// sign-in link, the welcome, a team invite, a firm's request, the weekly
// summary, a warning and the support notice. Pure: same input, same bytes.
//
// It has to survive real mail programs, so it is tables with inline styles:
// no web font, no script, no picture (nothing to block, nothing that tracks),
// 600 px at most. The name is text, so it reads with images off. The small
// <style> block only improves on the inline styles where a program reads it:
// tighter sides on a phone, and the desk's own colours in dark mode.
//
// A piece of the page is `Html`, made only by the functions below, which
// escape what they are given. A plain string is not one, so text that skipped
// the escaping does not compile.
//
// Emails sent in a business's own name (campaigns, follow-ups, support
// replies, purchase orders) are not ScaleX's and don't use this.

import type { AppLocale } from "../i18n/locales";

/** The dashboard's tokens (app/sheet.css), in hex because mail has no variables. */
export const EMAIL_COLOURS = {
  desk: "#132119",
  masthead: "#0e1a13",
  paper: "#f2f7f4",
  inset: "#dfe9e3",
  rule: "#b9cbc1",
  desk_rule: "#2f4538",
  ink: "#0e1a13",
  ink_2: "#3a4c42",
  desk_ink: "#eaf2ed",
  desk_ink_2: "#c3d4ca",
  ok: "#145530",
  ok_band: "#cfe5d7",
} as const;
const C = EMAIL_COLOURS;

export const EMAIL_MAX_WIDTH = 600;

const FONT = "Archivo,Helvetica,Arial,sans-serif";

declare const escaped: unique symbol;
/** Markup whose words are already escaped. Only this file makes one. */
export type Html = string & { readonly [escaped]: true };
const html = (s: string) => s as Html;

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Words on their own, to sit inside a paragraph. */
export const text = (s: string): Html => html(escapeHtml(s));

/** Pieces one after another, with nothing between them. */
export const joined = (...parts: readonly Html[]): Html => html(parts.join(""));

/** A quieter run of words: a date before a line. */
export const muted = (s: string): Html =>
  html(`<span class="e-ink2" style="color:${C.ink_2}">${escapeHtml(s)}</span>`);

export const link = (href: string, label: string): Html =>
  html(
    `<a class="e-ink" href="${escapeHtml(href)}" style="color:${C.ink};text-decoration:underline">${escapeHtml(label)}</a>`,
  );

export const paragraph = (...parts: readonly Html[]): Html =>
  html(`<p style="margin:0 0 16px">${parts.join("")}</p>`);

/** A part's own small heading. */
export const subheading = (s: string): Html =>
  html(`<h2 style="margin:0 0 8px;font-size:16px;line-height:1.4;font-weight:700">${text(s)}</h2>`);

/** One line of a list; `under` sets it below the line before it. */
export interface ListLine {
  line: Html;
  under?: boolean;
}

export const list = (lines: readonly ListLine[]): Html =>
  html(
    `<ul style="margin:0 0 16px;padding:0 0 0 20px">${lines
      .map(
        (l) =>
          `<li style="margin:0 0 6px${l.under ? " 20px;list-style:circle" : ""}">${l.line}</li>`,
      )
      .join("")}</ul>`,
  );

/** A sentence that ends in a code to type, the code large on a line of its own. */
export function codeSentence(sentence: string, code: string): Html {
  const [before = "", after = ""] = escapeHtml(sentence).split(escapeHtml(code));
  return paragraph(
    html(
      `${before.trimEnd()}<br><strong style="font-size:28px;line-height:1.6;letter-spacing:.04em;white-space:nowrap">${escapeHtml(code)}</strong>${after}`,
    ),
  );
}

/** A thin line, then what follows it. */
export const section = (...parts: readonly Html[]): Html =>
  html(
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>` +
      `<td class="e-rule e-ink" style="border-top:1px solid ${C.rule};padding:20px 0 4px;font-family:${FONT};font-size:16px;line-height:1.5;color:${C.ink}">${parts.join("")}</td>` +
      `</tr></table>`,
  );

/** The email's one button. The cell carries the colour, so Outlook draws it too. */
const buttonHtml = (href: string, label: string): string =>
  `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 24px"><tr>` +
  `<td class="e-btn" bgcolor="${C.ok}" style="background-color:${C.ok};border-radius:6px;mso-padding-alt:12px 22px">` +
  `<a class="e-btn-words" href="${escapeHtml(href)}" style="display:inline-block;padding:12px 22px;font-family:${FONT};font-size:16px;line-height:1.3;font-weight:700;color:#ffffff;text-decoration:none">${escapeHtml(label)}</a>` +
  `</td></tr></table>`;

/** What only some programs read; every rule improves on an inline style that already works. */
const STYLE =
  `:root{color-scheme:light dark;supported-color-schemes:light dark}` +
  `@media (max-width:${EMAIL_MAX_WIDTH}px){.e-out{padding:0!important}.e-pad{padding-left:20px!important;padding-right:20px!important}}` +
  `@media (prefers-color-scheme:dark){` +
  `.e-bg,.e-head{background-color:${C.masthead}!important}` +
  `.e-paper{background-color:${C.desk}!important}` +
  `.e-ink{color:${C.desk_ink}!important}` +
  `.e-ink2{color:${C.desk_ink_2}!important}` +
  `.e-rule{border-color:${C.desk_rule}!important}` +
  `.e-btn{background-color:${C.ok_band}!important}` +
  `.e-btn-words{color:${C.ink}!important}` +
  `}`;

export interface EmailPage {
  locale: AppLocale;
  /** The document's title: the subject. */
  title: string;
  heading: string;
  /** What an inbox shows after the subject. Left out, it shows the email's first words. */
  preview?: string;
  body: readonly Html[];
  /** At most one, by construction. It sits between `body` and `after`. */
  button?: { href: string; label: string } | null;
  /** What follows the button. */
  after?: readonly Html[];
  /** Why it came, how long it lasts, how to stop it: the small print, one paragraph each. */
  foot?: readonly Html[];
}

export function emailPage(page: EmailPage): string {
  const foot = page.foot ?? [];
  const cell = `font-family:${FONT};font-size:16px;line-height:1.5;color:${C.ink};word-break:break-word`;
  return (
    `<!doctype html><html lang="${page.locale}"><head><meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark">` +
    // A phone must not turn the sign-in code into a number to call.
    `<meta name="format-detection" content="telephone=no,date=no,address=no,email=no,url=no">` +
    `<title>${escapeHtml(page.title)}</title><style>${STYLE}</style></head>` +
    `<body class="e-bg" style="margin:0;padding:0;background-color:${C.inset}">` +
    (page.preview
      ? `<div style="display:none;max-height:0;overflow:hidden;mso-hide:all">${escapeHtml(page.preview)}</div>`
      : "") +
    `<table role="presentation" class="e-bg" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.inset}" style="background-color:${C.inset}"><tr>` +
    `<td class="e-out" align="center" style="padding:24px 12px">` +
    // Outlook on Windows ignores max-width; this table holds it to the same measure.
    `<!--[if mso]><table role="presentation" width="${EMAIL_MAX_WIDTH}" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:${EMAIL_MAX_WIDTH}px;margin:0 auto;text-align:left">` +
    `<tr><td class="e-head e-pad" bgcolor="${C.desk}" style="background-color:${C.desk};padding:18px 32px;font-family:${FONT};font-size:20px;line-height:1.2;font-weight:700;letter-spacing:-.01em;color:${C.desk_ink}">ScaleX</td></tr>` +
    `<tr><td class="e-paper e-pad e-ink" bgcolor="${C.paper}" style="background-color:${C.paper};padding:28px 32px 12px;${cell}">` +
    `<h1 class="e-ink" style="margin:0 0 16px;font-family:${FONT};font-size:24px;line-height:1.25;font-weight:700;letter-spacing:-.01em;color:${C.ink}">${escapeHtml(page.heading)}</h1>` +
    page.body.join("") +
    (page.button ? buttonHtml(page.button.href, page.button.label) : "") +
    (page.after ?? []).join("") +
    `</td></tr>` +
    (foot.length > 0
      ? `<tr><td class="e-paper e-pad" bgcolor="${C.paper}" style="background-color:${C.paper};padding:0 32px 24px">` +
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>` +
        `<td class="e-rule e-ink2" style="border-top:1px solid ${C.rule};padding:16px 0 0;${cell};font-size:14px;color:${C.ink_2}">` +
        foot.map((f) => `<p style="margin:0 0 8px">${f}</p>`).join("") +
        `</td></tr></table></td></tr>`
      : "") +
    `</table><!--[if mso]></td></tr></table><![endif]--></td></tr></table></body></html>`
  );
}

/** A subject without the product's name at its end: the header already says it. */
export const headingOf = (subject: string): string => subject.replace(/ · ScaleX$/, "");
