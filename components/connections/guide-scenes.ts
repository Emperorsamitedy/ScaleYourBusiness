// The moving picture beside each setup step (TASKS-MARKETING G-1), by platform
// and step id. A platform is its connector's id (setup-steps.ts), "instagram"
// for Instagram's own sign-in, or "own_app.<id>" for the owner's own app under
// write access, whose steps count from s0. A step with no picture shows its
// words alone.

import type { Scene } from "./guide";

export const GUIDE_SCENES: Readonly<Record<string, Readonly<Record<string, Scene>>>> = {};

export function guideScene(
  platform: string,
  step: string,
  scenes: typeof GUIDE_SCENES = GUIDE_SCENES,
): Scene | null {
  return scenes[platform]?.[step] ?? null;
}
