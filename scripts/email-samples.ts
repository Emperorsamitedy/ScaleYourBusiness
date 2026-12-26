// npm run email:samples
//
// Writes every email ScaleX itself sends into docs/email-samples, in English
// and Hungarian, with an index.html that shows them side by side. It calls the
// same pure functions the senders call and sends nothing: no key, no address
// and no database is read. Every name, business and address is invented, and
// no link leads anywhere (example.com).

import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { EmailContent } from "../lib/auth/email-content";
import {
  inviteEmailContent,
  loginEmailContent,
  mandateEmailContent,
  welcomeEmailContent,
} from "../lib/auth/email-content";
import { escapeHtml } from "../lib/email/layout";
import type { AppLocale } from "../lib/i18n/locales";
import { wordsFor } from "../lib/i18n/recipient";
import { outsideView } from "../lib/signals/view";
import type { SummaryInput } from "../lib/summary/compose";
import { composeSummary } from "../lib/summary/compose";
import { summaryWindow } from "../lib/summary/week";
import type { TightFacts } from "../lib/cash/warnings";
import { tightSentence } from "../lib/cash/warnings";
import type { StockWarningFacts } from "../lib/stock/cover";
import { warningSentence } from "../lib/stock/cover";
import { ownerNoticeContent } from "../lib/support/owner-notice";
import { composeWarningEmail } from "../lib/warnings/email";
import type { LoggedLine } from "../lib/watch/line";
import { lineIn } from "../lib/watch/line";

const ORIGIN = "https://scalex.example.com";
const TO = "anna@example.com";
const MONDAY = new Date("2026-12-21T06:00:00Z");

const BUSINESS: Partial<Record<AppLocale, string>> = {
  en: "Fernhill Ceramics",
  "hu-HU": "Zsálya Kerámia",
};

const stock = (name: string, low: number, high: number): StockWarningFacts => ({
  name,
  low,
  high,
  supplier: "Midland Clay Supplies",
  lead_days: 10,
  stretch: null,
});
const MUG = stock("Blue Mug", 6, 7);
const VASE = stock("Tall Vase", 4, 6);
const TIGHT: TightFacts = {
  now: false,
  week_start: "2026-12-29",
  currency: "EUR",
  low_minor: -60000,
  high_minor: -60000,
  line_kind: "buffer",
  line_minor: 200000,
  reasons: [
    { kind: "quarterly", label: "VAT return", amount_minor: 900000 },
    { kind: "monthly", amount_minor: 120000 },
  ],
};
/** A warning as the watch log keeps it: its English sentence, with its figures beside it. */
const stockLine = (f: StockWarningFacts) => ({
  kind: "stock_warning",
  detail: warningSentence(f),
  meta: { facts: f },
});
const cashLine = { kind: "cash_warning", detail: tightSentence(TIGHT), meta: { facts: TIGHT } };

export interface EmailSample {
  /** The file's name without its language. */
  id: string;
  /** What it is and when it goes, for the index. */
  about: string;
  content: EmailContent;
}

function summaryInput(business: string): SummaryInput {
  return {
    business,
    window: summaryWindow(MONDAY),
    origin: ORIGIN,
    stop_url: `${ORIGIN}/summary/stop/sample`,
    activity: [
      {
        at: "2026-12-16 06:00:00+00",
        kind: "connector_sync",
        detail: "Read 7 days of Shopify orders.",
        meta: { provider: "shopify", new_days: 7 },
      },
      {
        at: "2026-12-17 06:00:00+00",
        kind: "anomaly_detected",
        detail:
          "Revenue (EUR) fell 32% below the expected level for 3 days in a row: 124.00 EUR on 2026-12-16 against an expected 182.00 EUR (28-day average 170.00 EUR × Wednesday factor 1.07; 3.4× the usual variation, threshold 3×).",
        meta: null,
      },
      {
        at: "2026-12-18 06:00:00+00",
        ...stockLine(MUG),
      },
    ],
    executed: [
      { at: "2026-12-15 10:00:00+00", summary: 'Feature "Blue Mug" in a post on Instagram' },
    ],
    pending: [
      {
        summary: "Reorder 40 × Blue Mug from Midland Clay Supplies: a note for you, not an order",
        detail: { note_only: true, stock: { name: "Blue Mug" } },
      },
      { summary: "Email the customers who bought a vase last winter" },
    ],
    open_tickets: 1,
    readbacks: [
      {
        summary: 'Feature "Tall Vase" in a short video on Instagram',
        verdict: "helped",
        judged_on: "revenue",
        currency: "EUR",
        before_minor: 18200,
        after_minor: 20100,
        delta_pct: 10.4,
      },
    ],
    provider_labels: { shopify: "Shopify" },
    forecasts: { inside: 2, above: 1, below: 0, cant_tell: 0 },
    holidays_ahead: outsideView("HU", "2026-12-21", 7),
  };
}

