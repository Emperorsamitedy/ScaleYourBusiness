"use client";

// The way from a filming list or a video draft into the clip editor: the same
// item always opens the same project, and what is finished there comes back to it.

import { useState } from "react";
import { openEditor } from "../clips/open-editor";
import { useTr } from "../sheet/useTr";

export function EditorWay({
  itemId,
  video,
  busy,
}: {
  itemId: string;
  /** The item is a finished video already: it is edited again, not for the first time. */
  video?: boolean;
  busy: boolean;
}) {
  const { tr } = useTr("content");
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = async () => {
    setOpening(true);
    setError(null);
    const why = await openEditor({ item_id: itemId }, tr);
    // On success the browser is already on its way.
    if (why) {
      setError(why);
      setOpening(false);
    }
  };
  return (
    <div className="ct-editor">
      <button
        type="button"
        className="prop-btn"
        disabled={busy || opening}
        onClick={() => void open()}
      >
        {opening ? tr("editor.opening") : tr(video ? "editor.again" : "editor.open")}
      </button>
      <p className="ct-fine">{tr(video ? "editor.fineAgain" : "editor.fine")}</p>
      {error && (
        <p className="ct-why" role="alert">
          <span className="word alarm">{tr("mediaPanel.refused")}</span> {error}
        </p>
      )}
    </div>
  );
}
