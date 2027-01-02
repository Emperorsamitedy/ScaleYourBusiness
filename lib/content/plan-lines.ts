// What a decision card says of a content plan (TASKS-TEDI 198): each planned
// piece in one line, and where the plan goes. Built from the piece's own
// fields, never from its brief, which is the writer's and stays in English.
// Plans made before this are said the same way. `tr` is over "queueWords".
// Pure, and safe in the browser.

import { knowEnglish } from "../i18n/english";
import queueWords from "../i18n/english/queueWords.json";
import { matchStored, plainValue, readStored } from "../i18n/stored";
import type { Tr } from "../i18n/tr";
import { UNNAMED_OFFER, WHOLE_BUSINESS, platformName } from "./shown-words";

knowEnglish(queueWords);

/** Pure: what a piece or a plan is about; a product's own name as it is written. */
export const aboutWord = (focus: string, tr: Tr): string =>
  focus === WHOLE_BUSINESS
    ? tr("plan.business")
    : focus === UNNAMED_OFFER
      ? tr("plan.offer")
      : focus;

/** The channel codes that are no platform's name, as a person says them. */
const PLACES: Readonly<Record<string, string>> = {
  own_website: "website",
  website: "website",
  shopify_shop: "shop",
  email: "email",
  direct_message: "messages",
  social_organic: "social",
  local_marketplace: "market",
  in_person: "person",
  channel: "other",
  other: "other",
  // How a plan before 2027 said what unpaid posts are like.
  "unpaid social media": "social",
};

/** Pure: a planned piece's place in words: "Instagram", "your web shop". A name the owner gave stays. */
export function placeWord(label: string, tr: Tr): string {
  const key = Object.hasOwn(PLACES, label) ? PLACES[label] : undefined;
  return key ? tr(`plan.place.${key}`) : (platformName(label) ?? label);
}

/** Pure: several places, each once. */
export const placeWords = (labels: readonly string[], tr: Tr): string =>
  [...new Set(labels.map((l) => placeWord(l, tr)))].join(", ");

/** Pure: a stored line that says what the plan rests on, in the reader's language; null for any other. */
export function restsWords(text: string, tr: Tr): string | null {
  const m = matchStored(text, "queueWords.plan.rests");
  if (!m) return null;
  const { count, words } = m.values;
  const key = m.key === "follows" && count === "1" ? "followsOne" : m.key;
  return tr(`plan.rests.${key}`, {
    places: placesAgain(m.values.places ?? "", tr),
    ...(words === undefined ? {} : { words }),
    ...(count === undefined ? {} : { count: plainValue("count", count) }),
  });
}

/** Stored places in the reader's language. Older plans kept them as codes, joined by an "and". */
function placesAgain(stored: string, tr: Tr): string {
  const code = (p: string) => Object.hasOwn(PLACES, p) || platformName(p) !== null;
  const places = stored.split(", ").flatMap((p) => {
    const parts = p.split(" and ");
    return parts.length > 1 && parts.every(code) ? parts : [p];
  });
  return places
    .map((p) =>
      code(p)
        ? placeWord(p, tr)
        : readStored(p, "queueWords.plan.place", (k) => tr(`plan.place.${k}`)),
    )
    .join(", ");
}

/** How plans before 2027 said the same things. */
const EARLIER: Readonly<Record<string, string>> = {
  "Consistent presence on channels you already run, at a sustainable cadence.": "case.base",
  "The time spent drafting reviews is the whole cost: drafts you decline cost nothing else.":
    "case.downside",
  "A working cadence the readback (Session E) can finally measure per post.": "case.upside",
  "no spend: the cost is your review time, and every draft waits for your yes": "case.breakeven",
  "Drafts are drafts. Delete any of them; nothing has been published.": "case.undo",
};
const EARLIER_WHY =
  /^(Every slot serves a stated goal|None of the stated goals is one marketing can move, so no slot claims to serve one), has one job, and leans on (.+); nothing publishes anywhere you don't already run\.$/s;

/**
 * Pure: a sentence ScaleX wrote about a plan (what it costs, the way back, why
 * this product) in the reader's language; any other exactly as it is.
 */
