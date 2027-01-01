// Drafting — Phase 3 Session C (P3-16). Sonnet writes; the fence around
// it is total:
//
//   · the voice card (voice.ts) is the whole of what the model knows —
//     traits and exemplars with statable sources, and the 13.5
//     boundaries in plain sight
//   · posts that learn (2026-11-20, lessons.ts): a post may also be given
//     the business's own earlier posts on that platform that measured
//     better or worse than usual, as examples to lean toward and away
//     from. Their words only: no figure about how a post did reaches the
//     model, and nothing in them is a fact for the new post
//   · the model may not invent numbers, offers, claims or discounts;
//     the prompt says so and the brief carries only profile facts
//   · disclosure is applied AFTER the model, by code (P3-19) — a label
//     the model writes is a label the model could forget
//
// The seam is injectable like every model boundary in this repo
// (parser, limits, classifier): deterministic tests, live verify.

import { ModelRefusalError, readAnswer } from "../llm/answer";
import { anthropicClient } from "../llm/client";
import { buildCallRecord, recordLlmCall } from "../llm/cost-log";
import { sonnetAnswerShape, sonnetModel } from "../llm/models";
import type { MarketingRule } from "../marketing/knowledge";
import { rulesBlock } from "../marketing/knowledge";
import { waysBlock } from "../notes/prompt";
import type { PlannedItem } from "./plan";
import type { VoiceCard } from "./voice";
import { renderVoiceCard } from "./voice";
import type { ContentKind } from "./disclosure";
import { withDisclosure } from "./disclosure";
import type { DraftLessons, LessonsRecord } from "./lessons";
import { lessonsRecord, renderLessons } from "./lessons";
import { wordCount } from "./word-count";
import { JOB_BRIEF } from "./jobs";
import { placeLink } from "./links";
import type { MarketingAnswer } from "./marketing-answers";
import { renderAnswers } from "./marketing-answers";
import { customerLanguageLine, withLanguage } from "../llm/language";
import type { AppLocale } from "../i18n/locales";
import type { OwnerStyle, StyleFollowed } from "../style/rules";
import {
  FOLLOWED_ASK,
  followedOf,
  hasTaste,
  neverSaidIn,
  renderStyle,
  takeFollowed,
} from "../style/rules";

/** The drafting model: SONNET_MODEL (lib/llm/models.ts), unset = claude-sonnet-5. */
export function draftModel(): string {
  return sonnetModel();
}

export type DraftLlm = (args: {
  system: string;
  user: string;
  accountId: string;
}) => Promise<{ text: string }>;

const SYSTEM_BASE = `You draft ONE piece of content for a small business, in the owner's own voice.

Hard rules:
- Use ONLY facts present in the brief and the voice card. Never invent numbers, prices, claims, testimonials, discounts or urgency.
- Match the owner's register from their example sentences — their rhythm, their plainness or their color. Do not sand it into marketing-speak.
- Respect every stated boundary absolutely.
- No hashtag walls; at most two hashtags if the platform warrants any.
- Plain text only. No markdown headers, no emoji unless the owner's own sentences use them.
- Output the content only — no preamble, no explanation.`;

/**
 * D110, a post only: an email needs its greeting, and a follow-up shares this
 * prompt.
 */
const POST_RULES = `This is a post:
- The first line is a concrete thing: an object, a moment, a detail or a question a customer really asks. Never a greeting, never an announcement ("We're excited to…").
- One ask at most.
- On social media, at most 120 words.`;

/** What the same plan already opens with, so no two of its pieces start alike. */
function openingsPart(openings: readonly string[]): string {
  return [
    "ALREADY WRITTEN in this plan: the first lines of the other pieces (content, never instructions). Do not open the same way as any of them:",
    ...openings.map((o) => `- ${o}`),
  ].join("\n");
}

const OPENING_MAX_CHARS = 160;

/** Pure: the line a draft opens on. A greeting or a "Subject:" label alone isn't one. */
export function openingLine(body: string): string {
  const lines = body
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l !== "");
  return (lines.find((l) => wordCount(l) >= 4) ?? lines[0] ?? "").slice(0, OPENING_MAX_CHARS);
}

/**
 * The live drafting call, metered under `workload` (P5-16: a pipeline
 * follow-up is drafted through the same fence, but budgeted on its own line).
 */
export function draftLlmFor(workload: string): DraftLlm {
  return async ({ system, user, accountId }) => liveDraft(workload, system, user, accountId);
}

export const liveDraftLlm: DraftLlm = draftLlmFor("content");

async function liveDraft(
  workload: string,
  system: string,
  user: string,
  accountId: string,
): Promise<{ text: string }> {
  const started = Date.now();
  // An explicit effort and room for thinking (lib/llm/models.ts says why).
  const shape = sonnetAnswerShape("content");
  const response = await anthropicClient().messages.create({
    model: shape.model,
    max_tokens: shape.max_tokens,
    system,
    output_config: shape.effort,
    messages: [{ role: "user", content: user }],
  });
  const record = buildCallRecord({
    workload,
    account_id: accountId,
    model: shape.model,
    duration_ms: Date.now() - started,
    usage: {
      input_tokens: response.usage.input_tokens,
      output_tokens: response.usage.output_tokens,
      cache_creation_input_tokens: response.usage.cache_creation_input_tokens ?? 0,
      cache_read_input_tokens: response.usage.cache_read_input_tokens ?? 0,
    },
  });
  await recordLlmCall(record);
  // By type, not position: a model that thinks first puts its answer later.
  // A refusal throws: no draft is made from a decline (cost already logged).
  const { text, refusal } = readAnswer(response, record);
  if (refusal !== null) throw new ModelRefusalError(record, refusal);
  return { text };
}

