// What a decision card says of a content plan (TASKS-TEDI 198): each planned
// piece in one line, and where the plan goes. Built from the piece's own
// fields, never from its brief, which is the writer's and stays in English.
// Plans made before this are said the same way. `tr` is over "queueWords".
// Pure, and safe in the browser.

import { knowEnglish } from "../i18n/english";
import queueWords from "../i18n/english/queueWords.json";
import { matchStored, readStored } from "../i18n/stored";
import type { Tr } from "../i18n/tr";
import { platformName } from "./shown-words";

knowEnglish(queueWords);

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
  const places = (m.values.places ?? "")
    .split(", ")
    .map((p) => readStored(p, "queueWords.plan.place", (k) => tr(`plan.place.${k}`)))
    .join(", ");
  return tr(`plan.rests.${m.key}`, { places });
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
/** What a plan calls a piece about no one product (./plan). */
const WHOLE_BUSINESS = "the business itself";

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
  const what = p.focus === WHOLE_BUSINESS ? tr("plan.business") : p.focus;
  if (p.about === "intro" || p.about === "find") return tr(`plan.about.${p.about}`);
  const keys = Array.isArray(p.evidence) ? p.evidence : [];
  const key =
    of(ANGLES, p.angle) ?? THEMES.find(([fact]) => keys.includes(fact))?.[1] ?? of(JOBS, p.job);
  return key ? tr(`plan.about.${key}`, { what }) : what;
}
