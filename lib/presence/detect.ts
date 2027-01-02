// Presence: does the business have a website and its own pages? Pure.
//
// The owner's words (2026-11-23): "in case the businesses do not really have
// the social medias and the website the system should be able to propose the
// idea of actually building it up for them". Before anything is proposed,
// ScaleX has to know which is which, and say how it knows (TASKS-PRESENCE.md
// P-1, specs/presence-v1.md).
//
// Four places a business can be found: its own website, a Facebook Page, an
// Instagram account and a TikTok account. Each is one of three states, and
// the three stay distinct (rule 5):
//
//   present  something on file shows it exists: the publishing connection
//            holds it, a sales channel runs on it, or the owner named it
//   missing  the owner's own answer shows it does not: a website answer
//            that names no web address, a "physical only" business, an
//            answer about social accounts that doesn't say this one is used
//   unknown  nothing on file says either way, or the owner said they don't
//            know: a question to ask, never a proposal
//
// Every state carries its basis: the fact it was read from and how
// (rule 6), with the owner's words quoted where they were the basis, so the
// card that proposes building something can show why. No model is called,
// nothing is fetched: this reads what the caller hands it.

import { saidInUse } from "../connectors/in-use";

/** The four places ScaleX looks for. */
export const PRESENCE_KINDS = ["website", "facebook", "instagram", "tiktok"] as const;
export type PresenceKind = (typeof PRESENCE_KINDS)[number];

/** The fact keys and interview questions detection reads (specs/question-bank-v1.json). */
export const PRESENCE_FIELDS = {
  type: { field: "presence.type", question: "2.1" },
  website: { field: "presence.website_url", question: "2.1.2.1" },
  platforms: { field: "presence.platforms", question: "2.1.2.4" },
  social: { field: "marketing.social_accounts", question: "8.1h" },
  channels: { field: "channels", question: "7.1" },
} as const;

/** One fact as the fact sheet holds it: its status, and its value when it carries one. */
export interface FactRead {
  status: "answered" | "inferred" | "unknown" | "skipped" | "not_applicable" | "unasked";
  value: unknown;
}

export interface PresenceFacts {
  /** presence.type: online_only, physical_only or both. */
  type: FactRead;
  /** presence.website_url, as the owner typed it. */
  website: FactRead;
  /** presence.platforms: ecommerce_platform codes. */
  platforms: FactRead;
  /** marketing.social_accounts, as the owner typed it. */
  social: FactRead;
  /** The sales channels on file, each a channel_type and a channel_platform code (either may be null). */
  channels: readonly { type: string | null; platform: string | null }[];
  /** What the owner wrote in place of an option for a channel or a platform they sell on. */
  own_words?: readonly { field: string; text: string }[];
  /** What the publishing connections hold today. */
  connected: { facebook: boolean; instagram: boolean; tiktok: boolean };
  /**
   * The answer about social accounts was made page by page from what ScaleX
   * found (lib/own-pages), and these were never said to be missing: not
   * naming one is then a question, not a gap.
   */
  not_said?: readonly PresenceKind[];
  /** A page ScaleX hosts for the business is live (P-4a); optional, false when absent. */
  hosted?: boolean;
}

/** How a state was worked out: a code the screen words in the reader's language. */
export type BasisHow =
  | "connected"
  | "hosted"
  | "sales_channel"
  | "platforms_answer"
  | "own_words"
  | "website_answer"
  | "website_answer_no_address"
  | "website_answer_is_social"
  | "physical_only"
  | "social_answer_names"
  | "social_answer_names_other"
  | "said_unknown"
  | "skipped"
  | "not_asked";

export interface Basis {
  /** The fact key it was read from ("connection:meta_publish" for a connection). */
  field: string;
  how: BasisHow;
  /** The owner's own words, when they were the basis. */
  quote?: string;
}

export type PresenceState =
  | { kind: PresenceKind; state: "present"; basis: Basis }
  | { kind: PresenceKind; state: "missing"; basis: Basis }
  | { kind: PresenceKind; state: "unknown"; basis: Basis; question: string };

const text = (f: FactRead): string | null =>
  (f.status === "answered" || f.status === "inferred") &&
  typeof f.value === "string" &&
  f.value.trim() !== ""
    ? f.value.replace(/\s+/g, " ").trim()
    : null;

const code = (f: FactRead): string | null => {
  if (f.status !== "answered" && f.status !== "inferred") return null;
  const v = f.value;
  if (typeof v === "string") return v;
  if (v !== null && typeof v === "object" && typeof (v as { code?: unknown }).code === "string") {
    return (v as { code: string }).code;
  }
  return null;
};

const codes = (f: FactRead): string[] => {
  if (f.status !== "answered" && f.status !== "inferred") return [];
  const list = Array.isArray(f.value) ? f.value : [];
  return list
    .map((v) =>
      typeof v === "string"
        ? v
        : v !== null && typeof v === "object" && typeof (v as { code?: unknown }).code === "string"
          ? (v as { code: string }).code
          : null,
    )
    .filter((v): v is string => v !== null);
};

