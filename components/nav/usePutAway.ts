"use client";

// Putting a "connect this" reminder away for good (TASKS-TEDI item 26), the
// same from the bell and from the fact sheet. The row goes at once; if it
// could not be saved it comes back, since it would have come back anyway.

import { useState } from "react";
import type { ConnectReminder } from "../../lib/connectors/named-tools";
import { useNavRefresh } from "./NavContext";

export function usePutAway(reminders: readonly ConnectReminder[]): {
  shown: ConnectReminder[];
  putAway: (platform: ConnectReminder["platform"]) => Promise<void>;
} {
  const [gone, setGone] = useState<readonly string[]>([]);
  const refresh = useNavRefresh();
  const putAway = async (platform: ConnectReminder["platform"]): Promise<void> => {
    setGone((g) => [...g, platform]);
    const saved = await fetch("/api/nav/reminders", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ platform }),
    })
      .then((res) => res.ok)
      .catch(() => false);
    if (saved) refresh();
    else setGone((g) => g.filter((p) => p !== platform));
  };
  return { shown: reminders.filter((r) => !gone.includes(r.platform)), putAway };
}
