// "People to write to today" (TASKS-TEDI 125): who, and why. The words are
// in ./today-messages, the yes and the sending in ./today-send.
//
// Read again each time it is asked for, so it is never a stale list: someone
// who unsubscribed, bought, was written to or was erased since this morning
// is simply not on it. On it is only a person who
//   · said yes to marketing email and isn't on the suppression list (rule 19)
//   · had no marketing email in CONTACT_REST_DAYS, and is on no campaign the
//     owner has approved but that hasn't gone out
//   · has no open ticket: nobody is sent a friendly hello over an unanswered
//     complaint
//   · wasn't put aside with "Not now"
//
// Everyone else worth writing to is a count, never a name. Bookings hold no
// names, only a keyed hash (lib/bookings/client-key.ts): a booking counts as
// a visit when a contact's own email or phone gives the same hash.

import { and, desc, eq, gte, inArray, isNotNull, sql } from "drizzle-orm";
import { db } from "../../db";
import {
  bookingAppointments,
  campaignSends,
  contactPauses,
  contactVisits,
  proposals,
  supportTickets,
} from "../../db/schema";
import { clientKeyCandidates } from "../bookings/client-key";
import { shiftDay } from "../trust/series";
import { approvedRecipients } from "./campaign-send";
import type { ContactRow } from "./contacts";
import { canEmailForMarketing, emailHashCandidates, listContacts } from "./contacts";
import { TODAY_PREFIX, listLapsed, restSince, restingNow } from "./rest";
import type { BusinessRhythm, Person, TodayReason, Why } from "./rhythm";
import { RHYTHM, businessRhythm, cutToDay, isProblem, rank, secondVisits } from "./rhythm";
import { SEGMENT_MODULE } from "./segment-proposals";
import { isVip, vipSpendFloors } from "./segments";

export const todaySegment = (reason: TodayReason): string => `${TODAY_PREFIX}${reason}`;
/** "Not now" puts a person aside for this long. */
export const PAUSE_DAYS = 30;
/** What the results look back over. */
export const RESULT_DAYS = 90;

export interface TodayPerson {
  contact_id: string;
  name: string | null;
  email: string | null;
  last_visit: string | null;
  why: Why;
}
export interface TodayList {
  day: string;
  people: TodayPerson[];
  /** More than fit in a day: they come up on the next ones. */
  later: number;
  /** Worth writing to, but they haven't said yes to email. A count, never a name. */
  not_agreed: number;
  /** Customers on file with at least one dated visit, and whether that is enough to know a rhythm. */
  dated: number;
  rhythm: BusinessRhythm;
  results: { written: number; came_back: number; second: { came: number; of: number } | null };
}

const iso = (d: Date) => d.toISOString().slice(0, 10);
const dayOf = (at: string) => new Date(Date.parse(at)).toISOString().slice(0, 10);

/** Completed bookings by contact, for those whose own email or phone made the key. */
async function bookedDays(
  accountId: string,
  people: readonly ContactRow[],
  today: string,
): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  const rows = await db
    .select({ key: bookingAppointments.client_key, day: bookingAppointments.day })
    .from(bookingAppointments)
    .where(
      and(
        eq(bookingAppointments.account_id, accountId),
        eq(bookingAppointments.status, "completed"),
        isNotNull(bookingAppointments.client_key),
        sql`${bookingAppointments.day} <= ${today}`,
      ),
    );
  if (rows.length === 0) return out;
  const owner = new Map<string, string>();
  for (const c of people) {
    for (const [kind, value] of [
      ["email", c.email],
      ["phone", c.phone],
    ] as const) {
      if (!value) continue;
      for (const k of clientKeyCandidates(accountId, { kind, value }, "")) owner.set(k, c.id);
    }
  }
  for (const r of rows) {
    const id = owner.get(r.key!);
    if (id) out.set(id, [...(out.get(id) ?? []), r.day]);
  }
  return out;
}

interface Loaded {
  contacts: ContactRow[];
  people: Person[];
}

