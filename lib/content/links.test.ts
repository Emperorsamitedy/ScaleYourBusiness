// M-7 — tagged links: what gets the three tags, what must never, and that the
// link in a finished text is the one that was shown.

import { describe, expect, it } from "vitest";
import { linksIn, pieceLink, placeLink, siteLink, taggedLink } from "./links";

const TAG = { source: "facebook", medium: "social", campaign: "calendar-2026-09-28" };
const TAGS = "utm_source=facebook&utm_medium=social&utm_campaign=calendar-2026-09-28";

describe("taggedLink", () => {
  it("adds the three tags and changes nothing else of the link", () => {
    expect(taggedLink("https://ember.example", TAG)).toBe(`https://ember.example?${TAGS}`);
    expect(taggedLink("https://ember.example/shop?size=L%20x#mugs", TAG)).toBe(
      `https://ember.example/shop?size=L%20x&${TAGS}#mugs`,
    );
  });

  it("leaves a link that already has a tag exactly as it is, whatever its case", () => {
    for (const own of [
      "https://ember.example/?utm_source=flyer",
      "https://ember.example/?a=1&UTM_Campaign=spring",
      taggedLink("https://ember.example", TAG),
    ]) {
      expect(taggedLink(own, TAG)).toBe(own);
    }
  });

  it("never carries what could be a person: an address, a name, a phone number", () => {
    for (const campaign of ["ann@ember.example", "Ann Smith", "win-back-36301234567", ""]) {
      expect(taggedLink("https://ember.example", { ...TAG, campaign })).toBe(
        "https://ember.example",
      );
    }
  });

  it("leaves alone what isn't a web address", () => {
    for (const other of ["mailto:hello@ember.example", "{{unsubscribe_url}}", "ember"]) {
      expect(taggedLink(other, TAG)).toBe(other);
    }
  });
});

describe("siteLink", () => {
  it("reads the website the owner gave, with or without its https", () => {
    expect(siteLink(" https://ember.example/shop ")).toBe("https://ember.example/shop");
    expect(siteLink("ember.example/shop")).toBe("https://ember.example/shop");
    expect(siteLink("it's ember.example, mostly")).toBe("https://ember.example");
  });

  it("is null for no website and for a social page", () => {
    for (const none of [null, 4, "none", "https://www.facebook.com/ember", "instagram.com/ember"]) {
      expect(siteLink(none)).toBeNull();
    }
  });
});

describe("placeLink", () => {
  const link = `https://ember.example?${TAGS}`;

  it("puts the link on its own last line when the text has none of the business's", () => {
    expect(placeLink("The kiln is lit.\n", link)).toBe(`The kiln is lit.\n\n${link}`);
    expect(placeLink("See https://other.example.", link)).toBe(
      `See https://other.example.\n\n${link}`,
    );
  });

  it("tags the business's own link where it already stands, and adds no second one", () => {
    expect(placeLink("Book at https://www.ember.example/book.", link)).toBe(
      `Book at https://www.ember.example/book?${TAGS}.`,
    );
  });

  it("the link in the text is the link that was shown", () => {
    expect(linksIn(placeLink("The kiln is lit.", link))).toEqual([link]);
    expect(linksIn("No link here.")).toEqual([]);
  });
});

describe("pieceLink", () => {
  const at = (
    type: string | null,
    platform: string | null,
    site: string | null = "https://e.example",
  ) => pieceLink(site, { type, platform }, "calendar-2026-09-28");

  it("says where it was pressed: the platform, or the kind of channel", () => {
    expect(at("social_organic", "facebook")).toContain("utm_source=facebook&utm_medium=social");
    expect(at("email", "mailchimp")).toContain("utm_source=email&utm_medium=email");
    expect(at("direct_message", "other")).toContain("utm_source=direct_message&utm_medium=message");
  });

  it("is null where a link can't be pressed, on the website itself, and with no website", () => {
    expect(at("social_organic", "instagram")).toBeNull();
    expect(at("social_organic", "tiktok")).toBeNull();
    expect(at("website", null)).toBeNull();
    expect(at("email", null, null)).toBeNull();
  });
});
