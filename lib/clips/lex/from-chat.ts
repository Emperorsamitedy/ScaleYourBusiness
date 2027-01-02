// "Edit my clips", said in the main Lex chat, opens the clip editor (TASKS-TEDI
// 196): the project opened last, or a new one when there is none. Read by
// rules, so it costs no model, and only while CLIP_LEX is on. The words go
// along to the editor's own Lex, which starts on them there.

import { desc, eq } from "drizzle-orm";
import { db } from "../../../db";
import { clipFiles, clipProjects } from "../../../db/schema";
import { openProject, projectHref } from "../projects";

const THING_EN = String.raw`(?:clips?|footage|(?:raw |own )?videos?|reels?|shorts?)`;
const SAYS = [
  // "edit my clips", "can you cut these videos for me", "make a reel from my clips"
  new RegExp(
    String.raw`\b(?:edit|cut|trim)\s+(?:together\s+)?(?:(?:all|some|up)\s+)?(?:of\s+)?(?:my|our|these|those|the)\s+(?:\w+\s+){0,2}?${THING_EN}\b`,
    "i",
  ),
  new RegExp(
    String.raw`\b(?:make|cut|edit)\s+(?:me\s+)?an?\s+(?:\w+\s+){0,2}?(?:video|reel|short|edit)\s+(?:from|out of|with|of)\s+(?:my|our|these|those|the)\s+(?:\w+\s+){0,2}?(?:clips|footage|videos)\b`,
    "i",
  ),
  // "vágd meg a klipjeimet", "szerkessze meg a videóimat", "a klipeket vágd össze"
  /(?:^|[^\p{L}])(?:vágd|vágja|szerkeszd|szerkessze|vágnád|vágná|szerkesztenéd|szerkesztené)(?:\s+(?:meg|össze))?\s+(?:\p{L}+\s+){0,2}?(?:klip|videó|felvétel)\p{L}*/iu,
  /(?:^|[^\p{L}])(?:klipj?|videój?|felvétel)\p{L}*\s+(?:vágd|vágja|szerkeszd|szerkessze)(?:[^\p{L}]|$)/iu,
];
/** Words that make it about something else: a question of how, a post that is written, a thing already done. */
const NOT =
  /\b(how (?:do|can|to|does)|don'?t|do not|never|description|caption text|title of|did you|have you)\b|(?:^|[^\p{L}])(?:hogyan|ne\s+(?:vágd|vágja|szerkeszd|szerkessze)|leírás)/iu;

/** Pure: whether these words ask for clips to be edited. */
export const asksToEditClips = (text: string): boolean =>
  text.length <= 1_000 && !NOT.test(text) && SAYS.some((re) => re.test(text));

export interface Opened {
  href: string;
  title: string | null;
  /** True when there is nothing in it yet for Lex to edit. */
  empty: boolean;
}
export async function openForChat(profileId: string, userId: string): Promise<Opened> {
  const [last] = await db
    .select({ id: clipProjects.id, title: clipProjects.title })
    .from(clipProjects)
    .where(eq(clipProjects.profile_id, profileId))
    .orderBy(desc(clipProjects.opened_at), desc(clipProjects.created_at))
    .limit(1);
  if (!last) {
    const made = await openProject({ profileId, userId });
    return { href: made.href, title: null, empty: true };
  }
  const files = await db
    .select({ status: clipFiles.status })
    .from(clipFiles)
    .where(eq(clipFiles.project_id, last.id));
  return {
    href: projectHref(last.id),
    title: last.title || null,
    empty: !files.some((f) => f.status === "ready" || f.status === "uploaded"),
  };
}