async function loadPeople(accountId: string, now: Date): Promise<Loaded> {
  const today = iso(now);
  const contacts = await listContacts(accountId);
  if (contacts.length === 0) return { contacts, people: [] };
  const [visits, booked, tickets, thanked] = await Promise.all([
    db
      .select({ id: contactVisits.contact_id, day: contactVisits.day })
      .from(contactVisits)
      .where(eq(contactVisits.account_id, accountId)),
    bookedDays(accountId, contacts, today),
    db
      .select({
        id: supportTickets.contact_id,
        summary: supportTickets.summary,
        resolved_at: supportTickets.resolved_at,
      })
      .from(supportTickets)
      .where(
        and(
          eq(supportTickets.account_id, accountId),
          isNotNull(supportTickets.contact_id),
          inArray(supportTickets.status, ["answered", "closed"]),
          gte(
            supportTickets.resolved_at,
            `${shiftDay(today, -(RHYTHM.righted.to_days + 1))}T00:00:00Z`,
          ),
        ),
      )
      .orderBy(desc(supportTickets.resolved_at)),
    db
      .select({ id: campaignSends.contact_id, at: campaignSends.claimed_at })
      .from(campaignSends)
      .innerJoin(proposals, eq(proposals.id, campaignSends.proposal_id))
      .where(
        and(
          eq(campaignSends.account_id, accountId),
          isNotNull(campaignSends.contact_id),
          inArray(campaignSends.status, ["sending", "sent", "unknown"]),
          inArray(sql`${proposals.action}->'detail'->>'segment'`, ["vip", todaySegment("thanks")]),
        ),
      ),
  ]);
  const dated = new Map<string, Set<string>>();
  const add = (id: string, day: string) => {
    if (day > today) return;
    const s = dated.get(id) ?? new Set<string>();
    s.add(day);
    dated.set(id, s);
  };
  for (const v of visits) add(v.id, v.day);
  for (const [id, days] of booked) for (const d of days) add(id, d);
  for (const c of contacts) if (c.last_purchase_at) add(c.id, dayOf(c.last_purchase_at));

  const righted = new Map<string, string>();
  for (const t of tickets) {
    if (t.id && t.resolved_at && !righted.has(t.id) && isProblem(t.summary))
      righted.set(t.id, dayOf(t.resolved_at));
  }
  const thankedOn = new Map<string, string>();
  for (const t of thanked) {
    if (!t.id || !t.at) continue;
    const day = dayOf(t.at);
    if (day > (thankedOn.get(t.id) ?? "")) thankedOn.set(t.id, day);
  }
  const floors = vipSpendFloors(contacts);
  return {
    contacts,
    people: contacts.map((c): Person => {
      const days = [...(dated.get(c.id) ?? [])].sort();
      // A single dated visit with no order count may be the latest of many, unless it is a booking's.
      const counted =
        c.orders_count ??
        (days.length > 1 || (booked.get(c.id)?.length ?? 0) > 0 ? days.length : null);
      return {
        id: c.id,
        days,
        visits: counted === null ? null : Math.max(counted, days.length),
        best: isVip(c, floors),
        righted_on: righted.get(c.id) ?? null,
        thanked_on: thankedOn.get(c.id) ?? null,
      };
    }),
  };
}

/** Everyone not to be listed whatever their dates say: resting, promised, waiting or put aside. */
async function setAside(
  accountId: string,
  profileId: string,
  now: Date,
): Promise<(c: ContactRow) => boolean> {
  const today = iso(now);
  const [resting, promised, waiting, paused] = await Promise.all([
    restingNow(accountId, now),
    db
      .select({
        action: proposals.action,
        status: proposals.status,
        decided_at: proposals.decided_at,
      })
      .from(proposals)
      .where(
        and(
          eq(proposals.profile_id, profileId),
          eq(proposals.module, SEGMENT_MODULE),
          eq(proposals.status, "approved"),
          gte(proposals.created_at, restSince(now)),
        ),
      ),
    db
      .select({ id: supportTickets.contact_id })
      .from(supportTickets)
      .where(and(eq(supportTickets.account_id, accountId), eq(supportTickets.status, "open"))),
    db
      .select({ id: contactPauses.contact_id })
      .from(contactPauses)
      .where(and(eq(contactPauses.account_id, accountId), sql`${contactPauses.until} > ${today}`)),
  ]);
  const out = new Set<string>([
    ...promised.filter((p) => !listLapsed(p, now)).flatMap((p) => approvedRecipients(p.action)),
    ...waiting.flatMap((w) => (w.id ? [w.id] : [])),
    ...paused.map((p) => p.id),
    ...resting.ids,
  ]);
  return (c) =>
    out.has(c.id) ||
    (c.email !== null && emailHashCandidates(c.email).some((h) => resting.hashes.has(h)));
}

