"use client";

// The change card — feature 33, "the assistant acts". Under the reply that
// drafted it: the change in plain words, what is set now beside what it
// would become, and two answers of equal weight, set apart — make the
// change, or open the exact section to change it by hand and see what is
// already there. Nothing is written until the first is pressed; the
// assistant never says "done" before it is (the reply says "drafted").
// Cobalt appears only while the change is genuinely being made.
//
// TASKS-TEDI 126: with the change's own view the card knows whether it leaves
// ScaleX. One that does is pressed on its page, under its exact words; here it
// has only the way there. One that doesn't may be pressed here too, with the
// stamp of what this card shows.
//
// L-3c: the card's frame is the "chat" catalogue; the change's own words
// (summary, values, the screen's name, the button, the result) are built
// on the server and shown as they are (L-4).

import { useState } from "react";
import Link from "next/link";
import { pressable, showHref } from "../../lib/assistant/show";
import type { ShowingView } from "../../lib/assistant/show";
import { useTr } from "../sheet/useTr";
import { InPlaceLink } from "../ui/InPlaceLink";
import type { ShownHere } from "./ShownLine";
import { stillWaits } from "./lex-show-model";
import type { ChangeCardView } from "./chat-view";
import { canConfirm, cardKicker } from "./chat-view";

/** The states a card ends in: only these carry a result to print. */
const FINISHED: ReadonlySet<ChangeCardView["status"]> = new Set(["applied", "queued", "stale"]);

/** The summary as a sentence: one full stop, never two. */
const sentence = (s: string) => (/[.!?”"]$/.test(s) ? s : `${s}.`);

export function ChangeCard({
  card,
  onChanged,
  view = null,
  shows = null,
}: {
  card: ChangeCardView;
  onChanged: (card: ChangeCardView) => void;
  /** The same change as Lex shows it on its page; null for one from before that. */
  view?: ShowingView | null;
  shows?: ShownHere | null;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { tr } = useTr("chat");
  const { tr: show } = useTr("lexShow");
  const waits = view !== null && stillWaits(view);
  // A press nobody answered: the row is being read, and no press is offered meanwhile.
  const checking = view !== null && shows?.checking === view.id;
  const label = view
    ? !checking && !view.leaves && pressable(view) && view.press !== null
      ? show(`press.${view.press}`)
      : null
    : canConfirm(card)
      ? card.confirm
      : null;
  const onShow = waits ? (shows?.onShow ?? null) : null;

  const confirm = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    if (view && shows) {
      const result = await shows.onPress(view.id, view.stamp);
      if (result.kind === "refused") setError(result.words ?? tr("change.failed"));
      setBusy(false);
      return;
    }
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "confirm", change_id: card.id }),
      });
      const j = (await res.json().catch(() => ({}))) as {
        change?: ChangeCardView;
        error?: string;
      };
      if (res.ok && j.change) onChanged(j.change);
      else setError(j.error ?? tr("change.failed"));
    } catch {
      setError(tr("change.unreachable"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="ak-change inset" aria-label={tr("change.aria")}>
      {!checking && (
        <p className="ak-change-k">
          {/* It waits for this press, not in the queue. */}
          {cardKicker(waits ? { ...card, prepare: "direct" } : card, tr)}
        </p>
      )}
      <p className="ak-change-what">{sentence(card.summary)}</p>
      {(card.current !== null || card.proposed !== null) && (
        <dl className="ak-change-vals">
          {card.current !== null && (
            <div>
              <dt>{card.status === "applied" ? tr("change.was") : tr("change.now")}</dt>
              <dd>{card.current}</dd>
            </div>
          )}
          {card.proposed !== null && (
            <div>
              <dt>{card.status === "applied" ? tr("change.now") : tr("change.new")}</dt>
              <dd>
                {card.status === "applied" ? (
                  <span className="marked">{card.proposed}</span>
                ) : (
                  card.proposed
                )}
              </dd>
            </div>
          )}
        </dl>
      )}
      <div className="ak-change-acts">
        {label !== null && (
          <button type="button" className="act" disabled={busy} onClick={() => void confirm()}>
            {label}
          </button>
        )}
        {onShow && view ? (
          <InPlaceLink
            className="act"
            href={showHref(view.place, view.id)}
            onOpen={() => onShow(card.id)}
          >
            {show("showMe")}
          </InPlaceLink>
        ) : (
          <Link className="act" href={card.link}>
            {tr("change.open")}
          </Link>
        )}
      </div>
      {busy && (
        <p className="ak-change-live" role="status">
          <span className="live-dot" aria-hidden="true" /> {tr("change.making")}
        </p>
      )}
      {checking && (
        <p className="ak-change-result" role="status">
          {show("checking")}
        </p>
      )}
      {/* The line above the change already says whether it was made. */}
      {card.result && FINISHED.has(card.status) && (
        <p className="ak-change-result" role="status">
          {card.result}
        </p>
      )}
      {error && (
        <p className="ak-change-result" role="alert">
          <span className="flag drift">{tr("change.notChanged")}</span> {error}
        </p>
      )}
    </section>
  );
}