const QUIET: Partial<SummaryInput> = {
  activity: [],
  executed: [],
  pending: [],
  open_tickets: 0,
  readbacks: [],
  forecasts: { inside: 0, above: 0, below: 0, cant_tell: 0 },
  holidays_ahead: null,
};

/** Pure but for the catalogue it loads: every email of ScaleX's own, in one language. */
export async function emailSamples(locale: AppLocale): Promise<EmailSample[]> {
  const w = (namespace: string) => wordsFor(locale, namespace);
  const business = BUSINESS[locale] ?? "Fernhill Ceramics";
  const [signIn, welcome, invite, partner, summary, warning, push, nav, notice] = await Promise.all(
    [
      w("emails.signIn"),
      w("emails.welcome"),
      w("emails.invite"),
      w("partner"),
      w("emails.summary"),
      w("emails.warning"),
      w("warningPush"),
      w("nav"),
      w("emails.supportNotice"),
    ],
  );
  const warn = (
    kind: "cash_warning" | "stock_warning",
    item: string,
    lines: readonly LoggedLine[],
  ) =>
    composeWarningEmail(
      {
        kind,
        sentences: lines.map((l) => lineIn(l, locale)),
        screen: nav.t(item),
        settings: nav.t("item.alerts"),
        origin: ORIGIN,
        to: TO,
        alert_id: "sample",
        stop_token: "sample",
      },
      warning,
      push,
    );
  return [
    {
      id: "sign-in",
      about: "Sign-in link, each time somebody signs in by email",
      content: loginEmailContent(`${ORIGIN}/api/auth/redeem?token=sample`, signIn, "482913"),
    },
    {
      id: "welcome",
      about: "Welcome (new), once, the first time a person signs up",
      content: welcomeEmailContent({ origin: ORIGIN }, welcome),
    },
    {
      id: "welcome-started",
      about: "Welcome (new), for somebody who answered some questions before signing up",
      content: welcomeEmailContent({ origin: ORIGIN, next: "nextStarted" }, welcome),
    },
    {
      id: "welcome-diagnosis",
      about: "Welcome (new), for somebody who answered them all before signing up",
      content: welcomeEmailContent({ origin: ORIGIN, next: "nextDiagnosis" }, welcome),
    },
    {
      id: "welcome-ready",
      about: "Welcome (new), for somebody who had a first diagnosis before signing up",
      content: welcomeEmailContent({ origin: ORIGIN, next: "nextReady" }, welcome),
    },
    {
      id: "welcome-idea",
      about: "Welcome (new), for somebody who signed up to keep an idea",
      content: welcomeEmailContent({ origin: ORIGIN, idea_path: "/i/sample-idea" }, welcome),
    },
    {
      id: "team-invite",
      about: "Team invite, when an owner invites somebody",
      content: inviteEmailContent(
        { to: TO, link: `${ORIGIN}/invite?token=sample`, business, role: "manager" },
        invite,
      ),
    },
    {
      id: "firm-request",
      about: "A firm asks a client for access",
      content: mandateEmailContent(
        {
          firm: "Harbour & Lane Accounting",
          business,
          link: `${ORIGIN}/mandate/sample`,
          scopes: ["read_diagnosis", "receive_reports"],
        },
        partner,
      ),
    },
    {
      id: "weekly-summary",
      about: "Weekly summary, every Monday",
      content: composeSummary(summaryInput(business), summary),
    },
    {
      id: "weekly-summary-quiet",
      about: "Weekly summary of a week with nothing in it",
      content: composeSummary({ ...summaryInput(business), ...QUIET }, summary),
    },
    {
      id: "warning-cash",
      about: "Warning, the day money looks tight ahead",
      content: warn("cash_warning", "item.cash", [cashLine]),
    },
    {
      id: "warning-stock",
      about: "Warning, several items of one morning in one email",
      content: warn("stock_warning", "item.stock", [stockLine(MUG), stockLine(VASE)]),
    },
    {
      id: "support-notice",
      about: "A customer emailed the business, at most one an hour",
      content: ownerNoticeContent(business, ORIGIN, notice),
    },
  ];
}

