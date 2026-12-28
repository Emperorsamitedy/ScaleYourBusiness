"use client";

// The business's own pages elsewhere, found by ScaleX and waiting for a yes
// (task 121 of TASKS-TEDI, lib/own-pages): one ruled row a page, with its
// name, its address and what the match rests on, and three answers. Nothing is
// a fact before the yes. The same card stands in three places: at the
// interview's question about pages, on Connections above the social rows while
// that question is open, and in the conversation when Lex is asked.

import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import Link from "next/link";
import type { PageChoice, PagesProblem, PagesView, WaitingPage } from "../../lib/own-pages/types";
import { useRole } from "../auth/RoleContext";
import { useTr } from "../sheet/useTr";
import "../../app/own-pages.css";

const API = "/api/own-pages";
const POLL_MS = 2_000;
/** Past this the look is taken to be over: the card says what there is. */
const POLLS = 45;

/**
 * Where it stands. "question": above the question's own box, which is the
 * field for a link while nothing was said yes to. "connections": a part of the
 * list of platforms. "asked": under a reply of Lex's, whatever the state.
 */
export type Place = "question" | "connections" | "asked";
type Problem = PagesProblem | "failed";

export interface OwnPagesActs {
  say: (page: WaitingPage, choice: PageChoice) => void;
  give: (text: string) => Promise<boolean>;
  look: (town?: string) => void;
  none: () => void;
}

/** One line to type in and its button. */
function OneLine({
  label,
  button,
  placeholder,
  url = false,
  busy,
  onSend,
}: {
  label: string;
  button: string;
  placeholder?: string;
  url?: boolean;
  busy: boolean;
  /** Resolves true when it was taken: the box is then emptied. */
  onSend: (text: string) => Promise<boolean> | void;
}) {
  const [text, setText] = useState("");
  const id = useId();
  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || text.trim() === "") return;
    if ((await onSend(text)) === true) setText("");
  };
  return (
    <form className="op-line" onSubmit={(e) => void send(e)}>
      <label htmlFor={id}>{label}</label>
      <span>
        <input
          id={id}
          type="text"
          inputMode={url ? "url" : undefined}
          autoCapitalize={url ? "none" : "words"}
          autoComplete={url ? "off" : "address-level2"}
          spellCheck={false}
          maxLength={url ? 1_000 : 60}
          placeholder={placeholder}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <button type="submit" className="act" disabled={busy || text.trim() === ""}>
          {button}
        </button>
      </span>
    </form>
  );
}

