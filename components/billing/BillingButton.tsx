"use client";

// One billing action (POST /api/billing): a plan's checkout, the card,
// Watch, cancel, resume. A URL in the answer is followed; otherwise the
// page reloads to show the new state. Payments not switched on say so, and a
// plan this business can't have says why instead of "try again".

import { useState } from "react";
import type { PlanRefusal } from "../../lib/billing/price-book";

/** The answer's own reason where the page has words for it, else "try again". */
export async function refusalWords(
  res: Pick<Response, "json">,
  words: { failed: string; refused?: Readonly<Record<PlanRefusal, string>> },
): Promise<string> {
  const body = (await res.json().catch(() => null)) as { reason?: string } | null;
  const said: Readonly<Record<string, string>> = words.refused ?? {};
  return said[body?.reason ?? ""] ?? words.failed;
}

export function BillingButton({
  action,
  label,
  name,
  extra,
  words,
  className = "ghost",
}: {
  action: "subscribe" | "portal" | "downgrade" | "cancel" | "resume";
  label: string;
  /** What a screen reader says, when the same words stand on several buttons; starts with `label`. */
  name?: string;
  extra?: Record<string, string>;
  words: {
    failed: string;
    notArmed: string;
    /** Why a plan can't be started, by the answer's `reason`. */
    refused?: Readonly<Record<PlanRefusal, string>>;
  };
  className?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function go() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/billing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...extra }),
      });
      if (res.status === 503) return setError(words.notArmed);
      if (!res.ok) return setError(await refusalWords(res, words));
      const body = (await res.json()) as { checkout_url?: string; url?: string };
      const next = body.checkout_url ?? body.url;
      if (next) window.location.assign(next);
      else window.location.reload();
    } catch {
      setError(words.failed);
    } finally {
      setBusy(false);
    }
  }
  return (
    <span className="billing-action">
      <button type="button" className={className} onClick={go} disabled={busy} aria-label={name}>
        {label}
      </button>
      {error && <span role="alert"> {error}</span>}
    </span>
  );
}
