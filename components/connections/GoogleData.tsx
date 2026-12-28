"use client";

// Google Analytics and Search Console with one sign-in (task 120): the button,
// then "which website is yours?", then both are connected. It stands on either
// of the two cards. The key file, as it always was, is folded under it, and is
// all there is where ScaleX's Google app isn't set up.

import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import "../../app/connect-google.css";
import type { GoogleDataFinished, GoogleDataPick } from "../../lib/connectors/oauth-google/login";
import type { GoogleDataReturn } from "../../lib/connectors/oauth-google/reasons";
import { isGoogleDataReason, returnFrom } from "../../lib/connectors/oauth-google/reasons";
import type { Website } from "../../lib/connectors/oauth-google/websites";
import { Fold } from "../sheet/Fold";
import { Refusal } from "./Refusal";
import { useCn } from "./useCn";

export type GoogleDataCard = "ga4" | "search_console";

/** One of the two that Google had and that didn't connect: why, as the server said it. */
export type GoogleDataFailed = GoogleDataFinished["failed"][number];

const PATH = "/api/connections/google-data";
const NAME: Readonly<Record<GoogleDataCard, string>> = {
  ga4: "Google Analytics",
  search_console: "Search Console",
};
const other = (card: GoogleDataCard): GoogleDataCard => (card === "ga4" ? "search_console" : "ga4");

/** Whether a card is one of the two. */
export const isGoogleDataCard = (id: string): id is GoogleDataCard => Object.hasOwn(NAME, id);

/** The card a sign-in that just came back belongs to, or null. */
export const googleDataCardIn = (search: string): GoogleDataCard | null =>
  returnFrom(search)?.at ?? null;

function clearReturn(): void {
  const url = new URL(window.location.href);
  for (const key of ["google_data", "at", "reason"]) url.searchParams.delete(key);
  window.history.replaceState(null, "", url.pathname + url.search + url.hash);
}

function GoogleG() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  );
}

/** The button that leaves for Google. A form, so it works before anything else on the page does. */
function SignIn({ at, quiet = false }: { at: GoogleDataCard; quiet?: boolean }) {
  const { t } = useCn("connections.googleData");
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    // Back from Google with the browser's own button: the page is as it was left.
    const shown = () => setLeaving(false);
    window.addEventListener("pageshow", shown);
    return () => window.removeEventListener("pageshow", shown);
  }, []);
  return (
    <form method="post" action={`${PATH}/start`} onSubmit={() => setLeaving(true)}>
      <input type="hidden" name="at" value={at} />
      <button type="submit" className={quiet ? "ghost" : "ghost gdt-google"} disabled={leaving}>
        {!quiet && <GoogleG />}
        {leaving ? t("opening") : quiet ? t("again") : t("button")}
      </button>
    </form>
  );
}

/** What connects with a website, in plain words. */
function gives(w: Website): "both" | "visitors" | "searches" {
  if (w.property_id !== null && w.site_url !== null) return "both";
  return w.property_id !== null ? "visitors" : "searches";
}

