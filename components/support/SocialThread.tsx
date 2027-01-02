"use client";

// A comment thread or a conversation from Instagram, Facebook or TikTok on the
// Messages screen — TASKS-TEDI 190. Both sides in order, each line under the
// name its writer shows. What people wrote is text under discussion: rendered,
// never acted on (rule 24). Hiding asks once and says who still sees the
// comment; erasing a person asks twice and says what stays where it can't
// reach. The server holds both to the signed-in person's role.

import { useState } from "react";
import { useTr } from "../sheet/useTr";
import type { SocialKind, SocialPlatform } from "./support-view";
import { PLATFORM_NAMES, hideWhoWords, socialWord, webLink, whenShort } from "./support-view";

export interface SocialLine {
  id: string;
  direction: "in" | "out";
  /** The name they show, else their handle; null when the platform says neither. */
  from: string | null;
  words: string;
  has_attachment: boolean;
  by_scalex: boolean;
  edited: boolean;
  hidden: boolean;
  deleted: boolean;
  at: string;
}

/** What the list says about one comment or message (lib/support-desk/social-view). */
export interface SocialFacts {
  platform: SocialPlatform;
  kind: SocialKind;
  from: string | null;
  words: string;
  post_words: string | null;
  post_url: string | null;
  url: string | null;
  answer_until: string | null;
}

export interface SocialDetail extends SocialFacts {
  last_in_id: string | null;
  last_in_at: string | null;
  disclosure: string;
  /** Why ScaleX doesn't send answers for this business now, in words. */
  held: string | null;
  /** Why nothing can go to this one now, in words. */
  problem: string | null;
  lines: SocialLine[];
}

export interface SetAside extends SocialFacts {
  thread_id: string;
  at: string;
}

export type Act = (
  payload: Record<string, unknown>,
  notice: string | ((json: Record<string, unknown>) => string),
) => Promise<void>;

/** The post a comment stands under: its first words, and the way to it. */
export function OnPost({ s }: { s: Pick<SocialFacts, "post_words" | "post_url"> }) {
  const { tr } = useTr("support");
  const href = webLink(s.post_url);
  if (s.post_words === null && href === null) return null;
  const words =
    s.post_words === null ? tr("social.thePost") : tr("social.postWords", { words: s.post_words });
  return (
    <span className="sp-fine sp-post">
      {tr("social.onPost")}{" "}
      {href ? (
        <a href={href} target="_blank" rel="noopener noreferrer">
          {words}
        </a>
      ) : (
        words
      )}
    </span>
  );
}

/** "Open in Instagram": the comment or the conversation there, else the post. */
export function OpenInApp({ s }: { s: Pick<SocialFacts, "platform" | "url" | "post_url"> }) {
  const { tr } = useTr("support");
  const href = webLink(s.url) ?? webLink(s.post_url);
  if (href === null) return null;
  return (
    <a className="act" href={href} target="_blank" rel="noopener noreferrer">
      {tr("social.openIn", { platform: PLATFORM_NAMES[s.platform] })}
    </a>
  );
}

type Asking = { id: string; what: "hide" | "erase" } | null;

