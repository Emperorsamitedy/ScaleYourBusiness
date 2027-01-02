"use client";

// "Sync now" for a platform the owner signed in to (Google Ads, TikTok Ads,
// Google Business Profile, and Instagram, Facebook and TikTok through the
// posting service), and how it went (TASKS-TEDI 159, 191). The read itself
// is /api/connections/read; a read cut off or already under way goes on there,
// and is said to.

import type { ReactNode } from "react";
import { useState } from "react";
import { useCn, useSaid } from "./useCn";

export function SignInRead({
  provider,
  quiet,
  onRead,
  children,
}: {
  provider:
    | "google_ads"
    | "tiktok_ads"
    | "google_business_reviews"
    | "instagram_service"
    | "facebook_service"
    | "tiktok_service";
  /** Not offered now: it stopped, or something else is being asked. */
  quiet: boolean;
  /** The card is read again: when it was last read, and what went wrong. */
  onRead: () => Promise<void>;
  /** The buttons beside it. */
  children: ReactNode;
}) {
  const { t } = useCn("connections.signInRead");
  const { t: ts } = useCn("connections.settings");
  const said = useSaid();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const read = async () => {
    setBusy(true);
    setNote(t("reading"));
    let how = t("still");
    try {
      const res = await fetch("/api/connections/read", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ provider }),
      });
      const got = (await res.json().catch(() => null)) as {
        state?: unknown;
        error?: unknown;
      } | null;
      if (got?.state === "read") how = t("done");
      else if (got?.state === "failed" || got?.state === "not_connected") how = t("failed");
      else if (typeof got?.error === "string") how = said(got.error);
      if (got !== null) await onRead();
    } catch {
      // The answer didn't come: the read goes on without it.
    }
    setNote(how);
    setBusy(false);
  };

  return (
    <>
      <div className="cn-acts">
        {!quiet && (
          <button type="button" className="ghost" disabled={busy} onClick={() => void read()}>
            {busy ? ts("syncing") : ts("syncNow")}
          </button>
        )}
        {children}
      </div>
      {/* Stopped by that read: the card says why, and there is no button to press again. */}
      {note !== null && !quiet && (
        <p className="cn-note" role="status">
          {note}
        </p>
      )}
    </>
  );
}

/** A platform's list didn't come after signing in: why, and the way on. */
export function PickFailed({
  why,
  again,
}: {
  why: string;
  /** Read the list again; null when only signing in again helps. */
  again: (() => Promise<void>) | null;
}) {
  const { t } = useCn("connections.signInRead");
  const [busy, setBusy] = useState(false);
  return (
    <div role="alert">
      <p className="cn-error">{why}</p>
      {again !== null && (
        <button
          type="button"
          className="prop-btn"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void again().finally(() => setBusy(false));
          }}
        >
          {t("again")}
        </button>
      )}
    </div>
  );
}
