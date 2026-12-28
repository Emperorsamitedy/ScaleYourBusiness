"use client";

// Connecting a till or a shop with one button (TASKS-TEDI 120,
// specs/one-button-connect-v1.md): the button, what ScaleX will read, what it
// never does. It stands on the card of a platform ScaleX is set up for; the
// key the owner makes themselves, as it always was, is folded under it, and is
// all there is everywhere else.

import type { ReactNode } from "react";
import { useEffect, useId, useRef, useState } from "react";
import "../../app/one-button.css";
import type {
  OneButtonOffer,
  OneButtonPlatform,
  OneButtonResult,
} from "../../lib/connectors/oauth/platforms";
import { ONE_BUTTON_KEYS, readOneButtonReturn } from "../../lib/connectors/oauth/platforms";
import { Fold } from "../sheet/Fold";
import type { CnTr } from "./words";
import { useCn } from "./useCn";

/** How a press ended, in one sentence; null when the connection itself says it. */
export function oneButtonSaid(t: CnTr, came: OneButtonResult, label: string): string | null {
  if (came.kind === "failed") return t(`oneButton.reason.${came.reason}`, { label });
  return came.kind === "cancelled" ? t("oneButton.cancelled", { label }) : null;
}

/**
 * What the address says of a press that just came back: read once as the page
 * opens, and cleared. `then` runs once the screen has its connections.
 */
export function useOneButtonReturn(
  ready: boolean,
  then: (came: OneButtonResult) => void,
): OneButtonResult | null {
  const [came, setCame] = useState<OneButtonResult | null>(null);
  const told = useRef(false);
  useEffect(() => {
    const back = readOneButtonReturn(window.location.search);
    if (back === null) return;
    const url = new URL(window.location.href);
    for (const key of ONE_BUTTON_KEYS) url.searchParams.delete(key);
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    setCame(back);
  }, []);
  useEffect(() => {
    if (came === null || !ready || told.current) return;
    told.current = true;
    then(came);
  }, [came, ready, then]);
  return came;
}

export function OneButton({
  platform,
  label,
  offer,
  came,
  keyOpen,
  children,
}: {
  platform: OneButtonPlatform;
  /** The platform's own name. */
  label: string;
  /** Null where ScaleX's side isn't set up: then only the key's way is shown. */
  offer: OneButtonOffer | null;
  /** How the last press ended, when it just came back. */
  came: OneButtonResult | null;
  /** A key was in use and has to be replaced: its form is the way there. */
  keyOpen: boolean;
  /** The key's way; null where the platform has none ScaleX could take. */
  children: ReactNode;
}) {
  const { t } = useCn();
  const fieldId = useId();
  const box = useRef<HTMLDivElement>(null);
  const [leaving, setLeaving] = useState(false);
  const back = came?.platform === platform ? came : null;
  const said = back === null ? null : oneButtonSaid(t, back, label);

  useEffect(() => {
    // Back from the platform with the browser's own button: the page is as it was left.
    const shown = () => setLeaving(false);
    window.addEventListener("pageshow", shown);
    return () => window.removeEventListener("pageshow", shown);
  }, []);
  // Back from the platform the page opens at its top: this is what the reader came for.
  useEffect(() => {
    if (said !== null) box.current?.scrollIntoView({ block: "center" });
  }, [said]);

  const line = said !== null && (
    <p role="status" className={back?.kind === "failed" ? "cn-error" : "ob-line"}>
      {said}
    </p>
  );
  if (offer === null) {
    return (
      <>
        {line && (
          <div className="ob" ref={box}>
            {line}
          </div>
        )}
        {children}
      </>
    );
  }
  return (
    <>
      <div className="ob" ref={box}>
        {line}
        <form
          className="ob-form"
          method="post"
          action={offer.start}
          onSubmit={() => setLeaving(true)}
        >
          {offer.asks_address && (
            <label className="cn-field" htmlFor={fieldId}>
              <span className="cn-field-label">{t("oneButton.address")}</span>
              <input
                id={fieldId}
                className="cn-input"
                name="address"
                type="text"
                inputMode="url"
                autoComplete="url"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={300}
                placeholder={t("oneButton.addressExample")}
                required
              />
            </label>
          )}
          <button type="submit" className="next" disabled={leaving}>
            {leaving ? t("oneButton.opening", { label }) : t("connect.button", { label })}
          </button>
        </form>
        <p className="ob-line">
          {t(offer.asks_address ? "oneButton.howOwnSite" : "oneButton.how", { label })}
        </p>
        <dl className="ob-facts">
          <dt>{t("oneButton.reads")}</dt>
          <dd>{t(`oneButton.read.${platform}`)}</dd>
          <dt>{t("oneButton.never")}</dt>
          <dd>{t("oneButton.neverLine")}</dd>
        </dl>
      </div>
      {children !== null && (
        <Fold summary={t("oneButton.key")} className="ob-key" open={keyOpen}>
          {children}
        </Fold>
      )}
    </>
  );
}
