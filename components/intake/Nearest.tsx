"use client";

// Under an answer in the person's own words: what it is closest to on the
// question's list (data-model §3.4). ScaleX read it, so it is said as that and
// never as their answer. They can say it is right, choose another option, or
// say that none is close; their words stay as they are whichever they press.
// With nothing beside the words it says so, and offers the list.

import { useState } from "react";
import type { NearestCard, NearestSay } from "@/lib/intake/nearest-answer";
import type { NearestOpen, NearestShown } from "@/lib/intake/nearest-view";
import { useRole } from "../auth/RoleContext";
import { INTAKE_ERROR_CODES, useIntakeWords } from "./words";

/** The same line on the interview's paper, in the conversation with Lex and on the fact sheet. */
const LOOK = {
  form: { line: "ix-note ix-offer", say: "", link: "ix-link", list: "ix-chips", chip: "ix-chip" },
  chat: { line: "lxi-row", say: "lxi-meta", link: "lxi-link", list: "lxi-opts", chip: "ak-chip" },
  sheet: { line: "fs-sub", say: "", link: "fs-link", list: "fs-near", chip: "act" },
} as const;

export function NearestLine({
  nearest,
  look = "form",
  readOnly = false,
  showWords = false,
  onSaid,
}: {
  nearest: NearestShown | NearestOpen;
  look?: keyof typeof LOOK;
  /** An answer that can't be changed here: the line is only read. */
  readOnly?: boolean;
  /** Say their words too: where the line doesn't stand under them. */
  showWords?: boolean;
  /** After it was saved: what is asked next may have changed with it. */
  onSaid?: () => void;
}) {
  const { tr } = useIntakeWords();
  const c = LOOK[look];
  const can = useRole().why("profile.edit") === null && !readOnly;
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [list, setList] = useState<NearestCard | null>(null);
  const [chosen, setChosen] = useState<readonly string[]>([]);
  /** What they just said, until the record is read again. */
  const [said, setSaid] = useState<{ text: string } | "none" | null>(null);

  /** One request; what went wrong is said under the line, and nothing else changes. */
  const call = async (path: string, init?: RequestInit): Promise<unknown> => {
    setBusy(true);
    setProblem(null);
    try {
      const res = await fetch(`/api/intake/nearest${path}`, init);
      const got = (await res.json().catch(() => null)) as { code?: string } | null;
      if (res.ok) return got;
      const code = got?.code;
      setProblem(tr(code && INTAKE_ERROR_CODES.has(code) ? `error.${code}` : "error.server"));
    } catch {
      setProblem(tr("error.unreachable"));
    } finally {
      setBusy(false);
    }
    return null;
  };
  const say = async (what: NearestSay, text: string | null): Promise<void> => {
    const saved = await call("", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key: nearest.key, words: nearest.words, say: what }),
    });
    if (saved === null) return;
    setList(null);
    setSaid(text === null ? "none" : { text });
    onSaid?.();
  };
  const openList = async (): Promise<void> => {
    const got = (await call(`?${new URLSearchParams({ key: nearest.key })}`)) as NearestCard | null;
    if (got === null) return;
    setList(got);
    setChosen(got.codes);
  };
  const press = (code: string): void =>
    setChosen((now) =>
      !list?.several ? [code] : now.includes(code) ? now.filter((x) => x !== code) : [...now, code],
    );

  if (said === "none") {
    return (
      <p className={c.say || "ix-note"} role="status">
        {tr("own.nearestNone")}
      </p>
    );
  }
  const open = nearest.basis === "open" && said === null;
  // Nothing chosen, and nothing that can be chosen here: there is nothing to say.
  if (open && !can) return null;
  const confirmed = nearest.basis === "confirmed" || said !== null;
  return (
    <div className="ix-near" aria-busy={busy}>
      <p className={c.line}>
        <span className={c.say || undefined}>
          {showWords && <>{tr("own.nearestYours", { words: nearest.words })} </>}
          {open ? tr("own.nearestOpen") : tr("own.nearest", { value: said?.text ?? nearest.text })}
        </span>
        {can && list === null && (
          <>
            {!confirmed && !open && (
              <button
                type="button"
                className={c.link}
                disabled={busy}
                onClick={() => void say("yes", nearest.text)}
              >
                {tr("own.nearestYes")}
              </button>
            )}
            <button
              type="button"
              className={c.link}
              disabled={busy}
              aria-label={
                open
                  ? tr("own.nearestPick", { words: nearest.words })
                  : tr("own.nearestChangeLabel")
              }
              onClick={() => void openList()}
            >
              {tr(open ? "own.nearestChoose" : "own.nearestChange")}
            </button>
            {!open && (
              <button
                type="button"
                className={c.link}
                disabled={busy}
                onClick={() => void say("none", null)}
              >
                {tr("own.nearestNo")}
              </button>
            )}
          </>
        )}
      </p>
      {list !== null && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const labels = list.options.filter((o) => chosen.includes(o.code)).map((o) => o.label);
            if (labels.length > 0) void say({ codes: chosen }, labels.join(", "));
          }}
        >
          <div
            className={c.list}
            role="group"
            aria-label={tr("own.nearestPick", { words: nearest.words })}
          >
            {list.options.map((o) => (
              <button
                key={o.code}
                type="button"
                className={chosen.includes(o.code) ? `${c.chip} on` : c.chip}
                aria-pressed={chosen.includes(o.code)}
                disabled={busy}
                onClick={() => press(o.code)}
              >
                {o.label}
              </button>
            ))}
          </div>
          <p className={c.line}>
            <button type="submit" className="act" disabled={busy || chosen.length === 0}>
              {tr("question.save")}
            </button>
            <button type="button" className={c.link} disabled={busy} onClick={() => setList(null)}>
              {tr("record.leave")}
            </button>
          </p>
        </form>
      )}
      {problem !== null && (
        <p className={look === "chat" ? "lxi-hint" : "ix-err"} role="alert">
          {problem}
        </p>
      )}
    </div>
  );
}
