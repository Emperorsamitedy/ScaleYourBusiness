// The hero tour's timing (specs/ux-spec-v1.md §7.1b): pure arithmetic, so
// the rules can be tested without a browser. A step's whole motion is a
// function of how much of it has played (0 to 1), never of a timer: that is
// what lets it pause, resume and play slower.

/** How long a step plays by itself, and on the first press of its tab. */
export const STEP_MS = 3_000;
/** What every further press on the same tab adds. */
const PRESS_MS = 1_000;
/** However often it is pressed, a step ends. */
const LONGEST_MS = 8_000;

/** How long a step plays after `presses` presses in a row on its tab (0: it came round by itself). */
export function stepMs(presses: number): number {
  return Math.min(LONGEST_MS, STEP_MS + Math.max(0, presses - 1) * PRESS_MS);
}

/** When the demo's own pointer presses Approve, as a share of the step. */
export const YES_AT = 0.6;

/** Where the step stands once the reader has pressed Approve: at the press, or further on if it had passed it. */
export function yesBy(played: number, lasts: number): number {
  return Math.max(played, YES_AT * lasts);
}

/** How far `at` is between `from` and `to`: 0 before, 1 after. */
export function part(at: number, from: number, to: number): number {
  return Math.min(1, Math.max(0, (at - from) / (to - from)));
}

/** Quick to start, slow to settle. */
export const settle = (k: number): number => 1 - Math.pow(1 - k, 3);

/**
 * How far a pinned box has been held, 0 to 1: how far it has moved inside
 * its track, over how far it can. 0 until the moment it stops on the screen,
 * 1 from the moment it leaves, and even in between, whatever its height.
 */
export function heldFor(moved: number, room: number): number {
  return room <= 0 ? 1 : part(moved, 0, room);
}

/** The empty edge above the words in a screen's bar: this much may pass under the header. */
const BAR_EDGE_PX = 10;

/**
 * Whether a box may be pinned: held at `top`, its first words must stand clear
 * of the fixed header. One too tall for the window would start behind it.
 */
export function pinFits(top: number, headerBottom: number): boolean {
  return top + BAR_EDGE_PX >= headerBottom;
}

/** How far leak `i` of `count` has loaded when the scan is at `q`: each takes its own equal share. */
export function leakShown(q: number, i: number, count: number): number {
  return part(q * count, i, i + 1);
}
