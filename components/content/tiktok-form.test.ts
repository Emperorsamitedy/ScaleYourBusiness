// The TikTok post form once its choices were approved: who sees the post is
// said as it is, whichever sign-in it goes through.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import type { TikTokItemStateLike } from "./TikTokPostForm";
import { TikTokPostForm } from "./TikTokPostForm";

const state = (over: Partial<TikTokItemStateLike>): TikTokItemStateLike => ({
  proposal_id: "p1",
  proposal_status: "approved",
  settings: {
    privacy_level: "PUBLIC_TO_EVERYONE",
    allow_comment: false,
    allow_duet: false,
    allow_stitch: false,
    brand_organic: true,
  },
  can_choose: false,
  ...over,
});
const draw = (of: TikTokItemStateLike): string =>
  renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale: "en", messages: en, timeZone: "UTC" } as never,
      createElement(TikTokPostForm, {
        itemId: "i1",
        state: of,
        aiGenerated: true,
        busy: false,
        onSaved: async () => undefined,
      }),
    ),
  ).replace(/&#x27;/g, "'");

describe("the TikTok post form", () => {
  it("says everyone can see a post through the posting service, with the AI label and no delete", () => {
    const html = draw(state({ through: "posting_service" }));
    expect(html).toContain("Who can see it: Everyone.");
    expect(html).toContain(en.content.tiktok.aiLabel);
    expect(html).toContain(en.content.tiktok.noDelete);
    expect(html).not.toContain("<select");
  });

  it("with nothing chosen on the own sign-in, it asks for the choice", () => {
    expect(draw(state({ settings: null }))).toContain(en.content.tiktok.needChoice);
  });
});
