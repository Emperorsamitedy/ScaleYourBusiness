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
vi.mock("../home/useRead", () => ({
  useRead: () => [{ state: "failed" }, () => undefined],
}));

import { GrowScreen } from "./GrowScreen";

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
    expect(page).toContain("Bring in more customers.</h1>");
    expect(page).toContain("Every tool here drafts the work for you. You just need to approve.");
    expect(page).not.toContain("ph-kicker");
  });

  it("lists the tools once, and leaves the menu's group names to the menu", () => {
    const page = html();
    expect(page).toContain('href="/content"');
    expect(page).toContain('href="/customers"');
    expect(page.match(/class="gw-grid"/g)).toHaveLength(1);
    expect(page).not.toContain("Keep customers");
  });
});
