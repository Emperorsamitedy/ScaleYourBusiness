// Presence: a one-page website drafted from the fact sheet. Pure.
//
// For a business with no website (./detect), ScaleX prepares one page a
// customer can find: the business's name, what it does, what it sells and at
// what price, when it is open and where. Every word on it is the owner's own
// answer or is worked out from one and says how (rules 2 and 6); a fact the
// sheet does not hold is a gap with the question that fills it, never a
// made-up line (rule 5). No model is called: no claim, review, price or
// photo is invented (TASKS-PRESENCE.md P-3, rule 6 of that file).
//
// The page says it was put together with AI assistance, at its foot, and
// there is no way to leave that out: renderSiteHtml takes no option for it
// (rule 17; the landing page's promise that everything the AI makes for a
// business is labelled as AI-made). A test reads this module's surface.
//
// This is a DRAFT. It is shown to the signed-in owner only, as a preview in a
// sandboxed frame. Putting it on the public web waits for the owner's answer
// on where it lives (P-4) and for the real-write gate (SESSION_D_REAL_WRITES).

import type { Money } from "../core/money";
import { format } from "../core/money";
import { shortLine } from "../pages/kit";

/** The facts a page is made from, as the fact sheet holds them (answered values only; null when not). */
export interface SiteFacts {
  /** identity.legal_name */
  name: string | null;
  /** identity.description */
  description: string | null;
  /** identity.business_type, in words in the page's language. */
  business_type: string | null;
  /** presence.opening_hours, as typed. */
  opening_hours: string | null;
  /** legal.postal_address: the address the owner gave to appear on marketing emails. */
  address: string | null;
  /** The offers on file, in the order they were given. */
  offers: readonly SiteOfferFacts[];
}

export interface SiteOfferFacts {
  id: string;
  name: string | null;
  description: string | null;
  price: Money | null;
}

export const SITE_FIELDS = {
  name: { field: "identity.legal_name", question: "1.1" },
  description: { field: "identity.description", question: "1.3" },
  business_type: { field: "identity.business_type", question: "1.2" },
  opening_hours: { field: "presence.opening_hours", question: "2.1.1.7" },
  address: { field: "legal.postal_address", question: "11.1e" },
  offers: { field: "offers", question: "3.1" },
} as const;

export type SiteFactKey = keyof typeof SITE_FIELDS;

export interface SitePiece {
  value: string;
  source_field: string;
}

export interface SiteOffer {
  name: SitePiece;
  description: SitePiece | null;
  price: { value: Money; source_field: string } | null;
}

export interface SiteGap {
  key: SiteFactKey;
  field: string;
  question: string;
}

export interface SiteDraft {
  /** The page's heading. */
  name: SitePiece | null;
  /** One line under it, from what the business does (rule 6: derived, and how). */
  tagline: { value: string; derived_from: string; formula: string } | null;
  /** What kind of business, in words. */
  business_type: SitePiece | null;
  /** The longer description, whole. */
  about: SitePiece | null;
  offers: SiteOffer[];
  opening_hours: SitePiece | null;
  address: SitePiece | null;
  /**
   * What the page lacks and which question fills it. The name and the
   * description are needed for a page at all; the rest make it better.
   */
  gaps: SiteGap[];
  /** True when the page can be drafted: it has a name and says what the business does. */
  ready: boolean;
}

/** At most this many offers on one page: a page, not a catalogue. */
export const SITE_OFFERS_MAX = 12;

const clean = (v: string | null): string | null => {
  const t = (v ?? "").replace(/\s+/g, " ").trim();
  return t === "" ? null : t;
};

/** The page for one business, from what its fact sheet holds. */
export function draftSite(facts: SiteFacts): SiteDraft {
  const name = clean(facts.name);
  const description = clean(facts.description);
  const type = clean(facts.business_type);
  const hours = clean(facts.opening_hours);
  const address = clean(facts.address);

  const offers: SiteOffer[] = [];
  for (const o of facts.offers) {
    const offerName = clean(o.name);
    if (offerName === null) continue;
    const desc = clean(o.description);
    offers.push({
      name: { value: offerName, source_field: `offers.${o.id}.name` },
      description:
        desc === null ? null : { value: desc, source_field: `offers.${o.id}.description` },
      price: o.price === null ? null : { value: o.price, source_field: `offers.${o.id}.price` },
    });
    if (offers.length >= SITE_OFFERS_MAX) break;
  }

  const gaps: SiteGap[] = [];
  const need = (key: SiteFactKey, missing: boolean) => {
    if (missing) gaps.push({ key, ...SITE_FIELDS[key] });
  };
  need("name", name === null);
  need("description", description === null);
  need("offers", offers.length === 0);
  need("opening_hours", hours === null);
  need("address", address === null);

  // A tagline only when it is shorter than the description: otherwise the page says it twice.
  const short = description === null ? null : shortLine(description);
  const tagline =
    short !== null && short.formula !== "as_given"
      ? { value: short.value, derived_from: SITE_FIELDS.description.field, formula: short.formula }
      : null;

  return {
    name: name === null ? null : { value: name, source_field: SITE_FIELDS.name.field },
    tagline,
    business_type:
      type === null ? null : { value: type, source_field: SITE_FIELDS.business_type.field },
    about:
      description === null
        ? null
        : { value: description, source_field: SITE_FIELDS.description.field },
    offers,
    opening_hours:
      hours === null ? null : { value: hours, source_field: SITE_FIELDS.opening_hours.field },
    address: address === null ? null : { value: address, source_field: SITE_FIELDS.address.field },
    gaps,
    ready: name !== null && description !== null,
  };
}

