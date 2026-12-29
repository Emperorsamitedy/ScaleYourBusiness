// The walk's rules (TASKS-MARKETING G-4, G-5): which version of a step a device
// sees, where the reader was, and what is wrong with a guide. Nothing here draws.

import type { ReactNode } from "react";
import { looksLikeKey } from "./key-like";
import type {
  Answer,
  ConnectGuide,
  Device,
  GuideAsk,
  GuideStep,
  OpenPage,
  Place,
  StepStuck,
  StepVariant,
  WalkStep,
} from "./types";
import { DEVICES } from "./device";
import type { Shot, ShotIndex } from "./shots";
import { shotOf } from "./shots";

/** The last step's id: the result. */
export const DONE = "done";

export function isWalkStep<W>(step: GuideStep<W>): step is WalkStep<W> {
  return "expect" in step;
}

/** The step as one device shows it. Null is a computer we don't know more about. */
export function versionOf<W>(step: WalkStep<W>, device: Device | null): WalkStep<W> {
  const own = device === null ? undefined : step.devices?.[device];
  return own === undefined ? step : { ...step, ...own };
}

/**
 * The real picture of a step on a device, or null: then it is told in words.
 * The computer's picture never stands for a screen that looks another way there.
 */
export function shotFor(
  guide: string,
  step: WalkStep<unknown>,
  device: Device | null,
  shots?: ShotIndex,
): Shot | null {
  const own = device === null ? null : shotOf(guide, `${step.id}.${device}`, shots);
  if (own !== null) return own;
  const another = device !== null && step.devices?.[device]?.place !== undefined;
  return another ? null : shotOf(guide, step.id, shots);
}

export function differsByDevice(step: WalkStep<unknown>): boolean {
  return DEVICES.some((d) => step.devices?.[d] !== undefined);
}

/* ── the reader's place, kept in this browser ── */

export const PLACE_KEY = "scalex.connect_guide.place";
export const DEVICE_KEY = "scalex.connect_guide.device";

/** Long enough to wait for a platform's email; after it the walk starts at its beginning. */
export const PLACE_KEPT_MS = 7 * 24 * 60 * 60 * 1000;

interface Kept {
  step: string;
  at: number;
  /** The steps the reader pressed "Done" on. */
  done?: readonly string[];
}
type Places = Record<string, Kept>;

function readPlaces(raw: string | null, now: number): Places {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw ?? "{}");
  } catch {
    return {};
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};
  const out: Places = {};
  for (const [id, value] of Object.entries(parsed as Record<string, unknown>)) {
    if (typeof value !== "object" || value === null) continue;
    const { step, at, done } = value as Record<string, unknown>;
    if (typeof step !== "string" || typeof at !== "number") continue;
    if (at > now || now - at >= PLACE_KEPT_MS) continue;
    const ids = Array.isArray(done) ? done.filter((d) => typeof d === "string") : [];
    out[id] = { step, at, ...(ids.length === 0 ? {} : { done: ids }) };
  }
  return out;
}

/** The step to open at; the first when none is kept, it is too old, or the step is gone. */
export function placeIn(
  raw: string | null,
  guide: string,
  steps: readonly string[],
  now: number,
): number {
  const places = readPlaces(raw, now);
  const kept = Object.hasOwn(places, guide) ? places[guide] : undefined;
  return kept === undefined ? 0 : Math.max(0, steps.indexOf(kept.step));
}

/** The steps the reader has done in a guide. */
export function doneIn(raw: string | null, guide: string, now: number): readonly string[] {
  const places = readPlaces(raw, now);
  return (Object.hasOwn(places, guide) ? places[guide]?.done : undefined) ?? [];
}

/** What to keep once the reader moves to a step, and the one just done. Every other guide's place stays. */
export function withPlace(
  raw: string | null,
  guide: string,
  step: string,
  now: number,
  finished: string | null = null,
): string {
  const done = new Set(doneIn(raw, guide, now));
  if (finished !== null) done.add(finished);
  const place: Kept = { step, at: now, ...(done.size === 0 ? {} : { done: [...done] }) };
  return JSON.stringify({ ...readPlaces(raw, now), [guide]: place });
}

/* ── a guide's words ── */

export interface Say {
  /** A key's plain words: names of steps, boxes and buttons. */
  text: (key: string) => string;
  /** A key's words with their bold parts and links. */
  rich: (key: string) => ReactNode;
}

/** What an address or a title starts with when it is a catalogue key, not a platform's own name. */
export const SAY = "say:";

/** Such a word: the platform's own name as it is, or the catalogue's. */
export function saidName(name: string, text: Say["text"]): string {
  return name.startsWith(SAY) ? text(name.slice(SAY.length)) : name;
}

