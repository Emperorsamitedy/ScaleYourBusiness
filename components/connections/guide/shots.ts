// The real screenshots a walk shows (task 115). They are files:
// public/connect-guide/<connection>/<step id>.webp, listed in
// public/connect-guide/index.json, which holds a ShotIndex. A step that isn't
// listed is told in words (Walk.tsx). Where a device has its own screen, that picture's
// id is the step's and the device's: "account.phone". Two connections that
// pass the same screen may name one file. This is read in the browser, so it
// opens no file: shotFaults is told how to look one up (shots.test.ts).

import listed from "../../../public/connect-guide/index.json";

/** A place to press, as shares of the picture (0 to 1) from its top left corner. */
export interface ShotMark {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Its number, from 1, in the order they are pressed. */
  n: number;
}

export interface Shot {
  /** From the site's root: "/connect-guide/stripe/make_key.webp". */
  src: string;
  /** The file's own size in pixels. */
  w: number;
  h: number;
  /** How many of its pixels make one of the page's: 2 from a sharp screen. One unless given. */
  density?: number;
  /** A key under "connections" in the catalogue; without one the page's title and the step's name are used. */
  alt_key?: string;
  /** The day it was taken: "2026-12-28". */
  taken: string;
  marks: readonly ShotMark[];
}

/** By connection (a WalkId, as in guide-data.ts), then by the step's id there. */
export type ShotIndex = Readonly<Record<string, Readonly<Record<string, Shot>>>>;

export const SHOTS: ShotIndex = listed;

/** The picture with exactly this id, or null while there is none. */
export function shotOf(connection: string, step: string, shots: ShotIndex = SHOTS): Shot | null {
  if (!Object.hasOwn(shots, connection)) return null;
  const own = shots[connection];
  return own !== undefined && Object.hasOwn(own, step) ? (own[step] ?? null) : null;
}

/** The frame a picture is shown in: its usual width in pixels, and its width by its height. */
export interface Frame {
  width: number;
  ratio: number;
}
/** As .gv-slide has them in app/connect-guide.css. */
export const WIDE: Frame = { width: 760, ratio: 16 / 10 };
export const NARROW: Frame = { width: 340, ratio: 1 };

/** Smaller than this share of its own size, a page's words can't be read. */
const LEGIBLE = { wide: 0.65, narrow: 0.75 } as const;
const MOST_TIMES = 3;

/** Where the picture lies in its frame, all as shares of the frame's width. */
export interface Placed {
  width: number;
  left: number;
  top: number;
}

const between = (least: number, n: number, most: number) => Math.min(most, Math.max(least, n));

/**
 * The picture whole where its words can be read so, and otherwise nearer, about
 * the places to press. Every mark stays in the frame.
 */
export function placed(shot: Shot, frame: Frame): Placed {
  const tall = 1 / frame.ratio;
  const by = shot.w / shot.h;
  const whole = Math.min(1, tall * by);
  const from = (side: "x" | "y") => Math.min(1, ...shot.marks.map((m) => m[side]));
  const to = (side: "x" | "y", size: "w" | "h") =>
    Math.max(0, ...shot.marks.map((m) => m[side] + m[size]));
  const none = shot.marks.length === 0;
  const box = none
    ? { x: 0, y: 0, w: 1, h: 1 }
    : { x: from("x"), y: from("y"), w: to("x", "w") - from("x"), h: to("y", "h") - from("y") };
  const legible = frame.width < 560 ? LEGIBLE.narrow : LEGIBLE.wide;
  const width = Math.max(
    whole,
    Math.min(
      (legible * shot.w) / (shot.density ?? 1) / frame.width,
      0.84 / box.w,
      (0.76 * tall * by) / box.h,
      MOST_TIMES,
    ),
  );
  const height = width / by;
  const lay = (size: number, room: number, middle: number) =>
    size <= room ? (room - size) / 2 : between(room - size, room / 2 - middle * size, 0);
  return {
    width,
    left: lay(width, 1, box.x + box.w / 2),
    top: lay(height, tall, box.y + box.h / 2),
  };
}

/** The room the button that opens it large takes in its corner, in pixels, with its edges. */
const LARGER = 46;

/**
 * Pure: the right corner that button stands in: the bottom one, unless a place
 * to press lies under it there and none does at the top.
 */
export function largerAt(shot: Shot, frame: Frame): "top" | "bottom" {
  const at = placed(shot, frame);
  const tall = 1 / frame.ratio;
  const size = LARGER / frame.width;
  const height = (at.width * shot.h) / shot.w;
  const covered = (top: number) =>
    shot.marks.some(
      (m) =>
        at.left + (m.x + m.w) * at.width > 1 - size &&
        at.top + m.y * height < top + size &&
        at.top + (m.y + m.h) * height > top,
    );
  return covered(tall - size) && !covered(0) ? "top" : "bottom";
}

export type ShotFault =
  | "no_such_step"
  | "wrong_place"
  | "no_file"
  | "wrong_size"
  | "no_density"
  | "no_day"
  | "no_marks"
  | "mark_outside"
  | "marks_misnumbered";

const PLACE = /^\/connect-guide\/[a-z0-9_.]+\/[a-z0-9_.]+\.webp$/;
const share = (n: number) => Number.isFinite(n) && n >= 0 && n <= 1;
/** A hair over the edge from rounding is no fault. */
const HAIR = 1e-6;

function inside({ x, y, w, h }: ShotMark): boolean {
  return [x, y, w, h].every(share) && w > 0 && h > 0 && x + w <= 1 + HAIR && y + h <= 1 + HAIR;
}

/** A day that is in the calendar, and not one still to come. */
function realDay(day: string, today: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day > today) return false;
  const at = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(at.getTime()) && at.toISOString().startsWith(day);
}

export interface ShotCheck {
  /** The file's real size in pixels, or null when there is no such file. */
  sizeOf: (src: string) => { w: number; h: number } | null;
  /** The ids a connection's pictures may have, or null when there is no such connection. */
  stepsOf: (connection: string) => readonly string[] | null;
  /** The day it is, as "2026-12-28". */
  today: string;
}

/** Everything wrong with the list, each with its picture: "stripe/make_key: no_file". Empty when right. */
export function shotFaults(shots: ShotIndex, { sizeOf, stepsOf, today }: ShotCheck): string[] {
  const faults: string[] = [];
  for (const [connection, steps] of Object.entries(shots)) {
    for (const [id, shot] of Object.entries(steps)) {
      const add = (fault: ShotFault) => faults.push(`${connection}/${id}: ${fault}`);
      if (!stepsOf(connection)?.includes(id)) add("no_such_step");
      if (!PLACE.test(shot.src)) add("wrong_place");
      const size = sizeOf(shot.src);
      if (size === null) add("no_file");
      else if (size.w !== shot.w || size.h !== shot.h) add("wrong_size");
      if (shot.density !== undefined && !(shot.density >= 1 && shot.density <= 3)) {
        add("no_density");
      }
      if (!realDay(shot.taken, today)) add("no_day");
      if (shot.marks.length === 0) add("no_marks");
      if (!shot.marks.every(inside)) add("mark_outside");
      if (shot.marks.some((m, i) => m.n !== i + 1)) add("marks_misnumbered");
    }
  }
  return faults;
}
