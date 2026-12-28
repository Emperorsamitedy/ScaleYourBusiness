"use client";

// A real screenshot in a walk (task 115): the page as it looks, with the place
// to press ringed in the app's green. The ring is drawn here, over the picture;
// the picture itself is never changed. A press opens it large, where it can be
// moved about.

import { Maximize2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import "../../../app/connect-guide.css";
import { useCn } from "../useCn";
import type { Shot } from "./shots";
import { NARROW, WIDE, largerAt, placed } from "./shots";

const pct = (n: number) => `${Math.round(n * 1e4) / 100}%`;

function Marks({ shot }: { shot: Shot }) {
  return shot.marks.map((m) => (
    <span
      key={m.n}
      className="gs-mark"
      style={
        {
          "--x": pct(m.x),
          "--y": pct(m.y),
          "--r": pct(1 - m.x - m.w),
          "--b": pct(1 - m.y - m.h),
        } as CSSProperties
      }
    >
      {shot.marks.length > 1 ? <span className="gs-n">{m.n}</span> : null}
    </span>
  ));
}

/** Where it lies in the wide frame and in the phone's, as shares of the frame's width. */
function layOut(shot: Shot): CSSProperties {
  const wide = placed(shot, WIDE);
  const narrow = placed(shot, NARROW);
  const at = (n: number) => String(Math.round(n * 1e4) / 1e4);
  return {
    "--ww": at(wide.width),
    "--wl": at(wide.left),
    "--wt": at(wide.top),
    "--nw": at(narrow.width),
    "--nl": at(narrow.left),
    "--nt": at(narrow.top),
    aspectRatio: `${shot.w} / ${shot.h}`,
  } as CSSProperties;
}

export function ShotPicture({
  shot,
  alt,
  words,
}: {
  shot: Shot;
  alt: string;
  /** What to press, said again beside the large picture. */
  words: ReactNode;
}) {
  const { t } = useCn();
  const [large, setLarge] = useState(false);
  return (
    <>
      <button
        type="button"
        className="gs"
        data-wide={largerAt(shot, WIDE)}
        data-narrow={largerAt(shot, NARROW)}
        aria-haspopup="dialog"
        title={t("walk.larger")}
        onClick={() => setLarge(true)}
      >
        <span className="gs-sheet" style={layOut(shot)}>
          {/* A picture of the file's own size: next/image has nothing to add. */}
          <img src={shot.src} width={shot.w} height={shot.h} alt={alt} loading="lazy" />
          <Marks shot={shot} />
        </span>
        <span className="gs-larger">
          <Maximize2 size={16} aria-hidden="true" />
          <span className="sr-only">{t("walk.larger")}</span>
        </span>
      </button>
      {large ? (
        <LargePicture shot={shot} alt={alt} words={words} onClose={() => setLarge(false)} />
      ) : null}
    </>
  );
}

function LargePicture({
  shot,
  alt,
  words,
  onClose,
}: {
  shot: Shot;
  alt: string;
  words: ReactNode;
  onClose: () => void;
}) {
  const { t } = useCn();
  const dialog = useRef<HTMLDialogElement>(null);
  const room = useRef<HTMLDivElement>(null);
  const [first] = shot.marks;

  useEffect(() => {
    const own = dialog.current;
    if (!own) return;
    if (!own.open) own.showModal();
    // Opened at the place to press, where the picture is wider than the screen.
    const view = room.current;
    if (view && first) {
      view.scrollLeft = (first.x + first.w / 2) * view.scrollWidth - view.clientWidth / 2;
      view.scrollTop = (first.y + first.h / 2) * view.scrollHeight - view.clientHeight / 2;
    }
  }, [first]);

  return (
    <dialog
      ref={dialog}
      className="gl"
      aria-label={alt}
      style={
        {
          "--w": `${shot.w}px`,
        } as CSSProperties
      }
      onClose={onClose}
      // The arrows move this picture, not the walk behind it.
      onKeyDown={(e) => e.stopPropagation()}
      // Beside the picture is the dialog itself.
      onClick={(e) => {
        if (e.target === e.currentTarget) e.currentTarget.close();
      }}
    >
      <div className="gl-in">
        <div className="gl-head">
          <p>{words}</p>
          <button type="button" className="gl-close" onClick={() => dialog.current?.close()}>
            <X size={20} aria-hidden="true" />
            <span className="sr-only">{t("walk.close")}</span>
          </button>
        </div>
        <div ref={room} className="gl-room" tabIndex={0} role="group" aria-label={alt}>
          <div className="gl-sheet" style={{ aspectRatio: `${shot.w} / ${shot.h}` }}>
            <img src={shot.src} width={shot.w} height={shot.h} alt={alt} />
            <Marks shot={shot} />
          </div>
        </div>
      </div>
    </dialog>
  );
}