/** Of those a day-list message reached: how many, and how many came again since. */
async function resultsOf(
  accountId: string,
  people: readonly Person[],
  now: Date,
): Promise<{ written: number; came_back: number }> {
  const rows = await db
    .select({ id: campaignSends.contact_id, at: campaignSends.sent_at, row: campaignSends.id })
    .from(campaignSends)
    .innerJoin(proposals, eq(proposals.id, campaignSends.proposal_id))
    .where(
      and(
        eq(campaignSends.account_id, accountId),
        eq(campaignSends.status, "sent"),
        gte(
          campaignSends.sent_at,
          new Date(now.getTime() - RESULT_DAYS * 86_400_000).toISOString(),
        ),
        sql`${proposals.action}->'detail'->>'segment' LIKE ${`${TODAY_PREFIX}%`}`,
      ),
    );
  const last = new Map(people.map((p) => [p.id, p.days.at(-1) ?? ""]));
  // People, not emails: ninety days hold up to three to one person. An erased one keeps their place.
  const back = rows.filter((r) => r.id && r.at && (last.get(r.id) ?? "") > dayOf(r.at));
  return {
    written: new Set(rows.map((r) => r.id ?? r.row)).size,
    came_back: new Set(back.map((r) => r.id)).size,
  };
}

/** The day's list, as it stands now. */
export async function peopleToday(
  who: { accountId: string; profileId: string },
  now = new Date(),
): Promise<TodayList> {
  const today = iso(now);
  const { contacts, people } = await loadPeople(who.accountId, now);
  const rhythm = businessRhythm(people);
  const base = {
    day: today,
    dated: people.filter((p) => p.days.length > 0).length,
    rhythm,
    results: {
      ...(people.length > 0
        ? await resultsOf(who.accountId, people, now)
        : { written: 0, came_back: 0 }),
      second: secondVisits(people, rhythm, today),
    },
  };
  const ranked = rank(people, rhythm, today);
  if (ranked.length === 0) return { ...base, people: [], later: 0, not_agreed: 0 };

  const aside = await setAside(who.accountId, who.profileId, now);
  const byId = new Map(contacts.map((c) => [c.id, c]));
  const days = new Map(people.map((p) => [p.id, p.days]));
  const agreed: typeof ranked = [];
  const addresses = new Set<string>();
  let not_agreed = 0;
  for (const p of ranked) {
    const c = byId.get(p.id)!;
    if (aside(c)) continue;
    if (!(await canEmailForMarketing(c)).allowed) {
      not_agreed += 1;
      continue;
    }
    // One address under two contacts is one person to write to.
    const address = c.email!.toLowerCase();
    if (addresses.has(address)) continue;
    addresses.add(address);
    agreed.push(p);
  }
  const cut = cutToDay(agreed);
  return {
    ...base,
    people: cut.map((p) => {
      const c = byId.get(p.id)!;
      return {
        contact_id: c.id,
        name: c.name,
        email: c.email,
        last_visit: days.get(c.id)?.at(-1) ?? null,
        why: p.why,
      };
    }),
    later: agreed.length - cut.length,
    not_agreed,
  };
}

/** "Not now": off the list for PAUSE_DAYS. False when it isn't one of this business's contacts. */
export async function notNow(
  accountId: string,
  contactId: string,
  now = new Date(),
): Promise<boolean> {
  const until = shiftDay(iso(now), PAUSE_DAYS);
  const rows = await db.execute(sql`
    INSERT INTO contact_pauses (contact_id, account_id, until)
    SELECT id, account_id, ${until}::date FROM contacts
    WHERE id = ${contactId}::uuid AND account_id = ${accountId}::uuid
    ON CONFLICT (contact_id) DO UPDATE SET until = EXCLUDED.until
    RETURNING contact_id`);
  return rows.rows.length === 1;
}
