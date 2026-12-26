// What to connect is one list, held by the frame: the bell and the fact sheet
// draw the same one, so a reminder put away in either is gone from both.

import { type ReactNode, createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import type { NavCounts } from "../../app/api/nav/route";
import type { ConnectReminder } from "../../lib/connectors/named-tools";
import en from "../../messages/en.json";
import { ToConnect } from "../profile/ToConnect";
import { type ConnectReminders, ConnectRemindersProvider } from "./NavContext";
import { Notifications } from "./Notifications";

vi.mock("next/navigation", () => ({ usePathname: () => "/profile" }));
// A link followed inside the app is marked, so it can be told from one that loads the page.
vi.mock("next/link", () => ({
  default: ({ children, ...props }: { children?: ReactNode }) =>
    createElement("a", { ...props, "data-inside": "" } as never, children),
}));

const reminder = (platform: ConnectReminder["platform"], name: string): ConnectReminder => ({
  platform,
  name,
  href: `/connections?tab=read&focus=cn-src-${platform}`,
});
const BOTH = [reminder("shopify", "Shopify"), reminder("stripe", "Stripe")];
// The menu's last read still lists both, whatever was put away since.
const COUNTS = {
  pending: 0,
  needs_reconnect: 0,
  support_open: 0,
  open_questions: 0,
  to_connect: BOTH,
} as unknown as NavCounts;

function drawn(shown: ConnectReminder[]): { bell: string; sheet: string } {
  const value: ConnectReminders = { shown, putAway: async () => undefined };
  const render = (node: ReactNode) =>
    renderToStaticMarkup(
      createElement(
        NextIntlClientProvider,
        { locale: "en", messages: en, timeZone: "UTC" } as never,
        createElement(ConnectRemindersProvider, { value }, node),
      ),
    );
  return {
    bell: render(createElement(Notifications, { counts: COUNTS, connect: value })),
    sheet: render(createElement(ToConnect)),
  };
}

describe("what to connect, in the bell and on the fact sheet", () => {
  it("is the same list in both", () => {
    const { bell, sheet } = drawn(BOTH);
    expect(bell).toContain("2 accounts to connect");
    expect(sheet).toContain("Shopify");
    expect(sheet).toContain("Stripe");
  });

  it("puts one away with the bell's X alone: the fact sheet only connects (TASKS-TEDI 84)", () => {
    expect(drawn(BOTH).sheet).not.toContain("<button");
  });

  it("loses a reminder in both once it is put away", () => {
    const { bell, sheet } = drawn(BOTH.slice(1));
    expect(bell).toContain("1 account to connect");
    expect(sheet).not.toContain("Shopify");
    expect(sheet).toContain("Stripe");
  });

  // Connections reads its tab from the address as it opens, before a link inside the app has changed it.
  it("loads Connections afresh, on the tab that holds the card", () => {
    const { sheet } = drawn([reminder("shopify", "Shopify")]);
    expect(sheet).toContain('href="/connections?tab=read&amp;focus=cn-src-shopify"');
    expect(sheet).not.toContain("data-inside");
  });

  it("draws nothing on the fact sheet with nothing to connect", () => {
    expect(drawn([]).sheet).toBe("");
  });
});
