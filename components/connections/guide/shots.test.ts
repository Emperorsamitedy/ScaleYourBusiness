// The real pictures in the walks (task 115): each one listed has its file, its
// marks lie inside it, and it belongs to a step that is there. Which picture a
// device sees, and where it lies in its frame.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { GUIDE_DATA } from "../guide-data";
import { DEVICES } from "./device";
import type { Placed, Shot, ShotCheck, ShotIndex } from "./shots";
import { NARROW, SHOTS, WIDE, largerAt, placed, shotFaults, shotOf } from "./shots";
import { DONE, shotFor } from "./steps";
import type { WalkStep } from "./types";

/** A WebP file's size, from its first bytes: the three kinds keep it in different places. */
function webpSize(b: Buffer): { w: number; h: number } | null {
  if (b.toString("latin1", 0, 4) !== "RIFF" || b.toString("latin1", 8, 12) !== "WEBP") return null;
  const kind = b.toString("latin1", 12, 16);
  if (kind === "VP8X") return { w: b.readUIntLE(24, 3) + 1, h: b.readUIntLE(27, 3) + 1 };
  if (kind === "VP8 ") return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
  if (kind !== "VP8L") return null;
  const bits = b.readUInt32LE(21);
  return { w: (bits & 0x3fff) + 1, h: ((bits >> 14) & 0x3fff) + 1 };
}

function sizeOf(src: string): { w: number; h: number } | null {
  const file = join(process.cwd(), "public", src);
  return existsSync(file) ? webpSize(readFileSync(file)) : null;
}

/** A step's own picture, and one for each device. */
function stepsOf(connection: string): string[] | null {
  const guide = Object.entries(GUIDE_DATA).find(([id]) => id === connection)?.[1];
  if (guide === undefined) return null;
  return guide.steps.flatMap((s) => [s.id, ...DEVICES.map((d) => `${s.id}.${d}`)]);
}

const today = new Date().toISOString().slice(0, 10);

const SHOT: Shot = {
  src: "/connect-guide/stripe/start.webp",
  w: 1440,
  h: 900,
  taken: "2026-12-28",
  marks: [{ x: 0.7, y: 0.2, w: 0.1, h: 0.05, n: 1 }],
};
const [MARK] = SHOT.marks;

describe("the pictures listed", () => {
  it("each have their file, a step, a day, and marks inside", () => {
    expect(shotFaults(SHOTS, { sizeOf, stepsOf, today })).toEqual([]);
  });

  it("stand still: none of them is a moving picture", () => {
    const moves = (b: Buffer) => b.includes("ANIM", 0, "latin1") && b.includes("ANMF", 0, "latin1");
    const files = new Set(Object.values(SHOTS).flatMap((s) => Object.values(s).map((x) => x.src)));
    for (const src of files) {
      expect(moves(readFileSync(join(process.cwd(), "public", src))), src).toBe(false);
    }
    expect(moves(Buffer.from("RIFF....WEBPVP8X....ANIM....ANMF", "latin1"))).toBe(true);
  });

  it("the end of a walk is ScaleX's own and takes no picture", () => {
    expect(stepsOf("stripe")).not.toContain(DONE);
  });
});

describe("the pictures still to take", () => {
  const PLAN = readFileSync(join(process.cwd(), "docs", "CONNECT-GUIDE-PICTURES.md"), "utf8");
  /** The steps with no picture that the list doesn't name. */
  const unlisted = (plan: string): string[] =>
    Object.entries(GUIDE_DATA).flatMap(([id, guide]) =>
      guide.steps
        .filter((s) => shotOf(id, s.id) === null)
        .map((s) => `${id}/${s.id}`)
        .filter((step) => !plan.includes(`\`${step}\``)),
    );

  it("name every step that has none, so none is forgotten", () => {
    expect(unlisted(PLAN)).toEqual([]);
    expect(unlisted(PLAN.replaceAll("`stripe/start`", ""))).toEqual(["stripe/start"]);
  });

  it("name only steps there are", () => {
    const named = (plan: string) =>
      [...plan.matchAll(/`([a-z0-9_.]+)\/([a-z_.]+)`/g)]
        .filter(([, id = "", step = ""]) => !stepsOf(id)?.includes(step))
        .map(([all]) => all);
    expect(named(PLAN)).toEqual([]);
    expect(named("`stripe/nowhere` and `stripe/start`")).toEqual(["`stripe/nowhere`"]);
  });
});

