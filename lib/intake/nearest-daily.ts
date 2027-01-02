// Own words typed before ScaleX kept what they are nearest to (TASKS-TEDI 188,
// decided 1 January 2027): each such answer is read once, in the daily run, so
// it opens the same questions and shows the same line as one typed today.
//
//   · The answer is never touched. Only what stands beside it is written, as
//     ScaleX's own reading, for the owner to change (data-model §3.4).
//   · Once per answer: it is marked as read before it is, so a crash or a model
//     that didn't answer never makes a second call for it.
//   · At most READS_A_DAY over every business, each metered under its account
//     and the workload "own_words". An option's own name needs no call.
//   · A stopped business is left alone, and so is an idea.
//
// "Before" is before the first nearest on record: that one was written by the
// release that began to keep them, whenever it went live, so no date has to be
// set for it. Once everything from before was read, this finds nothing.

import { and, asc, eq, inArray, isNull, lt, min, notExists, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "../../db";
import { businessProfiles, executionHalts, fieldRecords } from "../../db/schema";
import { logSafeError } from "../core/log-safe";
import { nearestKey, nearestNote, wordsFor } from "../core/own-words";
import { withinRateLimit } from "../core/rate-limit";
import type { AppLocale } from "../i18n/locales";
import { ownerLanguage } from "../llm/language-of";
import { ParserError, callParser } from "../parser/parse";
import { READ_OPTION_SCHEMA, readOptionReply } from "../parser/read-option";
import type { NearestRead, ReadTypedLlm } from "../parser/read-typed";
import { readChoices, readOwnersChoices } from "../profile/choices";
import { applicableQuestions } from "../resolver/applicability";
import { GAP_CONFIDENCE } from "./basis";
import { takesNearestAt } from "./closed-lists";
import { settleBeside, writeBeside } from "./nearest";
import { namedOptions, nearestIn } from "./own-answer";
import { ENTITY_KEY } from "./record-view";
import { loadRecords, rowLists } from "./service";
import { questionOf } from "./understand";

export const READS_A_DAY = 20;
export const OWN_WORDS_WORKLOAD = "own_words";
/** No new answer is read after this, so the run's other steps have their time. */
const RUN_MS = 60_000;
/** Answers looked at in one run: one that no question takes any more is passed over. */
const LOOKED_AT = 500;

const liveLlm: ReadTypedLlm = (args) =>
  callParser(args, READ_OPTION_SCHEMA, {
    ...{ maxRetries: 0, timeout: 15_000 },
    workload: OWN_WORDS_WORKLOAD,
  });

export interface DailyNearest {
  /** Answers read, by a model or by an option's name. */
  read: number;
  near: number;
  failed: number;
}

interface Waiting {
  account_id: string;
  profile_id: string;
  key: string;
}

/** When the first nearest was written: an answer since then brings its own. Now, while there is none. */
async function keptSince(profileIds?: readonly string[]): Promise<string> {
  const [first] = await db
    .select({ at: min(fieldRecords.recorded_at) })
    .from(fieldRecords)
    .where(
      and(
        sql`right(${fieldRecords.field_key}, 8) = '_nearest'`,
        ...(profileIds ? [inArray(fieldRecords.profile_id, [...profileIds])] : []),
      ),
    );
  return first?.at ?? new Date().toISOString();
}

/** Answers in own words from before, with nothing beside them yet, the oldest first. */
async function waiting(before: string, profileIds?: readonly string[]): Promise<Waiting[]> {
  const beside = alias(fieldRecords, "beside");
  const rows = await db
    .select({
      account_id: businessProfiles.account_id,
      profile_id: fieldRecords.profile_id,
      key: fieldRecords.field_key,
    })
    .from(fieldRecords)
    .innerJoin(businessProfiles, eq(businessProfiles.id, fieldRecords.profile_id))
    .where(
      and(
        isNull(fieldRecords.superseded_at),
        eq(fieldRecords.status, "answered"),
        lt(fieldRecords.recorded_at, before),
        // {"code": "other"}, alone or among several. Which question it is for is checked after.
        sql`(${fieldRecords.value} @> '{"code":"other"}'::jsonb or ${fieldRecords.value} @> '[{"code":"other"}]'::jsonb)`,
        eq(businessProfiles.kind, "operating"),
        notExists(
          db
            .select({ one: sql`1` })
            .from(executionHalts)
            .where(eq(executionHalts.account_id, businessProfiles.account_id)),
        ),
        notExists(
          db
            .select({ one: sql`1` })
            .from(beside)
            .where(
              and(
                eq(beside.profile_id, fieldRecords.profile_id),
                eq(beside.field_key, sql`${fieldRecords.field_key} || '_nearest'`),
                isNull(beside.superseded_at),
              ),
            ),
        ),
        ...(profileIds ? [inArray(fieldRecords.profile_id, [...profileIds])] : []),
      ),
    )
    .orderBy(asc(fieldRecords.recorded_at))
    .limit(LOOKED_AT);
  return rows.filter((r) => takesNearestAt(r.key));
}

/** The question an answer was given to, or the field of its row; null when it no longer applies. */
async function askedBy({ profile_id, key }: Waiting, locale: AppLocale) {
  const applicable = await applicableQuestions(profile_id);
  const [, prefix, row, field] = ENTITY_KEY.exec(key) ?? [];
  if (field === undefined || row === undefined) {
    const q = applicable.find(
      (x) => x.writes_to === key && (x.input as { nearest?: unknown }).nearest === true,
    );
    return q ? questionOf(profile_id, q.id, null, locale) : null;
  }
  const list = rowLists(applicable, await loadRecords(profile_id)).find(
    (l) => l.prefix === prefix && l.ids.includes(row),
  );
  return list ? questionOf(profile_id, list.question.id, field, locale) : null;
}

const wordsNow = async ({ profile_id, key }: Waiting) => {
  const facts = await readOwnersChoices(profile_id, [key]);
  return { words: wordsFor(key, facts), value: (facts as (k: string) => unknown)(key) };
};

/** One answer: what it did, or null when nothing was read and it may be looked at again. */
async function readOne(
  at: Waiting,
  llm: ReadTypedLlm,
  mayRead: () => Promise<boolean>,
): Promise<"near" | "nothing" | "unread" | "no_more" | null> {
  const locale = await ownerLanguage(at.account_id);
  const question = await askedBy(at, locale);
  const { words } = await wordsNow(at);
  if (!question || words === null) return null;

  const { type } = question.spec;
  const named =
    namedOptions(type, words, question.options) ?? namedOptions(type, words, question.english);
  if (named === null && !(await mayRead())) return "no_more";
  // The owner may have placed their words, or changed them, since the answers were listed.
  const placed = (await readChoices(at.profile_id, [at.key])).has(nearestKey(at.key));
  if (placed || (await wordsNow(at)).words !== words) return null;
  await writeBeside(at.profile_id, `${at.key}_nearest`, {
    status: "not_applicable",
    value: null,
    confidence: GAP_CONFIDENCE,
    source: { kind: "system_default" },
    note: nearestNote("nothing", words),
  });

  let asked = false;
  let unread = false;
  let sent: NearestRead | null = named && { codes: named, near: "same_kind" };
  if (named === null) {
    const reading = await readOptionReply({
      accountId: at.account_id,
      question,
      reply: words,
      locale,
      llm: (args) => {
        // One call an answer: what came back is what it is.
        if (asked) return Promise.reject(new ParserError("asked once already"));
        asked = true;
        return llm(args);
      },
    });
    unread = reading.kind === "unread";
    sent = nearestIn(reading);
  }
  if (sent === null) return unread ? "unread" : "nothing";
  // Changed while it was read: the new answer brought its own.
  const now = await wordsNow(at);
  if (now.words !== words) return "nothing";
  await settleBeside({
    profileId: at.profile_id,
    key: at.key,
    spec: question.spec,
    offered: question.options.map((o) => o.code),
    value: (now.value as { value: unknown }).value,
    sent,
  });
  return "near";
}

export async function runDailyNearest(
  opts: {
    /** Tests scope the run to their own businesses. */
    profileIds?: readonly string[];
    llm?: ReadTypedLlm;
    /** Whether one more may be read today; the cap over all businesses otherwise. */
    mayRead?: () => Promise<boolean>;
    before?: string;
  } = {},
): Promise<DailyNearest> {
  const out: DailyNearest = { read: 0, near: 0, failed: 0 };
  const mayRead =
    opts.mayRead ?? (() => withinRateLimit("own-words-nearest:all", READS_A_DAY, 86_400_000));
  const until = Date.now() + RUN_MS;
  const before = opts.before ?? (await keptSince(opts.profileIds));
  for (const at of await waiting(before, opts.profileIds)) {
    if (Date.now() > until) break;
    try {
      const did = await readOne(at, opts.llm ?? liveLlm, mayRead);
      if (did === null) continue;
      if (did === "no_more") break;
      if (did === "unread") {
        out.failed += 1;
        // The model is down: the rest waits for tomorrow, unmarked.
        break;
      }
      out.read += 1;
      if (did === "near") out.near += 1;
      console.log(
        JSON.stringify({
          event: "own_words_read",
          account_id: at.account_id,
          near: did === "near",
        }),
      );
    } catch (error) {
      out.failed += 1;
      console.error(
        JSON.stringify({
          event: "own_words_read_failed",
          account_id: at.account_id,
          ...logSafeError(error),
        }),
      );
    }
  }
  return out;
}
