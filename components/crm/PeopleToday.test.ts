// The day's list as a page: the email is shown whole beside the button that
// sends it, and what holds it back switches the button off.

import { createElement } from "react";
import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { TodayView } from "./PeopleToday";
import { TodayCard, whyWords } from "./PeopleToday";
import { englishTr } from "../../lib/i18n/tr";
import en from "../../messages/en.json";

const view = (over: Partial<TodayView> = {}): TodayView => ({
  people: [
    {
      contact_id: "1",
      name: null,
      email: "anna@example.com",
      why: { reason: "late", days: 45, usual: 15, own: true },
    },
  ],
  later: 0,
  not_agreed: 3,
  rhythm: { gap: 20, second: null },
  results: { written: 0, came_back: 0, second: null },
  days: 90,
  groups: [
    {
      reason: "late",
      message: {
        id: "m",
        subject: "See you soon",
        body: "The kiln is on.",
        whole: "Hello,\n\nThe kiln is on.\n\nUnsubscribe: {{unsubscribe_url}}",
        by_owner: false,
      },
    },
  ],
  held: null,
  gaps: [],
  ask: [],
  ...over,
});
const draw = (v: TodayView) =>
  renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale: "en", messages: en, timeZone: "UTC" } as never,
      createElement(TodayCard, {
        view: v,
        reload: async () => undefined,
        onImport: () => undefined,
      }),
    ),
  );
const sendButton = (html: string) => /<button[^>]*class="next"[^>]*>[^<]*/.exec(html)![0];

describe("the day's list", () => {
  it("shows the whole email, a masked address and no raw slot", () => {
    const html = draw(view());
    expect(html).toContain("The kiln is on.");
    expect(html).toContain("their own unsubscribe link");
    expect(html).not.toContain("{{");
    expect(html).not.toContain("anna@example.com");
    expect(sendButton(html)).toMatch(/Send to 1 person/);
    expect(sendButton(html)).not.toContain("disabled");
  });
  it("switches the yes off while a gate or the law holds it", () => {
    expect(sendButton(draw(view({ held: "Everything is stopped." })))).toContain("disabled");
    expect(sendButton(draw(view({ gaps: ["your business name"] })))).toContain("disabled");
  });
  it("says why in a few words, and asks for dates only when none are known", () => {
    const tr = englishTr("customers.today");
    expect(whyWords({ reason: "late", days: 45, usual: 15, own: true }, tr)).toBe(
      "Usually every 15 days, now 45 days",
    );
    expect(whyWords({ reason: "thanks", visits: null }, tr)).toBe("One of your best customers");
    const none = view({ people: [], groups: [], not_agreed: 0 });
    expect(draw(none)).toContain("Nobody to write to today.");
    expect(draw({ ...none, rhythm: { gap: null, second: null } })).toContain("Import order dates");
  });
});
