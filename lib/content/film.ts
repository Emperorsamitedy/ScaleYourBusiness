// What /content shows for a shot list the owner is about to film (D110): the
// shots, and from the brief it was made from, the first second, the words to
// say and the caption. Read, never stored twice: the shots are the ones the
// owner approved, the rest comes from the brief itself.

import { and, eq, inArray } from "drizzle-orm";
import { db } from "../../db";
import { creativeBriefs } from "../../db/schema";
import { briefReadOf } from "./brief";
import { type HookOpening, briefRefOf } from "./hooks";
import type { Shot } from "./shotlist";

export interface FilmSheetData {
  /** The moment the video shows; null when no brief said it. */
  idea: string | null;
  hook: string | null;
  opening: HookOpening | null;
  /** What turns the opening scene into the product. */
  bridge: string | null;
  script: string | null;
  /** Spoken length of the script. */
  seconds: number | null;
  shots: Shot[];
  /** What the cutting room's fields start with; the owner may change both. */
  caption: string;
  on_screen: string;
}

type Hook = ReturnType<typeof briefReadOf>["hooks"][number];

/** Pure: one shot list's sheet, from its approved shots and its brief's hook. */
export function filmSheetOf(shots: readonly Shot[], hook: Hook | null): FilmSheetData {
  return {
    idea: hook?.idea ?? null,
    hook: hook?.hook ?? null,
    opening: hook?.opening ?? null,
    bridge: hook?.bridge ?? null,
    script: hook?.script ?? null,
    seconds: hook?.seconds ?? null,
    shots: [...shots],
    // A brief from before captions gives its hook line, which is what a viewer reads.
    caption: hook ? (hook.caption ?? hook.hook) : "",
    on_screen: hook?.opening?.on_screen_text ?? "",
  };
}

/** Every drafted shot list with written-out shots, by item id. */
export async function filmSheets(
  profileId: string,
  items: readonly { id: string; kind: string; status: string; provenance: unknown }[],
): Promise<Record<string, FilmSheetData>> {
  const lists = items.flatMap((i) => {
    if (i.kind !== "shot_list" || i.status !== "drafted") return [];
    const shots = (i.provenance as { shots?: unknown } | null)?.shots;
    if (!Array.isArray(shots) || shots.length === 0) return [];
    return [{ id: i.id, shots: shots as Shot[], ref: briefRefOf(i.provenance) }];
  });
  const ids = [...new Set(lists.flatMap((l) => (l.ref ? [l.ref.brief_id] : [])))];
  const rows =
    ids.length === 0
      ? []
      : await db
          .select()
          .from(creativeBriefs)
          .where(and(eq(creativeBriefs.profile_id, profileId), inArray(creativeBriefs.id, ids)));
  const briefs = new Map(rows.map((r) => [r.id, briefReadOf(r)]));
  return Object.fromEntries(
    lists.map((l) => {
      const at = l.ref?.hook_index ?? null;
      const hook = l.ref && at !== null ? (briefs.get(l.ref.brief_id)?.hooks[at] ?? null) : null;
      return [l.id, filmSheetOf(l.shots, hook)];
    }),
  );
}
