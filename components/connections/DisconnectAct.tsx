"use client";

// Disconnect, asked once before it is done (TASKS-TEDI 159): what stops, then
// "Yes, disconnect" or "Keep it". For the cards whose access goes at once.

import { useCallback, useRef, useState } from "react";
import { useCn } from "./useCn";

export function DisconnectAct({
  stops,
  busy,
  onDisconnect,
  asked = false,
}: {
  /** What ends with it, in a line. */
  stops: string;
  busy: boolean;
  onDisconnect: () => void;
  /** Whether it opens at the question. */
  asked?: boolean;
}) {
  const { t } = useCn("connections.settings");
  const { t: tw } = useCn("connections.write");
  const [asking, setAsking] = useState(asked);
  // The button that was pressed goes: the keyboard goes on from the one in its place.
  const acted = useRef(false);
  const keep = useCallback((el: HTMLButtonElement | null) => {
    if (acted.current) el?.focus({ preventScroll: true });
  }, []);
  const ask = (on: boolean) => {
    acted.current = true;
    setAsking(on);
  };
  if (!asking) {
    return (
      <button type="button" className="ghost" disabled={busy} ref={keep} onClick={() => ask(true)}>
        {t("disconnect")}
      </button>
    );
  }
  return (
    <>
      <span className="cn-confirm" role="status">
        {stops}
      </span>
      <button type="button" className="ghost" disabled={busy} onClick={onDisconnect}>
        {busy ? tw("disconnecting") : t("yesDisconnect")}
      </button>
      <button type="button" className="ghost" disabled={busy} ref={keep} onClick={() => ask(false)}>
        {t("keepIt")}
      </button>
    </>
  );
}
