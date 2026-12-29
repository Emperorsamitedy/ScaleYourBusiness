// Lex looks for the answers to the questions it was handed (TASKS-TEDI 101,
// 102), after the response that handed them over (./after) or in the daily
// pass (./daily).
//
// In this order, code before model:
//   1. what a connected account measures for the field;
//   2. what follows from the facts on record, by arithmetic (./worked-out);
//   3. the business's own website: one read for every question waiting, one
//      Haiku call, and the checks of ./page.
// What is found waits for the person's yes (./view). What is not is asked
// once more in other words (./wording).
//
// Bounds: MAX_ATTEMPTS runs per look-up, LOOK_UPS_PER_DAY per business and
// LOOK_UPS_ALL_PER_DAY for everyone, counted before anything is paid for.
// Past a cap a look-up waits for the next day's pass. Reading the site stops
// by itself after 45 seconds and each call after CALL_MS.

import { isDeepStrictEqual } from "node:util";
import { and, asc, desc, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { db } from "../../../db";
import type { LookUpFound } from "../../../db/schema";
import { fieldRecords, offers, questionLookups } from "../../../db/schema";
import { loadBankWords } from "../../bank/words";
import { displaySourceKind, isMeasuredSource, measuredProvider } from "../../connectors/measured";
import { ALL_CODE } from "../../core/enum-value";
import type { FieldStatus } from "../../core/field-status";
import { logSafeError } from "../../core/log-safe";
import { withinRateLimit } from "../../core/rate-limit";
import { computeEconomics } from "../../economics/unit-economics";
import { env } from "../../env";
import type { AppLocale } from "../../i18n/locales";
import { LOCALES } from "../../i18n/locales";
import { trFor } from "../../i18n/server-tr";
import type { InputSpec } from "../../interviewer/harness/answers";
import { callParser } from "../../parser/parse";
import type { FieldRecordRow } from "../../profile/field-codec";
import { TEAM_SIZE_KEY } from "../../profile/size-band";
import type { ApplicableQuestion } from "../../resolver/applicability";
import { applicableQuestions } from "../../resolver/applicability";
import { wireOf } from "../change";
import { inForce } from "../leftover/left-out";
import { workedOutMargin } from "../leftover/service";
import { currentRecordsView } from "../live-reading";
import type { ReconReader } from "../recon";
import { liveReconReader } from "../recon";
import { candidateUrls } from "../recon-core";
import { optionsFor, reportingCurrency } from "../service";
import type { PageQuestion } from "./page";
import { LOOK_SCHEMA, LOOK_SYSTEM, foundOnPages, lookMessage, onAPage } from "./page";
import { lexDoes } from "./offered";
import { NEVER_LOOKED, somethingNew } from "./standing";
import type { LookUp, Sources } from "./store";
import { AGAIN, sourcesOf } from "./store";
import type { BankWording } from "./wording";
import {
  WORDING_SCHEMA,
  checkedWording,
  madeWording,
  wordingMessage,
  wordingSystem,
} from "./wording";
import { workedOut } from "./worked-out";

export const MAX_ATTEMPTS = 2;
export const LOOK_UPS_PER_DAY = 8;
export const LOOK_UPS_ALL_PER_DAY = 200;
/** A run that never came back is taken for dead after this, and its look-ups may be taken again. */
export const STALE_MS = 5 * 60_000;
const CALL_MS = 25_000;
/** A measurement older than this no longer says how things are. */
const MEASURED_FRESH_MS = 60 * 86_400_000;

export type LookLlm = (
  args: { system: string; user: string; accountId: string },
  schema: { [key: string]: unknown },
) => Promise<{ text: string }>;

const liveLlm: LookLlm = (args, schema) =>
  callParser(args, schema, { maxRetries: 1, timeout: CALL_MS });

export interface Seams {
  reader?: ReconReader;
  llm?: LookLlm;
  now?: Date;
}

export interface RunResult {
  found: number;
  not_found: number;
  /** Left for another run: a cap was reached, or the reading failed the first time. */
  waiting: number;
}

const NOTHING: RunResult = { found: 0, not_found: 0, waiting: 0 };

function hasKey(): boolean {
  try {
    return env.ANTHROPIC_API_KEY !== "";
  } catch {
    return false;
  }
}

/** Look-ups given up on or asked again are looked at once more when there is something new to look at. */
async function reopen(profileId: string, there: Sources): Promise<void> {
  const rows = await db
    .select({ id: questionLookups.id, looked_with: questionLookups.looked_with })
    .from(questionLookups)
    .where(
      and(
        eq(questionLookups.profile_id, profileId),
        eq(questionLookups.state, "not_found"),
        isNull(questionLookups.closed_at),
      ),
    );
  const due = rows.filter((r) => somethingNew(r.looked_with, there.with)).map((r) => r.id);
  if (due.length === 0) return;
  await db.update(questionLookups).set(AGAIN).where(inArray(questionLookups.id, due));
}

/** Take every look-up that waits, so two runs at once do the work once. */
async function claim(profileId: string, now: Date): Promise<LookUp[]> {
  const rows = await db
    .update(questionLookups)
    .set({
      started_at: now.toISOString(),
      attempts: sql`${questionLookups.attempts} + 1`,
    })
    .where(
      and(
        eq(questionLookups.profile_id, profileId),
        eq(questionLookups.state, "looking"),
        isNull(questionLookups.closed_at),
        or(
          isNull(questionLookups.started_at),
          lt(questionLookups.started_at, new Date(now.getTime() - STALE_MS).toISOString()),
        ),
      ),
    )
    .returning();
  return rows.sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
}

/* ── 1. measured ── */

/** The newest measurement a connected account ever gave this field, while it still says how things are. */
async function measuredFor(
  profileId: string,
  q: ApplicableQuestion,
  providers: readonly string[],
  now: Date,
): Promise<LookUpFound | null> {
  if (providers.length === 0) return null;
  const rows = await db
    .select({
      value: fieldRecords.value,
      source: fieldRecords.source,
      confidence: fieldRecords.confidence,
      observed_at: fieldRecords.observed_at,
    })
    .from(fieldRecords)
    .where(
      and(
        eq(fieldRecords.profile_id, profileId),
        eq(fieldRecords.field_key, q.writes_to),
        eq(fieldRecords.status, "inferred"),
      ),
    )
    .orderBy(desc(fieldRecords.recorded_at));
  const last = rows.find((r) => isMeasuredSource(r.source));
  const provider = measuredProvider(last?.source);
  if (!last || last.value === null || provider === null || !providers.includes(provider)) {
    return null;
  }
  if (Date.parse(last.observed_at) < now.getTime() - MEASURED_FRESH_MS) return null;
  const source = last.source as { derived_from?: string[]; method?: string };
  return {
    wire: wireOf((q.input as InputSpec).type, last.value),
    from: {
      kind: "measured",
      provider,
      keys: source.derived_from ?? [],
      method: source.method ?? displaySourceKind(last.source),
      confidence: Number(last.confidence),
      observed_at: last.observed_at,
    },
  };
}

/* ── 2. worked out ── */

/** What the facts on record give for these fields. Free, so a yes works it out once more before it is recorded. */
export async function workOut(
  profileId: string,
  applicable: readonly ApplicableQuestion[],
  fields: readonly string[],
): Promise<Map<string, LookUpFound>> {
  const [rows, currency, listed] = await Promise.all([
    db
      .select()
      .from(fieldRecords)
      .where(and(eq(fieldRecords.profile_id, profileId), isNull(fieldRecords.superseded_at))),
    reportingCurrency(profileId),
    db
      .select({ id: offers.id, kind: offers.kind })
      .from(offers)
      .where(eq(offers.profile_id, profileId)),
  ]);
  const byKey = new Map(
    rows.map((r) => [r.field_key, { ...r, status: r.status as FieldStatus }] as const),
  );
  const force = inForce(applicable, byKey);
  const sold = listed.filter((o) => force.rows.has(o.id));
  const records = rows as unknown as FieldRecordRow[];
  const view = currentRecordsView(
    profileId,
    records,
    sold.map((o) => ({ spine: "offers", id: o.id, kind: o.kind })),
    new Date().toISOString(),
  );
  const team = byKey.get(TEAM_SIZE_KEY);
  const on = {
    offers: computeEconomics(view, currency).offers,
    sold: sold.length,
    margin: await workedOutMargin(profileId, records, force.rows, currency),
    team: team?.status === "answered" && typeof team.value === "number" ? team.value : null,
  };
  const out = new Map<string, LookUpFound>();
  for (const field of fields) {
    const got = workedOut(field, on);
    if (got === null) continue;
    const { wire, ...how } = got;
    const known = got.keys.map((k) => Number(byKey.get(k)?.confidence ?? 0));
    // §8.1: never surer than the least sure thing it rests on.
    const confidence = Math.round(Math.min(...known) * 0.9 * 1000) / 1000;
    out.set(field, { wire, from: { kind: "facts", ...how, confidence } });
  }
  return out;
}

/* ── the run ── */

interface Waiting {
  row: LookUp;
  question: ApplicableQuestion;
}

/** Answers for this field the person already said no to. */
async function declinedFor(profileId: string, fields: readonly string[]) {
  const rows = await db
    .select({ field_key: questionLookups.field_key, found: questionLookups.found })
    .from(questionLookups)
    .where(
      and(
        eq(questionLookups.profile_id, profileId),
        eq(questionLookups.state, "declined"),
        inArray(questionLookups.field_key, [...fields]),
      ),
    );
  return (field: string, found: LookUpFound): boolean =>
    rows.some((r) => r.field_key === field && isDeepStrictEqual(r.found?.wire, found.wire));
}

/**
 * Settle a look-up this run took. An answer the person gave meanwhile has
 * closed it, and nothing is written over that.
 */
async function settle(row: LookUp, to: Partial<typeof questionLookups.$inferInsert>) {
  await db
    .update(questionLookups)
    .set(to)
    .where(
      and(
        eq(questionLookups.id, row.id),
        eq(questionLookups.state, "looking"),
        isNull(questionLookups.closed_at),
      ),
    );
}

/** Everything waiting for this business, looked for once. Never throws for one question's sake. */
export async function runLookUps(
  args: { accountId: string; profileId: string; locale: AppLocale },
  seams: Seams = {},
): Promise<RunResult> {
  const { accountId, profileId, locale } = args;
  const now = seams.now ?? new Date();
  const [any] = await db
    .select({ id: questionLookups.id })
    .from(questionLookups)
    .where(
      and(
        eq(questionLookups.profile_id, profileId),
        inArray(questionLookups.state, ["looking", "not_found"]),
        isNull(questionLookups.closed_at),
      ),
    )
    .limit(1);
  if (!any) return NOTHING;
  const there = await sourcesOf(accountId, profileId);
  await reopen(profileId, there);
  const taken = await claim(profileId, now);
  if (taken.length === 0) return NOTHING;

  const [applicable, words, currency] = await Promise.all([
    applicableQuestions(profileId),
    loadBankWords(locale),
    reportingCurrency(profileId),
  ]);
  const out = { ...NOTHING };
  let waiting = taken.flatMap((row): Waiting[] => {
    const question = applicable.find((q) => q.id === row.question_id);
    return question ? [{ row, question }] : [];
  });
  // A question no longer asked of this business is in no list; it is looked for if it is asked again.
  for (const row of taken) {
    if (waiting.some((w) => w.row === row)) continue;
    await settle(row, { attempts: 0 });
    out.waiting += 1;
  }
  if (waiting.length === 0) return out;

  const fields = waiting.map((w) => w.question.writes_to);
  const declined = await declinedFor(profileId, fields);
  const keep = async (w: Waiting, found: LookUpFound | null | undefined): Promise<boolean> => {
    if (!found || declined(w.question.writes_to, found)) return false;
    await settle(w.row, {
      state: "found",
      found,
      looked_with: there.with,
      looked_at: new Date().toISOString(),
    });
    out.found += 1;
    return true;
  };
  const leftAfter = async (find: (w: Waiting) => Promise<LookUpFound | null | undefined>) => {
    const still: Waiting[] = [];
    for (const w of waiting) if (!(await keep(w, await find(w)))) still.push(w);
    waiting = still;
  };

  // A wish or a plan is nowhere to be found (./offered): it is only asked in other words.
  const looks = (w: Waiting) => lexDoes(w.question) === "looks";
  await leftAfter(async (w) =>
    looks(w) ? measuredFor(profileId, w.question, there.providers, now) : null,
  );
  if (waiting.length === 0) return out;
  const facts = await workOut(profileId, applicable, fields);
  await leftAfter(async (w) => facts.get(w.question.writes_to));
  if (waiting.length === 0) return out;

  // From here on it costs money. A look-up whose runs are used up is asked again without another.
  const llm = seams.llm ?? (hasKey() ? liveLlm : null);
  const readable = (w: Waiting) =>
    there.site !== null && looks(w) && onAPage(w.question.input as InputSpec);
  const paid: Waiting[] = [];
  const over: Waiting[] = [];
  for (const w of waiting) {
    if (llm === null || w.row.attempts > MAX_ATTEMPTS) over.push(w);
    else if (
      (await withinRateLimit(`look_up:${profileId}`, LOOK_UPS_PER_DAY, 86_400_000)) &&
      (await withinRateLimit("look_up:all", LOOK_UPS_ALL_PER_DAY, 86_400_000))
    ) {
      paid.push(w);
    } else if (!readable(w)) {
      // Nothing to read tomorrow either: asked again now, in words made by code.
      over.push(w);
    } else {
      // Not looked at, so not an attempt: the next day's pass takes it.
      await settle(w.row, { attempts: w.row.attempts - 1 });
      out.waiting += 1;
    }
  }

  const languages = await Promise.all(
    LOCALES.filter((l) => l !== locale).map((l) => loadBankWords(l)),
  );
  const asPage = new Map<string, PageQuestion>();
  for (const { question: q } of [...paid, ...over]) {
    const input = q.input as InputSpec;
    const inWordsOf = async (w: typeof words) => ({
      prompt: w.prompt(q.id, english(q.prompt) ?? q.id),
      help: w.help(q.id, english(q.help_text)),
      // A page can name one of their products; only they can say "all of them".
      options: (await optionsFor(profileId, input, w, q.id)).filter((o) => o.code !== ALL_CODE),
    });
    asPage.set(q.id, {
      id: q.id,
      input,
      ...(await inWordsOf(words)),
      ...(there.site === null ? {} : { others: await Promise.all(languages.map(inWordsOf)) }),
    });
  }

  waiting = paid;
  const onPages = paid.filter(readable).map((w) => asPage.get(w.question.id)!);
  let failed = false;
  if (there.site !== null && onPages.length > 0 && llm !== null) {
    try {
      const { pages } = await (seams.reader ?? liveReconReader)(candidateUrls([there.site]));
      if (pages.length > 0) {
        const { text } = await llm(
          { system: LOOK_SYSTEM, user: lookMessage(onPages, pages), accountId },
          LOOK_SCHEMA,
        );
        const found = foundOnPages(text, onPages, pages, currency);
        await leftAfter(async (w) => found.get(w.question.id));
      }
    } catch (error) {
      failed = true;
      console.error(
        JSON.stringify({
          event: "look_up_read_failed",
          account_id: accountId,
          ...logSafeError(error),
        }),
      );
    }
  }

  const tr = trFor(locale, "lookUp");
  await Promise.all(
    [...waiting, ...over].map(async (w) => {
      // A reading that failed is tried once more later, before the question comes back.
      if (failed && w.row.attempts < MAX_ATTEMPTS && readable(w)) {
        out.waiting += 1;
        return;
      }
      const q = asPage.get(w.question.id)!;
      const bank: BankWording = {
        prompt: q.prompt,
        help: q.help,
        input: q.input,
        options: q.options.map((o) => o.label),
      };
      const said =
        llm !== null && paid.includes(w) ? await reworded(llm, accountId, bank, locale) : null;
      await settle(w.row, {
        state: "not_found",
        wording: { locale, text: said ?? madeWording(bank, tr, locale) },
        looked_with: looks(w) ? there.with : NEVER_LOOKED,
        looked_at: new Date().toISOString(),
        passed_at: null,
      });
      out.not_found += 1;
    }),
  );
  return out;
}

const english = (text: unknown): string | null => {
  const en = (text as { en?: unknown } | null)?.en;
  return typeof en === "string" && en.trim() !== "" ? en.trim() : null;
};

/** The model's other wording, held to the bank's own (./wording); null when it is away or strays. */
async function reworded(
  llm: LookLlm,
  accountId: string,
  bank: BankWording,
  locale: AppLocale,
): Promise<string | null> {
  try {
    const { text } = await llm(
      { system: wordingSystem(locale), user: wordingMessage(bank), accountId },
      WORDING_SCHEMA,
    );
    return checkedWording(text, bank);
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "look_up_wording_failed",
        account_id: accountId,
        ...logSafeError(error),
      }),
    );
    return null;
  }
}

/** The businesses with something to look for or to look at again, the longest waiting first. */
export async function businessesWaiting(
  limit: number,
  now: Date,
  profileIds?: readonly string[],
): Promise<string[]> {
  const stale = new Date(now.getTime() - STALE_MS).toISOString();
  const rows = await db
    .select({ id: questionLookups.profile_id })
    .from(questionLookups)
    .where(
      and(
        isNull(questionLookups.closed_at),
        or(
          and(
            eq(questionLookups.state, "looking"),
            or(isNull(questionLookups.started_at), lt(questionLookups.started_at, stale)),
          ),
          eq(questionLookups.state, "not_found"),
        ),
        ...(profileIds ? [inArray(questionLookups.profile_id, [...profileIds])] : []),
      ),
    )
    .groupBy(questionLookups.profile_id)
    // Those with a look-up that waits come before those only asked again.
    .orderBy(
      desc(sql`bool_or(${questionLookups.state} = 'looking')`),
      asc(sql`min(${questionLookups.created_at})`),
    )
    .limit(limit);
  return rows.map((r) => r.id);
}
