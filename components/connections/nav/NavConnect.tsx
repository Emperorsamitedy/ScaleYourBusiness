"use client";

// The NAV technical user's form (the multi-market spec §E.4, §E.5): proven
// with NAV the moment it's sent, the business's own registered name shown
// back, and one tap to revoke. Nothing typed here is kept in the browser.

import { useState } from "react";

type State =
  | { kind: "idle" }
  | { kind: "sending" }
  | { kind: "connected"; name: string | null; error?: string }
  | { kind: "revoked"; message: string }
  | { kind: "error"; message: string };

export function NavConnect({
  hu,
  saved,
}: {
  hu: boolean;
  /** NAV is connected already, or was until it stopped, and what its last read said. */
  saved: { stopped: boolean; error: string | null } | null;
}) {
  const [state, setState] = useState<State>(
    saved === null
      ? { kind: "idle" }
      : saved.stopped
        ? // It stopped: why, and the form for a new technical user.
          { kind: "error", message: saved.error ?? "" }
        : { kind: "connected", name: null, ...(saved.error !== null && { error: saved.error }) },
  );
  const t = (huText: string, en: string) => (hu ? huText : en);
  const failed = t("Valami hiba történt.", "Something went wrong.");
  const unreachable = t(
    "A szerver nem érhető el. Próbálja újra.",
    "The server couldn't be reached. Try again.",
  );

  async function connect(form: HTMLFormElement) {
    setState({ kind: "sending" });
    const data = new FormData(form);
    const body = Object.fromEntries(
      ["tax_number", "login", "password", "signature_key"].map((k) => [
        k,
        String(data.get(k) ?? ""),
      ]),
    );
    form.reset();
    const res = await fetch("/api/connections/nav", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
    if (res === null) {
      setState({ kind: "error", message: unreachable });
      return;
    }
    const json = (await res.json().catch(() => ({}))) as {
      taxpayer_name?: string | null;
      error?: string;
      error_hu?: string;
    };
    if (res.ok) setState({ kind: "connected", name: json.taxpayer_name ?? null });
    else
      setState({
        kind: "error",
        message: (hu ? json.error_hu : json.error) ?? failed,
      });
  }

  async function revoke(name: string | null) {
    const res = await fetch("/api/connections/nav", { method: "DELETE" }).catch(() => null);
    if (res === null || !res.ok) {
      // Still connected: say it didn't work, never that it was revoked.
      const error = res === null ? unreachable : failed;
      setState(
        saved?.stopped ? { kind: "error", message: error } : { kind: "connected", name, error },
      );
      return;
    }
    const json = (await res.json().catch(() => ({}))) as {
      message_hu?: string;
      message_en?: string;
    };
    setState({ kind: "revoked", message: (hu ? json.message_hu : json.message_en) ?? "" });
  }

  if (state.kind === "connected") {
    return (
      <div role="status">
        <p className="auth-copy">
          {state.name === null ? (
            t("Összekapcsolva.", "Connected.")
          ) : (
            <>
              {t(
                "Összekapcsolva. A NAV szerint ez a vállalkozás:",
                "Connected. NAV knows this business as:",
              )}{" "}
              <b>{state.name}</b>
            </>
          )}
        </p>
        <button type="button" className="next" onClick={() => void revoke(state.name)}>
          {t("Kapcsolat megszüntetése", "Disconnect")}
        </button>
        {state.error !== undefined && (
          <p className="auth-copy" role="alert">
            {state.error}
          </p>
        )}
      </div>
    );
  }
  if (state.kind === "revoked") {
    return (
      <p className="auth-copy" role="status">
        {state.message}
      </p>
    );
  }
  return (
    <form
      className="ops-form"
      autoComplete="off"
      onSubmit={(e) => {
        e.preventDefault();
        void connect(e.currentTarget);
      }}
    >
      <label className="auth-copy">
        {t("Adószám", "Tax number")} <input name="tax_number" required inputMode="numeric" />
      </label>
      <label className="auth-copy">
        {t("Technikai felhasználónév", "Technical user login")} <input name="login" required />
      </label>
      <label className="auth-copy">
        {t("Jelszó", "Password")} <input name="password" type="password" required />
      </label>
      <label className="auth-copy">
        {t("Aláírókulcs", "Signature key")} <input name="signature_key" type="password" required />
      </label>
      <p className="auth-copy">
        {t(
          "A cserekulcsra nincs szükség: a ScaleX soha nem kéri.",
          "The exchange key isn't needed: ScaleX never asks for it.",
        )}
      </p>
      {state.kind === "error" && state.message !== "" && (
        <p className="auth-copy" role="alert">
          {state.message}
        </p>
      )}
      <button type="submit" className="next" disabled={state.kind === "sending"}>
        {state.kind === "sending"
          ? t("Ellenőrzés a NAV-nál…", "Checking with NAV…")
          : t("Kapcsolódás", "Connect")}
      </button>
      {saved?.stopped && (
        <button
          type="button"
          className="ghost"
          disabled={state.kind === "sending"}
          onClick={() => void revoke(null)}
        >
          {t("Kapcsolat megszüntetése", "Disconnect")}
        </button>
      )}
    </form>
  );
}
