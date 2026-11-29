// The "open now" line, filled when a page is served (TASKS-PRESENCE.md P-3):
// open with its closing time; closed with the next opening the owner gave,
// never on a day they did not mention; a night that runs past midnight; the
// business's own timezone; today's row marked; nothing changed without a week.

import { describe, expect, it } from "vitest";
import { money } from "../core/money";
import { draftSite, renderSiteHtml } from "./site";
import type { SiteWords } from "./site";
import { clockIn, fillOpenNow, openStatus } from "./status";

const t = (open: string, close: string) => [{ open, close }];
const words = {
  open: "Open now",
  closes: "Closes at {time}",
  closed: "Closed now",
  opens: "Opens at {time}",
  opensDay: "Opens {day} at {time}",
  days: {
    mon: "Monday",
    tue: "Tuesday",
    wed: "Wednesday",
    thu: "Thursday",
    fri: "Friday",
    sat: "Saturday",
    sun: "Sunday",
  },
};
const bakery = {
  week: {
    mon: [],
    tue: t("07:00", "15:00"),
    wed: t("07:00", "15:00"),
    thu: t("07:00", "15:00"),
    fri: t("07:00", "15:00"),
    sat: t("07:00", "15:00"),
    sun: [],
  },
  unstated: [] as ("mon" | "sun")[],
  words,
};

describe("the line", () => {
  it("is open with the closing time inside a period", () => {
    expect(openStatus(bakery, { day: "thu", minute: 10 * 60 + 30 })).toEqual({
      open: true,
      text: "Open now",
      then: "Closes at 15:00",
    });
  });

  it("is closed until later today, before the doors open", () => {
    expect(openStatus(bakery, { day: "thu", minute: 6 * 60 })).toEqual({
      open: false,
      text: "Closed now",
      then: "Opens at 07:00",
    });
  });

  it("names the next day with an opening, past closed days", () => {
    expect(openStatus(bakery, { day: "sat", minute: 16 * 60 })).toEqual({
      open: false,
      text: "Closed now",
      then: "Opens Tuesday at 07:00",
    });
  });

  it("never offers a day the owner did not mention", () => {
    const week = {
      ...bakery,
      week: { ...bakery.week, mon: t("09:00", "12:00") },
      unstated: ["mon" as const],
    };
    expect(openStatus(week, { day: "sun", minute: 12 * 60 }).then).toBe("Opens Tuesday at 07:00");
  });

  it("counts a night that runs past midnight as open after it", () => {
    const bar = { ...bakery, week: { ...bakery.week, fri: t("18:00", "02:00") } };
    expect(openStatus(bar, { day: "sat", minute: 60 })).toEqual({
      open: true,
      text: "Open now",
      then: "Closes at 02:00",
    });
    expect(openStatus(bar, { day: "fri", minute: 23 * 60 }).open).toBe(true);
  });

  it("says only closed when no opening is known in the next week", () => {
    const none = {
      ...bakery,
      week: { mon: [], tue: [], wed: [], thu: [], fri: [], sat: [], sun: [] },
    };
    expect(openStatus(none, { day: "mon", minute: 600 })).toEqual({
      open: false,
      text: "Closed now",
      then: null,
    });
  });

  it("reads the clock in the business's own timezone, UTC when unknown", () => {
    // Thursday 26 November 2026, 09:30 UTC is 10:30 in Budapest.
    const at = new Date("2026-11-26T09:30:00Z");
    expect(clockIn(at, "Europe/Budapest")).toEqual({ day: "thu", minute: 630 });
    expect(clockIn(at, null)).toEqual({ day: "thu", minute: 570 });
    expect(clockIn(at, "Not/AZone")).toEqual({ day: "thu", minute: 570 });
  });
});

describe("the served page", () => {
  const siteWords: SiteWords = {
    offers: "What we offer",
    hours: "Opening hours",
    findUs: "Where to find us",
    label: "Made with AI assistance.",
    directions: "Get directions",
    instagram: "Instagram",
    closed: "Closed",
    openNow: "Open now",
    closesAt: "Closes at {time}",
    closedNow: "Closed now",
    opensAt: "Opens at {time}",
    opensDay: "Opens {day} at {time}",
  };
  const page = renderSiteHtml(
    draftSite({
      name: "Anna's Bakery",
      description: "Sourdough every morning.",
      business_type: null,
      opening_hours: null,
      schedule: { days: bakery.week, unstated: [], unparsed: [] },
      timezone: "Europe/Budapest",
      address: "Király u. 12, 7621 Pécs",
      offers: [{ id: "a", name: "Loaf", description: null, price: money(180_000, "HUF") }],
    }),
    siteWords,
    "en",
  );

  it("fills the line and marks today's row, changing nothing else", () => {
    const served = fillOpenNow(page, new Date("2026-11-26T09:30:00Z"));
    expect(served).toContain(
      '<p class="now open">Open now <span class="then">· Closes at 15:00</span></p>',
    );
    expect(served).toContain('<tr data-day="thu" class="today">');
    expect(served.replace(/<p class="now[^]*?<\/p>/, "").replace(' class="today"', "")).toBe(
      page.replace(/<p class="now" data-now="[^"]*"><\/p>/, ""),
    );
  });

  it("leaves a page without a week, or with a broken one, as it is", () => {
    expect(fillOpenNow("<p>no week</p>", new Date())).toBe("<p>no week</p>");
    const broken = '<p class="now" data-now="{not json"></p>';
    expect(fillOpenNow(broken, new Date())).toBe(broken);
  });
});
