// The single-proposal card — idea 53 (I-53.5). Pure: what the card says,
// from the proposal's own data and the owner's recorded limits. The card
// (ProposalCard.tsx) draws it; the queue's own helpers (queue-model.ts)
// format the money, the range and the reversibility, so the card and the
// queue can never word one proposal two ways.
//
// L-3a: its words are the "proposals.card" catalogue (and the queue's own)
// through an optional translator, English by default; dates and figures
// in the reader's locale. The owner's quoted limits and the forecast's
// statements are shown as they were written.

import type { AppLocale } from "../../lib/i18n/locales";
import type { Tr } from "../../lib/i18n/tr";
import { englishTr } from "../../lib/i18n/tr";
import { quoteMarks } from "../../lib/i18n/punctuation";
import { rulesToWeigh } from "../../lib/proposals/rules-to-weigh";
import type { ReversibilityLike, ScenarioOutcomeLike } from "./queue-model";
import {
  dayWord,
  clockWord,
  effectRange,
  rangeWords,
  reversibilityLabel,
  signedMoney,
  wholeMoney,
} from "./queue-model";

export interface CardProposal {
  id: string;
  status: string;
  action: { kind: string; summary: string; detail?: unknown };
  scenario: {
    downside_case?: ScenarioOutcomeLike & { statement?: string };
    upside_case?: ScenarioOutcomeLike & { statement?: string };
    base_case?: ScenarioOutcomeLike & { statement?: string };
  };
  reversibility: ReversibilityLike | null;
  blocked_by_limit: string | null;
  expires_at: string;
  decided_at: string | null;
}

export interface CardLimit {
  quote: string;
  enforcement: "auto" | "manual";
}

/** The card's words and the reader's locale: the "proposals" catalogue. */
export interface CardWords {
  tr: Tr;
  locale: AppLocale;
}
const ENGLISH = (): CardWords => ({ tr: englishTr("proposals"), locale: "en" });

/** The owner's words for the limit that holds it back (hard-limits' limitCaption); null when none does. */
const blockedBy = (p: Partial<Pick<CardProposal, "blocked_by_limit">>): string | null =>
  p.blocked_by_limit?.replace(/^13\.5:\s*/, "") ?? null;

/** Whether the card can be decided, and if not, the sentence that says why. No buttons unless "decide". */
export type CardState = { kind: "decide" } | { kind: "closed"; word: string; sentence: string };

export function cardState(
  p: CardProposal,
  now: Date,
  timeZone?: string,
  w: CardWords = ENGLISH(),
): CardState {
  const { tr, locale } = w;
  const when = (iso: string | null) =>
    iso
      ? tr("card.when", {
          day: dayWord(iso, timeZone, locale),
          clock: clockWord(iso, timeZone, locale),
        })
      : tr("card.earlier");
  if (p.status === "pending" && p.expires_at > now.toISOString()) return { kind: "decide" };
  if (p.status === "pending" || p.status === "expired") {
    return {
      kind: "closed",
      word: tr("history.expired"),
      sentence: tr("card.expired", { day: dayWord(p.expires_at, timeZone, locale) }),
    };
  }
  if (p.status === "approved" || p.status === "executed") {
    return {
      kind: "closed",
      word: p.status === "executed" ? tr("card.done") : tr("history.approved"),
      sentence: `${tr("card.approved", { when: when(p.decided_at) })}${p.status === "executed" ? ` ${tr("card.ran")}` : ""}`,
    };
  }
  if (p.status === "rejected") {
    return {
      kind: "closed",
      word: tr("history.rejected"),
      sentence: tr("card.declined", { when: when(p.decided_at) }),
    };
  }
  if (p.status === "changes_requested") {
    return {
      kind: "closed",
      word: tr("history.changes_requested"),
      sentence: tr("card.changes", { when: when(p.decided_at) }),
    };
  }
  if (p.status === "blocked") {
    const said = blockedBy(p) ?? "";
    return {
      kind: "closed",
      word: tr("card.heldBack"),
      sentence: tr(/[.!?]$/.test(said) ? "card.blockedEnded" : "card.blocked", { said }),
    };
  }
  return {
    kind: "closed",
    word: p.status.toUpperCase(),
    sentence: tr("card.notUp"),
  };
}

