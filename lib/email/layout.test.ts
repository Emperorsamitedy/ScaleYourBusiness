// TASKS-TEDI 67: the one layout, and every email of ScaleX's own drawn in it,
// in all seven languages. What a mail program needs is held here: tables and
// inline styles, nothing fetched, 600 px, one button, a text part that says
// the same, readable colours in light and dark, and nothing unescaped.

import { describe, expect, it } from "vitest";

process.env.CONNECTOR_KEY ??= "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

import { emailSamples, indexPage } from "../../scripts/email-samples";
import { sendMandateEmail } from "../auth/email";
import { inviteEmailContent, mandateEmailContent } from "../auth/email-content";
import { LOCALES } from "../i18n/locales";
import { composeSummary } from "../summary/compose";
import { summaryWindow } from "../summary/week";
import { ownerNoticeContent } from "../support/owner-notice";
import { EMAIL_COLOURS, EMAIL_MAX_WIDTH, codeSentence, emailPage, paragraph, text } from "./layout";

const buttons = (html: string) => html.match(/<td class="e-btn"/g)?.length ?? 0;
const unescape = (s: string) =>
  s
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

function contrast(a: string, b: string): number {
  const l = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [l(a), l(b)].sort((m, n) => n - m) as [number, number];
  return (x + 0.05) / (y + 0.05);
}

