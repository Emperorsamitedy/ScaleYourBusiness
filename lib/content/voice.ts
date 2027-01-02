// The owner's voice — Phase 3 Session C (P3-16).
//
// "Drafted in the owner's voice" is a checkable claim here, not vibes:
// the voice card is assembled from things the owner actually said and
// answered, and every trait on it names its source — a profile field
// key or an utterance id. The drafting prompt receives the card; the
// card is stored in each item's provenance; so for any stylistic
// choice the answer to "why does it sound like this?" is a lookup,
// not a shrug.
//
// Deterministic assembly, no model call: choosing which facts describe
// a voice is selection, not inference (CLAUDE.md cost rule).

import { asc, eq } from "drizzle-orm";
import { db } from "../../db";
import { customerSegments, utterances } from "../../db/schema";
import { answerWithWords } from "../core/own-words";
import type { Facts } from "../core/own-words";
import { OWN_WORDS_RULE, ownWordsSaid } from "../llm/own-words";
import { readOwnersChoices } from "../profile/choices";
import { repr } from "../profile/factsheet";
import { readCurrentField } from "../profile/field-store";
import type { HardLimit } from "../proposals/hard-limits";
import { ensureHardLimits } from "../proposals/hard-limits";
import type { LimitLlm } from "../proposals/hard-limits";

export interface VoiceTrait {
  statement: string;
  /** Field key or "utterance:<id>" — where this trait provably comes from. */
  source: string;
}

export interface VoiceCard {
  traits: VoiceTrait[];
  /** Verbatim owner sentences, style exemplars — the strongest signal. */
  exemplars: { text: string; source: string }[];
  /**
   * What the owner wrote of the business and of who buys from it: to write for
   * the right people. Absent on a card kept from before.
   */
  about?: VoiceTrait[];
  /** 13.5 tone/tactic limits ride along — "never sound corporate" is a voice fact. */
  boundaries: string[];
}

const IDENTITY_KEYS: readonly { key: string; frame: (v: string) => string }[] = [
  { key: "identity.legal_name", frame: (v) => `The business is called ${v}.` },
  { key: "presence.brand_tone", frame: (v) => `Stated brand tone: ${v}` },
];

/** What the owner wrote themselves, as it stands. */
const WRITTEN: readonly { key: string; name: string }[] = [
  { key: "identity.description", name: "What the business is" },
  { key: "customers.demographics", name: "The people who buy" },
  { key: "customers.b2b_profile", name: "The businesses that buy" },
  { key: "marketing.brand.desired_feeling", name: "The look and feeling they want" },
];
/** Questions with a list: said here only where the list didn't say it and they used their own words. */
const IN_OWN_WORDS: readonly { key: string; name: string }[] = [
  { key: "identity.business_type", name: "Kind of business" },
  { key: "identity.sells", name: "What it sells" },
  { key: "customers.type", name: "Who it sells to" },
];

const MAX_EXEMPLARS = 6;
const MAX_GROUPS = 4;
const ABOUT_MAX = 300;

/** Pure: what the owner wrote of the business and its buyers, each line naming its source. */
export function aboutOf(facts: Facts, groupIds: readonly string[]): VoiceTrait[] {
  const quoted = (key: string): string | null => {
    const value = answerWithWords(key, facts);
    return typeof value === "string" && value.trim() !== ""
      ? JSON.stringify(value.replace(/\s+/g, " ").trim().slice(0, ABOUT_MAX))
      : null;
  };
  const own = (key: string) => ownWordsSaid(answerWithWords(key, facts), null, repr);
  const line = (key: string, name: string, said: string | null): VoiceTrait[] =>
    said === null ? [] : [{ statement: `${name}: ${said}`, source: key }];
  return [
    ...WRITTEN.flatMap(({ key, name }) => line(key, name, quoted(key))),
    ...IN_OWN_WORDS.flatMap(({ key, name }) => line(key, name, own(key))),
    ...groupIds
      .flatMap((id) => {
        const key = `customers.${id}.name`;
        const name = quoted(key) ?? quoted(`customers.${id}.who_they_are`);
        if (name === null) return [];
        const often = own(`customers.${id}.purchase_frequency`);
        return [
          [
            ...line(key, "A group of customers", name),
            ...line(`customers.${id}.purchase_frequency`, `How often ${name} buy`, often),
          ],
        ];
      })
      .slice(0, MAX_GROUPS)
      .flat(),
  ];
}

/** Build the voice card for a profile. Every entry carries its source. */
export async function buildVoiceCard(profileId: string, limitLlm?: LimitLlm): Promise<VoiceCard> {
  const traits: VoiceTrait[] = [];
  for (const { key, frame } of IDENTITY_KEYS) {
    const field = await readCurrentField<string>(profileId, key);
    if (field && typeof field.value === "string" && field.value.trim() !== "") {
      traits.push({ statement: frame(field.value.trim()), source: key });
    }
  }

  const groups = await db
    .select({ id: customerSegments.id })
    .from(customerSegments)
    .where(eq(customerSegments.profile_id, profileId))
    .orderBy(asc(customerSegments.created_at), asc(customerSegments.id));
  const ids = groups.map((g) => g.id);
  const about = aboutOf(
    await readOwnersChoices(profileId, [
      ...[...WRITTEN, ...IN_OWN_WORDS].map((q) => q.key),
      ...ids.flatMap((id) =>
        ["name", "who_they_are", "purchase_frequency"].map((attr) => `customers.${id}.${attr}`),
      ),
    ]),
    ids,
  );

  // The owner's own sentences, longest-first from their intake replies:
  // long free-text answers carry the most style. Verbatim, attributed.
  const rows = await db
    .select({ id: utterances.id, text: utterances.text })
    .from(utterances)
    .where(eq(utterances.profile_id, profileId))
    .orderBy(asc(utterances.at));
  const exemplars = rows
    .filter((r) => r.text.trim().split(/\s+/).length >= 12)
    .sort((a, b) => b.text.length - a.text.length)
    .slice(0, MAX_EXEMPLARS)
    .map((r) => ({ text: r.text.trim(), source: `utterance:${r.id}` }));

  // 13.5 limits about tone and tactics belong on the card — a drafting
  // model that never sees "never sound corporate" will sound corporate.
  const { limits } = await ensureHardLimits(profileId, limitLlm);
  const boundaries = limits.map((l: HardLimit) => l.quote);

  return { traits, exemplars, boundaries, ...(about.length > 0 ? { about } : {}) };
}

/** The card rendered for a system prompt — and stored in provenance verbatim. */
export function renderVoiceCard(card: VoiceCard): string {
  const lines: string[] = [];
  if (card.traits.length > 0) {
    lines.push("About this business, from its own profile:");
    for (const t of card.traits) lines.push(`- ${t.statement}`);
  }
  const about = card.about ?? [];
  if (about.length > 0) {
    lines.push(
      "",
      `What the owner wrote of the business and of who buys from it. Write for these people, and never tell them what they are like. ${OWN_WORDS_RULE}`,
    );
    for (const a of about) lines.push(`- ${a.statement}`);
  }
  if (card.exemplars.length > 0) {
    lines.push("", "The owner's own sentences — match this register, not a generic one:");
    for (const e of card.exemplars) lines.push(`- "${e.text}"`);
  }
  if (card.boundaries.length > 0) {
    lines.push("", "The owner's hard boundaries — never cross these:");
    for (const b of card.boundaries) lines.push(`- ${b}`);
  }
  return lines.join("\n");
}