describe("a fault in the list", () => {
  const check: ShotCheck = {
    sizeOf: (src) => (src.includes("missing") ? null : { w: 1440, h: 900 }),
    stepsOf: (c) => (c === "stripe" ? ["start", "start.phone"] : null),
    today: "2026-12-28",
  };
  const faults = (shot: Partial<Shot>, id = "start", connection = "stripe"): string[] =>
    shotFaults({ [connection]: { [id]: { ...SHOT, ...shot } } }, check);

  it("a right picture has none, a device's own too", () => {
    expect(faults({})).toEqual([]);
    expect(faults({}, "start.phone")).toEqual([]);
  });

  it("is named, with its picture", () => {
    if (MARK === undefined) throw new Error("no mark");
    expect(faults({}, "nowhere")).toEqual(["stripe/nowhere: no_such_step"]);
    expect(faults({}, "start", "strpe")).toEqual(["strpe/start: no_such_step"]);
    expect(faults({ src: "https://example.com/a.webp" })).toEqual(["stripe/start: wrong_place"]);
    expect(faults({ src: "/connect-guide/../secret/a.webp" })).toEqual([
      "stripe/start: wrong_place",
    ]);
    expect(faults({ src: "/connect-guide/stripe/missing.webp" })).toEqual([
      "stripe/start: no_file",
    ]);
    expect(faults({ w: 1200 })).toEqual(["stripe/start: wrong_size"]);
    expect(faults({ density: 2 })).toEqual([]);
    expect(faults({ density: 0 })).toEqual(["stripe/start: no_density"]);
    for (const taken of ["", "28/12/2026", "2026-02-31", "2026-12-29"]) {
      expect(faults({ taken }), taken).toEqual(["stripe/start: no_day"]);
    }
    expect(faults({ marks: [] })).toEqual(["stripe/start: no_marks"]);
    for (const bad of [{ x: 0.95 }, { y: -0.1 }, { w: 0 }, { h: Number.NaN }]) {
      expect(faults({ marks: [{ ...MARK, ...bad }] })).toEqual(["stripe/start: mark_outside"]);
    }
    expect(faults({ marks: [{ ...MARK, n: 2 }] })).toEqual(["stripe/start: marks_misnumbered"]);
  });

  it("the file's own size is read, not the one it is said to have", () => {
    const lossless = Buffer.alloc(30);
    lossless.write("RIFF", 0, "latin1");
    lossless.write("WEBPVP8L", 8, "latin1");
    lossless.writeUInt32LE((1440 - 1) | ((900 - 1) << 14), 21);
    expect(webpSize(lossless)).toEqual({ w: 1440, h: 900 });
    expect(webpSize(Buffer.alloc(30))).toBeNull();
  });
});

describe("which picture a step has", () => {
  const PHONE: Shot = { ...SHOT, src: "/connect-guide/stripe/start.phone.webp" };
  const step = (devices?: WalkStep["devices"]): WalkStep => ({
    id: "start",
    name: "Open",
    expect: "",
    do: "",
    place: { address: "example.com", where: "" },
    ...(devices === undefined ? {} : { devices }),
  });
  const list: ShotIndex = { stripe: { start: SHOT } };

  it("its own, or none", () => {
    expect(shotOf("stripe", "start", list)).toBe(SHOT);
    expect(shotOf("stripe", "copy_key", list)).toBeNull();
    expect(shotOf("shopify", "start", list)).toBeNull();
    expect(shotOf("constructor", "name", list)).toBeNull();
  });

  it("the device's own first, and never the computer's where the screen is another", () => {
    const both: ShotIndex = { stripe: { start: SHOT, "start.phone": PHONE } };
    expect(shotFor("stripe", step(), "phone", both)).toBe(PHONE);
    expect(shotFor("stripe", step(), "mac", both)).toBe(SHOT);
    expect(shotFor("stripe", step({ phone: { do: "Hold it." } }), "phone", list)).toBe(SHOT);
    const another = step({ phone: { place: { where: "In the app." } } });
    expect(shotFor("stripe", another, "phone", list)).toBeNull();
    expect(shotFor("stripe", another, null, list)).toBe(SHOT);
  });
});

