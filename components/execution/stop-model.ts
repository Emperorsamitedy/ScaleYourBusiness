// What a press on the emergency stop does (TASKS-TEDI 150), pure but for the
// one request, so the rules can be held by tests without a page.
//
// The owner, 29 December 2026: stopping asks once, starting again is one press.

/** Told to the page when everything was stopped or started; `detail` is the presser's id. */
export const STOP_CHANGED = "syb:stop-changed";

export interface Halt {
  halted: boolean;
  halted_at: string | null;
  reason: string | null;
}

/** Pure: what the next press does. Only the stop asks, and only once. */
export function onPress(s: { halted: boolean; asking: boolean }): "ask" | "stop" | "start" {
  if (s.halted) return "start";
  return s.asking ? "stop" : "ask";
}

/**
 * Pure: whether a key press is only a key held down. A held Enter presses a
 * button again and again, and would answer the question it had just opened.
 */
export function heldKey(e: { key: string; repeat: boolean }): boolean {
  return e.repeat && (e.key === "Enter" || e.key === " ");
}

/** How long a finger that has just stopped everything may go on pressing. */
const CALM_MS = 1_000;

/**
 * Pure: whether a press on "start" was meant. The bar moves under the finger
 * when a stop comes on, so a press within a second of the stop, or of the last
 * such press, is still that hurry and starts nothing.
 */
export function startsAgain(now: number, hurried: number): boolean {
  return now - hurried >= CALM_MS;
}

/**
 * Pure: what a reading of the state does to what is shown. "keep" when it says
 * the same, so a question that is open stays open, and when it says nothing: a
 * sign-in that ended never takes the stop, or the word that it is on, away.
 */
export function afterReading(
  known: Halt | null,
  read: Halt | "hidden" | null,
): Halt | "hidden" | "keep" {
  // Nobody answered yet: the stop is there to be pressed.
  if (known === null) return read ?? { halted: false, halted_at: null, reason: null };
  if (read === null || read === "hidden") return "keep";
  return read.halted === known.halted && read.halted_at === known.halted_at ? "keep" : read;
}

/**
 * Pure: how soon the state is read again by itself, in ms, or never. After a
 * press nobody answered, soon: it may have arrived after all. While stopped,
 * now and then: somebody else may have started things again, and a screen
 * that says "Stopped" while things run is the worst it could say.
 */
export function readsAgainIn(s: { halted: boolean; unanswered: boolean }): number | null {
  if (s.unanswered) return 4_000;
  return s.halted ? 30_000 : null;
}

/** Why it didn't go through: the catalogue's own line, or the server's words. */
export type Failure = { key: "notStopped" | "notStarted" | "signIn" } | { words: string };
export type Pressed = { halt: Halt } | { failure: Failure };

/** A press without an answer in this long is asked about instead of waited for. */
const ANSWER_MS = 10_000;

async function call(
  method: "GET" | "POST" | "DELETE",
  request: typeof fetch,
): Promise<{ status: number | null; body: Partial<Halt> & { error?: unknown } }> {
  const gone = new AbortController();
  const timer = setTimeout(() => gone.abort(), ANSWER_MS);
  let status: number | null = null;
  try {
    const res = await request("/api/stop", {
      method,
      cache: "no-store",
      signal: gone.signal,
      // A stop still goes out when the page is closed or left right after the press.
      keepalive: method === "POST",
    });
    status = res.status;
    return { status, body: ((await res.json()) ?? {}) as Partial<Halt> };
  } catch {
    return { status, body: {} };
  } finally {
    clearTimeout(timer);
  }
}

const haltIn = (status: number | null, body: Partial<Halt>): Halt | null =>
  status === 200 && typeof body.halted === "boolean"
    ? { halted: body.halted, halted_at: body.halted_at ?? null, reason: body.reason ?? null }
    : null;

/** The state now; "hidden" for a reader with no business here, null when nobody answered. */
export async function readStop(request: typeof fetch = fetch): Promise<Halt | "hidden" | null> {
  const { status, body } = await call("GET", request);
  if (status === 401 || status === 403) return "hidden";
  return haltIn(status, body);
}

/**
 * The press itself. No answer isn't a no, because the request may have
 * arrived: the state is read once, and only when that doesn't show it done
 * is it said that nothing was stopped.
 */
export async function pressStop(
  to: "stop" | "start",
  request: typeof fetch = fetch,
): Promise<Pressed> {
  const want = to === "stop";
  const { status, body } = await call(want ? "POST" : "DELETE", request);
  const done = haltIn(status, body);
  if (done?.halted === want) return { halt: done };
  if (status === 401) return { failure: { key: "signIn" } };
  if (status !== null && status >= 400 && status < 500 && typeof body.error === "string") {
    return { failure: { words: body.error } };
  }
  const now = await readStop(request);
  if (now !== null && now !== "hidden" && now.halted === want) return { halt: now };
  return { failure: { key: want ? "notStopped" : "notStarted" } };
}
