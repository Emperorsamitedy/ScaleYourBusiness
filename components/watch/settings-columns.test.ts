// Settings' second stack (TASKS-TEDI 151): the weekly summary, the modules
// under it, whichever of the two could be read, and nothing at all when
// neither could, so no empty column is left beside the first stack.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import en from "../../messages/en.json";
import { SwitchesColumn } from "./WatchScreen";

vi.mock("next/navigation", () => ({
  usePathname: () => "/settings",
  useRouter: () => ({ push: () => undefined, refresh: () => undefined }),
}));

type Props = Parameters<typeof SwitchesColumn>[0];

const summary: NonNullable<Props["summary"]> = {
  enabled: true,
  owner: true,
  in_care: true,
  sending: true,
  configured: true,
  last_sent_at: null,
};
const modules: NonNullable<Props["modules"]> = {
  modules: [{ module: "marketing", enabled: true }],
  analytics: { enabled: true, fixed: true, why: "" },
};
const SUMMARY = `>${en.watch.summary.title}<`;
const MODULES = `>${en.watch.modules.label}</h2>`;

function column(over: Partial<Props>): string {
  const nothing = () => undefined;
  return renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale: "en", messages: en, timeZone: "UTC" } as never,
      createElement(SwitchesColumn, {
        summary,
        modules,
        failed: false,
        unsaved: null,
        save: nothing,
        onChanged: nothing,
        ...over,
      }),
    ),
  );
}

describe("the second stack of Settings", () => {
  it("puts the modules under the weekly summary, in the page as on screen", () => {
    const html = column({});
    expect(html.match(/wt-settings-col/g)).toHaveLength(1);
    expect(html).toContain(SUMMARY);
    expect(html.indexOf(MODULES)).toBeGreaterThan(html.indexOf(SUMMARY));
    expect(html).not.toContain(en.settings.loading);
  });

  it("stands with either card alone", () => {
    const only = column({ summary: null });
    expect(only).toContain(MODULES);
    expect(only).not.toContain(SUMMARY);
    const rest = column({ modules: null, failed: true });
    expect(rest).toContain(SUMMARY);
    expect(rest).not.toContain(MODULES);
    expect(rest).not.toContain(en.settings.loading);
  });

  it("keeps its place while they are read, and leaves none when neither could be", () => {
    const reading = column({ summary: null, modules: null });
    expect(reading).toContain("wt-settings-col");
    expect(reading).toContain(en.settings.loading);
    expect(column({ summary: null, modules: null, failed: true })).toBe("");
    // Read once, then not again after a switch: they stay.
    expect(column({ summary: null, failed: true })).toContain(MODULES);
  });
});
