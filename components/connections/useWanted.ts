"use client";

// The platforms the owner's own answers name, and where each stands
// (TASKS-TEDI 140): read from and told to /api/connections/wanted. Where it
// couldn't be read the list is empty, and the page is the plain list it was.

import { useCallback, useState } from "react";
import type { WantedPlatform } from "../../lib/connectors/wanted";

const API = "/api/connections/wanted";

/** Pure: the list out of an answer; null for anything else. */
export function platformsIn(payload: unknown): WantedPlatform[] | null {
  if (typeof payload !== "object" || payload === null || !("platforms" in payload)) return null;
  const { platforms } = payload as { platforms: unknown };
  return Array.isArray(platforms) ? (platforms as WantedPlatform[]) : null;
}

export function useWanted(): {
  /** Null until it was asked for once. */
  wanted: readonly WantedPlatform[] | null;
  /** The weekly summary can go out on WhatsApp here. */
  whatsapp: boolean;
  load: () => Promise<void>;
  /** Says whether one is needed; resolves false when that wasn't kept. */
  say: (id: string, needed: boolean) => Promise<boolean>;
} {
  const [wanted, setWanted] = useState<readonly WantedPlatform[] | null>(null);

  const [whatsapp, setWhatsapp] = useState(false);

  const load = useCallback(async () => {
    let got: WantedPlatform[] | null = null;
    try {
      const res = await fetch(API);
      if (res.ok) {
        const payload = (await res.json()) as { whatsapp?: unknown } | null;
        got = platformsIn(payload);
        setWhatsapp(payload?.whatsapp === true);
      }
    } catch {
      // Said below: what was known stays.
    }
    setWanted((was) => got ?? was ?? []);
  }, []);

  const say = useCallback(async (id: string, needed: boolean) => {
    try {
      const res = await fetch(API, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id, needed }),
      });
      const got = res.ok ? platformsIn(await res.json()) : null;
      if (got === null) return false;
      setWanted(got);
      return true;
    } catch {
      return false;
    }
  }, []);

  return { wanted, whatsapp, load, say };
}
