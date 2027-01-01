import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import en from "../../messages/en.json";

vi.mock("next/navigation", () => ({
  usePathname: () => "/grow",
  useRouter: () => ({ push: () => undefined, refresh: () => undefined }),
  useSearchParams: () => new URLSearchParams(),
}));
const reads = vi.hoisted(() => new Map<string, unknown>());
vi.mock("../home/useRead", () => ({
  useRead: (url: string) => [
    reads.has(url) ? { state: "read", data: reads.get(url) } : { state: "failed" },
    () => undefined,
  ],
}));

import { GrowScreen } from "./GrowScreen";
import { MissingSomething } from "./MissingSomething";

const card = (owner: boolean, requests: object[]) => {
  reads.set("/api/requests", { requests });
  return renderToStaticMarkup(
    createElement(NextIntlClientProvider, {
      locale: "en",
      messages: en,
      timeZone: "UTC",
      children: createElement(MissingSomething, { owner }),
    }),
  );
};

const html = () =>
  renderToStaticMarkup(
    createElement(NextIntlClientProvider, {
      locale: "en",
      messages: en,
      timeZone: "UTC",
      children: createElement(GrowScreen),
    }),
  );

describe("Grow's front page (TASKS-TEDI 94)", () => {
  it("says what Grow is for in one heading and one line, with no small label above", () => {
    const page = html();
    expect(page).toContain("Bring in more customers</h1>");
    expect(page).toContain("Lex drafts the work. You approve it.");
    expect(page).not.toContain("ph-kicker");
  });

  it("lists the tools once, and leaves the menu's group names to the menu", () => {
    const page = html();
    expect(page).toContain('href="/content"');
    expect(page).toContain('href="/customers"');
    expect(page.match(/class="gw-list"/g)).toHaveLength(1);
    expect(page).not.toContain("Keep customers");
  });
});

describe("Missing something? (TASKS-TEDI 137)", () => {
  const asked = { id: "r", words: "A Saturday reminder", asked_at: "2026-12-31T10:00:00Z" };
  const priced = {
    ...asked,
    answer: "In two weeks.",
    price: { amount_minor: 4900, currency: "EUR", every: "month" },
  };

  it("says what waits, and shows a price only an owner can say yes to", () => {
    const waiting = card(true, [{ ...asked, answer: null, price: null, accepted: null }]);
    expect(waiting).toContain("Waiting for our answer");
    expect(waiting).not.toContain("Yes, build it");
    const mine = card(true, [{ ...priced, accepted: null }]);
    expect(mine).toContain("€49 a month");
    expect(mine).toContain("Yes, build it");
    const theirs = card(false, [{ ...priced, accepted: null }]);
    expect(theirs).toContain("An owner of the business can say yes.");
    expect(theirs).not.toContain("Yes, build it");
  });

  it("asks nothing twice once it is decided", () => {
    const yes = card(true, [{ ...priced, accepted: true }]);
    expect(yes).toContain("Agreed. Nothing has been charged.");
    expect(yes).not.toContain("Yes, build it");
    expect(card(true, [{ ...priced, accepted: false }])).toContain("Turned down");
  });

  it("says so when what was asked before can't be read", () => {
    reads.clear();
    const page = renderToStaticMarkup(
      createElement(NextIntlClientProvider, {
        locale: "en",
        messages: en,
        timeZone: "UTC",
        children: createElement(MissingSomething, { owner: true }),
      }),
    );
    expect(page).toContain("be read.");
    expect(page).toContain("What should ScaleX do?");
  });

  it("isn't shown to somebody who isn't signed in", () => {
    reads.clear();
    expect(html()).not.toContain("gw-missing");
  });
});
