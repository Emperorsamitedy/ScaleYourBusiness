"use client";

// Phone alerts — idea 53 (I-53.2), on /settings.
//
// Switching on asks the browser for permission from the tap itself (Apple:
// call the subscribe method immediately from the gesture's handler; MDN:
// requestPermission only while handling a gesture), so the service worker
// is registered when the card loads and the tap does nothing before it
// asks. On an iPhone, web push reaches only a Home Screen web app (iOS
// 16.4 or later), so in a Safari tab the card says to add SYB first.
//
// The card never shows an endpoint or a key (the API never returns one):
// a device is its label and two dates.

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import type { AppLocale } from "../../lib/i18n/locales";
import { intlTag } from "../../lib/i18n/locales";
import type { QuietHours } from "../../lib/push/quiet-hours";
import { DEFAULT_QUIET, hasQuiet, hourText, leavesRoom } from "../../lib/push/quiet-hours";
import { useRole } from "../auth/RoleContext";
import { SheetCard } from "../sheet/PageHead";
import { WhyFold } from "../report/WhyFold";
import { useAppLocale } from "../sheet/useTr";
import type { QuietSaved } from "./QuietHoursForm";
import { QuietHoursForm } from "./QuietHoursForm";
import { afterSave, saveQuietHours } from "./quiet-save";

