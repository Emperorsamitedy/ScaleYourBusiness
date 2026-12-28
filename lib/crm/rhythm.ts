// Who to write to today, by their own rhythm (TASKS-TEDI 125). Pure: dates
// in, a short list out. No model, no address, no name.
//
// A person's rhythm is the middle gap between their own visits, from three
// dated visits on. With fewer, it is the business's middle rhythm, and only
// once RHYTHM.min_people customers have one of their own; before that nobody
// is called late (rule 5: unknown is not a guess). Something people buy once
// never builds a rhythm, so nobody is chased about it.
//
// Four reasons, in this order, and one per person:
//   righted   something went wrong and was put right a few days ago
//   second    came once, and most who came again had done so by now
//   late      over twice their usual gap, up to four times it: after that
//             they are the win-back's (lib/crm/segments.ts)
//   thanks    one of the best customers, thanked at most once a year
//
// Every number here is a choice, named so it can be changed in one place;
// where a choice follows a source it is in specs/evidence-marketing-v1.md
// (change 7) and specs/evidence-business-v1.md (change 8).

export const TODAY_REASONS = ["righted", "second", "late", "thanks"] as const;
export type TodayReason = (typeof TODAY_REASONS)[number];

export const RHYTHM = {
  /** Dated visits before a person has a rhythm of their own. */
  own_visits: 3,
  /** Customers with a rhythm (or a second visit) before the business has one to lend. */
  min_people: 20,
  late_times: 2,
  lost_times: 4,
  /** Nobody is late sooner than this, however often they come. */
  min_days: 14,
  /** By when this share of those who came twice had come the second time. */
  second_share: 0.75,
  righted: { from_days: 3, to_days: 30 },
  thanks: { every_days: 365, active_days: 90, per_day: 3 },
  /** The whole day's list: short enough to read through before saying yes. */
  per_day: 12,
} as const;

export interface Person {
  id: string;
  /** Every dated visit, distinct days, oldest first. */
  days: readonly string[];
  /** How many times they came, when that is known; dated visits can be fewer. */
  visits: number | null;
  best: boolean;
  /** The day their problem was marked answered, if it was one. */
  righted_on: string | null;
  thanked_on: string | null;
}

export type Why =
  | { reason: "righted"; days: number }
  | { reason: "second"; days: number; usual: number }
  | { reason: "late"; days: number; usual: number; own: boolean }
  | { reason: "thanks"; visits: number | null };

const DAY = 86_400_000;
export const daysApart = (from: string, to: string): number =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);

/** The value a share of these are at or under. Null for none. */
export function quantile(values: readonly number[], share: number): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const at = (s.length - 1) * share;
  const low = Math.floor(at);
  return s[low]! + (s[Math.ceil(at)]! - s[low]!) * (at - low);
}
const median = (v: readonly number[]) => quantile(v, 0.5);

/** The middle gap between one person's own visits, or null when they have too few. */
export function ownGap(days: readonly string[]): number | null {
  if (days.length < RHYTHM.own_visits) return null;
  return median(days.slice(1).map((d, i) => daysApart(days[i]!, d)));
}

/** Every visit they made has a date, so the first and second are known to be that. */
const wholeHistory = (p: Person) => p.visits !== null && p.days.length >= p.visits;

export interface BusinessRhythm {
  /** The middle rhythm of the customers who have one; null below min_people. */
  gap: number | null;
  gap_people: number;
  /** By when most second visits had happened; null below min_people. */
  second: number | null;
  second_people: number;
}

export function businessRhythm(people: readonly Person[]): BusinessRhythm {
  const gaps = people.map((p) => ownGap(p.days)).filter((g): g is number => g !== null);
  const seconds = people
    .filter((p) => p.days.length >= 2 && wholeHistory(p))
    .map((p) => daysApart(p.days[0]!, p.days[1]!));
  return {
    gap: gaps.length >= RHYTHM.min_people ? median(gaps) : null,
    gap_people: gaps.length,
    second: seconds.length >= RHYTHM.min_people ? quantile(seconds, RHYTHM.second_share) : null,
    second_people: seconds.length,
  };
}

