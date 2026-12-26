// The website typed into the free check (ux-spec §7.0): for its hour,
// /intake/recon opens with it in the box, as typed, for the owner to
// confirm; without it, or with something that is no address, the box is empty.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import en from "../../messages/en.json";
import { ENTRY_SITE_COOKIE } from "./entry-wires";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
  }),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => undefined, refresh: () => undefined }),
}));

async function boxes(cookie?: string) {
  jar.clear();
  if (cookie !== undefined) jar.set(ENTRY_SITE_COOKIE, cookie);
  const { default: ReconPage } = await import("../../app/intake/recon/page");
  const html = renderToStaticMarkup(
    createElement(NextIntlClientProvider, {
      locale: "en",
      messages: en as never,
      timeZone: "UTC",
      children: await ReconPage(),
    }),
  );
  return [...html.matchAll(/<input\b[^>]*>/g)].map((m) => /\bvalue="([^"]*)"/.exec(m[0])?.[1]);
}

describe("/intake/recon after the free check", () => {
  it("opens with the address filled in", async () => {
    expect((await boxes("minta.hu"))[0]).toBe("minta.hu");
  });

  it("opens empty without one, and with what is no address", async () => {
    expect((await boxes())[0]).toBe("");
    expect((await boxes("javascript:alert(1)"))[0]).toBe("");
  });
});
