// Presence: a business's own website, drafted from the fact sheet. Pure.
//
// For a business with no website (./detect), ScaleX prepares the page a
// customer lands on: who the business is and what it does, whether it is open
// right now and until when, what it sells and at what price, its week of
// opening hours, where it is with a way to get there, and its Instagram. Every
// word on it is the owner's own answer or is worked out from one and says how
// (rules 2 and 6); a fact the sheet does not hold is a gap with the question
// that fills it, never a made-up line (rule 5). No model is called: no claim,
// review, price, phone number or photo is invented (TASKS-PRESENCE.md P-3).
//
// What makes it a real site rather than a page of text:
//   · a live "open now" line, filled in when the page is served from the
//     parsed weekly schedule (presence.opening_schedule) in the business's
//     own timezone (./status), with today marked in the week's hours
//   · schema.org LocalBusiness data (name, address, hours, offers, Instagram)
//     so search engines can show the hours and the address beside the name
//   · a title, description and link-preview tags written from the answers
//   · actions a customer uses (directions, Instagram), pinned to the foot of
//     the screen on a phone
//   · an accent colour chosen by the kind of business, the type set in the
//     reader's own system fonts, prices in tabular figures
//
// The page says it was put together with AI assistance, at its foot, and
// there is no way to leave that out: renderSiteHtml takes no option for it
// (rule 17; the landing page's promise). It carries no executable script, no
// form and loads nothing from anywhere: its only outside addresses are two
// links a customer may follow.

import type { Money } from "../core/money";
import { format, toDecimalString } from "../core/money";
// Types only: lib/hours/schedule reads the database, and this module also runs in the browser.
import type { OpeningSchedule, Weekday } from "../hours/schedule";
import { shortLine } from "../pages/kit";

