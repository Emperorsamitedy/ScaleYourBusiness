// Bringing a permission's card into sight — TASKS-TEDI 103.

import type { WriteCardId } from "./raise";
import { WRITE_CARDS } from "./raise";

/**
 * When it is being asked for, the card is opened first: its own button,
 * pressed for the person who already pressed one. The consent and the sign-in
 * stay that card's. It is scrolled to a frame later, once the form is on the
 * page: until then the page can be too short to bring the card to the top.
 */
export function showCard(
  { card, open }: { card: WriteCardId; open: boolean },
  page: Pick<Document, "getElementById" | "querySelector"> = document,
  drawn: (then: () => void) => void = requestAnimationFrame,
): void {
  const { grant, title } = WRITE_CARDS[card];
  const button = page.querySelector<HTMLButtonElement>(`[aria-controls="cn-grant-${grant}"]`);
  if (open && button?.getAttribute("aria-expanded") === "false") button.click();
  drawn(() => {
    const heading = page.getElementById(title) ?? page.getElementById("cn-write-start");
    if (heading === null) return;
    heading.tabIndex = -1;
    (heading.closest(".cs") ?? heading).scrollIntoView({ block: "start" });
    heading.focus({ preventScroll: true });
  });
}
