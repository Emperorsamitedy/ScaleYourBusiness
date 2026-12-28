// The business's own links, marked so its shop's figures show what a post, an
// email or an ad brought (TASKS-MARKETING M-7): utm_source, utm_medium and
// utm_campaign, the three every web analytics tool reads.
//
// Pure. A link that already carries a utm_ tag is the owner's own and stays as
// it is. A tag is one short word of ScaleX's own making (a platform, a kind of
// message, a campaign and its date), never a name, an address or an id of a
// person: a value that could hold one leaves the link untagged.

import { addressIn, socialOf } from "../presence/detect";

export interface LinkTag {
  /** Where it was clicked: "facebook", "email". */
  source: string;
  /** The kind of message: "social", "email", "message", "paid_social". */
  medium: string;
  /** Which one: "calendar-2026-09-28", "win-back-2026-12". */
  campaign: string;
}

const NAMES = ["utm_source", "utm_medium", "utm_campaign"] as const;
/** Lower-case words joined by - or _; no @, no dot, no run of digits as long as a phone number. */
const TAG = /^(?!.*\d{6})[a-z0-9]+(?:[-_][a-z0-9]+)*$/;
const TAG_MAX = 60;
const URL_IN_TEXT = /https?:\/\/[^\s<>"'()[\]{}«»“”]+/gi;

const isTag = (v: string) => v.length <= TAG_MAX && TAG.test(v);

function parsed(url: string): URL | null {
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:" ? u : null;
  } catch {
    return null;
  }
}

const hasTag = (u: URL) =>
  [...u.searchParams.keys()].some((k) => k.toLowerCase().startsWith("utm_"));

/** Pure: the link with its three tags, or exactly as it was when it can't or mustn't be tagged. */
export function taggedLink(url: string, tag: LinkTag): string {
  const u = parsed(url);
  const values = [tag.source, tag.medium, tag.campaign];
  if (!u || hasTag(u) || !values.every(isTag)) return url;
  const [address = "", ...fragment] = url.split("#");
  const query = NAMES.map((name, i) => `${name}=${values[i]}`).join("&");
  const join = !address.includes("?") ? "?" : /[?&]$/.test(address) ? "" : "&";
  return `${address}${join}${query}${fragment.length > 0 ? `#${fragment.join("#")}` : ""}`;
}

/** Pure: the business's website as a link, from its answer; null for none, or for a social page. */
export function siteLink(website: unknown): string | null {
  if (typeof website !== "string") return null;
  const said = website.trim();
  const host = addressIn(said);
  if (host === null || socialOf(host) !== null) return null;
  if (/^https?:\/\/\S+$/i.test(said)) return parsed(said) ? said : null;
  return /\s/.test(said) ? `https://${host}` : parsed(`https://${said}`) ? `https://${said}` : null;
}

/** Pure: every link written in a text, as written, without the mark that ends its sentence. */
export function linksIn(text: string): string[] {
  return [...new Set((text.match(URL_IN_TEXT) ?? []).map((l) => l.replace(/[.,;:!?…]+$/, "")))];
}

const bareHost = (u: URL) => u.hostname.toLowerCase().replace(/^www\./, "");

/**
 * Pure: a finished text with the business's link in it. A link to the same site
 * that is already there takes `link`'s tags; with none there, `link` is put on
 * its own last line. Links to anywhere else are left alone.
 */
export function placeLink(text: string, link: string): string {
  const own = parsed(link);
  if (!own) return text;
  const [source, medium, campaign] = NAMES.map((n) => own.searchParams.get(n) ?? "");
  const tag: LinkTag = { source: source!, medium: medium!, campaign: campaign! };
  let there = false;
  const placed = text.replace(URL_IN_TEXT, (found) => {
    const end = /[.,;:!?…]+$/.exec(found)?.[0] ?? "";
    const url = end ? found.slice(0, -end.length) : found;
    const u = parsed(url);
    if (!u || bareHost(u) !== bareHost(own)) return found;
    there = true;
    return `${taggedLink(url, tag)}${end}`;
  });
  return there ? placed : `${placed.trimEnd()}\n\n${link}`;
}

/** The kind of message each channel is, by its type (channel_type vocabulary). */
const MEDIUM: Readonly<Record<string, string>> = {
  social_organic: "social",
  email: "email",
  direct_message: "message",
};
/** Where a link in the text can't be pressed: it would only be clutter. */
const NO_LINKS = new Set(["instagram", "tiktok"]);

/** Pure: the tagged link a planned piece ends on, or null where none belongs. */
export function pieceLink(
  site: string | null,
  channel: { type: string | null; platform: string | null },
  campaign: string,
): string | null {
  const medium = channel.type ? MEDIUM[channel.type] : undefined;
  if (site === null || medium === undefined) return null;
  if (channel.platform && NO_LINKS.has(channel.platform)) return null;
  const source =
    channel.type === "email" || !channel.platform || channel.platform === "other"
      ? (channel.type as string)
      : channel.platform;
  return taggedLink(site, { source, medium, campaign });
}