/** A letter or digit of a host name: owners also have pékség.hu and кофейня.рф. */
const HOST = "\\p{Script=Latin}\\p{Script=Cyrillic}0-9";
/**
 * A web address in what the owner typed: a name, a dot and a top-level
 * domain, with no host character straight before or after it. A full stop
 * alone ("None.") is not one.
 */
const ADDRESS = new RegExp(
  `(?:^|[^${HOST}._-])(?:https?:\\/\\/)?(?:www\\.)?` +
    `([${HOST}](?:[${HOST}-]*[${HOST}])?(?:\\.[${HOST}-]+)*\\.(?:[a-z]{2,}|рф))(?![${HOST}_-])`,
  "iu",
);

/** The social platforms' own domains: an address on one of these is a page there, not a website. */
const SOCIAL_DOMAINS: Readonly<Record<Exclude<PresenceKind, "website">, RegExp>> = {
  facebook: /(^|\.)(facebook\.com|fb\.com|fb\.me)$/i,
  instagram: /(^|\.)(instagram\.com|instagr\.am)$/i,
  tiktok: /(^|\.)tiktok\.com$/i,
};
/** Other places that are not a website of one's own either (a link page, a marketplace shop). */
const NOT_A_SITE =
  /(^|\.)(linktr\.ee|youtube\.com|youtu\.be|x\.com|twitter\.com|linkedin\.com|wa\.me|whatsapp\.com|etsy\.com|ebay\.[a-z.]+|amazon\.[a-z.]+)$/i;

/**
 * The platforms' names as owners write them, in the app's seven languages
 * (brand names mostly stay in Latin letters; the Russian and Chinese
 * spellings are the common ones).
 */
const NAMES: Readonly<Record<Exclude<PresenceKind, "website">, RegExp>> = {
  facebook: /facebook|\bfb\b|фейсбук|фэйсбук|脸书|臉書/iu,
  instagram: /instagram|\binsta\b|\big\b|инстаграм|инста\b|照片墙/iu,
  tiktok: /tik\s?-?tok|тик\s?-?ток|тикток/iu,
};

/** The first web address in a piece of text, its host in small letters; null when there is none. */
export function addressIn(value: string): string | null {
  const m = ADDRESS.exec(value);
  return m?.[1] ? m[1].toLowerCase() : null;
}

/** Which social platform an address belongs to, if any. */
export function socialOf(host: string): Exclude<PresenceKind, "website"> | null {
  for (const k of ["facebook", "instagram", "tiktok"] as const) {
    if (SOCIAL_DOMAINS[k].test(host)) return k;
  }
  return null;
}

/** Whether the owner's words name a platform, by its name or an address on it. */
export function namesPlatform(value: string, kind: Exclude<PresenceKind, "website">): boolean {
  if (NAMES[kind].test(value)) return true;
  for (const m of value.matchAll(new RegExp(ADDRESS.source, "giu"))) {
    if (m[1] && SOCIAL_DOMAINS[kind].test(m[1].toLowerCase())) return true;
  }
  return false;
}

const notAnswered = (f: FactRead, field: string, question: string, kind: PresenceKind) =>
  ({
    kind,
    state: "unknown",
    question,
    basis: {
      field,
      how:
        f.status === "unknown" ? "said_unknown" : f.status === "skipped" ? "skipped" : "not_asked",
    },
  }) as const;

function website(facts: PresenceFacts): PresenceState {
  const kind = "website" as const;
  if (facts.hosted) {
    return { kind, state: "present", basis: { field: "presence_sites", how: "hosted" } };
  }
  const channel = facts.channels.find((c) => c.platform === "own_website" || c.type === "website");
  if (channel) {
    return {
      kind,
      state: "present",
      basis: { field: PRESENCE_FIELDS.channels.field, how: "sales_channel" },
    };
  }
  const said = text(facts.website);
  if (said !== null) {
    const host = addressIn(said);
    const field = PRESENCE_FIELDS.website.field;
    if (host === null)
      return {
        kind,
        state: "missing",
        basis: { field, how: "website_answer_no_address", quote: said },
      };
    if (socialOf(host) !== null || NOT_A_SITE.test(host)) {
      return {
        kind,
        state: "missing",
        basis: { field, how: "website_answer_is_social", quote: said },
      };
    }
    return { kind, state: "present", basis: { field, how: "website_answer", quote: said } };
  }
  // "Physical only" is the owner's own answer that the business is not online;
  // the bank asks no website question after it (2.1.2.1's condition).
  if (code(facts.type) === "physical_only") {
    return {
      kind,
      state: "missing",
      basis: { field: PRESENCE_FIELDS.type.field, how: "physical_only" },
    };
  }
  const open =
    facts.type.status !== "answered" && facts.type.status !== "inferred"
      ? notAnswered(facts.type, PRESENCE_FIELDS.type.field, PRESENCE_FIELDS.type.question, kind)
      : notAnswered(
          facts.website,
          PRESENCE_FIELDS.website.field,
          PRESENCE_FIELDS.website.question,
          kind,
        );
  // An address written for where they sell may be theirs or somebody else's
  // marketplace: it is quoted beside the question, and answers nothing.
  const sold = facts.own_words?.find((w) => {
    const host = addressIn(w.text);
    return host !== null && socialOf(host) === null && !NOT_A_SITE.test(host);
  });
  return sold
    ? { ...open, basis: { field: sold.field, how: "own_words", quote: sold.text } }
    : open;
}

