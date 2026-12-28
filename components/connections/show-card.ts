// Bringing a platform's permission into sight, in its own row (TASKS-TEDI 103, 142).

import type { WriteCardId } from "./raise";
import { WRITE_CARDS } from "./raise";

type Page = Pick<Document, "getElementById" | "querySelector">;

/** Pure of the page's layout: whether the card is drawn, so there is something to go to. */
export const cardDrawn = (card: WriteCardId, page: Page = document): boolean =>
  page.getElementById(WRITE_CARDS[card].title) !== null;

/**
 * Its form is opened by its own button, pressed for the person who already
 * pressed one. The consent and the sign-in stay that card's. One already open
 * is never closed.
 */
export function openForm(card: WriteCardId, page: Page = document): void {
  const button = page.querySelector<HTMLButtonElement>(
    `[aria-controls="cn-grant-${WRITE_CARDS[card].grant}"]`,
  );
  if (button?.getAttribute("aria-expanded") === "false") button.click();
}

/**
 * When it is being asked for, its form is opened first. It is scrolled to a
 * frame later, once the form is on the page: until then the page can be too
 * short to bring the card to the top.
 */
export function showCard(
  { card, open }: { card: WriteCardId; open: boolean },
  page: Page = document,
  drawn: (then: () => void) => void = requestAnimationFrame,
): void {
  if (open) openForm(card, page);
  drawn(() => {
    const heading = page.getElementById(WRITE_CARDS[card].title);
    if (heading === null) return;
    heading.tabIndex = -1;
    (heading.closest(".cn-change") ?? heading).scrollIntoView({ block: "start" });
    heading.focus({ preventScroll: true });
  });
}
