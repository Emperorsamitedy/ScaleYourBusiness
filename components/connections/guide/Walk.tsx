"use client";

// A connection walked one screen at a time (TASKS-MARKETING G-4, G-5): what you
// should see, what to press, the screen itself drawn large, and the other ways
// it can look behind "Mine looks different". The last step is the result in
// ScaleX. The whole list stands beside it, or folds under it on a phone.
//
// Walk keeps the reader's place and device in their browser; WalkView draws one
// step and holds nothing but what is folded open.

import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import "../../../app/connect-guide.css";
import { bold, useCn } from "../useCn";
import { DEVICES, browserHints, deviceOf, isDevice } from "./device";
import { DoneClip, GuideClip } from "./GuideClip";
import { sceneLabel } from "./scene";
import type { ConnectGuide, Device, Scene, StepStuck, StepVariant } from "./types";
import {
  DEVICE_KEY,
  DONE,
  PLACE_KEY,
  differsByDevice,
  placeIn,
  versionOf,
  withPlace,
} from "./steps";

function kept(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function keep(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* storage blocked: the place lasts until the page is left */
  }
}

export function Walk({ guide }: { guide: ConnectGuide }) {
  const [at, setAt] = useState(0);
  const [device, setDevice] = useState<Device | null>(null);

  // Asked once, in the browser, so the server's page and the first paint agree.
  const ids = [...guide.steps.map((s) => s.id), DONE];
  const first = useRef({ id: guide.id, ids });
  useEffect(() => {
    const { id, ids: known } = first.current;
    setAt(placeIn(kept(PLACE_KEY), id, known, Date.now()));
    const chosen = kept(DEVICE_KEY);
    setDevice(isDevice(chosen) ? chosen : deviceOf(browserHints()));
  }, []);

  const go = (to: number) => {
    const step = ids[to];
    if (step === undefined) return;
    setAt(to);
    keep(PLACE_KEY, withPlace(kept(PLACE_KEY), guide.id, step, Date.now()));
  };
  const choose = (to: Device) => {
    setDevice(to);
    keep(DEVICE_KEY, to);
  };

  return <WalkView guide={guide} at={at} device={device} onGo={go} onDevice={choose} />;
}