/** "Which website is yours?", with the likeliest chosen already. */
export function WebsitePick({
  at,
  pick,
  busy,
  onChoose,
  onForget,
}: {
  at: GoogleDataCard;
  pick: GoogleDataPick;
  busy: boolean;
  onChoose: (id: string) => void;
  onForget: () => void;
}) {
  const { t } = useCn("connections.googleData");
  const titleId = useId();
  const [chosen, setChosen] = useState(pick.chosen);
  const missing = pick.left_out[0] ?? pick.unread[0];
  if (pick.websites.length === 0) {
    return (
      <>
        <p className="gdt-title" tabIndex={-1}>
          {t("none.title")}
        </p>
        <p className="gdt-line">{t("none.line")}</p>
        <div className="cn-acts">
          <SignIn at={at} />
          <button type="button" className="ghost quiet" disabled={busy} onClick={onForget}>
            {t("notNow")}
          </button>
        </div>
      </>
    );
  }
  return (
    <>
      <p className="gdt-title" id={titleId} tabIndex={-1}>
        {t("which")}
      </p>
      <ul className="cn-pick gdt-pick" role="radiogroup" aria-labelledby={titleId}>
        {pick.websites.map((w) => (
          <li key={w.id}>
            <label className="cn-pick-row">
              <input
                type="radio"
                name={titleId}
                value={w.id}
                checked={chosen === w.id}
                disabled={busy}
                onChange={() => setChosen(w.id)}
              />
              <span className="cn-pick-name">{w.name}</span>
              <span className="gdt-meta">
                {w.property_name !== null && <span>{w.property_name}</span>}
                <span>{t(`gives.${gives(w)}`)}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      {missing !== undefined && (
        <div className="gdt-missing">
          <p className="gdt-line">
            {t(pick.left_out.length > 0 ? "leftOut" : "unread", {
              label: NAME[missing],
              other: NAME[other(missing)],
            })}
          </p>
          <SignIn at={at} quiet />
        </div>
      )}
      <div className="cn-acts">
        <button
          type="button"
          className="next"
          disabled={busy || chosen === null}
          onClick={() => chosen !== null && onChoose(chosen)}
        >
          {busy ? t("connecting") : t("connect")}
        </button>
        <button type="button" className="ghost quiet" disabled={busy} onClick={onForget}>
          {t("notNow")}
        </button>
      </div>
    </>
  );
}

interface View {
  configured: boolean;
  pick: GoogleDataPick | null;
  reason: string | null;
}

export function GoogleData({
  at,
  keyOpen,
  failed,
  onConnected,
  children,
}: {
  at: GoogleDataCard;
  /** A key file was in use and has to be replaced: its form is the way there. */
  keyOpen: boolean;
  /** This one was in the last sign-in and didn't connect. */
  failed: GoogleDataFailed | null;
  onConnected: (
    made: GoogleDataFinished["connected"],
    failed: GoogleDataFailed | null,
  ) => Promise<void>;
  /** The key-file way. */
  children: ReactNode;
}) {
  const { t } = useCn("connections.googleData");
  const { t: tc } = useCn();
  const box = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View | null>(null);
  const [came, setCame] = useState<GoogleDataReturn | null>(null);
  const [busy, setBusy] = useState(false);
  /** One line: what came of the sign-in; null when there is nothing to say. */
  const [line, setLine] = useState<{ text: string; wrong: boolean } | null>(null);
  const [refused, setRefused] = useState(failed);

  const reasonLine = useCallback(
    (reason: string | null | undefined) => ({
      text: t(isGoogleDataReason(reason) ? `reason.${reason}` : "reason.generic"),
      wrong: true,
    }),
    [t],
  );

  const read = useCallback(async () => {
    try {
      const res = await fetch(PATH);
      const next = res.ok ? ((await res.json()) as View) : null;
      setView(next ?? { configured: false, pick: null, reason: null });
      if (next?.reason) setLine(reasonLine(next.reason));
    } catch {
      // The key file still works without it.
      setView({ configured: false, pick: null, reason: null });
    }
  }, [reasonLine]);

  useEffect(() => {
    const back = returnFrom(window.location.search);
    if (back !== null) {
      clearReturn();
      setCame(back);
      if (back.kind === "cancelled") setLine({ text: t("cancelled"), wrong: false });
      if (back.kind === "error") setLine(reasonLine(back.reason));
    }
    void read();
    // Once: the address is read as the page opens, and cleared.
  }, []);

  // Back from Google the page opens at its top: this is what the reader came for.
  const settled = view !== null;
  useEffect(() => {
    if (came === null || !settled) return;
    box.current?.scrollIntoView({ block: "center" });
    box.current?.querySelector<HTMLElement>(".gdt-title")?.focus({ preventScroll: true });
  }, [came, settled]);

  const choose = async (website: string) => {
    setBusy(true);
    setLine(null);
    setRefused(null);
    try {
      const res = await fetch(`${PATH}/finish`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ website }),
      });
      const out = (await res.json().catch(() => null)) as
        (Partial<GoogleDataFinished> & { reason?: string }) | null;
      const made = out?.connected ?? [];
      const left = out?.failed?.[0] ?? null;
      if (made.length > 0) {
        await onConnected(made, left);
        return;
      }
      if (left !== null) setRefused(left);
      else setLine(reasonLine(out?.reason));
      setView({ configured: true, pick: null, reason: null });
    } catch {
      setLine({ text: tc("unreachable"), wrong: true });
    } finally {
      setBusy(false);
    }
  };

  const forget = async () => {
    setBusy(true);
    try {
      await fetch(PATH, { method: "DELETE" });
    } catch {
      // It ends by itself ten minutes after the sign-in.
    }
    setLine(null);
    setView({ configured: true, pick: null, reason: null });
    setBusy(false);
  };

  if (view === null) return <div className="gdt-wait" aria-busy="true" />;
  if (!view.configured) return children;

  return (
    <>
      <div className="gdt" ref={box}>
        <div role="status">
          {line !== null && <p className={line.wrong ? "cn-error" : "gdt-line"}>{line.text}</p>}
        </div>
        {refused !== null && (
          <Refusal
            id={null}
            platform={NAME[refused.provider]}
            text={refused.error}
            onStep={() => undefined}
          />
        )}
        {view.pick !== null ? (
          <WebsitePick
            at={at}
            pick={view.pick}
            busy={busy}
            onChoose={(id) => void choose(id)}
            onForget={() => void forget()}
          />
        ) : (
          <>
            <p className="cn-gain">{t("gives.title")}</p>
            <SignIn at={at} />
            <p className="gdt-line">{t("only")}</p>
          </>
        )}
      </div>
      {view.pick === null && (
        <Fold summary={t("keyFile")} className="gdt-key" open={keyOpen}>
          {children}
        </Fold>
      )}
    </>
  );
}