const SOCIAL_KINDS = ["facebook", "instagram", "tiktok"] as const;

/** The ecommerce_platform codes that are a shop on a social platform. */
const SHOP_CODE: Readonly<Record<Exclude<PresenceKind, "website">, string>> = {
  facebook: "facebook_shop",
  instagram: "instagram_shop",
  tiktok: "tiktok_shop",
};

function social(facts: PresenceFacts, kind: Exclude<PresenceKind, "website">): PresenceState {
  if (facts.connected[kind]) {
    const provider = kind === "tiktok" ? "tiktok_publish" : "meta_publish";
    return { kind, state: "present", basis: { field: `connection:${provider}`, how: "connected" } };
  }
  if (facts.channels.some((c) => c.platform === kind)) {
    return {
      kind,
      state: "present",
      basis: { field: PRESENCE_FIELDS.channels.field, how: "sales_channel" },
    };
  }
  if (codes(facts.platforms).includes(SHOP_CODE[kind])) {
    return {
      kind,
      state: "present",
      basis: { field: PRESENCE_FIELDS.platforms.field, how: "platforms_answer" },
    };
  }
  const sold = facts.own_words?.find((w) =>
    saidInUse(w.text, SOCIAL_KINDS, namesPlatform).includes(kind),
  );
  if (sold) {
    return {
      kind,
      state: "present",
      basis: { field: sold.field, how: "own_words", quote: sold.text },
    };
  }
  const site = text(facts.website);
  if (site !== null && saidInUse(site, SOCIAL_KINDS, namesPlatform).includes(kind)) {
    return {
      kind,
      state: "present",
      basis: { field: PRESENCE_FIELDS.website.field, how: "website_answer", quote: site },
    };
  }
  const said = text(facts.social);
  const field = PRESENCE_FIELDS.social.field;
  if (said !== null) {
    // "Nincs Instagramunk, csak Facebook" names two and has one (TASKS-TEDI 26).
    const named = saidInUse(said, SOCIAL_KINDS, namesPlatform).includes(kind);
    if (!named && facts.not_said?.includes(kind)) {
      return {
        kind,
        state: "unknown",
        question: PRESENCE_FIELDS.social.question,
        basis: { field, how: "not_asked" },
      };
    }
    return named
      ? { kind, state: "present", basis: { field, how: "social_answer_names", quote: said } }
      : { kind, state: "missing", basis: { field, how: "social_answer_names_other", quote: said } };
  }
  return notAnswered(facts.social, field, PRESENCE_FIELDS.social.question, kind);
}

/** The four places, each with its state and basis. */
export function detectPresence(facts: PresenceFacts): PresenceState[] {
  return [
    website(facts),
    social(facts, "facebook"),
    social(facts, "instagram"),
    social(facts, "tiktok"),
  ];
}

/**
 * What can be proposed: one proposal per thing ScaleX would build, never one
 * for an unknown. A Facebook Page and its Instagram account go together,
 * since Instagram publishing runs through the Page (specs/page-setup-v1.md).
 */
export const PRESENCE_TARGETS = ["website", "meta", "tiktok"] as const;
export type PresenceTarget = (typeof PRESENCE_TARGETS)[number];

export const TARGET_KINDS: Readonly<Record<PresenceTarget, readonly PresenceKind[]>> = {
  website: ["website"],
  meta: ["facebook", "instagram"],
  tiktok: ["tiktok"],
};

/** The proposal's originating_finding: one per business per target. */
export const presenceRef = (target: PresenceTarget): string => `presence:${target}`;

/** The targets with at least one missing place, and which of their places are missing. */
export function missingTargets(
  states: readonly PresenceState[],
): { target: PresenceTarget; missing: PresenceState[] }[] {
  const out: { target: PresenceTarget; missing: PresenceState[] }[] = [];
  for (const target of PRESENCE_TARGETS) {
    const missing = states.filter(
      (s) => TARGET_KINDS[target].includes(s.kind) && s.state === "missing",
    );
    if (missing.length > 0) out.push({ target, missing });
  }
  return out;
}
