// The menu's counts (ux-spec §3, the owner's menu design 2026-10-17):
// the business name, the watch day, and one number per screen where a
// number exists. Read-only, one small query each, behind the same door
// as every other owner screen. A count that cannot be known is absent,
// never a guess — the menu prints nothing beside that item.

import { and, count, desc, eq, inArray, isNull } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "../../../db";
import { diagnosisReports, fieldRecords, proposals, supportTickets } from "../../../db/schema";
import { resolveAccess } from "../../../lib/auth/access";
import { enumCode } from "../../../lib/core/enum-value";
import type { FieldStatus } from "../../../lib/core/field-status";
import { logSafeError } from "../../../lib/core/log-safe";
import { countStandings } from "../../../lib/connectors/standing";
import { readStandings } from "../../../lib/connectors/standing-read";
import { kindFor } from "../../../lib/core/own-words";
import type { SizeBand } from "../../../lib/core/size-features";
import { choiceKeys } from "../../../lib/profile/choices";
import { modeInForce } from "../../../lib/mode/service";
import { measuredMetricsFor } from "../../../lib/interviewer/first-interview";
import { firstAskedAt, longestWaitingFirst } from "../../../lib/profile/asked-at";
import { type OpenQuestion, openQuestions } from "../../../lib/profile/open-questions";
import { SIZE_BAND_KEY, TEAM_SIZE_KEY, menuBand } from "../../../lib/profile/size-band";
import { buildConditionContext } from "../../../lib/resolver/applicability";
import { watchDays } from "../../../lib/watch/watch-view";
import { stockApplies } from "../../../lib/stock/load";
import { teamModuleOn } from "../../../lib/team/module";
import { pipelineApplies } from "../../../lib/pipeline/deals";
import { cartsApply } from "../../../lib/carts/load";
import { membershipsFor } from "../../../lib/auth/members";
import { type Role, roleAllows } from "../../../lib/auth/role-actions";
import { roleOf } from "../../../lib/auth/roles";
import { loadBankWords } from "../../../lib/bank/words";
import { type ConnectReminder, connectReminders } from "../../../lib/connectors/named-tools";
import { requestLocale } from "../../../lib/i18n/server";
import { liveGoals } from "../../../lib/content/goals";
import { titleIn } from "../../../lib/proposals/title-words";
import type { RunningReport } from "../../../lib/report/run-progress";
import { runningReport } from "../../../lib/report/runs";
import { planWaiting } from "../../../lib/marketing/plan-service";
import type { SolvingLine } from "../../../lib/solutions/lines";
import { solvingLines } from "../../../lib/solutions/lines";
import { summarySentLately } from "../../../lib/summary/sent";

/**
 * Idea 52: who is signed in here, quietly — the role on this business, and
 * the other businesses the same verified email belongs to (by name only),
 * for the switcher. A business nobody owns yet (the anonymous interview)
 * has its one person as owner and nothing to switch to.
 */
export interface NavAccess {
  role: Role;
  signed_in: boolean;
  businesses: { account_id: string; name: string | null; role: Role; current: boolean }[];
}

