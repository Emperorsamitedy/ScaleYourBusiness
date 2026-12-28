"use client";

// One thing Lex shows, as it stands in the conversation (TASKS-TEDI 126): a
// follow-up drafted, an order written, a post ready. While it waits it is
// here too, with the way back to its place on the page; the press is only
// there, under the exact words that would leave. The conversation never
// offers a press for something it doesn't show.

import { showHref } from "../../lib/assistant/show";
import type { ShowingView } from "../../lib/assistant/show";
import { useTr } from "../sheet/useTr";
import { InPlaceLink } from "../ui/InPlaceLink";
import { stillWaits } from "./lex-show-model";
import type { PressResult } from "./lex-show-model";

/** What a turn needs to draw what Lex shows under it, handed down by the screen it is on. */
export interface ShownHere {
  showing: readonly ShowingView[];
  /** The one whose press got no answer yet, while its row is being read. */
  checking: string | null;
  /** Goes to the place; null where there is no page to show it on. */
  onShow: ((changeId: string) => void) | null;
  onPress: (changeId: string, seen: string) => Promise<PressResult>;
}

export function ShownLine({
  view,
  onShow,
  said,
}: {
  view: ShowingView;
  onShow: ShownHere["onShow"];
  /** The reply it stands under: what it says already isn't said again. */
  said: string;
}) {
  const { tr } = useTr("lexShow");
  const waits = stillWaits(view);
  const line = waits ? view.line : (view.said ?? view.line);
  const show = onShow && (
    <div className="ak-change-acts">
      <InPlaceLink
        className="act"
        href={showHref(view.place, view.id)}
        onOpen={() => onShow(view.id)}
      >
        {tr("showMe")}
      </InPlaceLink>
    </div>
  );
  if (!waits && said.includes(line)) return show;
  return (
    <section className="ak-change inset" aria-label={line}>
      {waits && <p className="ak-change-k">{tr("waiting")}</p>}
      <p className="ak-change-what">{line}</p>
      {show}
    </section>
  );
}