/**
 * The gain as a range, never a point: "+€120 – +€480", in whole units (the
 * queue's own wording). Null when the cases carry no money.
 */
export function gainLine(p: CardProposal, locale: AppLocale = "en"): string | null {
  const range = effectRange(p.scenario.downside_case, p.scenario.upside_case);
  return range ? rangeWords(range, locale) : null;
}

/** Past this many characters a change's two sides are sentences, not figures (the queue's own line). */
export const WORDS_OVER = 48;

/**
 * Pure: whether a change's before and after read as sentences. Figures sit
 * on one right-aligned line ("€38.00 → €41.40"); sentences stack, each side
 * named, so the two can't run together.
 */
export function readsAsWords(line: { before: string; after: string }): boolean {
  return line.before.length + line.after.length > WORDS_OVER;
}

/** Past this many characters a summary is a paragraph, not a title. */
export const TITLE_OVER = 110;

/**
 * Pure: a long summary as a title and the rest of it. It is cut where the
 * writer paused (a colon, semicolon or full stop, never inside a quotation);
 * with no such place it stays whole. The rest is printed right under it, never folded.
 */
export function splitSummary(summary: string): { title: string; rest: string | null } {
  if (summary.length <= TITLE_OVER) return { title: summary, rest: null };
  let cut = -1;
  for (const m of summary.matchAll(/[:;.](?=\s)/g)) {
    if (m.index > TITLE_OVER) break;
    const head = summary.slice(0, m.index);
    if (m.index >= 40 && head.split("“").length === head.split("”").length) cut = m.index;
  }
  if (cut === -1) return { title: summary, rest: null };
  return { title: summary.slice(0, cut), rest: summary.slice(cut + 1).trim() };
}

/** The worst case: the downside's money when it has some, and its words. */
export function worstCase(p: CardProposal, w: CardWords = ENGLISH()): string {
  const d = p.scenario.downside_case;
  const money = d?.profit_delta_monthly;
  const words = d?.statement?.trim() ?? "";
  if (money && Number.isSafeInteger(money.amount_minor) && typeof money.currency === "string") {
    const sum = signedMoney(wholeMoney(money), w.locale);
    return words ? `${sum}: ${words}` : sum;
  }
  return words || w.tr("card.noWorst");
}

export function undoLine(
  p: CardProposal,
  tr: Tr = ENGLISH().tr,
): { word: string; note: string; reversible: boolean } {
  return reversibilityLabel(p.reversibility, p.action.detail, tr);
}

/**
 * What it was checked against: the owner's 13.5 answer. A proposal that broke
 * a machine-checked limit is born blocked (rule 14) and its own sentence names
 * that one. The rules it carries for the owner to weigh are never said to be
 * met: the ones code can't check, and a limit it couldn't check for this one
 * ("never more than 20% off", with no figure asked for).
 */
export function limitLines(
  limits: readonly CardLimit[] | null,
  p: Pick<CardProposal, "action"> & Partial<Pick<CardProposal, "blocked_by_limit">>,
  { tr, locale }: CardWords = ENGLISH(),
): string[] {
  const held = limits ?? [];
  const carried = rulesToWeigh(p.action);
  const weigh = [
    ...new Set([...held.filter((l) => l.enforcement === "manual").map((l) => l.quote), ...carried]),
  ];
  if (held.length === 0 && weigh.length === 0) return [tr("card.noLimits")];
  const checked = held.filter(
    (l) => l.enforcement === "auto" && !carried.includes(l.quote) && l.quote !== blockedBy(p),
  );
  const [before, after] = quoteMarks(locale);
  const list = (quotes: readonly string[]) =>
    quotes.map((q) => `${before}${q}${after}`).join(` ${tr("card.and")} `);
  return [
    ...(checked.length > 0
      ? [tr("card.checked", { limits: list(checked.map((l) => l.quote)) })]
      : []),
    ...(weigh.length > 0 ? [tr("card.cantCheck", { limits: list(weigh) })] : []),
  ];
}
