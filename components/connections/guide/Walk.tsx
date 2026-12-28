"use client";

// A connection walked one screen at a time (TASKS-MARKETING G-4, G-5; tasks 115
// and 141): the steps side by side in a strip that is swiped, stepped through
// with "Done" and "Back" or the arrow keys, or jumped along by the numbers above
// it. Each shows the platform's own page from a real screenshot (shots.ts).
// Where there is none yet nothing is drawn in its place: the step says how to
// tell that this is the page, and where on it to look. Under it, one short
// instruction. The other ways a page can look are behind "Mine looks different".
//
// The walk ends in ScaleX's own box where one stands beside it (box.ts).
//
// Walk keeps the reader's place, what they have done and their device in their
// browser; WalkView draws the steps.

import { ExternalLink } from "lucide-react";
import { useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import "../../../app/connect-guide.css";
import { bold, useCn } from "../useCn";
import { BoxBeside } from "./box";
import { DEVICES, browserHints, deviceOf, isDevice } from "./device";
import { ShotPicture } from "./ShotPicture";
import type { Slider } from "./slide";
import { sliderOf } from "./slide";
import type { ShotIndex } from "./shots";
import type { ConnectGuide, Device, Place, StepStuck, StepVariant } from "./types";
import {
  DEVICE_KEY,
  DONE,
  PLACE_KEY,
  differsByDevice,
  doneIn,
  placeIn,
  shotFor,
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

const NOTHING: ReadonlySet<string> = new Set();

export function Walk({ guide }: { guide: ConnectGuide }) {
  const [at, setAt] = useState(0);
  const [done, setDone] = useState(NOTHING);
  const [device, setDevice] = useState<Device | null>(null);

  // Asked once, in the browser, so the server's page and the first paint agree.
  const ids = [...guide.steps.map((s) => s.id), DONE];
  const first = useRef({ id: guide.id, ids });
  useEffect(() => {
    const { id, ids: known } = first.current;
    const places = kept(PLACE_KEY);
    setAt(placeIn(places, id, known, Date.now()));
    setDone(new Set(doneIn(places, id, Date.now())));
    const chosen = kept(DEVICE_KEY);
    setDevice(isDevice(chosen) ? chosen : deviceOf(browserHints()));
  }, []);

  const go = (to: number, finished: string | null = null) => {
    const step = ids[to];
    if (step === undefined) return;
    setAt(to);
    if (finished !== null) setDone((was) => new Set(was).add(finished));
    keep(PLACE_KEY, withPlace(kept(PLACE_KEY), guide.id, step, Date.now(), finished));
  };
  const choose = (to: Device) => {
    setDevice(to);
    keep(DEVICE_KEY, to);
  };

  return <WalkView guide={guide} at={at} done={done} device={device} onGo={go} onDevice={choose} />;
}

/** How long a strip has to lie still to count as let go. */
const STILL_MS = 120;

/** The arrows stay with what takes them itself. */
const OWN_ARROWS = "input, select, textarea, [contenteditable]";

export function WalkView({
  guide,
  at,
  done = NOTHING,
  device,
  onGo,
  onDevice,
  shots,
}: {
  guide: ConnectGuide;
  /** The step shown, from 0; the result comes after the last one. */
  at: number;
  /** The steps the reader pressed "Done" on. */
  done?: ReadonlySet<string>;
  /** Null when the browser doesn't say: the computer version. */
  device: Device | null;
  /** To a step; finished is the one just done. */
  onGo: (to: number, finished?: string | null) => void;
  onDevice: (to: Device) => void;
  /** The real pictures there are; the app's own unless given. */
  shots?: ShotIndex;
}) {
  const { t } = useCn();
  const toBox = useContext(BoxBeside);
  const heading = useRef<HTMLHeadingElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const numbers = useRef<HTMLOListElement>(null);
  const [opened, setOpened] = useState(NOTHING);

  const end = guide.done;
  const form = end.form === true;
  const last = guide.steps.length;
  const step = guide.steps[at];
  const shown = step === undefined ? null : versionOf(step, device);
  const id = step?.id ?? DONE;
  const button = end.button ?? t("connect.button", { label: end.platform });
  /** The end is ScaleX's box itself where it stands beside the walk. */
  const endsInBox = toBox !== null && form;
  const inBox = toBox !== null && (step === undefined ? form : step.here === true);
  const names = [
    ...guide.steps.map((s) => s.name),
    end.name ?? t(endsInBox ? "walk.finish" : "walk.doneName"),
  ];

  /* ── the strip follows the step, and the step the strip ── */

  const lay = useRef({ at: -1, inBox: false });
  const slider = useRef<Slider | null>(null);
  const pressed = useRef(false);
  // Before the paint, so a walk taken up again opens at its place.
  useLayoutEffect(() => {
    const was = lay.current;
    lay.current = { at, inBox };
    const list = numbers.current;
    const current = list?.children[at];
    if (list && current instanceof HTMLElement) {
      list.scrollLeft = current.offsetLeft + current.offsetWidth / 2 - list.clientWidth / 2;
    }
    const el = strip.current;
    if (!el || inBox) return;
    const near = was.at >= 0 && !was.inBox && Math.abs(was.at - at) === 1;
    slider.current ??= sliderOf(el);
    slider.current.to(at * el.clientWidth, near);
  }, [at, inBox]);

  const onSwiped = useRef<(to: number) => void>(() => undefined);
  useEffect(() => {
    onSwiped.current = (to) => {
      if (to !== at && to >= 0 && to <= last) onGo(to);
    };
  });
  useEffect(() => {
    const el = strip.current;
    if (!el) return;
    let still: ReturnType<typeof setTimeout> | undefined;
    const settled = () => {
      // Moving by itself it is on its way to the step shown, not away from it.
      if (slider.current?.moving()) return;
      if (el.clientWidth > 0) onSwiped.current(Math.round(el.scrollLeft / el.clientWidth));
    };
    const moving = () => {
      clearTimeout(still);
      still = setTimeout(settled, STILL_MS);
    };
    // A strip that changes width keeps its step, not its distance.
    let width = el.clientWidth;
    const sized = new ResizeObserver(() => {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      clearTimeout(still);
      slider.current?.to(lay.current.at * width, false);
    });
    const taken = () => slider.current?.stop();
    el.addEventListener("scroll", moving, { passive: true });
    el.addEventListener("touchstart", taken, { passive: true });
    el.addEventListener("wheel", taken, { passive: true });
    sized.observe(el);
    return () => {
      clearTimeout(still);
      slider.current?.stop();
      el.removeEventListener("scroll", moving);
      el.removeEventListener("touchstart", taken);
      el.removeEventListener("wheel", taken);
      sized.disconnect();
    };
  }, []);

  useEffect(() => {
    toBox?.(inBox, pressed.current);
    pressed.current = false;
  }, [toBox, inBox, at]);
  useEffect(() => () => toBox?.(false, false), [toBox]);

  const go = (to: number, by: "back" | "done" | "other") => {
    if (to < 0 || to > last) return;
    pressed.current = true;
    onGo(to, by === "done" ? id : null);
    // At either end the pressed button is gone: the keyboard goes on from the
    // step's title. In between it stays on the button, so the walk is one key.
    if ((by === "back" && to === 0) || (by === "done" && to === last)) {
      heading.current?.focus({ preventScroll: true });
    }
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (e.target instanceof Element && e.target.closest(OWN_ARROWS)) return;
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    go(e.key === "ArrowRight" ? at + 1 : at - 1, "other");
  };

  /* ── what is shown ── */

  let expect: ReactNode = shown?.expect;
  let press: ReactNode = shown?.do;
  if (shown === null) {
    expect = end.expect ?? t("walk.doneExpect", { platform: end.platform });
    press =
      end.do ??
      (form
        ? t.rich(inBox ? "walk.finishDo" : "walk.doneFill", { ...bold, button })
        : t("walk.doneSignIn", { platform: end.platform }));
  }

  const shotAt = (i: number) => {
    const of = guide.steps[i];
    return of === undefined ? null : shotFor(guide.id, of, device, shots);
  };
  const screen = (i: number): ReactNode => {
    const of = guide.steps[i];
    // The end: how it stands once it is done.
    if (of === undefined) {
      return (
        <div className="gk">
          <p>{end.expect ?? t("walk.doneExpect", { platform: end.platform })}</p>
        </div>
      );
    }
    const version = versionOf(of, device);
    const shot = shotAt(i);
    if (shot === null) return <InWords place={version.place} expect={version.expect} />;
    const { top } = version.place;
    const named = top === undefined ? of.name : `${top}: ${of.name}`;
    return (
      <ShotPicture
        shot={shot}
        alt={shot.alt_key === undefined ? named : t(shot.alt_key)}
        words={version.do}
      />
    );
  };

  const open = shown?.open ?? null;
  // Until the page is open, opening it is the thing to do.
  const openFirst = open !== null && !opened.has(id) && !done.has(id);
  const other = shown ?? end;
  /** Without a picture the step has said already what its page shows; a box says it itself. */
  const inWords = !inBox && shotAt(at) === null;

  return (
    <div className="gd">
      <div className="gw" data-box={inBox ? "yes" : undefined} onKeyDown={onKeyDown}>
        <nav className="gw-steps" aria-label={t("walk.all")}>
          <ol ref={numbers}>
            {names.map((name, i) => {
              const finished = done.has(guide.steps[i]?.id ?? DONE);
              return (
                <li key={i} data-done={finished ? "yes" : undefined}>
                  <button
                    type="button"
                    title={name}
                    aria-label={t(finished ? "walk.stepDone" : "walk.step", { step: i + 1, name })}
                    aria-current={i === at ? "step" : undefined}
                    onClick={() => go(i, "other")}
                  >
                    {i + 1}
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>

        {/* Only the screens beside the one shown are here: the rest come when they are near. */}
        <div ref={strip} className="gv">
          {names.map((_, i) =>
            i === last && endsInBox ? null : (
              <div
                key={i}
                className="gv-slide"
                data-words={shotAt(i) === null ? "yes" : undefined}
                inert={i !== at}
              >
                {Math.abs(i - at) <= 1 ? screen(i) : null}
              </div>
            ),
          )}
        </div>

        <div className="gw-under">
          <div className="gw-say" aria-live="polite" aria-atomic="true">
            <h3 ref={heading} className="gw-title" tabIndex={-1}>
              <span className="sr-only">
                {t("walk.position", { step: at + 1, total: last + 1 })}
              </span>{" "}
              <span className="gw-name">{names[at]}</span>
            </h3>
            <p className="gw-do">{press}</p>
          </div>
          <div className="gw-nav">
            {open !== null ? (
              <a
                className={openFirst ? "next gw-open" : "ghost gw-open"}
                href={`https://${open.address}`}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setOpened((was) => new Set(was).add(id))}
              >
                {t("walk.open", { name: open.name })}
                <ExternalLink size={15} aria-hidden="true" />
              </a>
            ) : null}
            {at > 0 ? (
              <button type="button" className="ghost gw-back" onClick={() => go(at - 1, "back")}>
                {t("walk.back")}
              </button>
            ) : null}
            {at < last ? (
              <button
                type="button"
                className={openFirst ? "ghost gw-done" : "next gw-done"}
                onClick={() => go(at + 1, "done")}
              >
                {t("walk.next")}
              </button>
            ) : null}
          </div>
        </div>

        <div className="gw-foot">
          <Different
            key={id}
            expect={inWords ? null : expect}
            place={inWords || inBox ? undefined : shown?.place}
            variants={other.variants ?? []}
            stuck={other.stuck ?? []}
          />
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
        </div>
      </div>
    </div>
  );
}

/** How the address begins and what stands at the top, as far as they are known. */
function PageSigns({ place }: { place: Place }) {
  const { t } = useCn();
  return (
    <>
      {place.address === undefined ? null : (
        <p>
          {t("walk.starts")} <strong className="gk-address">{place.address}</strong>
        </p>
      )}
      {place.top === undefined ? null : (
        <p>
          {t("walk.top")} <strong>{place.top}</strong>
        </p>
      )}
    </>
  );
}

/** A step with no picture yet: whether this is the page, and where on it to look. */
function InWords({ place, expect }: { place: Place; expect: ReactNode }) {
  const { t } = useCn();
  return (
    <dl className="gk">
      <div>
        <dt>{t("walk.right")}</dt>
        <dd>
          <PageSigns place={place} />
          <p>{expect}</p>
        </dd>
      </div>
      <div>
        <dt>{t("walk.where")}</dt>
        <dd>
          <p>{place.where}</p>
          {place.then === undefined ? null : (
            <p>
              <span className="gk-then">{t("walk.then")}</span> {place.then}
            </p>
          )}
        </dd>
      </div>
    </dl>
  );
}

/**
 * What the page should show, the other ways it can look, then what it says when
 * it goes wrong; each with what to do.
 */
function Different({
  expect,
  place,
  variants,
  stuck,
}: {
  expect: ReactNode;
  /** The page, in words for whoever can't make out the picture. */
  place: Place | undefined;
  variants: readonly StepVariant[];
  stuck: readonly StepStuck[];
}) {
  const { t } = useCn();
  if (expect === null && variants.length + stuck.length === 0) return null;
  const ways: { sign: ReactNode; do: ReactNode }[] = [
    ...variants.map((v) => ({ sign: v.when, do: v.do })),
    ...stuck.map((s) => ({ sign: s.says, do: s.do })),
  ];
  return (
    <details className="gw-other">
      <summary>{t("walk.different")}</summary>
      <ul>
        {expect === null ? null : (
          <li>
            <p className="gw-sign">{t("walk.expect")}</p>
            <p>{expect}</p>
            {place === undefined ? null : (
              <>
                <PageSigns place={place} />
                <p>{place.where}</p>
              </>
            )}
          </li>
        )}
        {ways.map((way, i) => (
          <li key={i}>
            <p className="gw-sign">{way.sign}</p>
            <p>{way.do}</p>
          </li>
        ))}
      </ul>
    </details>
  );
}
