// The walk's rules (TASKS-MARKETING G-4, G-5): which version of a step a device
// sees, where the reader was, and what is wrong with a guide. Nothing here draws.

import type { ReactNode } from "react";
import { looksLikeKey, sceneFault } from "./scene";
import type { SceneFault } from "./scene";
import type {
  ConnectGuide,
  Device,
  GuideStep,
  Scene,
  StepStuck,
  StepVariant,
  WalkStep,
} from "./types";
import { DEVICES } from "./device";

/** The last step's id: the result. */
export const DONE = "done";

export function isWalkStep<W>(step: GuideStep<W>): step is WalkStep<W> {
  return "expect" in step;
}

/** The step as one device shows it. Null is a computer we don't know more about. */
export function versionOf<W>(step: WalkStep<W>, device: Device | null): WalkStep<W> {
  const own = device === null ? undefined : step.devices?.[device];
  if (own === undefined) return step;
  // A picture of its own needs a name of its own: the step's names another picture.
  const { label, ...rest } = step;
  const kept = own.scene === undefined ? label : undefined;
  return { ...rest, ...(kept === undefined ? {} : { label: kept }), ...own };
}

export function differsByDevice(step: WalkStep<unknown>): boolean {
  return DEVICES.some((d) => step.devices?.[d] !== undefined);
}

/* ── the reader's place, kept in this browser ── */

export const PLACE_KEY = "scalex.connect_guide.place";
export const DEVICE_KEY = "scalex.connect_guide.device";

/** Long enough to wait for a platform's email; after it the walk starts at its beginning. */
export const PLACE_KEPT_MS = 7 * 24 * 60 * 60 * 1000;

type Places = Record<string, { step: string; at: number }>;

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
    const { step, at } = value as Record<string, unknown>;
    if (typeof step !== "string" || typeof at !== "number") continue;
    if (at <= now && now - at < PLACE_KEPT_MS) out[id] = { step, at };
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

/** What to keep once the reader moves to a step. Every other guide's place stays. */
export function withPlace(raw: string | null, guide: string, step: string, now: number): string {
  return JSON.stringify({ ...readPlaces(raw, now), [guide]: { step, at: now } });
}

/* ── a guide's words ── */

export interface Say {
  /** A key's plain words: names of steps, boxes and buttons. */
  text: (key: string) => string;
  /** A key's words with their bold parts and links. */
  rich: (key: string) => ReactNode;
}

/** What a picture's word starts with when it is a catalogue key, not a platform's own name. */
export const SAY = "say:";

/** A picture's word: the platform's own name as it is, or the catalogue's. */
export function saidName(name: string, text: Say["text"]): string {
  return name.startsWith(SAY) ? text(name.slice(SAY.length)) : name;
}

/** A guide of catalogue keys as the reader's own words. */
export function sayGuide(guide: ConnectGuide<string>, say: Say): ConnectGuide {
  const named = (name: string) => saidName(name, say.text);
  const drawn = (s: Scene): Scene => ({
    ...s,
    address: named(s.address),
    title: named(s.title),
    rows: s.rows.map((r) => ({
      ...r,
      text: named(r.text),
      ...(r.typed === undefined ? {} : { typed: named(r.typed) }),
    })),
  });
  const picture = (of: { scene?: Scene | null; label?: string }) => ({
    ...(of.scene === undefined ? {} : { scene: of.scene === null ? null : drawn(of.scene) }),
    ...(of.label === undefined ? {} : { label: named(of.label) }),
  });
  const variant = (v: StepVariant<string>): StepVariant => ({
    ...picture(v),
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
      if (own !== undefined) devices[d] = { ...picture(own), ...said(own) };
    }
    return {
      id: of.id,
      name: say.text(of.name),
      ...picture(of),
      ...said(of),
      expect: say.rich(of.expect),
      do: say.rich(of.do),
      devices,
    };
  };

  const { platform, boxes, button, name, stands, label } = guide.done;
  return {
    id: guide.id,
    steps: guide.steps.map(step),
    done: {
      platform: named(platform),
      ...said(guide.done),
      ...(boxes === undefined
        ? {}
        : {
            boxes: boxes.map((b) => ({
              ...b,
              name: say.text(b.name),
              ...(b.typed === undefined ? {} : { typed: named(b.typed) }),
            })),
          }),
      ...(button === undefined ? {} : { button: say.text(button) }),
      ...(name === undefined ? {} : { name: say.text(name) }),
      ...(stands === undefined ? {} : { stands: say.text(stands) }),
      ...(label === undefined ? {} : { label: say.text(label) }),
    },
  };
}

/* ── for the tests of every platform's guide ── */

export type GuideFault = "no_steps" | "id_twice" | "id_taken" | "key_in_words" | SceneFault;

/** Every fault in a guide, each with the step it is in: "s2: no_target". Empty when it is right. */
export function guideFaults(guide: ConnectGuide<unknown>): string[] {
  const faults: string[] = [];
  const add = (where: string, fault: GuideFault | null) => {
    if (fault !== null) faults.push(`${where}: ${fault}`);
  };
  const scene = (where: string, s: Scene | null | undefined) => {
    if (s) add(where, sceneFault(s));
  };

  if (guide.steps.length === 0) add(guide.id, "no_steps");
  const seen = new Set<string>();
  for (const step of guide.steps) {
    if (step.id === DONE) add(step.id, "id_taken");
    if (seen.has(step.id)) add(step.id, "id_twice");
    seen.add(step.id);
    scene(step.id, step.scene);
    for (const v of step.variants ?? []) scene(step.id, v.scene);
    for (const d of DEVICES) {
      const own = step.devices?.[d];
      scene(`${step.id} ${d}`, own?.scene);
      for (const v of own?.variants ?? []) scene(`${step.id} ${d}`, v.scene);
    }
  }
  for (const v of guide.done.variants ?? []) scene(DONE, v.scene);
  if ((guide.done.boxes ?? []).some((b) => looksLikeKey(b.typed ?? ""))) add(DONE, "key_in_words");
  return faults;
}