export function planSentence(text: string, tr: Tr): string {
  const earlier = Object.hasOwn(EARLIER, text) ? EARLIER[text] : undefined;
  if (earlier) return tr(`plan.${earlier}`);
  const why = EARLIER_WHY.exec(text);
  if (why) {
    const what = why[2] === "the business" ? WHOLE_BUSINESS : why[2]!;
    return tr(why[1]!.startsWith("Every") ? "plan.case.why" : "plan.case.whyNoGoal", {
      what: aboutWord(what, tr),
    });
  }
  for (const part of ["case", "focus"]) {
    const m = matchStored(text, `queueWords.plan.${part}`);
    if (!m) continue;
    const what = m.values.what;
    if (what === undefined) return tr(`plan.${part}.${m.key}`);
    const stored = matchStored(what, "queueWords.plan")?.key;
    return tr(`plan.${part}.${m.key}`, {
      what:
        stored === "business" || stored === "offer" ? tr(`plan.${stored}`) : aboutWord(what, tr),
    });
  }
  return text;
}

/** What plans before 2027 said they rest on: "1 plannable channel(s) on the profile". */
const COUNTED = /^\d+ plannable channel\(s\) on the profile$/;

/** Pure: that old line with its channels named, from the plan's own pieces; null for any other. */
export function countedWords(text: string, labels: readonly string[], tr: Tr): string | null {
  return COUNTED.test(text) && labels.length > 0
    ? tr("plan.rests.planned", { places: placeWords(labels, tr) })
    : null;
}

export interface PieceLike {
  date: string;
  channel_label: string;
  format: string;
  focus: string;
  angle?: unknown;
  job?: unknown;
  about?: unknown;
  evidence?: unknown;
}

const KINDS: Readonly<Record<string, string>> = {
  short_video: "video",
  post: "post",
  email: "email",
};
/** The fact a post or an email rests on says what it is about (THEME_FACTS, ./plan). */
const THEMES: readonly (readonly [string, string])[] = [
  ["positioning.proof", "proof"],
  ["customers.main_problem_solved", "problem"],
  ["customers.objections", "hesitation"],
  ["operations.common_questions", "questions"],
  ["positioning.differentiator", "different"],
];
const ANGLES: Readonly<Record<string, string>> = { demo: "demo", trend_bridge: "trend" };
const JOBS: Readonly<Record<string, string>> = {
  get_noticed: "noticed",
  build_trust: "trust",
  ask_for_the_sale: "sale",
};
const of = (map: Readonly<Record<string, string>>, v: unknown): string | undefined =>
  typeof v === "string" && Object.hasOwn(map, v) ? map[v] : undefined;

/** Pure: the pieces of a calendar proposal; null when this is none, or one of them can't be read. */
export function plannedPieces(detail: unknown): PieceLike[] | null {
  const items = (detail as { items?: unknown } | null | undefined)?.items;
  if (!Array.isArray(items) || items.length === 0) return null;
  const text = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
  const read = items.every((raw) => {
    const i = raw as Partial<PieceLike> | null;
    return (
      typeof i === "object" &&
      i !== null &&
      text(i.date) &&
      /^\d{4}-\d{2}-\d{2}$/.test(i.date) &&
      !Number.isNaN(Date.parse(i.date)) &&
      text(i.channel_label) &&
      of(KINDS, i.format) !== undefined &&
      text(i.focus)
    );
  });
  return read ? (items as PieceLike[]) : null;
}

/** Pure: "Video · Instagram". */
export const pieceKind = (p: PieceLike, tr: Tr): string =>
  `${tr(`plan.kind.${of(KINDS, p.format) ?? "post"}`)} · ${placeWord(p.channel_label, tr)}`;

/** Pure: what a piece is about, in one short line; the product's name as it is written. */
export function pieceAbout(p: PieceLike, tr: Tr): string {
  const what = aboutWord(p.focus, tr);
  if (p.about === "intro" || p.about === "find") return tr(`plan.about.${p.about}`);
  const keys = Array.isArray(p.evidence) ? p.evidence : [];
  const key =
    of(ANGLES, p.angle) ?? THEMES.find(([fact]) => keys.includes(fact))?.[1] ?? of(JOBS, p.job);
  return key ? tr(`plan.about.${key}`, { what }) : what;
}
