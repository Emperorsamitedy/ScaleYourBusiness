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

/** Where the words wait for the editor's Lex: this tab only, read once (public/clip-editor/lex-tab.js). */
export const SAID_IN_CHAT = "scalex-lex-say";

/** "Edit my clips", said to Lex in the chat: the editor opens with those words, and Lex starts on them there. */
export function openTheEditor(href: string, text: string): void {
  if (!/^\/studio\/editor\/[\w-]+$/.test(href)) return;
  try {
    window.sessionStorage.setItem(SAID_IN_CHAT, JSON.stringify({ href, text }));
  } catch {
    // No storage in this browser: the editor opens, and the person says it there.
  }
  window.location.assign(href);
}
