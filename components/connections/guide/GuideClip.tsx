"use client";

// A small browser window in which a pointer goes to the named button and presses
// it (TASKS-MARKETING G-1). Drawn in code and moved by CSS alone
// (app/connect-guide.css); this only says when it is in view, and starts it again
// on a press. A screen reader hears the label and nothing inside.

import { Check, Copy, File, Folder, MousePointer2, RotateCcw, Smartphone } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import "../../../app/connect-guide.css";
import { boxText } from "./scene";
import type { DoneBox, Scene, SceneAction, SceneRow } from "./types";

/** What the pointer presses: the ring and the pointer sit on it, so they follow it wherever it wraps. */
function Spot({
  className,
  on,
  children,
}: {
  className: string;
  on: boolean;
  children?: ReactNode;
}) {
  return (
    <span className={on ? `${className} gc-spot` : className}>
      {children}
      {on ? (
        <>
          <span className="gc-ring" />
          <MousePointer2 className="gc-pointer" size={20} strokeWidth={1.5} />
        </>
      ) : null}
    </span>
  );
}

/** The keys pressed together, as they stand on the keyboard. */
function Keys({ keys, on }: { keys: readonly string[]; on: boolean }) {
  return (
    <Spot className="gc-keys" on={on}>
      {keys.map((k, i) => (
        <span key={i} className="gc-key">
          {k}
        </span>
      ))}
    </Spot>
  );
}

function CopySpot({ keys }: { keys: readonly string[] | undefined }) {
  if (keys !== undefined) return <Keys keys={keys} on />;
  return (
    <Spot className="gc-copy" on>
      <Copy className="gc-before" size={14} />
      <Check className="gc-after" size={15} />
    </Spot>
  );
}

function Row({ row, action }: { row: SceneRow; action: SceneAction }) {
  const on = row.target === true;
  const copies = on && action === "copy";

  switch (row.kind) {
    case "menu":
      return (
        <Spot className="gc-menu" on={on}>
          <span className="gc-menu-name">{row.text}</span>
          {on && action === "choose" ? <Check className="gc-after" size={15} /> : null}
        </Spot>
      );
    case "file":
      return (
        <Spot className="gc-menu" on={on}>
          <File className="gc-icon" size={14} />
          <span className="gc-cut">{row.text}</span>
        </Spot>
      );
    case "button":
      return (
        <span className="gc-line">
          <Spot className="gc-button" on={on}>
            {row.text}
          </Spot>
          {on && action === "open_file" ? (
            <span className="gc-file gc-after">
              <File size={14} />
              <span className="gc-cut">{boxText(row, action)}</span>
            </span>
          ) : null}
        </span>
      );
    case "toggle":
      return (
        <span className="gc-line gc-line-apart">
          <span>{row.text}</span>
          <Spot className="gc-switch" on={on}>
            <span className="gc-knob" />
          </Spot>
        </span>
      );
    case "field":
    case "key": {
      const filled = on && !copies;
      return (
        <span className="gc-field">
          <span className="gc-field-name">{row.text}</span>
          <span className="gc-line">
            <Spot className="gc-box" on={filled}>
              <span
                className={filled ? `gc-cut gc-${action === "type" ? "typed" : "after"}` : "gc-cut"}
              >
                {boxText(row, action)}
              </span>
            </Spot>
            {copies ? <CopySpot keys={row.keys} /> : null}
            {filled && row.keys !== undefined ? <Keys keys={row.keys} on={false} /> : null}
          </span>
        </span>
      );
    }
    case "text":
      return (
        <span className="gc-line">
          <span className="gc-text">{row.text}</span>
          {copies ? <CopySpot keys={row.keys} /> : null}
        </span>
      );
  }
}

/** The window every picture is drawn in: named once, played in view, played again on a press. */
function Window({
  label,
  from,
  bar,
  children,
}: {
  label: string;
  /** The side the pointer comes from. */
  from: "above" | "below";
  bar: ReactNode;
  children: ReactNode;
}) {
  const frame = useRef<HTMLButtonElement>(null);
  const [inView, setInView] = useState(false);
  const [round, setRound] = useState(0);

  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    // Out of view it holds where it is, so nobody arrives at a clip that has already finished.
    const watch = new IntersectionObserver(
      (entries) => setInView(entries.some((e) => e.isIntersecting)),
      { threshold: 0.5 },
    );
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  return (
    <button
      ref={frame}
      type="button"
      className="gc"
      aria-label={label}
      data-play={inView ? "on" : "wait"}
      data-from={from}
      onClick={() => setRound((n) => n + 1)}
    >
      <span key={round} className="gc-window" aria-hidden="true">
        <span className="gc-bar">
          {bar}
          <RotateCcw className="gc-again" size={13} />
        </span>
        <span className="gc-page">{children}</span>
      </span>
    </button>
  );
}

function Where({ scene }: { scene: Scene }) {
  const Icon = scene.frame === "files" ? Folder : scene.frame === "app" ? Smartphone : null;
  return (
    <span className="gc-where">
      {Icon ? <Icon className="gc-icon" size={13} /> : null}
      <span className="gc-cut">{scene.address}</span>
    </span>
  );
}

export function GuideClip({ scene, label }: { scene: Scene; label: string }) {
  const at = scene.rows.findIndex((r) => r.target === true);
  return (
    <Window
      label={label}
      from={at * 2 < scene.rows.length ? "below" : "above"}
      bar={<Where scene={scene} />}
    >
      <span className="gc-title">{scene.title}</span>
      {scene.rows.map((row, i) => (
        <Row key={i} row={row} action={scene.action} />
      ))}
    </Window>
  );
}

/**
 * The end of every guide, in ScaleX itself: its boxes filled, its button
 * pressed, then the connection standing as connected. With no boxes the owner
 * signed in elsewhere, and only the last line is drawn.
 */
export function DoneClip({
  platform,
  boxes,
  button,
  connected,
  label,
}: {
  platform: string;
  boxes: readonly DoneBox[];
  button: string;
  /** The word the connection stands with on the screen. */
  connected: string;
  label: string;
}) {
  const filled = boxes.length > 0;
  return (
    <Window label={label} from="above" bar={<span className="gc-cut">ScaleX</span>}>
      <span className="gc-title">{platform}</span>
      {boxes.map((box, i) => (
        <span key={i} className="gc-field">
          <span className="gc-field-name">{box.name}</span>
          <span className="gc-line">
            <span className="gc-box">
              <span className="gc-cut gc-first">
                {boxText(
                  box.typed === undefined
                    ? { kind: "key", text: box.name }
                    : { kind: "field", text: box.name, typed: box.typed },
                  "type",
                )}
              </span>
            </span>
          </span>
        </span>
      ))}
      {filled ? (
        <span className="gc-line">
          <Spot className="gc-button" on>
            {button}
          </Spot>
        </span>
      ) : null}
      <span className="gc-line gc-line-apart gc-stands gc-after">
        <span>{platform}</span>
        <span className="gc-line gc-connected">
          <Check className="gc-icon" size={15} />
          {connected}
        </span>
      </span>
    </Window>
  );
}