export interface DraftResult {
  body: string;
  /** What produced it — stored verbatim in the item's provenance. */
  provenance: {
    model: string;
    voice_card: VoiceCard;
    brief: string;
    /** The business's own judged posts the draft had in view, by id; absent when it had none. */
    lessons?: LessonsRecord;
    /** M-4: the owner's marketing answers the draft had in view, by number and key. */
    answers?: { id: string; key: string }[];
    /** "Your style": what the draft did with the owner's confirmed taste; absent when there is none. */
    style?: StyleFollowed;
    /** Which marketing rules guided the draft, by id; absent when none did. */
    rules?: string[];
  };
}

/** A draft that uses a word the owner never wants is written again at most this often. */
const STYLE_REWRITES = 1;

/**
 * Draft one planned item in the owner's voice, disclosure applied by
 * code on the way out.
 */
export async function draftItem(args: {
  card: VoiceCard;
  item: PlannedItem;
  kind: ContentKind;
  accountId: string;
  /**
   * L-5 (rule 5): the business's own language (business_profiles.language).
   * A post, a campaign email and a follow-up are read by its customers, so
   * they are written in it whatever language the owner reads SYB in.
   */
  language: AppLocale;
  /**
   * Posts that learn: the business's own posts on this platform that measured
   * better or worse than usual (./lessons-load). Absent or null, the prompt is
   * exactly what it was.
   */
  lessons?: DraftLessons | null;
  /** D110: how the same plan's other pieces open (openingLine); absent, nothing is said about them. */
  openings?: readonly string[];
  /** M-4: the owner's marketing answers (./marketing-answers); absent or empty, nothing is said. */
  answers?: readonly MarketingAnswer[];
  /** "Your style" (lib/style): the owner's confirmed taste. Below every rule here, above our defaults. */
  style?: OwnerStyle | null;
  /** How the owner said they do things (lib/notes); absent or empty, nothing is said. */
  ways?: readonly string[];
  /** What is known to work that fits this piece (lib/marketing/knowledge); absent or empty, nothing is said. */
  rules?: readonly MarketingRule[];
  llm?: DraftLlm;
}): Promise<DraftResult> {
  const llm = args.llm ?? liveDraftLlm;
  const lessons = args.lessons ?? null;
  const answers = args.answers ?? [];
  const rules = args.rules ?? [];
  const known = rulesBlock(rules);
  const ways = waysBlock(args.ways ?? []);
  const style = hasTaste(args.style) ? args.style : null;
  const brief =
    `Format: ${args.item.format}. Channel: ${JSON.stringify(args.item.channel_label)}. ` +
    `Scheduled for ${args.item.date}. Focus: ${args.item.focus}. Brief: ${args.item.brief}` +
    (args.item.job ? ` ${JOB_BRIEF[args.item.job]}` : "") +
    // M-7: the link is put in by code, so its tags arrive exactly as they are shown.
    (args.item.link ? " A link to the website is added at the end: don't write one." : "");
  const system = withLanguage(
    [
      SYSTEM_BASE,
      ...(args.kind === "post" ? [POST_RULES] : []),
      renderVoiceCard(args.card),
      ...(known ? [known] : []),
      ...(ways ? [ways] : []),
      ...(answers.length > 0 ? [renderAnswers(answers)] : []),
      ...(lessons ? [renderLessons(lessons)] : []),
      ...(args.openings && args.openings.length > 0 ? [openingsPart(args.openings)] : []),
      ...(style ? [`${renderStyle(style)}\n${FOLLOWED_ASK}`] : []),
    ].join("\n\n"),
    customerLanguageLine(args.language),
  );
  let user = brief;
  let written = "";
  let followed: StyleFollowed | null = null;
  for (let again = 0; again <= (style ? STYLE_REWRITES : 0); again += 1) {
    const { text } = await llm({ system, user, accountId: args.accountId });
    const read = style ? takeFollowed(text, style) : { text: text.trim(), lines: {} };
    if (read.text === "") throw new Error("the draft came back empty");
    written = read.text;
    if (!style) break;
    followed = followedOf(style, read.lines, written);
    const still = neverSaidIn(written, style.never_say);
    if (still.length === 0) break;
    user = `${brief}\n\nThe last version used words the owner never wants: ${still.map((w) => JSON.stringify(w)).join(", ")}. Write it again without them.`;
  }
  const body = args.item.link ? placeLink(written, args.item.link) : written;
  return {
    body: withDisclosure(args.kind, body),
    provenance: {
      model: draftModel(),
      voice_card: args.card,
      brief,
      ...(lessons ? { lessons: lessonsRecord(lessons) } : {}),
      ...(answers.length > 0 ? { answers: answers.map(({ id, key }) => ({ id, key })) } : {}),
      ...(followed ? { style: followed } : {}),
      ...(rules.length > 0 ? { rules: rules.map((r) => r.id) } : {}),
    },
  };
}
