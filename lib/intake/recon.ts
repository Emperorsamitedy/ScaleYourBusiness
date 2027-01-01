// Recon (specs/recon-v1.md): read an operating business's own public pages
// into proposed interview answers, and record the ones the owner confirms.
//
// Read only (R6): pages go through the competitor reader's path — robots.txt
// obeyed, sign-in, cart and checkout pages refused, every request through the
// hardened fetcher. Proposals are returned and kept nowhere (R1); a confirmed
// one is written by the interview's own submitAnswer / submitEntities, which
// refuse anything already answered (R3).

import { eq } from "drizzle-orm";
import { db } from "../../db";
import { bankQuestions, bankVersions } from "../../db/schema";
import { englishLabel } from "../bank/english-labels";
import { loadBankWords } from "../bank/words";
import { toDecimalString } from "../core/money";
import type { PageFetcher as GuardedFetch } from "../site/fetch";
import { createGuardedFetcher } from "../site/fetch";
import { readListedPages } from "../competitors/read";
import type { AppLocale } from "../i18n/locales";
import type { InputSpec } from "../interviewer/harness/answers";
import { readAnswer } from "../llm/answer";
import { anthropicClient } from "../llm/client";
import { buildCallRecord, recordLlmCall } from "../llm/cost-log";
import {
  RESEARCH_MODEL,
  RESEARCH_WORKLOADS,
  ResearchError,
  declined,
  withResearchAllowance,
} from "../research/competitor";
import { vocabularyCodes } from "../vocab/validate";
import { naturalIdCompare } from "./areas";
import { takesOwnWords } from "./closed-lists";
import type {
  ReadPage,
  ReconOffer,
  ReconProposal,
  ReconQuestion,
  StructuredOffer,
} from "./recon-core";
import {
  RECON_CAPS,
  RECON_QUESTIONS,
  RECON_SYSTEM,
  candidateUrls,
  checkOffers,
  checkProposals,
  normaliseLink,
  reconNote,
  reconSchema,
  reconUserMessage,
} from "./recon-core";
import {
  IntakeError,
  humanizeCode,
  reportingCurrency,
  submitAnswer,
  submitEntities,
} from "./service";

/** Honest about who we are and why (R6); robots.txt groups match on "SYB". */
export const RECON_USER_AGENT =
  "SYB-Recon/1.0 (reads a business's own public pages once, at its owner's request; honours robots.txt)";

const reconFetch: GuardedFetch = createGuardedFetcher({
  userAgent: RECON_USER_AGENT,
  timeoutMs: 8_000,
  maxBytes: 600_000,
});

export interface PageRead {
  url: string;
  outcome: "read" | "refused" | "failed";
  reason: string | null;
}

export interface ReconResult {
  pages: PageRead[];
  proposals: ReconProposal[];
  offers: ReconOffer[];
  /** The business's reporting currency, which every proposed price is in. */
  currency: string;
}

/** The questions recon may answer, worded in the reader's language. */
export async function loadReconQuestions(locale: AppLocale = "en"): Promise<ReconQuestion[]> {
  const [current] = await db.select().from(bankVersions).where(eq(bankVersions.is_current, true));
  if (!current) return [];
  const rows = await db
    .select()
    .from(bankQuestions)
    .where(eq(bankQuestions.bank_version, current.version));
  const words = await loadBankWords(locale);
  const wanted = new Set(RECON_QUESTIONS);
  const out: ReconQuestion[] = [];
  for (const q of rows.filter((r) => wanted.has(r.id))) {
    const spec = q.input as InputSpec;
    const en = (q.prompt as { en?: string } | null)?.en ?? q.id;
    const vocab =
      (spec.type === "single_select" || spec.type === "multi_select") && spec.vocabulary_id
        ? spec.vocabulary_id
        : null;
    const codes = vocab ? await vocabularyCodes(vocab) : [];
    // The interview's own words for each code (lib/intake/service optionsFor).
    const labels: Record<string, string> = {};
    for (const code of codes) {
      labels[code] = words.option(
        vocab as string,
        code,
        spec.option_labels?.[code]?.en?.trim() ||
          englishLabel(vocab as string, code) ||
          humanizeCode(code),
        q.id,
      );
    }
    out.push({
      id: q.id,
      writes_to: q.writes_to,
      prompt: words.prompt(q.id, en),
      input_type: spec.type,
      codes,
      labels,
      ...(takesOwnWords(spec) ? { own_words: true } : {}),
    });
  }
  return out.sort((a, b) => naturalIdCompare(a.id, b.id));
}