export function WalkView({
  guide,
  at,
  device,
  onGo,
  onDevice,
}: {
  guide: ConnectGuide;
  /** The step shown, from 0; the result comes after the last one. */
  at: number;
  /** Null when the browser doesn't say: the computer version. */
  device: Device | null;
  onGo: (to: number) => void;
  onDevice: (to: Device) => void;
}) {
  const { t } = useCn();
  const listId = useId();
  const [listOpen, setListOpen] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  const step = guide.steps[at];
  const total = guide.steps.length + 1;
  const shown = step === undefined ? null : versionOf(step, device);
  const { done } = guide;
  const boxes = done.boxes ?? [];
  const names = [...guide.steps.map((s) => s.name), done.name ?? t("walk.doneName")];

  const go = useCallback(
    (to: number, pressed: "back" | "next" | "list") => {
      onGo(to);
      setListOpen(false);
      const title = heading.current;
      if (!title) return;
      // The step's top is brought back when it stands above the screen.
      title.scrollIntoView({ block: "nearest" });
      // At either end the pressed button is gone, and a folded list hides its
      // own: the keyboard goes on from the step's title. In between it stays on
      // the button, so the walk is one key.
      if (pressed === "list" || (pressed === "back" ? to === 0 : to === total - 1)) title.focus();
    },
    [onGo, total],
  );

  let expect: ReactNode;
  let press: ReactNode;
  let picture: ReactNode = null;
  if (shown !== null) {
    expect = shown.expect;
    press = shown.do;
    if (shown.scene) {
      picture = <GuideClip scene={shown.scene} label={shown.label ?? sceneLabel(shown.scene)} />;
    }
  } else {
    const button = done.button ?? t("connect.button", { label: done.platform });
    expect = done.expect ?? t("walk.doneExpect", { platform: done.platform });
    press =
      done.do ??
      (boxes.length > 0
        ? t.rich("walk.doneFill", { ...bold, button })
        : t("walk.doneSignIn", { platform: done.platform }));
    picture = (
      <DoneClip
        platform={done.platform}
        boxes={boxes}
        button={button}
        connected={done.stands ?? t("status.connected")}
        label={
          done.label ??
          t(boxes.length > 0 ? "walk.donePicture" : "walk.donePictureSignIn", {
            platform: done.platform,
          })
        }
      />
    );
  }
  const other = shown ?? done;
  const id = step?.id ?? DONE;

  return (
    <div className="gd">
      <div className="gw">
        <div className="gw-main">
          {step !== undefined && differsByDevice(step) ? (
            <label className="gw-device">
              <span>{t("walk.device")}</span>
              <select
                value={device ?? ""}
                onChange={(e) => {
                  if (isDevice(e.target.value)) onDevice(e.target.value);
                }}
              >
                {device === null ? <option value="">{t("walk.devices.computer")}</option> : null}
                {DEVICES.map((d) => (
                  <option key={d} value={d}>
                    {t(`walk.devices.${d}`)}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <div aria-live="polite" aria-atomic="true">
            <h3 ref={heading} className="gw-title" tabIndex={-1}>
              <span className="gw-at">{t("walk.position", { step: at + 1, total })}</span>{" "}
              <span className="gw-name">{names[at]}</span>
            </h3>
            <dl className="gw-lines">
              <dt>{t("walk.expect")}</dt>
              <dd>{expect}</dd>
              <dt>{t("walk.do")}</dt>
              <dd className="gw-do">{press}</dd>
            </dl>
          </div>
          {/* A new picture for each step, so it plays from its start. */}
          <div key={`${id} ${device ?? ""}`} className="gw-picture">
            {picture}
          </div>
          <div className="gw-nav">
            {at > 0 ? (
              <button type="button" className="ghost" onClick={() => go(at - 1, "back")}>
                {t("walk.back")}
              </button>
            ) : null}
            {at < total - 1 ? (
              <button type="button" className="next" onClick={() => go(at + 1, "next")}>
                {t("walk.next")}
              </button>
            ) : null}
          </div>
          <Different key={id} variants={other.variants ?? []} stuck={other.stuck ?? []} />
        </div>
        <nav className="gw-all" aria-label={t("walk.all")}>
          <button
            type="button"
            className="gw-all-open"
            aria-expanded={listOpen}
            aria-controls={listId}
            onClick={() => setListOpen((open) => !open)}
          >
            {t("walk.all")}
          </button>
          <ol id={listId} data-open={listOpen}>
            {names.map((name, i) => (
              <li key={i}>
                <button
                  type="button"
                  aria-current={i === at ? "step" : undefined}
                  onClick={() => go(i, "list")}
                >
                  <span className="gw-n">{i + 1}</span>
                  <span>{name}</span>
                </button>
              </li>
            ))}
          </ol>
        </nav>
      </div>
    </div>
  );
}

/** The other ways the screen can look, then what it says when it goes wrong; each with what to do. */
function Different({
  variants,
  stuck,
}: {
  variants: readonly StepVariant[];
  stuck: readonly StepStuck[];
}) {
  const { t } = useCn();
  if (variants.length + stuck.length === 0) return null;
  const ways: { sign: ReactNode; do: ReactNode; scene?: Scene | null; label?: string }[] = [
    ...variants.map(({ when, ...way }) => ({ sign: when, ...way })),
    ...stuck.map(({ says, ...way }) => ({ sign: says, ...way })),
  ];
  return (
    <details className="gw-other">
      <summary>{t("walk.different")}</summary>
      <ul>
        {ways.map((way, i) => (
          <li key={i}>
            <p className="gw-sign">{way.sign}</p>
            <p>{way.do}</p>
            {way.scene ? (
              <GuideClip scene={way.scene} label={way.label ?? sceneLabel(way.scene)} />
            ) : null}
          </li>
        ))}
      </ul>
    </details>
  );
}