/** The card itself, from what the server says. */
export function OwnPagesCard({
  view,
  place,
  busy = false,
  problem = null,
  why = null,
  acts,
}: {
  view: PagesView;
  place: Place;
  busy?: boolean;
  problem?: Problem | null;
  /** Why this person can't answer; null when they can. */
  why?: string | null;
  acts: OwnPagesActs;
}) {
  const { tr } = useTr("ownPages");
  const id = useId();
  const { state, waiting, kept } = view;
  const asked = place === "asked";
  const off = busy || why !== null;
  if (state === "soon" && !asked) return null;
  if (state === "closed" && !asked && kept.length === 0) return null;

  const title =
    state === "found"
      ? tr("title.found", { count: waiting.length })
      : state === "closed" || (state === "nothing" && kept.length > 0)
        ? tr("title.kept")
        : tr(`title.${state}`);
  const Title = place === "connections" ? "h3" : "p";
  const link = (label: string) => (
    <OneLine
      label={label}
      button={tr("link.add")}
      placeholder="instagram.com/…"
      url
      busy={off}
      onSend={acts.give}
    />
  );

  let body: ReactNode = null;
  if (state === "soon") {
    body = (
      <Link className="act" href="/intake">
        {tr("soon")}
      </Link>
    );
  } else if (state === "town") {
    body = (
      <OneLine label={tr("town")} button={tr("find")} busy={off} onSend={(t) => acts.look(t)} />
    );
  } else if (state === "nothing") {
    body = (
      <>
        {/* At the question, its own box right below is the field for the link. */}
        {place !== "question" && link(tr("link.label"))}
        {(view.again || (place !== "question" && kept.length === 0)) && (
          <p className="op-quiet">
            {view.again && (
              <button type="button" disabled={off} onClick={() => acts.look()}>
                {tr("again")}
              </button>
            )}
            {place !== "question" && kept.length === 0 && (
              <button type="button" disabled={off} onClick={acts.none}>
                {tr("noneAll")}
              </button>
            )}
          </p>
        )}
      </>
    );
  } else if (state === "closed" && kept.length > 0) {
    body = link(tr("link.another"));
  } else if (state === "closed") {
    body = (
      <p className="op-said">
        {view.said} <Link href="/factsheet">{tr("change")}</Link>
      </p>
    );
  }

  return (
    <section className={`op ${place}`} aria-labelledby={`${id}-t`} aria-busy={busy}>
      <Title
        className="op-title"
        id={`${id}-t`}
        tabIndex={-1}
        role={state === "looking" ? "status" : undefined}
      >
        {title}
      </Title>
      {(waiting.length > 0 || kept.length > 0) && state !== "looking" && (
        <ul className="op-list">
          {kept.map((k) => (
            <li key={k.url} className="op-kept">
              <span className="op-platform">{k.label}</span>
              <span className="op-page">
                <a href={k.url} target="_blank" rel="noopener noreferrer">
                  {k.address}
                </a>
              </span>
              <span className="op-added">{tr("added")}</span>
            </li>
          ))}
          {waiting.map((p, i) => (
            <li key={p.id} aria-labelledby={`${id}-${p.id}`}>
              <span
                className={
                  waiting[i - 1]?.platform === p.platform ? "op-platform again" : "op-platform"
                }
              >
                {p.label}
              </span>
              <span className="op-page">
                <b id={`${id}-${p.id}`}>{p.name}</b>
                <a
                  href={p.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={tr("open", { address: p.address })}
                >
                  {p.address}
                </a>
                <span className="op-why">{tr(`why.${p.why}`)}</span>
              </span>
              <span className="op-acts">
                {(["yes", "no", "none"] as const).map((choice) => (
                  <button
                    key={choice}
                    type="button"
                    className={choice === "yes" ? "act solid" : choice === "no" ? "act" : "op-link"}
                    disabled={off}
                    aria-describedby={`${id}-${p.id}`}
                    onClick={() => acts.say(p, choice)}
                  >
                    {tr(choice)}
                  </button>
                ))}
              </span>
            </li>
          ))}
        </ul>
      )}
      {body}
      {why !== null && state !== "looking" && <p className="op-note">{why}</p>}
      {problem !== null && (
        <p className="op-note bad" role="alert">
          {tr(`problem.${problem}`)}
        </p>
      )}
    </section>
  );
}

export function OwnPages({
  place,
  onKept,
}: {
  place: Place;
  /** The answer as it stands from here, or null: with one, the question's own box and "Skip" stand aside. */
  onKept?: (said: string | null) => void;
}) {
  const [view, setView] = useState<PagesView | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  /** Answered on this card: it stays to show what was kept, until the screen is opened again. */
  const [here, setHere] = useState(false);
  const why = useRole().why("profile.edit");
  const box = useRef<HTMLDivElement>(null);
  const gone = useRef(false);
  const polls = useRef(0);

  const ask = useCallback(async (body?: Record<string, unknown>): Promise<boolean> => {
    try {
      const res = await fetch(
        API,
        body && {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        },
      );
      const got = (await res.json().catch(() => null)) as (PagesView & { code?: Problem }) | null;
      if (gone.current) return false;
      if (res.ok && got) {
        setView(got);
        setProblem(null);
        return true;
      }
      if (body) setProblem(got?.code ?? "failed");
      if (got?.code === "moved") {
        const now = await fetch(API);
        if (now.ok && !gone.current) setView((await now.json()) as PagesView);
      }
    } catch {
      if (body && !gone.current) setProblem("failed");
    }
    return false;
  }, []);

  useEffect(() => {
    gone.current = false;
    void ask();
    return () => {
      gone.current = true;
    };
  }, [ask]);

  // The first look begins when its card is first seen, if nothing began it before.
  const due = view?.due === true && why === null;
  const begun = useRef(false);
  useEffect(() => {
    if (!due || begun.current) return;
    begun.current = true;
    void ask({ do: "look" });
  }, [due, ask]);

  const looking = view?.state === "looking";
  useEffect(() => {
    if (!looking) {
      polls.current = 0;
      return;
    }
    const timer = setInterval(() => {
      polls.current += 1;
      if (polls.current > POLLS) {
        clearInterval(timer);
        setView((v) => v && { ...v, state: v.waiting.length > 0 ? "found" : "nothing" });
      } else void ask();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [looking, ask]);

  // A place on the map is a fact of its own: it doesn't answer the question about social accounts.
  const answered =
    view?.kept
      .filter((k) => k.platform !== "google")
      .map((k) => k.address)
      .join(", ") || null;
  const tell = useRef(onKept);
  useEffect(() => {
    tell.current = onKept;
  });
  useEffect(() => tell.current?.(answered), [answered]);

  /** Send it, and leave the keyboard at the next thing to answer. */
  const act = useCallback(
    async (body: Record<string, unknown>): Promise<boolean> => {
      setBusy(true);
      setHere(true);
      const ok = await ask(body);
      if (gone.current) return ok;
      setBusy(false);
      if (ok) {
        requestAnimationFrame(() => {
          const next =
            box.current?.querySelector<HTMLElement>(".op-acts button") ??
            box.current?.querySelector<HTMLElement>(".op-title");
          next?.focus({ preventScroll: true });
        });
      }
      return ok;
    },
    [ask],
  );

  if (view === null) return null;
  // Connections has nothing to ask once it is on record (unless answered just now), nor of someone who can't answer.
  if (place === "connections" && (why !== null || (view.state === "closed" && !here))) return null;
  return (
    <div ref={box} className="op-box">
      <OwnPagesCard
        view={view}
        place={place}
        busy={busy}
        problem={problem}
        why={why}
        acts={{
          say: (page, choice) => void act({ do: "say", id: page.id, choice }),
          give: (text) => act({ do: "give", text }),
          look: (town) => void act({ do: "look", ...(town === undefined ? {} : { town }) }),
          none: () => void act({ do: "none" }),
        }}
      />
    </div>
  );
}