export interface NavCounts {
  business: string | null;
  /**
   * The journey (ux-spec §7.0): the business has its first diagnosis. Until
   * then the screens that read its data wait (components/nav/AppFrame).
   */
  set_up: boolean;
  /**
   * The profile's business_type code (identity.business_type), so a screen
   * can say "your salon" through lib/core/business-noun; null unanswered.
   */
  business_type: string | null;
  watch: { day: number; of: number } | null;
  pending: number;
  /**
   * The first few of those decisions for the bell, each by its own sentence
   * in the reader's language, in the queue's order: the newest first.
   */
  pending_first?: { id: string; title: string }[];
  /**
   * Findings being solved that wait for the person (lib/solutions): a question
   * to answer, or a plan to start. Only for somebody who may answer the report.
   */
  solving?: SolvingLine[];
  /** The report being written right now, and how far it is; null when none is. */
  report_running?: RunningReport | null;
  /** Pending proposals per module, for Content / Website / Support. */
  by_module: Record<string, number>;
  goals: number;
  /** Facts recorded: what Lex and the report say is known. The menu does not print it. */
  facts: number;
  /**
   * Questions still open for the person to answer: the number beside "Fact
   * sheet", and exactly the fact sheet's own "Still open" list
   * (lib/profile/open-questions). Null when no question bank is loaded.
   */
  open_questions: number | null;
  /**
   * The first few of them for the bell, the longest waiting first, worded in
   * the reader's language: the rest are one press away on the fact sheet.
   */
  open_first?: { id: string; prompt: string; asked_at: string | null }[];
  /**
   * The socials and tools the person said they use and has not connected
   * (lib/connectors/named-tools). Only for a signed-in person who may connect.
   */
  to_connect?: ConnectReminder[];
  /** When the week's summary last went out, for as long as that is news (lib/summary/sent). */
  summary_sent?: string | null;
  /** Platforms connected and working, each once: the page's own figure (lib/connectors/standing). */
  connections: number;
  /** Those whose figures or reviews are being read: what Home's next step asks for. */
  reading: number;
  /**
   * The needs-you flag beside Connections: platforms whose row says "Needs
   * fixing". The menu prints that instead of the connected count, until each
   * is put right.
   */
  needs_reconnect: number;
  /** P4-11: support tickets waiting for a person — chat and email alike. */
  support_open: number;
  /** TASKS-MARKETING M-6: 1 while the marketing plan waits for a yes, or for its test to be read. */
  plan_waiting: number;
  /**
   * The business's size band (lib/profile/size-band.ts): the owner's own
   * answer, else inferred from the headcount; null when neither exists,
   * and the menu then shows everything (lib/core/size-features.ts).
   */
  size_band: { band: SizeBand; via: "stated" | "inferred" } | null;
  /**
   * Feature 34: whether the business holds stock (lib/stock/load's
   * STOCK_APPLIES, a condition over the bank's own answers). The Slow
   * stock item shows only when true; a services-only business never sees it.
   */
  stock: boolean;
  /**
   * P5-18 (rule 28): whether the owner switched the team module on. The
   * Team item shows only when true; it is off by default.
   */
  team: boolean;
  /**
   * P5-17: whether the business sells to businesses (lib/pipeline/stages'
   * PIPELINE_APPLIES, a condition over 6.1a). The Pipeline item shows only
   * when true.
   */
  pipeline: boolean;
  /**
   * Idea 47: whether a store connection reads abandoned carts (Shopify
   * today; lib/carts/load's cartsApply, from the provider registry). The
   * Abandoned carts item shows only when true.
   */
  carts: boolean;
  /** Idea 52: the signed-in role and the businesses to switch between. */
  access: NavAccess;
}

/** Open questions the bell lists by name; forty of them would be a wall. */
const OPEN_FIRST = 5;

async function firstOpen(
  profileId: string,
  open: readonly OpenQuestion[],
): Promise<NonNullable<NavCounts["open_first"]>> {
  if (open.length === 0) return [];
  const [askedAt, words] = await Promise.all([
    firstAskedAt(profileId, open),
    requestLocale().then(loadBankWords),
  ]);
  return longestWaitingFirst(
    open.map((q) => ({
      id: q.id,
      prompt: words.prompt(q.id, q.prompt),
      asked_at: askedAt.get(q.id) ?? null,
    })),
  ).slice(0, OPEN_FIRST);
}

/** Decisions the bell names one by one; the queue holds the rest. */
const PENDING_FIRST = 5;

async function firstPending(profileId: string): Promise<{ id: string; title: string }[]> {
  const [rows, locale] = await Promise.all([
    db
      .select({ id: proposals.id, action: proposals.action })
      .from(proposals)
      .where(and(eq(proposals.profile_id, profileId), eq(proposals.status, "pending")))
      .orderBy(desc(proposals.created_at))
      .limit(PENDING_FIRST),
    requestLocale(),
  ]);
  return rows.flatMap((r) => {
    const title = titleIn(r.action as { summary?: unknown } | null, locale);
    return title === null ? [] : [{ id: r.id, title }];
  });
}

const NAME_KEY = "identity.legal_name";
const TYPE_KEY = "identity.business_type";