/** The page's own fixed words, in the page's language (the "presence" catalogue's site.* keys). */
export interface SiteWords {
  offers: string;
  hours: string;
  findUs: string;
  /** The AI label at the page's foot. Required: there is no page without it. */
  label: string;
}

const ESCAPES: Readonly<Record<string, string>> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

/** Pure: text made safe to place inside HTML. */
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => ESCAPES[ch] ?? ch);
}

/**
 * The page as one self-contained HTML document: no script, no outside
 * request, no form, the owner's words escaped. The AI label is always the
 * last thing on it. Shown in a sandboxed frame; nothing here publishes it.
 */
export function renderSiteHtml(draft: SiteDraft, words: SiteWords, lang: string): string {
  const e = escapeHtml;
  const title = draft.name?.value ?? "";
  const parts: string[] = [];
  parts.push(`<header><h1>${e(title)}</h1>`);
  if (draft.business_type) parts.push(`<p class="kind">${e(draft.business_type.value)}</p>`);
  if (draft.tagline) parts.push(`<p class="line">${e(draft.tagline.value)}</p>`);
  parts.push(`</header>`);
  if (draft.about) parts.push(`<section><p>${e(draft.about.value)}</p></section>`);
  if (draft.offers.length > 0) {
    parts.push(`<section><h2>${e(words.offers)}</h2><ul class="offers">`);
    for (const o of draft.offers) {
      const price = o.price ? `<span class="price">${e(format(o.price.value, lang))}</span>` : "";
      const desc = o.description ? `<p>${e(o.description.value)}</p>` : "";
      parts.push(
        `<li><div class="row"><strong>${e(o.name.value)}</strong>${price}</div>${desc}</li>`,
      );
    }
    parts.push(`</ul></section>`);
  }
  if (draft.opening_hours) {
    parts.push(
      `<section><h2>${e(words.hours)}</h2><p>${e(draft.opening_hours.value)}</p></section>`,
    );
  }
  if (draft.address) {
    parts.push(`<section><h2>${e(words.findUs)}</h2><p>${e(draft.address.value)}</p></section>`);
  }
  parts.push(`<footer><p class="label">${e(words.label)}</p></footer>`);
  return [
    `<!doctype html><html lang="${e(lang)}"><head><meta charset="utf-8">`,
    `<meta name="viewport" content="width=device-width, initial-scale=1">`,
    `<meta name="generator" content="ScaleX (AI-assisted)">`,
    `<title>${e(title)}</title><style>${SITE_CSS}</style></head><body><main>`,
    parts.join(""),
    `</main></body></html>`,
  ].join("");
}

/** The page's look: plain, readable on a phone, no outside font or picture. */
const SITE_CSS = [
  "body{margin:0;background:#faf8f4;color:#1d1b18;font:17px/1.55 Georgia,'Times New Roman',serif}",
  "main{max-width:640px;margin:0 auto;padding:40px 20px 32px}",
  "h1{font-size:2rem;line-height:1.15;margin:0 0 6px}",
  "h2{font:600 .8rem/1.2 system-ui,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:#6b645a;margin:32px 0 10px}",
  ".kind{font:500 .85rem system-ui,sans-serif;color:#6b645a;margin:0 0 14px}",
  ".line{font-size:1.15rem;margin:0}",
  "header{border-bottom:1px solid #e4ded3;padding-bottom:22px}",
  ".offers{list-style:none;padding:0;margin:0}",
  ".offers li{padding:12px 0;border-bottom:1px solid #eee7dc}",
  ".offers p{margin:4px 0 0;color:#4a453e}",
  ".row{display:flex;justify-content:space-between;gap:16px}",
  ".price{font-family:system-ui,sans-serif;white-space:nowrap}",
  "footer{margin-top:40px;border-top:1px solid #e4ded3;padding-top:14px}",
  ".label{font:.8rem system-ui,sans-serif;color:#6b645a;margin:0}",
].join("");