/** Why this person is worth a message today, or null. */
export function whyToday(p: Person, b: BusinessRhythm, today: string): Why | null {
  if (p.righted_on !== null) {
    const days = daysApart(p.righted_on, today);
    if (days >= RHYTHM.righted.from_days && days <= RHYTHM.righted.to_days)
      return { reason: "righted", days };
  }
  const last = p.days.at(-1);
  if (last === undefined) return null;
  const since = daysApart(last, today);
  if (p.visits === 1) {
    const due = b.second === null ? null : Math.max(b.second, RHYTHM.min_days);
    return due !== null && since > due && since <= due * RHYTHM.lost_times
      ? { reason: "second", days: since, usual: Math.round(due) }
      : null;
  }
  const own = ownGap(p.days);
  // Visits of an unknown number may be a single one: the business's rhythm is not theirs then.
  const usual = own ?? (p.visits !== null ? b.gap : null);
  if (usual !== null && usual > 0) {
    const late = Math.max(usual * RHYTHM.late_times, RHYTHM.min_days);
    if (since > late) {
      return since <= Math.max(usual * RHYTHM.lost_times, late * 2)
        ? { reason: "late", days: since, usual: Math.round(usual), own: own !== null }
        : null;
    }
  }
  const thanked = p.thanked_on === null ? null : daysApart(p.thanked_on, today);
  if (
    p.best &&
    since <= RHYTHM.thanks.active_days &&
    (thanked === null || thanked >= RHYTHM.thanks.every_days)
  ) {
    return { reason: "thanks", visits: p.visits };
  }
  return null;
}

export interface Picked {
  id: string;
  why: Why;
}

/** Everyone worth a message, most pressing first; within a reason, the longest wait first. */
export function rank(people: readonly Person[], b: BusinessRhythm, today: string): Picked[] {
  const days = (w: Why) => (w.reason === "thanks" ? (w.visits ?? 0) : w.days);
  return people
    .flatMap((p) => {
      const why = whyToday(p, b, today);
      return why ? [{ id: p.id, why }] : [];
    })
    .sort(
      (x, y) =>
        TODAY_REASONS.indexOf(x.why.reason) - TODAY_REASONS.indexOf(y.why.reason) ||
        days(y.why) - days(x.why) ||
        x.id.localeCompare(y.id),
    );
}

/** The day's list: at most per_day in all, and a few thank-yous. */
export function cutToDay(ranked: readonly Picked[]): Picked[] {
  let thanks = 0;
  return ranked
    .filter((p) => p.why.reason !== "thanks" || (thanks += 1) <= RHYTHM.thanks.per_day)
    .slice(0, RHYTHM.per_day);
}

/**
 * How many first-time customers came a second time, among those who have had
 * time to: twice the business's own second-visit gap. Counts of everyone,
 * never of a person. Null while there are too few to say.
 */
export function secondVisits(
  people: readonly Person[],
  b: BusinessRhythm,
  today: string,
): { came: number; of: number } | null {
  if (b.second === null) return null;
  const within = Math.max(b.second, RHYTHM.min_days) * 2;
  const had = people.filter(
    (p) => p.days.length > 0 && wholeHistory(p) && daysApart(p.days[0]!, today) > within,
  );
  if (had.length < RHYTHM.min_people) return null;
  return {
    of: had.length,
    came: had.filter((p) => p.days.length > 1 && daysApart(p.days[0]!, p.days[1]!) <= within)
      .length,
  };
}

/**
 * Words a customer uses when something went wrong, in the seven languages.
 * Only whether one is there is used: it tells a problem from a question about
 * opening hours, so words that are also everyday ones ("tarde", "问题") are
 * left out rather than guessed at. The text itself goes nowhere (rule 24).
 */
const PROBLEM =
  /\b(?:complain|complaint|refund|broken|damaged|faulty|wrong|missing|(?:was|is|came|arrived|too) late\b|never arrived|didn['’]t arrive|disappoint|unhappy|terrible|awful|problem|reklam[aá]ci|panasz|visszat[eé]r[ií]t|hib[aá]s|t[oö]r[oö]tt|s[eé]r[uü]lt|rossz|k[eé]s(?:ik|ett)\b|csal[oó]d(?:ott|[aá]s)|probl[eé]m|beschwer|r[uü]ckerstatt|kaputt|besch[aä]digt|defekt|falsch|fehlt|versp[aä]t|entt[aä]usch|queja|reembols|roto\b|rota\b|da[nñ]ad|defectuos|equivocad|no lleg[oó]|lleg[oó] tarde|decepcion|plainte|r[eé]clamation|rembours|cass[eé]|endommag|d[eé]fectueu|erreur|manquant|en retard|d[eé][cç]u)/iu;
const PROBLEM_RU_ZH =
  /жалоб|возврат|сломан|повре[жд]|брак|не работает|не приш|неправильн|опозда|задерж|разочаров|проблем|投诉|退款|坏了|损坏|破损|发错|缺少|没收到|迟到|失望/iu;

export const isProblem = (text: string): boolean => PROBLEM.test(text) || PROBLEM_RU_ZH.test(text);
