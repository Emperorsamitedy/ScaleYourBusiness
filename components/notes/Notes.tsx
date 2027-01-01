"use client";

// Telling ScaleX something, and everything told so far (TASKS-TEDI 173 to
// 175): one field and one button, then the list, each line of it to say
// differently or to take back. Used under a finding and in the sheet any
// screen opens (./NoteSheet).

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import type { NoteKind, OwnerNote } from "../../lib/notes/keys";
import { NOTE_LIMITS } from "../../lib/notes/keys";
import type { Refusal } from "./send";
import { usePress } from "./send";
import "../../app/solve.css";

/** Keep, change or take back; null when it went through. */
export type Tell = (body: Record<string, unknown>) => Promise<Refusal | null>;

export function Refused({ why }: { why: Refusal | null }) {
  const t = useTranslations("report.solve.refused");
  return why === null ? null : (
    <p className="sv-no" role="alert">
      {t(why)}
    </p>
  );
}

export function NoteForm({
  kind,
  about,
  tell,
  onKept,
}: {
  kind: NoteKind;
  /** The finding it is said under, by its title; null from the button. */
  about: string | null;
  tell: Tell;
  onKept?: () => void;
}) {
  const t = useTranslations("notes");
  const id = useId();
  const [words, setWords] = useState("");
  const { busy, why, press } = usePress();
  const asks = about === null ? kind : "about";
  return (
    <form
      className="sv-form"
      onSubmit={(e) => {
        e.preventDefault();
        void press(() => tell({ action: "add", words, kind, about })).then((kept) => {
          if (!kept) return;
          setWords("");
          onKept?.();
        });
      }}
    >
      <label htmlFor={id}>{t(`ask.${asks}`)}</label>
      <textarea
        id={id}
        className="field"
        rows={about === null ? 4 : 2}
        maxLength={NOTE_LIMITS.words}
        placeholder={t(`example.${asks}`)}
        value={words}
        onChange={(e) => setWords(e.target.value)}
        disabled={busy}
      />
      <div className="sv-acts">
        <button
          type="submit"
          className={about === null ? "act solid" : "act"}
          disabled={busy || words.trim() === ""}
        >
          {t("keep")}
        </button>
      </div>
      <Refused why={why} />
    </form>
  );
}

function NoteLine({ note, tell, where }: { note: OwnerNote; tell: Tell; where: boolean }) {
  const t = useTranslations("notes");
  const [words, setWords] = useState<string | null>(null);
  const { busy, why, press } = usePress();
  return (
    <li>
      {words === null ? (
        <>
          <p>
            {note.words}
            {where && <span className="sv-small"> {note.about ?? t(`kind.${note.kind}`)}</span>}
          </p>
          <div className="sv-acts">
            <button
              type="button"
              className="sv-link"
              onClick={() => setWords(note.words)}
              disabled={busy}
              aria-label={t("changeNamed", { words: note.words })}
            >
              {t("change")}
            </button>
            <button
              type="button"
              className="sv-link"
              onClick={() => void press(() => tell({ action: "remove", key: note.key }))}
              disabled={busy}
              aria-label={t("removeNamed", { words: note.words })}
            >
              {t("remove")}
            </button>
          </div>
        </>
      ) : (
        <form
          className="sv-form"
          onSubmit={(e) => {
            e.preventDefault();
            void press(() => tell({ action: "change", key: note.key, words })).then((saved) => {
              if (saved) setWords(null);
            });
          }}
        >
          <textarea
            className="field"
            rows={3}
            maxLength={NOTE_LIMITS.words}
            aria-label={t("changeNamed", { words: note.words })}
            value={words}
            onChange={(e) => setWords(e.target.value)}
            disabled={busy}
            autoFocus
          />
          <div className="sv-acts">
            <button type="submit" className="act" disabled={busy || words.trim() === ""}>
              {t("save")}
            </button>
            <button
              type="button"
              className="sv-link"
              onClick={() => setWords(null)}
              disabled={busy}
            >
              {t("leave")}
            </button>
          </div>
        </form>
      )}
      <Refused why={why} />
    </li>
  );
}

export function NoteList({
  notes,
  tell,
  where = false,
}: {
  notes: readonly OwnerNote[];
  tell: Tell;
  /** Says beside each what it was said about. */
  where?: boolean;
}) {
  return notes.length === 0 ? null : (
    <ul className="sv-told">
      {notes.map((n) => (
        <NoteLine key={n.key} note={n} tell={tell} where={where} />
      ))}
    </ul>
  );
}
