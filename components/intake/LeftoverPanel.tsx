"use client";

// The questions the person skipped or wasn't sure about, held against what
// they already said (TASKS-TEDI 42, lib/intake/leftover): an answer they
// already gave, to say yes to; a question that no longer applies, to leave
// out; or why the rest is worth a minute. On the interview's closing screen
// it lists them all; on the fact sheet, where the skipped and the "Not sure"
// ones already have their lists, it adds only what those can't say. If the check can't be
// made, the questions are shown as they are.

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import type { LeftoverAction, LeftoverItem, LeftoverView } from "../../lib/intake/leftover/types";
import { num } from "../sheet/num";
import { useAppLocale } from "../sheet/useTr";
import { InPlaceLink } from "../ui/InPlaceLink";
import "../../app/leftover.css";

const URL = "/api/intake/leftover";
const SHOWN = 5;

type Notice = "doneYes" | "doneLeftOut" | "doneLeftOutUnknown" | "donePutBack" | "moved" | "failed";

/** Pure: only a skipped question counted as open; a "not sure" one was an answer already. */
export const leftOutNotice = (status: LeftoverItem["status"]): Notice =>
  status === "unknown" ? "doneLeftOutUnknown" : "doneLeftOut";

/** Pure: whether the check found an answer for it, or that it no longer applies. */
export const offers = (i: Pick<LeftoverItem, "finding">): boolean =>
  i.finding !== null && i.finding.kind !== "matters";

export interface Leftover {
  view: LeftoverView | null;
  checking: boolean;
  busy: boolean;
  notice: Notice | null;
  act: (action: LeftoverAction, done: Notice) => Promise<void>;
  /** Why a question still matters, for the fact sheet's own lists. */
  reasons: ReadonlyMap<string, string>;
  /** The questions the panel has something of its own to say about. */
  offered: ReadonlySet<string>;
}

/** Reads the list, has it checked once when there is something new, and sends each press. */
export function useLeftover(onChanged: () => unknown): Leftover {
  const [view, setView] = useState<LeftoverView | null>(null);
  const [checking, setChecking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);

  const send = useCallback(async (action: LeftoverAction) => {
    const res = await fetch(URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(action),
    });
    // 409 carries the panel too: the answers changed since it was shown.
    if (res.ok || res.status === 409) setView((await res.json()) as LeftoverView);
    return res;
  }, []);

  const check = useCallback(async (): Promise<void> => {
    setChecking(true);
    try {
      await send({ action: "check" });
    } catch {
      // The list stays as it is.
    } finally {
      setChecking(false);
    }
  }, [send]);

  useEffect(() => {
    let gone = false;
    void (async () => {
      try {
        const res = await fetch(URL);
        if (!res.ok || gone) return;
        const read = (await res.json()) as LeftoverView;
        if (gone) return;
        setView(read);
        if (read.due) await check();
      } catch {
        // An extra: without it the page is whole.
      }
    })();
    return () => {
      gone = true;
    };
  }, [check]);

  const act = useCallback(
    async (action: LeftoverAction, done: Notice): Promise<void> => {
      setBusy(true);
      setNotice(null);
      try {
        const res = await send(action);
        setNotice(res.ok ? done : res.status === 409 ? "moved" : "failed");
        if (res.ok) onChanged();
      } catch {
        setNotice("failed");
      } finally {
        setBusy(false);
      }
    },
    [onChanged, send],
  );

  const reasons = useMemo(
    () =>
      new Map(
        (view?.items ?? []).flatMap((i) =>
          i.finding?.kind === "matters" ? [[i.question_id, i.finding.reason] as const] : [],
        ),
      ),
    [view],
  );
  const offered = useMemo(
    () => new Set((view?.items ?? []).filter(offers).map((i) => i.question_id)),
    [view],
  );
  return { view, checking, busy, notice, act, reasons, offered };
}

const LOOK = {
  sheet: { card: "fs-card fs-open", button: "fs-btn", link: "fs-link" },
  interview: { card: "ix-q sheet ix-done", button: "act", link: "ix-link" },
} as const;

