// The change of language, seen: the screen as it was and the screen in the
// other language cross-fade, and nothing moves (TASKS-TEDI 134). The browser
// holds a picture of the old screen until the new words stand, so there is no
// empty moment between them (the View Transitions API; its timing is in
// app/lang-toggle.css). Under reduced motion, in a hidden tab, or where the
// browser has no such thing, the words simply change.

/** Pure: whether this change is shown as a fade. */
export function fades(can: { supported: boolean; reduced: boolean; hidden: boolean }): boolean {
  return can.supported && !can.reduced && !can.hidden;
}

/** Change the words with `swap`, inside a cross-fade where one is wanted. `swap` always runs, once, after the caller. */
export function crossFade(swap: () => void | Promise<void>): void {
  const root = document.documentElement;
  const wanted = fades({
    supported: typeof document.startViewTransition === "function",
    reduced: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    hidden: document.hidden,
  });
  if (!wanted) {
    // As with the fade, after the caller has finished: a swap that React has to
    // draw at once cannot be drawn from inside one of its own effects.
    queueMicrotask(() => void swap());
    return;
  }
  root.classList.add("words-fade");
  const fade = document.startViewTransition(swap);
  // A newer change skips this one's fade; its words have still been written.
  fade.ready.catch(() => undefined);
  fade.finished.catch(() => undefined).finally(() => root.classList.remove("words-fade"));
}