describe("where a picture lies in its frame", () => {
  /** How far a mark's sides are inside the frame, as shares of its width. */
  const room = (shot: Shot, at: Placed, ratio: number): number =>
    Math.min(
      ...shot.marks.flatMap((m) => {
        const left = at.left + m.x * at.width;
        const top = at.top + (m.y * at.width * shot.h) / shot.w;
        const right = left + m.w * at.width;
        const bottom = top + (m.h * at.width * shot.h) / shot.w;
        return [left, top, 1 - right, 1 / ratio - bottom];
      }),
    );

  it("small enough to read, it is shown whole", () => {
    expect(placed({ ...SHOT, w: 1000, h: 625 }, WIDE)).toEqual({ width: 1, left: 0, top: 0 });
  });

  it("a picture from a sharp screen is read at half its pixels: whole where a plain one is cut", () => {
    const wide: Shot = { ...SHOT, w: 1500, h: 938 };
    expect(placed(wide, WIDE).width).toBeGreaterThan(1);
    expect(placed({ ...wide, density: 2 }, WIDE).width).toBeCloseTo(1, 2);
  });

  it("the button that opens it large is moved off a place to press", () => {
    const at = (x: number, y: number): Shot => ({
      ...SHOT,
      w: 760,
      h: 475,
      marks: [{ x, y, w: 0.1, h: 0.05, n: 1 }],
    });
    expect(largerAt(at(0.88, 0.93), WIDE)).toBe("top");
    expect(largerAt(at(0.4, 0.93), WIDE)).toBe("bottom");
    expect(largerAt(at(0.88, 0.4), WIDE)).toBe("bottom");
    // One at each corner: it stays where it always is.
    const both = at(0.88, 0.93);
    const two = [...both.marks, { x: 0.88, y: 0.01, w: 0.1, h: 0.05, n: 2 }];
    expect(largerAt({ ...both, marks: two }, WIDE)).toBe("bottom");
  });

  it("on a phone it comes nearer, about the place to press, with no gap at its edges", () => {
    const at = placed(SHOT, NARROW);
    expect(at.width).toBeGreaterThan(2);
    expect(at.left).toBeLessThan(0);
    expect(at.left + at.width).toBeGreaterThanOrEqual(1);
    const corner: Shot = { ...SHOT, marks: [{ x: 0, y: 0, w: 0.1, h: 0.05, n: 1 }] };
    expect(placed(corner, NARROW)).toMatchObject({ left: 0, top: 0 });
  });

  it("every place to press stays in the frame", () => {
    const far: Shot = {
      ...SHOT,
      marks: [
        { x: 0.02, y: 0.05, w: 0.1, h: 0.05, n: 1 },
        { x: 0.85, y: 0.9, w: 0.12, h: 0.05, n: 2 },
      ],
    };
    const tall: Shot = { ...far, w: 700, h: 1600 };
    for (const shot of [
      SHOT,
      far,
      tall,
      ...Object.values(SHOTS).flatMap((s) => Object.values(s)),
    ]) {
      for (const frame of [WIDE, NARROW]) {
        expect(room(shot, placed(shot, frame), frame.ratio), shot.src).toBeGreaterThanOrEqual(
          -1e-9,
        );
      }
    }
  });
});