export type ReconReader = (
  urls: readonly string[],
) => Promise<{ pages: ReadPage[]; outcomes: PageRead[]; structured: StructuredOffer[] }>;

/** The live reader: one listed page at a time, robots.txt cached across them, capped (R5). */
export const liveReconReader: ReconReader = async (urls) => {
  const robotsCache = new Map();
  const pages: ReadPage[] = [];
  const outcomes: PageRead[] = [];
  const structured: StructuredOffer[] = [];
  const deadline = Date.now() + 45_000;
  for (const url of urls) {
    if (pages.length >= RECON_CAPS.max_pages || Date.now() > deadline) break;
    const [o] = await readListedPages({
      urls: [url],
      fetcher: reconFetch,
      now: () => new Date(),
      robotsCache,
      deadline,
    });
    if (!o) continue;
    outcomes.push({ url: o.url, outcome: o.outcome, reason: o.reason });
    if (o.outcome !== "read" || !o.extract) continue;
    const text = o.extract.text.trim();
    if (text === "") continue;
    // The same page under two addresses (a redirect) is read once.
    if (pages.some((p) => p.text === text)) continue;
    pages.push({ url: o.url, text });
    for (const offer of o.extract.offers) {
      if (offer.method !== "jsonld" && offer.method !== "og") continue;
      structured.push({
        name: offer.name,
        amount: toDecimalString(offer.price),
        currency: offer.price.currency,
        source_url: o.url,
      });
    }
  }
  return { pages, outcomes, structured };
};

export type ReconLlm = (args: { system: string; user: string; schema: object }) => Promise<string>;

/** One Haiku call with a fixed JSON schema, costed under intake_recon (R4, R5). */
export const liveReconLlm =
  (accountId: string): ReconLlm =>
  async ({ system, user, schema }) => {
    const started = Date.now();
    const response = await anthropicClient().messages.create({
      model: RESEARCH_MODEL,
      max_tokens: 4_000,
      system,
      output_config: {
        effort: "low",
        format: { type: "json_schema", schema: schema as Record<string, unknown> },
      },
      messages: [{ role: "user", content: user }],
    });
    const record = buildCallRecord({
      workload: RESEARCH_WORKLOADS.recon,
      account_id: accountId,
      model: RESEARCH_MODEL,
      duration_ms: Date.now() - started,
      usage: {
        input_tokens: response.usage.input_tokens,
        output_tokens: response.usage.output_tokens,
        cache_creation_input_tokens: response.usage.cache_creation_input_tokens ?? 0,
        cache_read_input_tokens: response.usage.cache_read_input_tokens ?? 0,
      },
    });
    await recordLlmCall(record);
    const { text, refusal } = readAnswer(response, record);
    if (refusal !== null) throw new ResearchError(declined(refusal));
    if (response.stop_reason !== "end_turn") {
      throw new ResearchError("those pages couldn't be read into answers this time");
    }
    return text;
  };

/**
 * Read the owner's links into proposals (R1: nothing is written). The
 * website itself is proposed as typed, with no model; everything else must
 * quote a page that was read (R2).
 */