/** A guide of catalogue keys as the reader's own words. */
export function sayGuide(guide: ConnectGuide<string>, say: Say): ConnectGuide {
  const named = (name: string) => saidName(name, say.text);
  const placed = (p: Place<string>): Place => ({
    ...(p.address === undefined ? {} : { address: named(p.address) }),
    ...(p.top === undefined ? {} : { top: named(p.top) }),
    where: say.rich(p.where),
    ...(p.then === undefined ? {} : { then: say.rich(p.then) }),
  });
  const opens = (of: { open?: OpenPage | null }) =>
    of.open === undefined
      ? {}
      : { open: of.open === null ? null : { ...of.open, name: named(of.open.name) } };
  const variant = (v: StepVariant<string>): StepVariant => ({
    when: say.rich(v.when),
    do: say.rich(v.do),
  });
  const stuck = (s: StepStuck<string>): StepStuck => ({
    says: say.rich(s.says),
    do: say.rich(s.do),
  });
  /** The parts a step, a device's version and the result all have. */
  const said = (of: {
    expect?: string;
    do?: string;
    variants?: readonly StepVariant<string>[];
    stuck?: readonly StepStuck<string>[];
  }) => ({
    ...(of.expect === undefined ? {} : { expect: say.rich(of.expect) }),
    ...(of.do === undefined ? {} : { do: say.rich(of.do) }),
    ...(of.variants === undefined ? {} : { variants: of.variants.map(variant) }),
    ...(of.stuck === undefined ? {} : { stuck: of.stuck.map(stuck) }),
  });

  const step = (of: WalkStep<string>): WalkStep => {
    const devices: NonNullable<WalkStep["devices"]> = {};
    for (const d of DEVICES) {
      const own = of.devices?.[d];
      if (own === undefined) continue;
      const place = own.place === undefined ? {} : { place: placed(own.place) };
      devices[d] = { ...opens(own), ...said(own), ...place };
    }
    return {
      id: of.id,
      name: say.text(of.name),
      ...(of.here === undefined ? {} : { here: of.here }),
      ...opens(of),
      ...said(of),
      expect: say.rich(of.expect),
      do: say.rich(of.do),
      place: placed(of.place),
      devices,
    };
  };

  const { platform, form, button, name } = guide.done;
  const { ask } = guide;
  const answer = (a: GuideAsk<string>["answers"][Answer]) => ({
    note: say.rich(a.note),
    skips: a.skips,
  });
  return {
    id: guide.id,
    ...(ask === undefined
      ? {}
      : {
          ask: {
            id: ask.id,
            question: say.text(ask.question),
            means: say.rich(ask.means),
            find: { step: ask.find.step, tells: say.rich(ask.find.tells) },
            answers: { yes: answer(ask.answers.yes), no: answer(ask.answers.no) },
          },
        }),
    steps: guide.steps.map(step),
    done: {
      platform: named(platform),
      ...said(guide.done),
      ...(form === undefined ? {} : { form }),
      ...(button === undefined ? {} : { button: say.text(button) }),
      ...(name === undefined ? {} : { name: say.text(name) }),
    },
  };
}

/* ── for the tests of every platform's guide ── */

export type GuideFault =
  | "no_steps"
  | "id_twice"
  | "id_taken"
  | "no_place"
  | "not_an_address"
  | "key_in_words"
  | "no_such_step"
  | "same_steps";

const blank = (words: unknown) => typeof words === "string" && words.trim() === "";

function placeFault({ address = "", top = "", where, then }: Place<unknown>): GuideFault | null {
  if (address.includes("://") || address.includes("?")) return "not_an_address";
  if ([...address.split("/"), top].some(looksLikeKey)) return "key_in_words";
  return blank(where) || blank(then) ? "no_place" : null;
}

/** Every fault in a guide, each with the step it is in: "s2: no_place". Empty when it is right. */
export function guideFaults(guide: ConnectGuide<unknown>): string[] {
  const faults: string[] = [];
  const add = (where: string, fault: GuideFault | null) => {
    if (fault !== null) faults.push(`${where}: ${fault}`);
  };

  if (guide.steps.length === 0) add(guide.id, "no_steps");
  const seen = new Set<string>();
  for (const step of guide.steps) {
    if (step.id === DONE) add(step.id, "id_taken");
    if (seen.has(step.id)) add(step.id, "id_twice");
    seen.add(step.id);
    add(step.id, placeFault(step.place));
    for (const d of DEVICES) {
      const own = step.devices?.[d]?.place;
      if (own !== undefined) add(`${step.id} ${d}`, placeFault(own));
    }
  }
  if (guide.ask !== undefined) {
    const { find, answers } = guide.ask;
    for (const id of new Set([find.step, ...answers.yes.skips, ...answers.no.skips])) {
      if (!seen.has(id)) add(`ask ${id}`, "no_such_step");
    }
    // A question that changes nothing isn't worth asking, and a step nobody is shown is lost.
    const lost = answers.yes.skips.some((id) => answers.no.skips.includes(id));
    if (lost || answers.yes.skips.length + answers.no.skips.length === 0) add("ask", "same_steps");
  }
  return faults;
}
