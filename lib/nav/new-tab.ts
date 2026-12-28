// The middle mouse button, Ctrl, Cmd or Shift with a click, and the right
// click's own menu all open a page beside this one (TASKS-TEDI 128). The
// browser does that by itself for a real link, so whatever leads to a page is
// one; a link that also opens in place keeps only the plain click for itself.

/** A click as the browser or React reports it. */
export interface ClickLike {
  button: number;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

/** Pure: the ordinary left click (or Enter on a link), which this page may answer itself. */
export function isPlainClick(e: ClickLike): boolean {
  return e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
}

/** Pure: a page's address with what is to stand open on it, and where the eye should land. */
export function openAt(path: string, open: Readonly<Record<string, string>>): string {
  return `${path}?${new URLSearchParams(open)}`;
}

/** Pure: what an address asks to stand open; null when it names nothing. */
export function askedOpen(search: string, name: string): string | null {
  return new URLSearchParams(search).get(name) || null;
}