export const SAMPLE_LOCALES = ["en", "hu-HU"] as const;

/** Pure: the page that shows them all. The frames hold the emails' own bytes. */
export function indexPage(rows: readonly (readonly EmailSample[])[]): string {
  const [first = []] = rows;
  const cell = (s: EmailSample, locale: string) =>
    `<div class="mail"><p class="subject"><a href="${s.id}.${locale}.html">${escapeHtml(s.content.subject)}</a></p>` +
    `<iframe title="${escapeHtml(s.about)}, ${locale}" srcdoc="${escapeHtml(s.content.html)}"></iframe>` +
    `<details><summary>Plain text</summary><pre>${escapeHtml(s.content.text)}</pre></details></div>`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>ScaleX emails: samples</title>
<style>
body{margin:0;padding:24px;background:#fff;color:#0e1a13;font:16px/1.5 Archivo,Helvetica,Arial,sans-serif}
h1{margin:0 0 8px;font-size:26px}h2{margin:40px 0 12px;font-size:18px}
p{margin:0 0 8px;max-width:75ch}
.pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:24px}
.subject{font-weight:700}.subject a{color:inherit}
iframe{display:block;box-sizing:border-box;width:calc(var(--w,100%) + 2px);max-width:100%;height:640px;border:1px solid #71897d}
pre{white-space:pre-wrap;overflow-wrap:anywhere;font:14px/1.5 monospace}
summary{padding:8px 0;cursor:pointer}button{margin-right:8px;padding:8px 14px;font:inherit}button[aria-pressed=true]{background:#132119;color:#eaf2ed}
@media (max-width:760px){body{padding:12px}.pair{grid-template-columns:minmax(0,1fr)}}
</style></head><body>
<h1>The emails ScaleX sends its own users</h1>
<p>English on the left, Hungarian on the right. The business, the people and the links are invented, and nothing here was sent. Written by <code>npm run email:samples</code>.</p>
<p>In the weekly summary, a title a person wrote (here "Email the customers who bought a vase last winter") prints as they wrote it.</p>
<p>In a mail program each one follows the reader's own light or dark setting. Choose here which of the two to see.</p>
<p><button type="button" data-look="light" aria-pressed="true">Light</button><button type="button" data-look="dark" aria-pressed="false">Dark</button></p>
<p><button type="button" data-w="375px">Phone, 375 px</button><button type="button" data-w="700px">Computer, 700 px</button></p>
${first
  .map(
    (s, i) =>
      `<h2>${escapeHtml(s.about)}</h2>\n<div class="pair">${rows
        .map((r, l) => cell(r[i]!, SAMPLE_LOCALES[l]!))
        .join("")}</div>`,
  )
  .join("\n")}
<script>
const frames = [...document.querySelectorAll("iframe")];
const fit = (f) => { f.style.height = "0"; f.style.height = f.contentDocument.documentElement.scrollHeight + 2 + "px"; };
frames.forEach((f) => { f.addEventListener("load", () => fit(f)); if (f.contentDocument?.readyState === "complete") fit(f); });
addEventListener("resize", () => frames.forEach(fit));
const own = frames.map((f) => f.srcdoc);
const inLook = (html, look) => html.replace("(prefers-color-scheme:dark)", look === "dark" ? "all" : "not all").replaceAll("light dark", look);
const looks = [...document.querySelectorAll("[data-look]")];
const show = (look) => {
  looks.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.look === look)));
  frames.forEach((f, i) => { f.srcdoc = inLook(own[i], look); });
};
looks.forEach((b) => b.addEventListener("click", () => show(b.dataset.look)));
show("light");
document.querySelectorAll("[data-w]").forEach((b) => b.addEventListener("click", () => {
  document.body.style.setProperty("--w", b.dataset.w);
  frames.forEach(fit);
}));
</script>
</body></html>
`;
}

async function main(): Promise<void> {
  const dir = resolve("docs/email-samples");
  mkdirSync(dir, { recursive: true });
  const rows = await Promise.all(SAMPLE_LOCALES.map((l) => emailSamples(l)));
  rows.forEach((samples, i) => {
    for (const s of samples) {
      writeFileSync(join(dir, `${s.id}.${SAMPLE_LOCALES[i]}.html`), `${s.content.html}\n`);
    }
  });
  writeFileSync(join(dir, "index.html"), indexPage(rows));
  console.log(`${rows.flat().length} samples and index.html written to ${dir}. Nothing was sent.`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) void main();
