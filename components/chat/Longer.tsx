"use client";

// "Longer version" beside "Do it with Lex" (TASKS-TEDI 109): Lex answers in
// a sentence or two, and this asks for the whole answer in the owner's own
// name, as a message they can see (lib/chat/longer reads it).

import { useTr } from "../sheet/useTr";
import { offersLonger } from "./chat-view";
import type { Chat } from "./useChat";

export function Longer({ chat }: { chat: Chat }) {
  const { tr } = useTr("chat");
  const s = chat.state;
  if (s.phase !== "ready" || s.busy || !offersLonger(s.turns, tr("longer"))) return null;
  return (
    <button
      type="button"
      className="lxi-link"
      onClick={() => void chat.ask(tr("longer"), tr("sendFailed"))}
    >
      {tr("longer")}
    </button>
  );
}
