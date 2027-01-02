// Opens the clip editor (TASKS-TEDI 194). The editor is a document of its own,
// not a page of this app, so the browser goes there; nothing is routed.

import type { Tr } from "../../lib/i18n/tr";

/** What a press starts from: an item it is for, or nothing yet. */
export type EditorStart = { item_id: string } | Record<string, never>;

/** Opens the project of an item, or a new one. Gives back why it couldn't, in words. */
export async function openEditor(start: EditorStart, tr: Tr): Promise<string | null> {
  const failed = tr("editor.failed");
  try {
    const res = await fetch("/api/clips", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(start),
    });
    const j = (await res.json().catch(() => ({}))) as { href?: string; error?: string };
    if (!res.ok || !j.href) return j.error ?? failed;
    window.location.assign(j.href);
    return null;
  } catch {
    return failed;
  }
}