describe("the layout", () => {
  const bare = {
    locale: "en",
    title: "T",
    heading: "H",
    body: [paragraph(text("Hello"))],
  } as const;

  it("is the same bytes for the same page, with no button and no small print unless given", () => {
    const page = emailPage(bare);
    expect(emailPage(bare)).toBe(page);
    expect(buttons(page)).toBe(0);
    expect(page).not.toContain("font-size:14px");
    const full = emailPage({
      ...bare,
      button: { href: "https://x.test/a", label: "Go" },
      foot: [text("Why")],
    });
    expect(buttons(full)).toBe(1);
    expect(full).toContain("Why");
  });

  it("escapes the title, the heading, the preview, the button and every piece", () => {
    const bad = `<script>x</script>"'&`;
    const page = emailPage({
      locale: "en",
      title: bad,
      heading: bad,
      preview: bad,
      body: [paragraph(text(bad)), codeSentence(`Code ${bad}: 123 456`, "123 456")],
      button: { href: `https://x.test/"><b>`, label: bad },
      foot: [text(bad)],
    });
    expect(page).not.toContain("<script");
    expect(page).not.toContain('"><b>');
    expect(page.match(/&lt;script&gt;x&lt;\/script&gt;&quot;&#39;&amp;/g)).toHaveLength(7);
  });

  it("keeps every pair of colours at 4.5:1 or better, in light and in dark", () => {
    const c = EMAIL_COLOURS;
    for (const [words, ground] of [
      [c.desk_ink, c.desk], // the header
      [c.ink, c.paper],
      [c.ink_2, c.paper],
      ["#ffffff", c.ok], // the button
      [c.desk_ink, c.masthead], // the header in dark mode
      [c.desk_ink_2, c.desk],
      [c.ink, c.ok_band], // the button in dark mode
    ] as const) {
      expect(contrast(words, ground), `${words} on ${ground}`).toBeGreaterThanOrEqual(4.5);
    }
    // The check itself: a rule's colour would not do for words.
    expect(contrast(c.rule, c.paper)).toBeLessThan(4.5);
  });
});

describe("every email ScaleX sends its own users", () => {
  it("reads in seven languages, with one button, a text part and nothing fetched", async () => {
    const english = await emailSamples("en");
    expect(english.map((s) => s.id)).toEqual([
      "sign-in",
      "welcome",
      "welcome-started",
      "welcome-diagnosis",
      "welcome-ready",
      "welcome-idea",
      "team-invite",
      "firm-request",
      "weekly-summary",
      "weekly-summary-quiet",
      "warning-cash",
      "warning-stock",
      "support-notice",
    ]);
    for (const locale of LOCALES) {
      for (const [i, s] of (await emailSamples(locale)).entries()) {
        const at = `${locale} ${s.id}`;
        const { html, subject } = s.content;
        expect(html, at).toContain(`<html lang="${locale}">`);
        expect(html, at).not.toMatch(/<script|<img|<link|<iframe|<form|@import|@font-face|url\(/i);
        expect(html, at).toContain(`max-width:${EMAIL_MAX_WIDTH}px`);
        for (const [, w] of html.matchAll(/width="(\d+)"/g)) {
          expect(Number(w), at).toBeLessThanOrEqual(EMAIL_MAX_WIDTH);
        }
        expect(html.match(/<table /g)?.length, at).toBe(
          html.match(/<table role="presentation"/g)?.length,
        );
        // One button, and its address is in the text part too.
        expect(buttons(html), at).toBe(1);
        const href = /class="e-btn-words" href="([^"]+)"/.exec(html)?.[1] ?? "";
        expect(s.content.text, at).toContain(unescape(href));
        expect(s.content.text, at).not.toMatch(/<[a-z]/i);
        expect(subject, at).not.toBe("");
        if (locale !== "en") {
          expect(subject, at).not.toBe(english[i]!.content.subject);
          expect(s.content.text, at).not.toBe(english[i]!.content.text);
        }
      }
    }
  }, 60_000);

  it("keeps the ways to stop an email where they were", async () => {
    const by = new Map((await emailSamples("en")).map((s) => [s.id, s.content]));
    expect(by.get("weekly-summary")!.html).toContain(
      'href="https://scalex.example.com/summary/stop/sample"',
    );
    const warning = by.get("warning-cash")!.html;
    expect(warning).toContain('href="https://scalex.example.com/settings/alerts"');
    expect(warning).toContain('href="https://scalex.example.com/warnings/stop/sample"');
    // A sign-in link has nothing to unsubscribe from.
    expect(by.get("sign-in")!.html).not.toContain("/stop/");
  });

  it("never lets a name become markup, whoever chose it", () => {
    const name = `<a href="https://evil.test">Win</a>`;
    const invite = inviteEmailContent({
      to: "a@example.com",
      link: "https://x.test/i",
      business: name,
      role: "viewer",
    });
    const mandate = mandateEmailContent({
      firm: name,
      business: name,
      link: "https://x.test/m",
      scopes: ["read_diagnosis"],
    });
    const notice = ownerNoticeContent(name, "https://x.test");
    const summary = composeSummary({
      business: name,
      window: summaryWindow(new Date("2026-12-21T06:00:00Z")),
      origin: "https://x.test",
      stop_url: "https://x.test/stop",
      activity: [],
      executed: [],
      pending: [{ summary: name }],
      open_tickets: 0,
      readbacks: [],
      provider_labels: {},
    });
    for (const c of [invite, mandate, notice, summary]) {
      expect(c.html).not.toContain('href="https://evil.test"');
      expect(c.html).toContain("&lt;a href=&quot;https://evil.test&quot;&gt;Win&lt;/a&gt;");
    }
  });

  it("puts the support notice's button in only when there is an address to open", () => {
    expect(buttons(ownerNoticeContent("Fernhill", "https://x.test").html)).toBe(1);
    expect(buttons(ownerNoticeContent("Fernhill", "").html)).toBe(0);
  });

  it("sends both parts of a firm's request (a stubbed Resend)", async () => {
    const key = process.env.RESEND_API_KEY;
    process.env.RESEND_API_KEY = "test-not-a-key";
    const bodies: { text: string; html: string }[] = [];
    try {
      const mail = {
        to: "a@example.com",
        locale: "fr-FR" as const,
        firm: "Harbour",
        business: "Fernhill",
        link: "https://x.test/m",
        scopes: ["read_diagnosis"],
      };
      const out = await sendMandateEmail(mail, async (_url, init) => {
        bodies.push(JSON.parse(String(init.body)) as { text: string; html: string });
        return new Response("{}", { status: 200 });
      });
      expect(out).toBe("sent");
    } finally {
      if (key === undefined) delete process.env.RESEND_API_KEY;
      else process.env.RESEND_API_KEY = key;
    }
    expect(bodies[0]!.text).toContain("https://x.test/m");
    expect(bodies[0]!.html).toContain('<html lang="fr-FR">');
  });

  it("shows them side by side on the samples page, each in its own frame", async () => {
    const rows = [await emailSamples("en"), await emailSamples("hu-HU")];
    const page = indexPage(rows);
    expect(page.match(/<iframe /g)).toHaveLength(rows[0]!.length * 2);
    expect(page).toContain('href="welcome.hu-HU.html"');
    // Whoever approves the look sees both, whatever their own computer is set to.
    expect(page).toMatch(/data-look="light"[^>]*>Light</);
    expect(page).toMatch(/data-look="dark"[^>]*>Dark</);
  });

  it("the page's Light and Dark hold every email to one look, by the email's own rules", async () => {
    const samples = await emailSamples("en");
    const source = /const inLook = (.+);\n/.exec(indexPage([samples]))?.[1];
    const inLook = new Function(`return ${source}`)() as (html: string, look: string) => string;
    for (const { id, content } of samples) {
      const dark = inLook(content.html, "dark");
      const light = inLook(content.html, "light");
      expect(dark, id).toContain("@media all{.e-bg");
      expect(light, id).toContain("@media not all{.e-bg");
      for (const html of [dark, light]) {
        expect(html, id).not.toContain("prefers-color-scheme");
        expect(html, id).not.toContain("light dark");
      }
    }
  });
});