export function SocialThread({ s, busy, act }: { s: SocialDetail; busy: boolean; act: Act }) {
  const { tr, locale } = useTr("support");
  const [asking, setAsking] = useState<Asking>(null);
  const platform = PLATFORM_NAMES[s.platform];
  const canHide = s.kind === "comment" && s.held === null;
  // In a conversation there is one other person, so one button is enough.
  const lastIn = [...s.lines].reverse().find((m) => m.direction === "in") ?? null;
  const done = (notice: string) => (j: Record<string, unknown>) =>
    j.done === false ? String(j.note ?? tr("failed")) : notice;

  const question = (m: SocialLine) => {
    if (asking?.id !== m.id) return null;
    const erase = asking.what === "erase";
    return (
      <div
        className="sp-ask"
        role="group"
        aria-label={erase ? tr("erase.person") : tr("social.hide")}
      >
        <p className="sp-fine">
          {erase ? tr("erase.personWhat", { platform }) : hideWhoWords(s.platform, tr)}
        </p>
        <div className="sp-row">
          <button
            type="button"
            className="prop-btn"
            disabled={busy}
            onClick={() => {
              setAsking(null);
              void (erase
                ? act({ action: "erase_person", message_id: m.id }, tr("notice.erasedPerson"))
                : act({ action: "hide_comment", message_id: m.id }, done(tr("notice.hidden"))));
            }}
          >
            {erase ? tr("erase.confirm") : tr("social.hide")}
          </button>
          {erase && canHide && !m.hidden && !m.deleted && (
            <button
              type="button"
              className="prop-btn quiet"
              disabled={busy}
              onClick={() => setAsking({ id: m.id, what: "hide" })}
            >
              {tr("social.hideInstead")}
            </button>
          )}
          <button type="button" className="prop-btn quiet" onClick={() => setAsking(null)}>
            {tr("reply.cancel")}
          </button>
        </div>
      </div>
    );
  };

  const eraseButton = (m: SocialLine) => (
    <button
      type="button"
      className="sp-link"
      disabled={busy}
      onClick={() => setAsking({ id: m.id, what: "erase" })}
    >
      {tr("erase.person")}
    </button>
  );

  return (
    <>
      {s.kind === "comment" && (
        <p className="sp-via">
          <OnPost s={s} />
        </p>
      )}
      <ol className="sp-msgs" aria-label={socialWord(s, tr)}>
        {s.lines.map((m) => (
          <li key={m.id} className={`sp-msg ${m.direction === "in" ? "customer" : "assistant"}`}>
            {m.deleted ? (
              <p className="sp-fine">{tr("social.deleted")}</p>
            ) : (
              <>
                {m.words !== "" && <p className="sp-msg-text">{m.words}</p>}
                {m.has_attachment && (
                  <p className="sp-fine">{tr("social.attachment", { platform })}</p>
                )}
              </>
            )}
            <p className="sp-msg-meta">
              {m.direction === "in"
                ? (m.from ?? tr("who.noName"))
                : m.by_scalex
                  ? tr("social.youHere")
                  : tr("social.youInApp")}{" "}
              · {whenShort(m.at, undefined, locale)}
              {m.edited && ` · ${tr("social.edited")}`}
              {m.hidden && ` · ${tr("social.hidden")}`}
            </p>
            {m.direction === "in" && s.kind === "comment" && asking?.id !== m.id && (
              <p className="sp-line-acts">
                {canHide && !m.deleted && (
                  <button
                    type="button"
                    className="sp-link"
                    disabled={busy}
                    onClick={() =>
                      m.hidden
                        ? void act(
                            { action: "show_comment", message_id: m.id },
                            done(tr("notice.shown")),
                          )
                        : setAsking({ id: m.id, what: "hide" })
                    }
                  >
                    {m.hidden ? tr("social.show") : tr("social.hide")}
                  </button>
                )}
                {eraseButton(m)}
              </p>
            )}
            {s.kind === "comment" && question(m)}
          </li>
        ))}
      </ol>
      {s.kind === "message" &&
        lastIn &&
        (question(lastIn) ?? <p className="sp-line-acts">{eraseButton(lastIn)}</p>)}
    </>
  );
}

/** "No answer needed": kept out of the way, and one press brings it back. */
export function SetAsideList({
  rows,
  busy,
  onAnswer,
}: {
  rows: readonly SetAside[];
  busy: boolean;
  /** Makes a ticket of it, so it can be answered: a change, not a page to go to. */
  onAnswer: (threadId: string) => void;
}) {
  const { tr, locale } = useTr("support");
  return (
    <ul className="sp-aside">
      {rows.map((r) => (
        <li key={r.thread_id}>
          <p className="sp-aside-words">{r.words === "" ? tr("social.noWords") : r.words}</p>
          <p className="sp-fine">
            {socialWord(r, tr)} · {r.from ?? tr("who.noName")} ·{" "}
            {whenShort(r.at, undefined, locale)}{" "}
            <button
              type="button"
              className="sp-link"
              disabled={busy}
              onClick={() => onAnswer(r.thread_id)}
            >
              {tr("social.answerIt")}
            </button>
          </p>
        </li>
      ))}
    </ul>
  );
}