/** The week's days in order, as lib/hours/schedule names them. */
export const WEEKDAYS: readonly Weekday[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

/** The facts a page is made from, as the fact sheet holds them (answered values only; null when not). */
export interface SiteFacts {
  /** identity.legal_name */
  name: string | null;
  /** identity.description */
  description: string | null;
  /** identity.business_type, in words in the page's language. */
  business_type: string | null;
  /** identity.business_type's code, as the owner said it: the schema.org type, and the accent colour. */
  business_type_code?: string | null;
  /** The kind the accent follows, when it is only nearest to what the owner wrote. */
  accent_code?: string | null;
  /** presence.opening_hours, as typed. */
  opening_hours: string | null;
  /** presence.opening_schedule: the week parsed from the owner's words (P2-26). */
  schedule?: OpeningSchedule | null;
  /** presence.timezone, an IANA zone. */
  timezone?: string | null;
  /** legal.postal_address: the address the owner gave to appear on marketing emails. */
  address: string | null;
  /** marketing.social_accounts, as typed: the Instagram handle is read from it. */
  social_accounts?: string | null;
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

/** A piece worked out from an answer: from which, and how (rule 6). */
export interface DerivedSitePiece {
  value: string;
  derived_from: string;
  formula: string;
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
  tagline: DerivedSitePiece | null;
  /** What kind of business, in words. */
  business_type: SitePiece | null;
  /** The kind of business as its code, for the accent and the schema.org type. */
  business_type_code: string | null;
  /** The kind the accent follows when nobody said one; left out of a page saved before it was kept. */
  accent_code?: string | null;
  /** The longer description, whole. */
  about: SitePiece | null;
  offers: SiteOffer[];
  opening_hours: SitePiece | null;
  /** The parsed week, when there is one: the hours table and the "open now" line. */
  schedule: { value: OpeningSchedule; source_field: string; timezone: string | null } | null;
  address: SitePiece | null;
  /** The Instagram handle, read from the owner's answer about social accounts. */
  instagram: DerivedSitePiece | null;
  /**
   * What the page lacks and which question fills it. The name and the
   * description are needed for a page at all; the rest make it better.
   */
  gaps: SiteGap[];
  /** True when the page can be drafted: it has a name and says what the business does. */
  ready: boolean;
}

/** A description this short is the page's lede whole; a longer one leads with its short line. */
export const LEDE_MAX = 200;

/** At most this many offers on one page: a page, not a catalogue. */
export const SITE_OFFERS_MAX = 12;

const clean = (v: string | null | undefined): string | null => {
  const t = (v ?? "").replace(/\s+/g, " ").trim();
  return t === "" ? null : t;
};

/**
 * Pure: the Instagram handle in what the owner wrote about their social
 * accounts — an instagram.com address, or an @handle when the answer names
 * Instagram. Null when there is neither: no handle is guessed.
 */
export function instagramHandle(text: string | null | undefined): string | null {
  const t = clean(text);
  if (t === null) return null;
  const url = /instagram\.com\/([A-Za-z0-9._]{1,30})/i.exec(t);
  if (url?.[1]) return url[1].replace(/\.+$/, "");
  if (!/instagram|\binsta\b|\big\b|инстаграм/iu.test(t)) return null;
  const at = /@([A-Za-z0-9._]{1,30})/.exec(t);
  return at?.[1] ? at[1].replace(/\.+$/, "") : null;
}

function validSchedule(s: unknown): OpeningSchedule | null {
  if (!s || typeof s !== "object") return null;
  const days = (s as { days?: unknown }).days;
  if (!days || typeof days !== "object") return null;
  for (const d of WEEKDAYS) if (!Array.isArray((days as Record<string, unknown>)[d])) return null;
  const sched = s as OpeningSchedule;
  return {
    days: sched.days,
    unstated: Array.isArray(sched.unstated) ? sched.unstated : [],
    unparsed: Array.isArray(sched.unparsed) ? sched.unparsed : [],
  };
}

/** The page for one business, from what its fact sheet holds. */
export function draftSite(facts: SiteFacts): SiteDraft {
  const name = clean(facts.name);
  const description = clean(facts.description);
  const type = clean(facts.business_type);
  const hours = clean(facts.opening_hours);
  const address = clean(facts.address);
  const schedule = validSchedule(facts.schedule);
  const handle = instagramHandle(facts.social_accounts);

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
  need("opening_hours", hours === null && schedule === null);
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
    business_type_code: clean(facts.business_type_code),
    ...(clean(facts.accent_code) === null ? {} : { accent_code: clean(facts.accent_code) }),
    about:
      description === null
        ? null
        : { value: description, source_field: SITE_FIELDS.description.field },
    offers,
    opening_hours:
      hours === null ? null : { value: hours, source_field: SITE_FIELDS.opening_hours.field },
    schedule:
      schedule === null
        ? null
        : {
            value: schedule,
            source_field: "presence.opening_schedule",
            timezone: clean(facts.timezone),
          },
    address: address === null ? null : { value: address, source_field: SITE_FIELDS.address.field },
    instagram:
      handle === null
        ? null
        : { value: handle, derived_from: "marketing.social_accounts", formula: "instagram_handle" },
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
  directions: string;
  instagram: string;
  closed: string;
  /** The "open now" line's words; {time} and {day} are filled when the page is served. */
  openNow: string;
  closesAt: string;
  closedNow: string;
  opensAt: string;
  opensDay: string;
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

/** The accent colour by kind of business: warm for food, plum for care, green for shops, ink blue else. */
const ACCENT_GROUPS: readonly [readonly string[], string][] = [
  [["restaurant", "cafe", "bar", "food_production", "events", "tourism_accommodation"], "#a1401f"],
  [["salon_beauty", "barber", "wellness_spa", "gym_fitness", "clinic_health"], "#7a2f5a"],
  [["retail_shop", "ecommerce_store", "wholesale", "agriculture"], "#1f5c43"],
];

export function accentFor(code: string | null): string {
  for (const [codes, colour] of ACCENT_GROUPS)
    if (code !== null && codes.includes(code)) return colour;
  return "#1d4e6b";
}

/** schema.org's nearest type for the kind of business. */
function schemaType(code: string | null): string {
  switch (code) {
    case "restaurant":
      return "Restaurant";
    case "cafe":
      return "CafeOrCoffeeShop";
    case "bar":
      return "BarOrPub";
    case "food_production":
      return "FoodEstablishment";
    case "salon_beauty":
      return "BeautySalon";
    case "barber":
      return "HairSalon";
    case "gym_fitness":
      return "HealthClub";
    case "wellness_spa":
      return "DaySpa";
    case "retail_shop":
      return "Store";
    case "tourism_accommodation":
      return "LodgingBusiness";
    default:
      return "LocalBusiness";
  }
}

const SCHEMA_DAY: Readonly<Record<Weekday, string>> = {
  mon: "Monday",
  tue: "Tuesday",
  wed: "Wednesday",
  thu: "Thursday",
  fri: "Friday",
  sat: "Saturday",
  sun: "Sunday",
};

/** A weekday's name in the page's language (2024-01-01 was a Monday). */
export function dayName(day: Weekday, lang: string): string {
  const index = WEEKDAYS.indexOf(day);
  const date = new Date(Date.UTC(2024, 0, 1 + index, 12));
  try {
    const word = new Intl.DateTimeFormat(lang, { weekday: "long", timeZone: "UTC" }).format(date);
    return word.charAt(0).toLocaleUpperCase(lang) + word.slice(1);
  } catch {
    return SCHEMA_DAY[day];
  }
}

/** The Google Maps search link for an address: a link a customer may follow, nothing loaded. */
export const directionsUrl = (address: string): string =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;

export const instagramUrl = (handle: string): string =>
  `https://www.instagram.com/${encodeURIComponent(handle)}/`;

/** The schema.org data for the page: what search engines read. */
function structuredData(draft: SiteDraft): string {
  const data: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": schemaType(draft.business_type_code),
    name: draft.name?.value,
  };
  if (draft.about) data.description = draft.about.value;
  if (draft.address) data.address = draft.address.value;
  if (draft.instagram) data.sameAs = [instagramUrl(draft.instagram.value)];
  if (draft.schedule) {
    data.openingHoursSpecification = WEEKDAYS.flatMap((d) =>
      draft.schedule!.value.days[d].map((p) => ({
        "@type": "OpeningHoursSpecification",
        dayOfWeek: `https://schema.org/${SCHEMA_DAY[d]}`,
        opens: p.open,
        closes: p.close,
      })),
    );
  }
  const priced = draft.offers.filter((o) => o.price !== null);
  if (priced.length > 0) {
    data.makesOffer = priced.map((o) => ({
      "@type": "Offer",
      itemOffered: { "@type": "Thing", name: o.name.value },
      price: toDecimalString(o.price!.value),
      priceCurrency: o.price!.value.currency,
    }));
  }
  // A data block, never run: "<" is escaped so nothing in the owner's words can close it.
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

/**
 * The page as one self-contained HTML document: no executable script, no
 * form, nothing loaded from anywhere; the owner's words escaped. The AI label
 * is always the last thing on it. The "open now" line is an empty element
 * carrying the week and its words; ./status fills it when the page is served.
 */
export function renderSiteHtml(draft: SiteDraft, words: SiteWords, lang: string): string {
  const e = escapeHtml;
  const title = draft.name?.value ?? "";
  const accent = accentFor(draft.business_type_code ?? draft.accent_code ?? null);
  // Said once: a short description is the lede and nothing more; a long one
  // leads with its short line, and the rest (or all of it) follows below.
  const full = draft.about?.value ?? "";
  const lede = full.length <= LEDE_MAX || !draft.tagline ? full : draft.tagline.value;
  let about: string | null = null;
  if (lede !== full) {
    about =
      draft.tagline?.formula === "first_sentence" && full.startsWith(draft.tagline.value)
        ? full.slice(draft.tagline.value.length).trim() || null
        : full;
  }
  const metaDescription = (draft.tagline?.value ?? draft.about?.value ?? "").slice(0, 160);

  const actions: string[] = [];
  if (draft.address) {
    actions.push(
      `<a class="btn primary" href="${e(directionsUrl(draft.address.value))}" rel="noopener">${e(words.directions)}</a>`,
    );
  }
  if (draft.instagram) {
    actions.push(
      `<a class="btn" href="${e(instagramUrl(draft.instagram.value))}" rel="noopener">${e(words.instagram)} · @${e(draft.instagram.value)}</a>`,
    );
  }

  const nowData = draft.schedule
    ? e(
        JSON.stringify({
          tz: draft.schedule.timezone,
          week: draft.schedule.value.days,
          unstated: draft.schedule.value.unstated,
          words: {
            open: words.openNow,
            closes: words.closesAt,
            closed: words.closedNow,
            opens: words.opensAt,
            opensDay: words.opensDay,
            days: Object.fromEntries(WEEKDAYS.map((d) => [d, dayName(d, lang)])),
          },
        }),
      )
    : null;

  const parts: string[] = [];
  parts.push(`<header class="hero"><div class="wrap hero-grid"><div class="intro">`);
  if (draft.business_type) parts.push(`<p class="kind">${e(draft.business_type.value)}</p>`);
  parts.push(`<h1>${e(title)}</h1>`);
  if (lede) parts.push(`<p class="lede">${e(lede)}</p>`);
  if (actions.length > 0) parts.push(`<div class="actions">${actions.join("")}</div>`);
  parts.push(`</div>`);
  if (nowData || draft.address) {
    parts.push(`<div class="visit">`);
    if (nowData) parts.push(`<p class="now" data-now="${nowData}"></p>`);
    if (draft.address) {
      parts.push(
        `<p class="visit-h">${e(words.findUs)}</p><p class="addr">${e(draft.address.value)}</p>` +
          `<p><a class="link" href="${e(directionsUrl(draft.address.value))}" rel="noopener">${e(words.directions)} →</a></p>`,
      );
    }
    parts.push(`</div>`);
  }
  parts.push(`</div></header>`);

  parts.push(`<main class="wrap grid">`);
  parts.push(`<div class="col">`);
  if (about) parts.push(`<section class="about"><p>${e(about)}</p></section>`);
  if (draft.offers.length > 0) {
    parts.push(`<section><h2>${e(words.offers)}</h2><ul class="menu">`);
    for (const o of draft.offers) {
      const price = o.price
        ? `<span class="fill"></span><span class="price">${e(format(o.price.value, lang))}</span>`
        : "";
      const desc = o.description ? `<p class="desc">${e(o.description.value)}</p>` : "";
      parts.push(
        `<li><div class="row"><span class="item">${e(o.name.value)}</span>${price}</div>${desc}</li>`,
      );
    }
    parts.push(`</ul></section>`);
  }
  parts.push(`</div><aside class="col side">`);

  if (draft.schedule) {
    const sched = draft.schedule.value;
    const rows = WEEKDAYS.filter((d) => !sched.unstated.includes(d)).map((d) => {
      const periods = sched.days[d];
      const when =
        periods.length === 0
          ? `<span class="shut">${e(words.closed)}</span>`
          : periods.map((p) => `${e(p.open)}–${e(p.close)}`).join(", ");
      return `<tr data-day="${d}"><th scope="row">${e(dayName(d, lang))}</th><td>${when}</td></tr>`;
    });
    parts.push(`<section><h2>${e(words.hours)}</h2><table class="hours">${rows.join("")}</table>`);
    for (const note of sched.unparsed) parts.push(`<p class="note">${e(note)}</p>`);
    parts.push(`</section>`);
  } else if (draft.opening_hours) {
    parts.push(
      `<section><h2>${e(words.hours)}</h2><p>${e(draft.opening_hours.value)}</p></section>`,
    );
  }
  parts.push(`</aside></main>`);

  // On a phone the same actions sit at the foot of the screen, in short words.
  const barActions: string[] = [];
  if (draft.address) {
    barActions.push(
      `<a class="btn primary" href="${e(directionsUrl(draft.address.value))}" rel="noopener">${e(words.directions)}</a>`,
    );
  }
  if (draft.instagram) {
    barActions.push(
      `<a class="btn" href="${e(instagramUrl(draft.instagram.value))}" rel="noopener">${e(words.instagram)}</a>`,
    );
  }
  if (barActions.length > 0) parts.push(`<nav class="bar">${barActions.join("")}</nav>`);
  parts.push(`<footer class="wrap"><p class="label">${e(words.label)}</p></footer>`);

  return [
    `<!doctype html><html lang="${e(lang)}"><head><meta charset="utf-8">`,
    `<meta name="viewport" content="width=device-width, initial-scale=1">`,
    `<meta name="generator" content="ScaleX (AI-assisted)">`,
    `<title>${e(draft.business_type ? `${title} · ${draft.business_type.value}` : title)}</title>`,
    `<meta name="description" content="${e(metaDescription)}">`,
    `<meta property="og:title" content="${e(title)}">`,
    `<meta property="og:description" content="${e(metaDescription)}">`,
    `<meta property="og:type" content="website">`,
    `<meta name="theme-color" content="${accent}">`,
    `<script type="application/ld+json">${structuredData(draft)}</script>`,
    `<style>:root{--accent:${accent}}${SITE_CSS}</style></head><body>`,
    parts.join(""),
    `</body></html>`,
  ].join("");
}

/** The page's look: plain, quick, readable on a phone; the reader's own fonts; nothing loaded. */
const SITE_CSS = [
  ":root{--ink:#16181b;--muted:#5d636b;--line:#e7e3dc;--bg:#faf9f6;--card:#fff}",
  "*{box-sizing:border-box}",
  "body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.6 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif;-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}",
  ".wrap{max-width:1080px;margin:0 auto;padding:0 24px}",
  ".hero{background:var(--card);border-bottom:1px solid var(--line)}",
  ".hero .wrap{padding-top:clamp(48px,9vw,104px);padding-bottom:clamp(36px,6vw,64px)}",
  ".hero-grid{display:grid;grid-template-columns:minmax(0,1.6fr) minmax(0,1fr);gap:clamp(32px,6vw,88px);align-items:end}",
  ".visit{--inset:clamp(20px,2.6vw,32px);border-left:1px solid var(--line);padding-left:var(--inset);margin-left:calc(-1 * var(--inset) - 1px)}",
  ".visit-h{margin:0 0 4px;color:var(--muted);font-size:14px}",
  ".visit p{margin-top:0}",
  ".kind{margin:0 0 14px;color:var(--accent);font-weight:600;font-size:15px}",
  "h1{margin:0 0 18px;font-family:'Iowan Old Style','Palatino Linotype',Palatino,'Book Antiqua',Georgia,serif;font-weight:600;font-size:clamp(42px,7.4vw,84px);line-height:1;letter-spacing:-.025em}",
  ".lede{margin:0 0 22px;max-width:34em;font-size:clamp(18px,2.1vw,22px);line-height:1.45;color:#33383e}",
  ".now{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;margin:0 0 22px;font-weight:600;font-size:16px}",
  ".now:empty{display:none}",
  ".now::before{content:'';width:9px;height:9px;border-radius:50%;background:#9aa0a6}",
  ".now.open::before{background:#1f8a4c}",
  ".now .then{font-weight:400;color:var(--muted)}",
  ".actions{display:flex;flex-wrap:wrap;gap:10px}",
  ".btn{display:inline-flex;align-items:center;min-height:46px;padding:0 20px;border-radius:999px;border:1px solid var(--line);background:var(--card);color:var(--ink);font-weight:600;font-size:15px;text-decoration:none}",
  ".btn.primary{background:var(--accent);border-color:var(--accent);color:#fff}",
  ".grid{display:grid;grid-template-columns:minmax(0,1.6fr) minmax(0,1fr);gap:clamp(32px,6vw,88px);padding-top:clamp(36px,6vw,72px);padding-bottom:48px}",
  "h2{margin:0 0 18px;font-family:'Iowan Old Style','Palatino Linotype',Palatino,Georgia,serif;font-weight:600;font-size:26px;letter-spacing:-.01em}",
  "section{margin:0 0 44px}",
  ".about p{margin:0;font-size:18px;line-height:1.65;max-width:36em}",
  ".menu{list-style:none;margin:0;padding:0}",
  ".menu li{padding:14px 0;border-top:1px solid var(--line)}",
  ".menu li:last-child{border-bottom:1px solid var(--line)}",
  ".row{display:flex;align-items:baseline;gap:12px}",
  ".item{font-weight:600;font-size:17px}",
  ".fill{flex:1;border-bottom:1px dotted #c8c2b8;transform:translateY(-5px)}",
  ".price{font-variant-numeric:tabular-nums;font-weight:600;white-space:nowrap}",
  ".desc{margin:4px 0 0;color:var(--muted);font-size:15px}",
  ".hours{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}",
  ".hours th,.hours td{padding:9px 0;border-top:1px solid var(--line);text-align:left;font-weight:400}",
  ".hours td{text-align:right}",
  ".hours tr.today th,.hours tr.today td{font-weight:700}",
  ".hours tr.today th::after{content:'';display:inline-block;width:7px;height:7px;margin-left:9px;border-radius:50%;background:var(--accent);vertical-align:middle}",
  ".shut{color:var(--muted)}",
  ".note{color:var(--muted);font-size:14px}",
  ".addr{margin:0 0 8px;font-size:17px}",
  ".link{color:var(--accent);font-weight:600;text-decoration:none}",
  "footer{padding-top:8px;padding-bottom:40px}",
  ".label{margin:0;padding-top:16px;border-top:1px solid var(--line);color:var(--muted);font-size:13px}",
  ".bar{display:none}",
  "a:focus-visible{outline:3px solid var(--accent);outline-offset:3px}",
  "@media (max-width:720px){.grid,.hero-grid{grid-template-columns:1fr}.hero-grid{gap:4px}.visit{border-left:0;padding-left:0;margin-left:0;border-top:1px solid var(--line);padding-top:20px}.hero .actions{display:none}.bar{display:flex;gap:8px;position:sticky;bottom:0;padding:10px 16px calc(10px + env(safe-area-inset-bottom));background:rgba(250,249,246,.96);border-top:1px solid var(--line)}.bar .btn{flex:1;justify-content:center;padding:0 12px}.wrap{padding:0 18px}}",
].join("");
