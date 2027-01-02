import { describe, expect, it } from "vitest";
import { ENGLISH_WORDS } from "../bank/words";
import { factWords } from "../bank/fact-words";
import type { AppLocale } from "../i18n/locales";
import { trFor } from "../i18n/server-tr";
import { titleIn } from "../proposals/title-words";
import { mediaDisclosureLabel, disclosureLabel } from "./disclosure";
import { BRIEF_DISCLOSURE } from "./brief";
import { channelWord, disclosureWords, itemTitle, platformName, shotListText } from "./shown-words";
import { evidenceWords, sourcesIn } from "./source-words";

const OTHERS: AppLocale[] = ["hu-HU", "de-DE", "es-ES", "fr-FR", "ru-RU", "zh-Hans"];
const stored = (l: AppLocale) => trFor(l, "content.stored");

describe("a stored item's title", () => {
  const of = (title: string, channel_label = "instagram") => itemTitle({ title, channel_label });
  it("leaves out the kind, channel and date that stand beside it, old and new", () => {
    expect(of("Film for instagram: Kovászos kenyér")).toBe("Kovászos kenyér");
    expect(of("Film for Instagram — Mugs: the new glaze")).toBe("Mugs: the new glaze");
    expect(of("Shot list: “Mug secrets”")).toBe("Mug secrets");
    expect(of("Autumn menu · instagram, 2026-10-22")).toBe("Autumn menu");
    expect(of("Autumn menu — instagram")).toBe("Autumn menu");
    expect(of("Autumn menu: video")).toBe("Autumn menu");
  });
  it("keeps the marks in a product's own name", () => {
    expect(of("Bread · rye · instagram, 2026-10-22")).toBe("Bread · rye");
    expect(of("Bread — rye — instagram")).toBe("Bread — rye");
  });
  it("names an item about no one product in the reader's language", () => {
    const item = {
      title: "the business itself · instagram, 2026-10-22",
      channel_label: "instagram",
    };
    expect(itemTitle(item, trFor("en", "content"))).toBe("The business itself");
    for (const l of OTHERS) expect(itemTitle(item, trFor(l, "content"))).not.toMatch(/business/);
    const unnamed = { ...item, title: "the flagship" };
    expect(itemTitle(unnamed, trFor("en", "content"))).toBe("Your main offer");
    expect(itemTitle(unnamed, trFor("hu-HU", "content"))).toBe("A fő ajánlata");
  });
  it("keeps a title that isn't ScaleX's wrapping", () => {
    expect(of("Bread · fresh, daily")).toBe("Bread · fresh, daily");
    expect(of("Autumn menu · facebook, 2026-10-22")).toBe("Autumn menu · facebook, 2026-10-22");
  });
});

describe("stored lines in the reader's language", () => {
  it("names a platform by its name, and leaves anything else alone", () => {
    expect(platformName("tiktok")).toBe("TikTok");
    expect(platformName("google_business")).toBe("Google Business");
    expect(platformName("our own newsletter")).toBeNull();
    expect(channelWord("email", trFor("hu-HU", "content"))).toBe("e-mail");
  });

  it("reads every disclosure label in every language, and English exactly", () => {
    const labels = [
      disclosureLabel("post"),
      disclosureLabel("shot_list"),
      disclosureLabel("video"),
      BRIEF_DISCLOSURE,
      mediaDisclosureLabel("post", "generated_image"),
      mediaDisclosureLabel("video", "generated_video"),
      mediaDisclosureLabel("video", "edited_ai"),
      mediaDisclosureLabel("post", "edited_ai"),
      // What a video said before 2027-01-02: posts that went out with it are still read.
      "AI-assisted edit of real footage. No AI-generated imagery.",
    ];
    for (const label of labels) {
      expect(disclosureWords(label, stored("en"))).toBe(label);
      for (const l of OTHERS) {
        const said = disclosureWords(label, stored(l));
        expect(said, `${l}: ${label}`).not.toBe(label);
        expect(said).not.toMatch(/assistance|generated/);
      }
    }
    expect(disclosureWords("A label nobody wrote", stored("hu-HU"))).toBe("A label nobody wrote");
  });

  it("reads a shot list's own lines and keeps the owner's", () => {
    const body =
      "Shot list: Mug\n\n1. Open on Mug in someone's hands, mid-use. No logo card, no intro.\n" +
      "   Why: Outcomes sell; features explain.\n\nSaját sor.\n\n" +
      "Film on a phone; the cutting room trims, captions and crops it for instagram.";
    const hu = shotListText(body, stored("hu-HU"));
    expect(hu).toContain("Felvételi lista: Mug");
    expect(hu).toContain("1. Ezzel nyisson: Mug");
    expect(hu).toContain("   Miért: Az eredmény elad");
    expect(hu).toContain("Saját sor.");
    expect(hu).toContain("Csatorna: Instagram.");
    expect(shotListText(body, stored("en"))).toBe(body.replace("for instagram.", "for Instagram."));
  });

  it("names the platform in a stored proposal title", () => {
    const summary = "A shot list for “Mug”: 4 shots from your creative brief, cut for instagram";
    expect(titleIn({ summary }, "en")).toMatch(/cut for Instagram$/);
    expect(titleIn({ summary }, "hu-HU")).toMatch(/Instagram$/);
  });
});

