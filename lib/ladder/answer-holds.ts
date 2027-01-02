// Whether answers to comments and messages are held like posts, or go out like
// emailed answers — TASKS-TEDI 190, the owner's decision O4 in the design.
//
// Five things hold a post back although the owner approved it: a business's
// first 30 days, a sole trader or unregistered business, the Watch plan, a
// business still being watched, and one that hasn't chosen how ScaleX works.
// An emailed answer isn't held by them. An answer on Instagram, Facebook or
// TikTok could go either way, and only the owner decides, so it is one value
// here, for the one capability `service_inbox`.
//
// "like_posts" until the owner's recorded word. "like_emails" lifts limits the
// Trust Ladder records, for answers only; what it never lifts, whatever stands
// here: the recorded yes to each answer, the emergency stop, real writes being
// off, a station the owner set lower, the platform's own consent and
// ComplianceGate.

export type AnswerHolds = "like_posts" | "like_emails";

export const ANSWER_HOLDS: AnswerHolds = "like_posts" as AnswerHolds;

/** The one capability the setting is about. */
export const ANSWER_CAPABILITY = "service_inbox";

/**
 * Pure: do the five holds pass this capability by? Asked in the engine
 * (guard 4), in the ladder (standingOf) and in lib/execution/outlook (holdOn),
 * so what the screen says and what happens can't differ.
 */
export function holdsLifted(capability: string, setting: AnswerHolds = ANSWER_HOLDS): boolean {
  return capability === ANSWER_CAPABILITY && setting === "like_emails";
}
