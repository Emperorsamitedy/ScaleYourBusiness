"use client";

// "Stuck? Show Lex your screen" (task 120), under every connection's steps: a
// picture pasted, dropped or chosen, and in one or two sentences where that is
// and what to press. The words are the guide's own, whichever Lex pointed at
// (lib/connectors/show-lex.ts). The picture is shrunk here, sent once, and
// kept nowhere.

import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import "../../app/connect-lex.css";
import type { ShowLexAnswer, ShowLexReason } from "../../lib/connectors/show-lex-words";
import { isShowLexReason, shrunk } from "../../lib/connectors/show-lex-words";
import type { ConnectGuide, Device } from "./guide";
import { browserHints, deviceOf, isDevice } from "./guide/device";
import { DEVICE_KEY, versionOf } from "./guide/steps";
import type { WalkId } from "./guide-data";
import { bold, useCn } from "./useCn";

/** The device the walk is shown for: the one chosen there, or what the browser says. */
export function deviceHere(): Device | null {
  try {
    const chosen = window.localStorage.getItem(DEVICE_KEY);
    if (isDevice(chosen)) return chosen;
  } catch {
    // Storage blocked: the browser still says.
  }
  return deviceOf(browserHints());
}

/** The picture as it is sent: small, a JPEG, with nothing of the file's own (its place, its camera). */
async function smaller(file: Blob): Promise<Blob | null> {
  try {
    const drawn = await createImageBitmap(file);
    const { width, height } = shrunk(drawn.width, drawn.height);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (ctx === null) return null;
    // A see-through picture would turn black as a JPEG.
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(drawn, 0, 0, width, height);
    drawn.close();
    return await new Promise((done) => canvas.toBlob(done, "image/jpeg", 0.85));
  } catch {
    // Not a picture, or one this browser can't open.
    return null;
  }
}

/** Pure: the guide's own words for where Lex pointed; null when it doesn't have them. */
export function wordsAt(
  guide: ConnectGuide,
  where: Exclude<ShowLexAnswer["where"], string>,
  device: Device | null,
): { name: string; do: ReactNode } | null {
  const found = guide.steps.find((s) => s.id === where.step);
  if (found === undefined) return null;
  const step = versionOf(found, device);
  const other = where.part.of === "do" ? undefined : step[where.part.of]?.[where.part.at];
  return { name: step.name, do: other?.do ?? step.do };
}

type Said = { answer: ShowLexAnswer; device: Device | null } | { reason: ShowLexReason };

/** What Lex says. A key that can be read comes first, whatever else there is to say. */
export function LexSays({ guide, said }: { guide: ConnectGuide; said: Said }) {
  const { t } = useCn("connections.showLex");
  if ("reason" in said) return <p className="cn-error">{t(`reason.${said.reason}`)}</p>;
  const { where, private: seen } = said.answer;
  const at = typeof where === "string" ? null : wordsAt(guide, where, said.device);
  return (
    <>
      {seen && <p className="lxs-private">{t("private")}</p>}
      {at === null ? (
        <p>{t(where === "elsewhere" ? "elsewhere" : "unclear")}</p>
      ) : (
        <p>
          {t.rich("at", { ...bold, step: at.name })} {at.do}
        </p>
      )}
    </>
  );
}

export function ShowLex({
  id,
  guide,
  onStep,
}: {
  id: WalkId;
  /** The steps in the reader's own words. */
  guide: ConnectGuide;
  /** Lex found the reader's step. */
  onStep: (step: string) => void;
}) {
  const { t } = useCn("connections.showLex");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<Said | null>(null);
  const panel = useRef<HTMLDivElement>(null);

  const show = useCallback(
    async (file: Blob) => {
      setBusy(true);
      setSaid(null);
      const device = deviceHere();
      try {
        const picture = await smaller(file);
        if (picture === null) {
          setSaid({ reason: "picture" });
          return;
        }
        const body = new FormData();
        body.set("id", id);
        body.set("device", device ?? "");
        body.set("picture", picture, "screen.jpg");
        const res = await fetch("/api/connections/show-lex", { method: "POST", body });
        const out = (await res.json().catch(() => null)) as
          (ShowLexAnswer & { reason?: unknown }) | null;
        if (!res.ok || out === null) {
          setSaid({ reason: isShowLexReason(out?.reason) ? out.reason : "unavailable" });
          return;
        }
        setSaid({ answer: out, device });
        if (typeof out.where !== "string") onStep(out.where.step);
      } catch {
        setSaid({ reason: "unavailable" });
      } finally {
        setBusy(false);
      }
    },
    [id, onStep],
  );

  // A copied screenshot is pasted anywhere on the page while this is open.
  const latest = useRef(show);
  useEffect(() => {
    latest.current = show;
  }, [show]);
  useEffect(() => {
    if (!open || busy) return;
    const paste = (e: ClipboardEvent) => {
      const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith("image/"));
      if (file === undefined) return;
      e.preventDefault();
      void latest.current(file);
    };
    document.addEventListener("paste", paste);
    return () => document.removeEventListener("paste", paste);
  }, [open, busy]);

  // The walk above may grow or shrink as it turns to the step: the answer stays in sight.
  useEffect(() => {
    if (said !== null) panel.current?.scrollIntoView({ block: "nearest" });
  }, [said]);

  /** Another picture would get the same answer. */
  const over =
    said !== null && "reason" in said && ["too_many", "not_allowed"].includes(said.reason);
  if (!open) {
    return (
      <button type="button" className="ghost quiet lxs-ask" onClick={() => setOpen(true)}>
        {t("ask")}
      </button>
    );
  }
  return (
    <div className="lxs" ref={panel}>
      <div className="lxs-said" role="status">
        {busy ? <p>{t("looking")}</p> : said !== null && <LexSays guide={guide} said={said} />}
      </div>
      {!busy && !over && (
        <>
          <span className="lxs-pick">
            <input
              type="file"
              accept="image/*"
              // The button that opened this is gone: the keyboard goes on from here.
              autoFocus
              aria-label={t(said === null ? "choose" : "another")}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void show(file);
              }}
            />
            <span className="lxs-choose" aria-hidden="true">
              {t(said === null ? "choose" : "another")}
            </span>
            <span className="lxs-or" aria-hidden="true">
              {t("or")}
            </span>
          </span>
          <p className="lxs-note">{t("notKept")}</p>
        </>
      )}
    </div>
  );
}