export async function GET(): Promise<NextResponse> {
  const access = await resolveAccess();
  if (!access) return NextResponse.json({ error: "no intake session" }, { status: 401 });
  const profileId = access.profile_id;
  try {
    // Read once, for every number below that rests on the answers' conditions.
    const conditions = buildConditionContext(profileId);
    // Read once, for the count, the flag and the reminders.
    const standing = readStandings(access.account_id);
    const role = roleOf(access) ?? "viewer";
    const mayConnect = access.session !== null && roleAllows(role, "connections.manage");
    const current = db
      .select({ key: fieldRecords.field_key, status: fieldRecords.status })
      .from(fieldRecords)
      .where(and(eq(fieldRecords.profile_id, profileId), isNull(fieldRecords.superseded_at)))
      .then((rows) => new Map(rows.map((r) => [r.key, r.status as FieldStatus])));
    const [
      pendingRows,
      goalRows,
      statuses,
      open,
      toConnect,
      platforms,
      idRows,
      decision,
      openRows,
      sizeRows,
      stock,
      team,
      pipeline,
      carts,
      summarySent,
      planWaits,
      pendingFirst,
      reportRunning,
      solving,
    ] = await Promise.all([
      db
        .select({ module: proposals.module, n: count() })
        .from(proposals)
        .where(and(eq(proposals.profile_id, profileId), eq(proposals.status, "pending")))
        .groupBy(proposals.module),
      liveGoals(profileId),
      current,
      Promise.all([conditions, current, measuredMetricsFor(access.account_id)]).then(
        async ([ctx, held, measured]) => {
          const list = await openQuestions(ctx, held, measured);
          return list && { count: list.length, first: await firstOpen(profileId, list) };
        },
      ),
      mayConnect ? connectReminders(access.account_id, profileId, standing) : [],
      standing.then(countStandings),
      db
        .select({ key: fieldRecords.field_key, value: fieldRecords.value })
        .from(fieldRecords)
        .where(
          and(
            eq(fieldRecords.profile_id, profileId),
            inArray(fieldRecords.field_key, [NAME_KEY, TYPE_KEY]),
            isNull(fieldRecords.superseded_at),
          ),
        ),
      modeInForce(profileId),
      db
        .select({ n: count() })
        .from(supportTickets)
        .where(and(eq(supportTickets.profile_id, profileId), eq(supportTickets.status, "open"))),
      db
        .select({
          field_key: fieldRecords.field_key,
          status: fieldRecords.status,
          value: fieldRecords.value,
          confidence: fieldRecords.confidence,
          source: fieldRecords.source,
          note: fieldRecords.note,
          observed_at: fieldRecords.observed_at,
        })
        .from(fieldRecords)
        .where(
          and(
            eq(fieldRecords.profile_id, profileId),
            inArray(fieldRecords.field_key, [...choiceKeys([SIZE_BAND_KEY]), TEAM_SIZE_KEY]),
            isNull(fieldRecords.superseded_at),
          ),
        ),
      conditions.then((ctx) => stockApplies(profileId, ctx)),
      teamModuleOn(access.account_id),
      conditions.then((ctx) => pipelineApplies(profileId, ctx)),
      cartsApply(access.account_id),
      access.session !== null ? summarySentLately(profileId) : null,
      planWaiting(profileId),
      firstPending(profileId),
      runningReport(profileId),
      roleAllows(role, "report.respond") ? solvingLines(profileId) : [],
    ]);
    const memberships = access.session ? await membershipsFor(access.session.email) : [];
    const firstReport = await db
      .select({ id: diagnosisReports.id })
      .from(diagnosisReports)
      .where(eq(diagnosisReports.profile_id, profileId))
      .limit(1);

    const by_module: Record<string, number> = {};
    for (const r of pendingRows) by_module[r.module] = Number(r.n);
    const pending = Object.values(by_module).reduce((s, n) => s + n, 0);

    // The same calendar-day count the Watching screen prints (lib/watch).
    const days = watchDays(decision, new Date());
    const watch: NavCounts["watch"] = days ? { day: days.day, of: days.of } : null;

    const sized = menuBand(
      sizeRows.find((r) => r.field_key === SIZE_BAND_KEY),
      sizeRows.find((r) => r.field_key === TEAM_SIZE_KEY),
      kindFor(SIZE_BAND_KEY, sizeRows),
    );

    const name = idRows.find((r) => r.key === NAME_KEY)?.value;
    const body: NavCounts = {
      set_up: firstReport.length > 0,
      business: typeof name === "string" && name.trim() ? name.trim() : null,
      business_type: enumCode(idRows.find((r) => r.key === TYPE_KEY)?.value),
      watch,
      pending,
      pending_first: pendingFirst,
      solving,
      report_running: reportRunning,
      by_module,
      goals: goalRows.length,
      facts: statuses.size,
      open_questions: open?.count ?? null,
      open_first: open?.first ?? [],
      to_connect: toConnect,
      summary_sent: summarySent,
      connections: platforms.connected,
      reading: platforms.reading,
      needs_reconnect: platforms.needs_fixing,
      support_open: Number(openRows[0]?.n ?? 0),
      plan_waiting: planWaits,
      size_band: sized ? { band: sized.band, via: sized.via } : null,
      stock,
      team,
      pipeline,
      carts,
      access: {
        role,
        signed_in: access.session !== null,
        businesses: memberships.map((m) => ({
          account_id: m.account_id,
          name: m.business,
          role: m.role,
          current: m.account_id === access.account_id,
        })),
      },
    };
    return NextResponse.json(body);
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "nav_counts_error",
        account_id: access.account_id,
        ...logSafeError(error),
      }),
    );
    return NextResponse.json({ error: "something went wrong on our side" }, { status: 500 });
  }
}