interface Device {
  id: string;
  label: string;
  created_at: string;
  last_sent_at: string | null;
  this_browser: boolean;
}
interface PushView {
  signed_in: boolean;
  configured: boolean;
  public_key: string | null;
  devices: Device[];
  /** The business's quiet hours and the clock they are on; only when signed in. */
  quiet?: QuietHours & { zone: string | null };
}
type Where = "checking" | "ok" | "iphone_tab" | "unsupported" | "denied";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function dayText(iso: string, locale: AppLocale): string {
  const d = new Date(iso);
  if (locale !== "en") {
    return new Intl.DateTimeFormat(intlTag(locale), { day: "numeric", month: "short" }).format(d);
  }
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

function keyBytes(b64url: string): Uint8Array<ArrayBuffer> {
  const b64 = b64url.replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function sameKey(a: ArrayBuffer | null | undefined, b: Uint8Array): boolean {
  if (!a) return false;
  const x = new Uint8Array(a);
  return x.length === b.length && x.every((v, i) => v === b[i]);
}

function whereAmI(): Where {
  const nav = navigator as Navigator & { standalone?: boolean };
  const ios =
    /iPhone|iPad|iPod/.test(nav.userAgent) ||
    (nav.userAgent.includes("Macintosh") && nav.maxTouchPoints > 1);
  const standalone =
    window.matchMedia("(display-mode: standalone)").matches || nav.standalone === true;
  if (ios && !standalone) return "iphone_tab";
  if (
    !("serviceWorker" in navigator) ||
    !("PushManager" in window) ||
    !("Notification" in window)
  ) {
    return "unsupported";
  }
  return Notification.permission === "denied" ? "denied" : "ok";
}

export function PhoneAlertsCard() {
  const t = useTranslations("watch.alerts");
  const locale = useAppLocale();
  const [view, setView] = useState<PushView | null>(null);
  const [where, setWhere] = useState<Where>("checking");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const role = useRole();
  /** What was just chosen, until the server's own answer replaces it. */
  const [chosen, setChosen] = useState<QuietHours | null>(null);
  const [saved, setSaved] = useState<QuietSaved>("idle");
  const [saveError, setSaveError] = useState<string | null>(null);
  const saves = useRef({ latest: 0, line: Promise.resolve() });

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/push");
      setView(res.ok ? ((await res.json()) as PushView) : null);
    } catch {
      setView(null);
    }
  }, []);

  useEffect(() => {
    void load();
    setWhere(whereAmI());
  }, [load]);

  // Registered ahead of the tap, so the tap's first await is the permission prompt.
  useEffect(() => {
    if (where === "ok" && view?.configured) {
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => undefined);
    }
  }, [where, view?.configured]);

  const post = async (body: Record<string, unknown>) => {
    const res = await fetch("/api/push", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { ok: res.ok, status: res.status, json };
  };

  /** Why the server refused, in the reader's words: its own sentence is in English. */
  const refusal = (status: number, action: "alerts.subscribe" | "alerts.remove_device"): string =>
    status === 401
      ? t("quiet.why.signIn")
      : ((status === 403 ? role.why(action) : null) ?? t("ourSide"));

  const switchOn = async () => {
    if (!view?.public_key) return;
    setNote(null);
    const permission = await Notification.requestPermission();
    if (permission !== "granted") {
      setWhere(permission === "denied" ? "denied" : "ok");
      setNote(t("noPermission"));
      return;
    }
    setBusy(true);
    try {
      const key = keyBytes(view.public_key);
      const reg = await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      // A subscription made under an earlier key can't take this server's alerts.
      if (sub && !sameKey(sub.options.applicationServerKey, key)) {
        await sub.unsubscribe();
        sub = null;
      }
      sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      const { ok, status } = await post({
        action: "subscribe",
        subscription: sub.toJSON(),
        time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      });
      setNote(
        ok
          ? t("switchedOn")
          : status === 422
            ? t("refused")
            : t("notSwitchedOn", { error: refusal(status, "alerts.subscribe") }),
      );
    } catch {
      setNote(t("refused"));
    } finally {
      setBusy(false);
      await load();
    }
  };

  /**
   * Saved at once. Choices made quickly go one after the other, so the last
   * one is what the server keeps; one already overtaken is not sent. When it
   * isn't saved, the card goes back to the hours that are really in force;
   * when nobody can say, or the other time has to change first
   * (./quiet-save), it keeps the choice and says so.
   */
  const saveQuiet = (next: QuietHours) => {
    const mine = ++saves.current.latest;
    const overtaken = () => mine !== saves.current.latest;
    setChosen(next);
    setSaved("saving");
    setSaveError(null);
    saves.current.line = saves.current.line.then(async () => {
      if (overtaken()) return;
      const answer = await saveQuietHours(
        next,
        async (hours) => (await post({ action: "quiet_hours", ...hours })).status,
        async () => {
          const res = await fetch("/api/push");
          return res.ok ? (((await res.json()) as PushView).quiet ?? null) : null;
        },
      );
      const after = afterSave(next, answer);
      if (after.inForce) {
        const { from, until } = after.inForce;
        setView((v) => (v?.quiet ? { ...v, quiet: { ...v.quiet, from, until } } : v));
      }
      if (overtaken()) return;
      setChosen(after.chosen);
      setSaved(answer.state);
      if (answer.state === "failed") {
        setSaveError(answer.why === "ourSide" ? t("ourSide") : t(`quiet.why.${answer.why}`));
      }
    });
  };

  const remove = async (d: Device) => {
    setBusy(true);
    setNote(null);
    const { ok: done, status } = await post({ action: "remove", id: d.id });
    // Not found: it was already removed, on another screen perhaps.
    const ok = done || status === 404;
    if (ok && d.this_browser && "serviceWorker" in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      await (await reg?.pushManager.getSubscription())?.unsubscribe();
    }
    setNote(
      ok
        ? t("removed", { device: d.label })
        : t("notRemoved", { error: refusal(status, "alerts.remove_device") }),
    );
    setBusy(false);
    await load();
  };

  const test = async () => {
    setBusy(true);
    setNote(null);
    const { ok, status, json } = await post({ action: "test" });
    const results = (json.results ?? []) as {
      label: string;
      result: "sent" | "gone" | "failed";
    }[];
    setNote(
      ok
        ? t("tested", {
            results: results.map((r) => `${r.label}, ${t(`result.${r.result}`)}`).join("; "),
          })
        : t("notTested", {
            error: status === 409 ? t("noDevice") : refusal(status, "alerts.subscribe"),
          }),
    );
    setBusy(false);
    await load();
  };

  if (!view) return null;
  const mine = view.devices.some((d) => d.this_browser);
  const status = !view.signed_in
    ? t("status.signIn")
    : !view.configured
      ? t("status.noKeys")
      : where === "iphone_tab"
        ? t("status.iphoneTab", { version: "16.4" })
        : where === "unsupported"
          ? t("status.unsupported")
          : where === "denied"
            ? t("status.denied")
            : mine
              ? t("status.on")
              : null;
  const canSwitch = view.signed_in && view.configured && where === "ok" && !mine;

  const inForce = view.quiet ?? DEFAULT_QUIET;
  const quiet = chosen ?? inForce;
  // A half-made pair is only in the lists: the sentence keeps to the hours that hold.
  const told = leavesRoom(quiet) ? quiet : inForce;

  return (
    <SheetCard title={t("label")}>
      <p className="wt-why">
        {hasQuiet(told)
          ? t("lede", { from: hourText(told.from), to: hourText(told.until) })
          : t("ledeAnyHour")}
      </p>
      {status && <p className="wt-why">{status}</p>}
      {canSwitch && (
        <p className="wt-why">
          <button type="button" className="act" disabled={busy} onClick={() => void switchOn()}>
            {t("switchOn")} <span aria-hidden="true">→</span>
          </button>
        </p>
      )}
      {view.devices.length > 0 && (
        <ul className="wt-devices">
          {view.devices.map((d) => (
            <li key={d.id}>
              <span>
                <b>{d.label}</b>
                {d.this_browser ? ` · ${t("thisDevice")}` : ""} ·{" "}
                {t("onSince", { date: dayText(d.created_at, locale) })}
                {d.last_sent_at
                  ? ` · ${t("lastAlert", { date: dayText(d.last_sent_at, locale) })}`
                  : ""}
              </span>
              <button type="button" className="act" disabled={busy} onClick={() => void remove(d)}>
                {t("remove")}
              </button>
            </li>
          ))}
        </ul>
      )}
      {view.signed_in && view.configured && view.devices.length > 0 && (
        <p className="wt-why">
          <button type="button" className="act" disabled={busy} onClick={() => void test()}>
            {t("test")} <span aria-hidden="true">→</span>
          </button>
        </p>
      )}
      {note && (
        <p className="wt-why" role="status">
          {note}
        </p>
      )}
      {view.configured && view.quiet && (
        <QuietHoursForm
          quiet={quiet}
          zone={view.quiet.zone}
          locale={locale}
          refusal={role.why("alerts.quiet_hours")}
          saved={saved}
          error={saveError}
          onChange={saveQuiet}
        />
      )}
      <WhyFold className="wt-fold">{t("how")}</WhyFold>
    </SheetCard>
  );
}
