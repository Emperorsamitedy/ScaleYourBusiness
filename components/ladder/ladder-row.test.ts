// An open row of the Trust Ladder: what a yes to the next step rests on is on
// the screen before its button (specs/screen-criteria-v1.md, "What is never
// removed to save space"), in every language, with one filled button at most.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { LadderRow } from "../../lib/ladder/overview";
import type { AppLocale } from "../../lib/i18n/locales";
import { LOCALES } from "../../lib/i18n/locales";
import { trFor } from "../../lib/i18n/server-tr";
import { Row } from "./LadderScreen";

const base: LadderRow = {
  capability: "meta_ads",
  label: "Facebook and Instagram ads",
  station: 2,
  ceiling: 4,
  next: null,
  record: { closed: 0, gains: 0, losses: 0, shadow_closed: 0 },
  caps: null,
  open_request: null,
};
const caps: NonNullable<LadderRow["caps"]> = {
  profile_id: "00000000-0000-4000-8000-0000000000aa",
  capability: "meta_ads",
  currency: "EUR",
  max_daily_spend_delta_minor: 5000,
  max_single_action_minor: 20_000,
  max_actions_per_day: 3,
  blackout_windows: [],
  require_approval_above_minor: null,
  never_touch: [],
  set_by: null,
  set_at: "2026-12-01T00:00:00.000Z",
};
type Check = NonNullable<LadderRow["next"]>["checks"][number];
const next = (to: 2 | 3 | 4, checks: Check[]): LadderRow["next"] => ({
  eligible: checks.every((c) => c.met),
  from: (to - 1) as 1 | 2 | 3,
  to,
  checks,
});
const met: Check = { rule: "net_positive", met: true, detail: "" };

const draw = (row: Partial<LadderRow>, locale: AppLocale = "en") =>
  renderToStaticMarkup(
    createElement(Row, {
      row: { ...base, ...row },
      tr: trFor(locale, "ladder"),
      locale,
      measured: false,
      named: false,
      open: true,
      toggle: () => {},
      change: async () => {},
    }),
  );
const filled = (html: string) => html.split('class="act solid"').length - 1;

describe("the last step, acting alone", () => {
  const confirming: Partial<LadderRow> = {
    station: 3,
    next: next(4, [met]),
    caps,
    open_request: { id: "r1", expires_at: "2027-01-01T00:00:00Z" },
  };

  it("says what the yes means and the limits it rests on, before the button", () => {
    const html = draw(confirming);
    const note = html.indexOf("without asking each time, only inside the limits you set");
    expect(note).toBeGreaterThan(-1);
    expect(html).toContain("stop everything at any moment");
    expect(html).toContain("Actions a day, at most</dt><dd>3</dd>");
    expect(html).toContain("€200");
    expect(html).toContain("€50");
    expect(html.indexOf("Let Lex act alone")).toBeGreaterThan(note);
    expect(filled(html)).toBe(1);
  });

  it("in every language, with nothing left unfilled", () => {
    for (const locale of LOCALES) {
      const tr = trFor(locale, "ladder");
      const html = draw(confirming, locale);
      expect(html, locale).toContain(tr("confirmNote"));
      expect(html, locale).toContain(tr("limits.perDay"));
      expect(html, locale).toContain(tr("limits.single"));
      expect(html, locale).not.toMatch(/\{\w+\}/);
    }
  });

  it("asks for the step before it is confirmed, and names no limit nobody set", () => {
    const html = draw({ ...confirming, open_request: null, caps: null });
    expect(html).toContain("Act alone, within my limits");
    expect(html).not.toContain("Let Lex act alone");
    expect(html).not.toContain("tl-limits");
  });
});

describe("the steps below it", () => {
  it("says what the next step means beside the button that takes it", () => {
    const html = draw({ next: next(3, [met]) });
    expect(html).toContain("Acts once you approve");
    expect(html).toContain("Act after my approval");
    expect(html).toContain("Move down to Watches");
    expect(filled(html)).toBe(1);
  });

  it("offers no way up while a check is unmet, and says which", () => {
    const html = draw({
      next: next(3, [
        met,
        { rule: "closed_shadow_plans", met: false, detail: "", params: { done: 2, need: 10 } },
      ]),
    });
    expect(html).toContain("Not yet");
    expect(html).toContain("10 suggestions checked against what really happened: 2 so far.");
    expect(filled(html)).toBe(0);
  });

  it("names the step it can't go past, not a number the screen never shows", () => {
    const html = draw({ ceiling: 2 });
    expect(html).toContain("“Suggests” is as high as this can go for now.");
    expect(html).not.toMatch(/Step 2 is/);
  });
});
