// What /content and /studio show of a stored content item, in the reader's
// language. A title, a disclosure and a shot list's own lines are stored in
// English and stay as they were written (rule 3); they are read at
// presentation only, against the English they were written from
// (lib/i18n/stored). Anything else, a person's or a model's own words, prints
// as it is. Pure, and safe in the browser.

import { knowEnglish } from "../i18n/english";
import contentStored from "../i18n/english/content.stored.json";
import { readStored } from "../i18n/stored";
import type { Tr } from "../i18n/tr";

knowEnglish(contentStored);

const PLATFORM_NAMES: Readonly<Record<string, string>> = {
  facebook: "Facebook",
  "facebook page": "Facebook",
  instagram: "Instagram",
  tiktok: "TikTok",
  youtube: "YouTube",
  linkedin: "LinkedIn",
  pinterest: "Pinterest",
  whatsapp: "WhatsApp",
  snapchat: "Snapchat",
  x: "X",
  twitter: "X",
  google: "Google",
  "google business": "Google Business",
  "google business profile": "Google Business Profile",
  "google ads": "Google Ads",
  "meta ads": "Meta Ads",
  "tiktok ads": "TikTok Ads",
  "google search": "Google",
  messenger: "Messenger",
  amazon: "Amazon",
  etsy: "Etsy",
  ebay: "eBay",
};

/** A platform's own name for a stored value ("instagram", "google_business"), or null when it isn't one. */
export function platformName(raw: string): string | null {
  return PLATFORM_NAMES[raw.trim().toLowerCase().replace(/_/g, " ")] ?? null;
}

/** An item's channel as the screen says it; `tr` is over "content". A name the owner gave stays. */
export function channelWord(label: string, tr: Tr): string {
  const known = platformName(label);
  if (known) return known;
  if (label === "email" || label === "video") return tr(`kind.${label}`);
  return label;
}

/** What a plan calls an item about no one product (lib/content/plan.ts). */
export const WHOLE_BUSINESS = "the business itself";
/** And one about a product nobody named. */
export const UNNAMED_OFFER = "the flagship";

/**
 * An item's title without what ScaleX put round it: the channel, the kind and
 * the date stand beside it on every screen, in the reader's language.
 * "Film for instagram: Autumn menu", "Shot list: “Autumn menu”" and
 * "Autumn menu · instagram, 2026-10-22" are all "Autumn menu". With `tr` (over
 * "content"), an item about no one product says so in the reader's language.
 */
export function itemTitle(item: { title: string; channel_label: string }, tr?: Tr): string {
  const base = item.title
    .replace(/^Film for [^—:]+?(?: — |: )/, "")
    .replace(/^Shot list(?: — |: )/, "")
    .replace(/(?:: video| \(video\))$/, "");
  // The last part only: a product's own name may hold the same mark.
  const undated = base.replace(/, \d{4}-\d{2}-\d{2}$/, "");
  const tail = [` · ${item.channel_label}`, ` — ${item.channel_label}`].find((t) =>
    undated.endsWith(t),
  );
  const bare = tail ? undated.slice(0, -tail.length) : base;
  const title = bare.replace(/^“([^“”]*)”$/, "$1").trim() || item.title;
  if (tr && title === WHOLE_BUSINESS) return tr("wholeBusiness");
  return tr && title === UNNAMED_OFFER ? tr("mainOffer") : title;
}

/** A disclosure label in the reader's language; `tr` is over "content.stored". Two said together are both read. */
export function disclosureWords(label: string, tr: Tr): string {
  const say = (text: string) =>
    readStored(text, "content.stored.label", (k, v) => tr(`label.${k}`, v));
  const whole = say(label);
  if (whole !== label) return whole;
  // "Written with AI assistance. AI-generated image. Not a real photo."
  const [, first, rest] = /^(Written with AI assistance\.) (.+)$/s.exec(label) ?? [];
  return first && rest ? `${say(first)} ${say(rest)}` : label;
}

/** One line ScaleX wrote for a shot list, in the reader's language; any other line as it is. */
export function shotWords(line: string, tr: Tr): string {
  return readStored(
    line,
    "content.stored.shot",
    (k, v) => tr(`shot.${k}`, v),
    (name, raw) => (name === "channel" ? (platformName(raw) ?? raw) : raw),
  );
}

/**
 * A shot list's own text, line by line. Only for a shot list: it is a note to
 * the person filming and is never published. A caption is shown exactly as it
 * will go out.
 */
export function shotListText(body: string, tr: Tr): string {
  return body
    .split("\n")
    .map((line) => {
      const [, lead = "", text = ""] = /^(\s*(?:\d+\. |Why: )?)(.*)$/s.exec(line) ?? [];
      if (text === "") return line;
      const said = disclosureWords(shotWords(text, tr), tr);
      return lead.trim() === "Why:" ? `   ${tr("why", { why: said })}` : `${lead}${said}`;
    })
    .join("\n");
}