describe("what a brief was written from", () => {
  const id = "0eff7968-1cdc-4360-a73c-18c6909d74db";
  const fw = factWords(ENGLISH_WORDS);
  const read = (text: string, l: AppLocale = "en") =>
    sourcesIn([{ text: `offers.${id}.name = Mug` }, { text }], fw, trFor(l, "studio"), l)[1]!.text;

  it("names a fact instead of showing its key", () => {
    expect(read("identity.legal_name = Fernhill Ceramics")).toBe(
      "Business name: Fernhill Ceramics",
    );
    const sold = read(`offers.${id}.volume_period (estimate) = 746`);
    expect(sold).toMatch(/^Mug · .+: 746 \(estimate\)$/);
    expect(sold).not.toContain(id);
    // Background is the model's instruction, not something the owner reads.
    const ads = read("marketing.past_ad_result (background) = No orders came");
    expect(ads).toMatch(/: No orders came$|\? No orders came$/);
    expect(ads).not.toContain("background");
  });

  it("reads an ad's line and a competitor's, and keeps their own words", () => {
    const ad =
      'Hollow Oak: image, running 8 days, 1 version; opens with: "Buy; now: 4 for €40"; call to action: Buy now';
    const hu = read(ad, "hu-HU");
    expect(hu).toContain("Hollow Oak: Kép, 8 napig futott, 1 változat");
    expect(hu).toContain("„Buy; now: 4 for €40”");
    expect(read("Kiln Co.: sells Mugs.; rated 4.5/5 from 12 reviews", "hu-HU")).toBe(
      "Kiln Co.: mit árul: Mugs; értékelése 4.5/5 (12 vélemény)",
    );
  });

  it("TEDI 160: reads a market line and a competitor's change in the reader's language", () => {
    expect(read("Rising, read 2026-12-28: Short kitchen films")).toBe(
      "On the rise, 28 Dec 2026: Short kitchen films",
    );
    // As it is really stored: ScaleX's English around it isn't shown.
    for (const around of [
      "reported rising by 2 sites in the business's own trade, first seen 2026-12-26, newest page 2026-12-28",
      "seen, direction not known in Ireland, its pages undated",
      "over a week old in short video generally, newest page 2026-12-10",
      "reported fading in short video generally",
    ]) {
      expect(
        read(`Rising, read 2026-12-28: format "Ein Take", ${around}: Alles: ohne Schnitt`),
      ).toBe("On the rise, 28 Dec 2026: Ein Take: Alles: ohne Schnitt");
    }
    expect(read("Fading, read 2026-12-28: Lip-sync clips", "hu-HU")).toMatch(
      /^Lecsengőben, 2026\. dec\. 28\.: Lip-sync clips$/,
    );
    const [said] = sourcesIn(
      [
        {
          id: "C2",
          text: "Seen 2026-12-18: Kiln Co. stopped showing a jug.",
          change: {
            on: "2026-12-18",
            detail: "Kiln Co. stopped showing a jug.",
            meta: {
              flag: "GONE",
              facts: { who: "Kiln Co.", name: "Jug", before: null, after: null },
            },
          },
        },
      ],
      fw,
      trFor("de-DE", "studio"),
      "de-DE",
    );
    expect(said).not.toHaveProperty("change");
    expect(said!.text).toMatch(/^18\. Dez\. 2026: /);
    expect(said!.text).toContain("Kiln Co.");
    expect(said!.text).not.toContain("stopped showing");
  });

  it("leaves a finding and the owner's sentence as they are", () => {
    expect(read("Breakage is the leak: one in 25", "hu-HU")).toBe(
      "Breakage is the leak: one in 25",
    );
    expect(read('"We throw every mug."', "hu-HU")).toBe('"We throw every mug."');
  });

  it("names every evidence key, never an id", () => {
    const words = evidenceWords(
      [
        {
          provenance: {
            item: { focus: "Mug" },
            evidence: [`offers.${id}.name`, "ad:91", "utterance:7f"],
          },
        },
        { provenance: null },
      ],
      fw,
      trFor("hu-HU", "studio"),
    );
    expect(words[`offers.${id}.name`]).toMatch(/^Mug · /);
    expect(words["ad:91"]).toBe("Hirdetés a szakmájából");
    expect(words["utterance:7f"]).toBe("Az Ön szavai");
  });
});
