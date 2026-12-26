// Saving the two quiet hours, and what the card may say afterwards (TASKS-TEDI
// 80). Pure: the two requests are passed in.
//
// The server's own sentence is English and never shown: a refusal is told by
// its status, in the reader's language. When no clear answer comes back (the
// connection dropped, or the server failed), the change may still have been
// made, so the hours are read again and what they say is what the card says.

import type { QuietHours } from "../../lib/push/quiet-hours";

/** Why nothing was saved: a key of watch.alerts.quiet, or the card's "ourSide". */
export type QuietWhy = "signIn" | "owner" | "room" | "noAnswer" | "ourSide";

export type QuietAnswer =
  | { state: "saved" }
  /** `quiet`: the hours in force, when they were read again. */
  | { state: "failed"; why: QuietWhy; quiet?: QuietHours }
  /** No answer, and the hours could not be read either: nobody knows here. */
  | { state: "unclear" };

const REFUSED: Readonly<Record<number, QuietWhy>> = { 401: "signIn", 403: "owner", 422: "room" };

export async function saveQuietHours(
  next: QuietHours,
  /** The status the save got; it throws when no answer came. */
  send: (next: QuietHours) => Promise<number>,
  /** The hours in force; null, or a throw, when they can't be read. */
  read: () => Promise<QuietHours | null>,
): Promise<QuietAnswer> {
  const status = await send(next).catch(() => null);
  if (status !== null && status >= 200 && status < 300) return { state: "saved" };
  if (status !== null && status < 500) {
    return { state: "failed", why: REFUSED[status] ?? "ourSide" };
  }
  const now = await read().catch(() => null);
  if (!now) return { state: "unclear" };
  if (now.from === next.from && now.until === next.until) return { state: "saved" };
  return { state: "failed", why: status === null ? "noAnswer" : "ourSide", quiet: now };
}
