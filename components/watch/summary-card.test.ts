// The weekly summary card of Settings says what the send really does with
// WhatsApp: "goes to" only when it goes, and "not available" on any server
// that can't send it.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import en from "../../messages/en.json";
import type { SummaryView } from "./WatchScreen";
import { SummaryCard } from "./WatchScreen";

vi.mock("next/navigation", () => ({
  usePathname: () => "/settings",
  useRouter: () => ({ push: () => undefined, refresh: () => undefined }),
}));

const W = en.watch.summary.whatsapp;
const GOES = "WhatsApp goes to •••123";
const SAVED = "Your WhatsApp number is •••123.";

function card(
  over: Partial<SummaryView> & { opted_in?: boolean; missing?: string[]; yours?: boolean } = {},
  unsaved = false,
): string {
  const { opted_in = false, missing = [], yours = true, ...rest } = over;
  const summary: SummaryView = {
    enabled: true,
    owner: true,
    in_care: true,
    sending: true,
    configured: true,
    last_sent_at: null,
    channel: "email",
    warnings: true,
    whatsapp: {
      missing,
      opted_in,
      number: opted_in ? "•••123" : null,
      opted_in_at: opted_in ? "2026-12-20T10:00:00Z" : null,
      yours,
    },
    ...rest,
  };
  const nothing = () => undefined;
  return renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale: "en", messages: en, timeZone: "UTC" } as never,
      createElement(SummaryCard, {
        summary,
        unsaved,
        onToggle: nothing,
        onWarnings: nothing,
        onChanged: nothing,
      }),
    ),
  ).replace(/&#x27;/g, "'");
}

describe("the WhatsApp part of the summary card (TASKS-TEDI 32)", () => {
  it("invites a number; on a server that can't send, says so on the default channel too", () => {
    const ready = card();
    expect(ready).toContain(W.none);
    expect(ready).toContain(W.only);
    expect(ready).not.toContain(W.notSetUp);

    for (const channel of ["email", "whatsapp", "both"] as const) {
      const html = card({ channel, missing: ["TWILIO_ACCOUNT_SID"] });
      expect(html, channel).toContain(W.notSetUp);
      expect(html, channel).not.toContain(W.only);
      expect(html, channel).not.toContain(W.needsYes);
    }
    expect(card({ missing: ["TWILIO_ACCOUNT_SID"], yours: false })).toContain(W.notSetUp);
  });

  it("says WhatsApp goes to the number only when it does", () => {
    expect(card({ opted_in: true, channel: "both" })).toContain(GOES);
    expect(card({ opted_in: true, channel: "whatsapp" })).toContain(GOES);

    const emailOnly = card({ opted_in: true });
    expect(emailOnly).not.toContain(GOES);
    expect(emailOnly).toContain(`${SAVED} ${W.notChosen}`);

    const cantSend = card({ opted_in: true, channel: "both", missing: ["TWILIO_ACCOUNT_SID"] });
    expect(cantSend).not.toContain(GOES);
    expect(cantSend).toContain(`${SAVED} ${W.notSetUp}`);

    const off = card({ opted_in: true, channel: "both", enabled: false, sending: false });
    expect(off).not.toContain(GOES);
    expect(off).toContain(SAVED);
    expect(off).toContain(en.watch.summary.off);
  });

  it("keeps both ways to take the number back, whatever the channel", () => {
    for (const channel of ["email", "both"] as const) {
      const html = card({ opted_in: true, channel });
      expect(html).toContain(W.withdraw);
      expect(html).toContain(W.forget);
    }
  });
});

describe("the warning switch and what it warns about (TASKS-TEDI 81)", () => {
  const LIST = Object.values(en.watch.summary.warning);
  it("is one sentence: the label, then the list right under it, which describes the switch", () => {
    const html = card();
    const id = /aria-describedby="([^"]+)"/.exec(html)?.[1];
    expect(id).toBeTruthy();
    expect(html).toContain(
      `${en.watch.summary.warningsSwitch}</span></label><ul class="wt-when" id="${id}">`,
    );
    for (const line of LIST) expect(html).toContain(`<li>${line}</li>`);
  });

  it("keeps the list when it is off: the label would end in nothing without it", () => {
    for (const line of LIST) expect(card({ warnings: false })).toContain(`<li>${line}</li>`);
  });
});

describe("the warning switch when it is off (TASKS-TEDI 31)", () => {
  it("names everywhere a warning still shows, the phone included", () => {
    const html = card({ warnings: false });
    expect(html).toContain(en.watch.summary.warningsOff);
    expect(en.watch.summary.warningsOff).toMatch(/app.*weekly summary.*phone/);
    expect(card()).not.toContain(en.watch.summary.warningsOff);
  });
});

describe("a switch that didn't save", () => {
  it("says so in the card, read out at once, and still shows what is stored", () => {
    const line = `<p class="wt-why" role="alert">${W.failed}</p>`;
    expect(card({}, true)).toContain(line);
    expect(card()).not.toContain(W.failed);
    expect(card({}, true).replace(line, "")).toBe(card());
  });
});