export async function runRecon(args: {
  accountId: string;
  profileId: string;
  links: readonly string[];
  locale?: AppLocale;
  reader?: ReconReader;
  llm?: ReconLlm;
}): Promise<ReconResult> {
  const urls = candidateUrls(args.links);
  if (urls.length === 0) {
    throw new IntakeError(
      "give at least one address of your own, like yourshop.com",
      422,
      "invalid",
    );
  }
  const currency = await reportingCurrency(args.profileId);
  const questions = await loadReconQuestions(args.locale);
  const offerKinds = await vocabularyCodes("offer_kind").catch(() => [] as string[]);
  const { pages, outcomes, structured } = await (args.reader ?? liveReconReader)(urls);

  let proposals: ReconProposal[] = [];
  let offers: ReconOffer[] = [];
  if (pages.length > 0) {
    const raw = await withResearchAllowance({ accountId: args.accountId, callsNeeded: 1 }, () =>
      (args.llm ?? liveReconLlm(args.accountId))({
        system: RECON_SYSTEM,
        user: reconUserMessage(questions, pages),
        schema: reconSchema(questions, offerKinds),
      }),
    );
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = null;
    }
    proposals = checkProposals(parsed, questions, pages);
    offers = checkOffers(parsed, structured, pages, currency, offerKinds);
  }

  // The address the owner gave is their website, as they typed it.
  const site = normaliseLink(args.links[0] ?? "");
  const webQ = questions.find((q) => q.writes_to === "presence.website_url");
  if (site && webQ && !proposals.some((p) => p.question_id === webQ.id)) {
    const host = new URL(site).hostname.replace(/^www\./, "");
    proposals.push({
      question_id: webQ.id,
      prompt: webQ.prompt,
      input_type: webQ.input_type,
      wire: host,
      display: null,
      quote: site,
      source_url: site,
    });
    proposals.sort((a, b) => naturalIdCompare(a.question_id, b.question_id));
  }
  return { pages: outcomes, proposals, offers, currency };
}

export interface ConfirmedAnswer {
  question_id: string;
  wire: unknown;
  source_url: string;
}
export interface ConfirmedOffer {
  name: string;
  price: string | null;
  description: string | null;
  kind: string | null;
  source_url: string;
}

export interface ConfirmResult {
  recorded: string[];
  /** Question id → why it was not recorded (already answered, not asked for this business, invalid). */
  not_recorded: Record<string, string>;
  offers_recorded: number;
}

/**
 * Record what the owner ticked, through the interview's own answer path, in
 * the bank's order so a question that depends on an earlier one is askable by
 * the time it is reached (R3). Each confirmed answer notes the page (R1).
 */
export async function confirmRecon(args: {
  accountId: string;
  profileId: string;
  answers: readonly ConfirmedAnswer[];
  offers: readonly ConfirmedOffer[];
  locale?: AppLocale;
}): Promise<ConfirmResult> {
  const allowed = new Set(RECON_QUESTIONS);
  const recorded: string[] = [];
  const notRecorded: Record<string, string> = {};
  const ordered = [...args.answers]
    .filter((a) => allowed.has(a.question_id) && a.question_id !== "3.1")
    .sort((a, b) => naturalIdCompare(a.question_id, b.question_id));
  for (const a of ordered) {
    const url = normaliseLink(a.source_url) ?? "the owner's pages";
    try {
      await submitAnswer(
        args.accountId,
        args.profileId,
        a.question_id,
        { kind: "value", wire: a.wire },
        undefined,
        args.locale,
        { note: reconNote(url) },
      );
      recorded.push(a.question_id);
    } catch (error) {
      if (!(error instanceof IntakeError)) throw error;
      notRecorded[a.question_id] = error.code;
    }
  }

  let offersRecorded = 0;
  const rows = args.offers
    .filter((o) => typeof o.name === "string" && o.name.trim() !== "")
    .slice(0, RECON_CAPS.max_offers)
    .map((o) => {
      const row: Record<string, unknown> = { name: o.name.trim().slice(0, 160) };
      if (o.kind) row.kind = o.kind;
      if (o.price) row.price = o.price;
      if (o.description) row.description = o.description;
      return row;
    });
  if (rows.length > 0) {
    const first = normaliseLink(args.offers[0]?.source_url ?? "") ?? "the owner's pages";
    try {
      await submitEntities(args.accountId, args.profileId, "3.1", rows, undefined, args.locale, {
        note: reconNote(first),
      });
      offersRecorded = rows.length;
    } catch (error) {
      if (!(error instanceof IntakeError)) throw error;
      notRecorded["3.1"] = error.code;
    }
  }
  return { recorded, not_recorded: notRecorded, offers_recorded: offersRecorded };
}
