// The rules of a guide's picture: which row can take which action, and that a
// key is never drawn (TASKS-MARKETING G-1). Nothing here draws.

import type { Scene, SceneAction, SceneRow, SceneRowKind } from "./types";

export const DOTS = "••••••••••••";

const MOST_ROWS = 6;

const TAKES: Readonly<Record<SceneAction, readonly SceneRowKind[]>> = {
  press: ["menu", "button", "toggle", "file"],
  type: ["field", "key"],
  copy: ["key", "field", "text"],
  choose: ["menu", "field", "toggle", "file"],
  open_file: ["button", "field"],
};

const KEY_PREFIX =
  /^(?:(?:sk|rk|pk|ck|cs|whsec|shpat|shpss|shpca)_|EAA|AIza|ya29|sq0)[A-Za-z0-9_.-]{8,}$/;

/** A run of letters and figures nobody would type by hand, or a known key's opening. */
export function looksLikeKey(text: string): boolean {
  const t = text.trim();
  if (KEY_PREFIX.test(t)) return true;
  return /^[A-Za-z0-9_\-+/=]{24,}$/.test(t) && /[0-9]/.test(t) && /[A-Za-z]/.test(t);
}

/** What a row's box shows: its words, dots for a key, or nothing yet. */
export function boxText(row: SceneRow, action: SceneAction): string {
  if (row.kind === "key") return DOTS;
  if (row.typed !== undefined && row.typed !== "") {
    return looksLikeKey(row.typed) ? DOTS : row.typed;
  }
  // A box that is filled in or copied from without its words given holds a key.
  return row.target === true && (action === "type" || action === "copy") ? DOTS : "";
}

/** Keys are pressed where the pointer is, in something that is filled in or copied from. */
function takesKeys(row: SceneRow): boolean {
  return row.target === true && ["field", "key", "text"].includes(row.kind);
}

export function targetRow(scene: Scene): SceneRow | null {
  return scene.rows.find((r) => r.target === true) ?? null;
}

/** The picture's name when its step gives none: the page, then the row to press. */
export function sceneLabel(scene: Scene): string {
  const target = targetRow(scene);
  return target ? `${scene.title}: ${target.text}` : scene.title;
}

export type SceneFault =
  | "no_rows"
  | "too_many_rows"
  | "no_target"
  | "several_targets"
  | "action_does_not_fit"
  | "no_file_name"
  | "nothing_chosen"
  | "keys_misplaced"
  | "key_in_words";

/** What is wrong with a scene, or null. For the tests of every platform's guide. */
export function sceneFault(scene: Scene): SceneFault | null {
  if (scene.rows.length === 0) return "no_rows";
  if (scene.rows.length > MOST_ROWS) return "too_many_rows";
  const targets = scene.rows.filter((r) => r.target === true);
  const target = targets[0];
  if (target === undefined) return "no_target";
  if (targets.length > 1) return "several_targets";
  if (!TAKES[scene.action].includes(target.kind)) return "action_does_not_fit";
  if (scene.action === "open_file" && !target.typed) return "no_file_name";
  if (scene.action === "choose" && target.kind === "field" && !target.typed)
    return "nothing_chosen";
  if (scene.rows.some((r) => r.keys !== undefined && !takesKeys(r))) return "keys_misplaced";
  const words = [scene.address, scene.title, ...scene.rows.flatMap((r) => [r.text, r.typed ?? ""])];
  if (words.some(looksLikeKey)) return "key_in_words";
  return null;
}
