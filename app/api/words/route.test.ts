// The late words come in the language of the page that asks, not in the one the
// reader has chosen since in another tab (components/locale/Words.tsx).

import { NextRequest } from "next/server";
import { expect, it, vi } from "vitest";
import en from "@/messages/en.json";
import hu from "@/messages/hu-HU.json";
import { pickWords } from "@/lib/i18n/page-words";
import type { Words } from "@/lib/i18n/page-words";
import list from "@/lib/i18n/page-words.json";

vi.mock("next-intl/server", async () => ({
  getMessages: async () => (await import("@/messages/hu-HU.json")).default,
}));
const name = vi.hoisted(() => ({ now: "Lex" }));
vi.mock("@/lib/assistant/name-store", () => ({ requestAssistantName: async () => name.now }));

import { GET } from "./route";

const words = async (query: string) =>
  (await GET(new NextRequest(`https://scalex.test/api/words?${query}`))).json();

it("the page's language wins over the reader's", async () => {
  expect(await words("of=all&in=en")).toEqual(en);
  expect(await words("of=later&in=en")).toEqual(pickWords(en as unknown as Words, list.later));
});

it("none said, or one we don't have: the reader's", async () => {
  expect(await words("of=all")).toEqual(hu);
  expect(await words("of=all&in=../secrets")).toEqual(hu);
  // A parked language is one we don't have.
  expect(await words("of=all&in=de-DE")).toEqual(hu);
});

it("the business's own name for Lex is in them", async () => {
  name.now = "Nora";
  const said = JSON.stringify(await words("of=later&in=en"));
  name.now = "Lex";
  expect(said).toContain("Nora");
});