export function LeftoverPanel({
  leftover: { view, checking, busy, notice, act },
  place,
  onAsk,
}: {
  leftover: Leftover;
  place: keyof typeof LOOK;
  /** Opens a question where the panel stands; without it the question is a link to the interview. */
  onAsk?: (questionId: string) => void;
}) {
  const t = useTranslations("leftover");
  const locale = useAppLocale();
  const look = LOOK[place];
  const [all, setAll] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  // The fact sheet lists the skipped and the "Not sure" ones itself, each with its reason.
  const items = (view?.items ?? []).filter((i) => place === "interview" || offers(i));
  const leftOut = view?.left_out ?? [];
  if (items.length === 0 && leftOut.length === 0 && notice === null) return null;

  const compared = items.some(offers);
  const read = items.filter((i) => i.compared).length;
  const lede = checking
    ? t("checking")
    : !compared
      ? t("ledeOpen")
      : read < items.length
        ? t("ledeSome", { count: num(read, 0, locale) })
        : t("lede");
  const shown = all ? items : items.slice(0, SHOWN);

  // The pressed button leaves with its question, so the reader is put at the top of the list.
  const press = async (action: LeftoverAction, done: Notice): Promise<void> => {
    await act(action, done);
    heading.current?.focus();
  };

  const open = (id: string, words: string, solid: boolean) => {
    const props = {
      className: solid ? look.button : look.link,
      "aria-describedby": `lo-${id}`,
      href: `/intake?ask=${encodeURIComponent(id)}`,
    };
    return onAsk ? (
      <InPlaceLink {...props} onOpen={() => onAsk(id)}>
        {words}
      </InPlaceLink>
    ) : (
      <Link {...props}>{words}</Link>
    );
  };

  const body = (item: LeftoverItem) => {
    const { question_id: id, finding: f } = item;
    const prompt = (
      <p className="lo-q" id={`lo-${id}`}>
        {item.prompt}
      </p>
    );
    if (f === null || f.kind === "matters") {
      return (
        <>
          <div>
            {prompt}
            <p className="lo-sub">
              {t(item.status)}
              {f && <> · {f.reason}</>}
            </p>
          </div>
          <div className="lo-acts">{open(id, t("answer"), true)}</div>
        </>
      );
    }
    return (
      <>
        <div>
          {prompt}
          <p className="lo-sub">{t(f.kind === "answered" ? "told" : "settled")}</p>
          <ul className="lo-said">
            {f.said.map((s, i) => (
              <li key={i}>
                {s.question} <b>{s.answer}</b>
              </li>
            ))}
            {f.more > 0 && <li>{t("more", { count: f.more })}</li>}
            {f.kind === "answered" && f.products !== undefined && (
              <li>{t("fromProducts", { count: f.products })}</li>
            )}
          </ul>
          {f.kind === "answered" && (
            <p className="lo-so">
              {t.rich("soAnswer", { answer: f.answer, b: (words) => <b>{words}</b> })}
            </p>
          )}
        </div>
        <div className="lo-acts">
          <button
            type="button"
            className={look.button}
            aria-describedby={`lo-${id}`}
            disabled={busy}
            onClick={() =>
              void (f.kind === "answered"
                ? press({ action: "yes", question_id: id, token: f.token }, "doneYes")
                : press(
                    { action: "leave_out", question_id: id, token: f.token },
                    leftOutNotice(item.status),
                  ))
            }
          >
            {t(f.kind === "answered" ? "yes" : "leaveOut")}
          </button>
          {open(id, t(f.kind === "answered" ? "change" : "answerAnyway"), false)}
        </div>
      </>
    );
  };

  return (
    <section className={`${look.card} lo`} aria-labelledby="lo-h" aria-busy={checking || busy}>
      <h2 id="lo-h" ref={heading} tabIndex={-1}>
        {t("heading")}
      </h2>
      {items.length > 0 && <p className="lo-lede">{lede}</p>}
      <p className="lo-note" role="status">
        {notice && t(notice)}
      </p>
      {items.length > 0 && (
        <ul className="lo-list">
          {shown.map((item) => (
            <li key={item.question_id}>{body(item)}</li>
          ))}
        </ul>
      )}
      {items.length > SHOWN && (
        <button
          type="button"
          className={`${look.link} lo-all`}
          aria-expanded={all}
          onClick={() => setAll((v) => !v)}
        >
          {all ? t("showFewer") : t("showAll", { count: num(items.length, 0, locale) })}
        </button>
      )}
      {leftOut.length > 0 && (
        <>
          <h3>{t("leftOut")}</h3>
          <ul className="lo-out">
            {leftOut.map((q) => (
              <li key={q.question_id}>
                <span id={`lo-${q.question_id}`}>{q.prompt}</span>
                <button
                  type="button"
                  className={look.link}
                  aria-describedby={`lo-${q.question_id}`}
                  disabled={busy}
                  onClick={() =>
                    void press({ action: "put_back", question_id: q.question_id }, "donePutBack")
                  }
                >
                  {t("putBack")}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

/** The panel on the interview's closing screen, which opens a question in place. */
export function ClosingLeftover({
  onChanged,
  onAsk,
}: {
  onChanged: () => void;
  onAsk: (questionId: string) => void;
}) {
  return <LeftoverPanel leftover={useLeftover(onChanged)} place="interview" onAsk={onAsk} />;
}
