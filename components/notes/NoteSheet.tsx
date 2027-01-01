"use client";

// "Tell ScaleX something" (TASKS-TEDI 174, 175), opened from any screen: a
// fact or an idea that came to mind, or how they do things, which every plan
// and post then follows. Fetched when it is first opened (nav/NoteFab).

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import type { NoteKind, OwnerNote } from "../../lib/notes/keys";
import { NOTE_KINDS } from "../../lib/notes/keys";
import { Fold } from "../sheet/Fold";
import { Sheet } from "../ui/Sheet";
import { NoteForm, NoteList } from "./Notes";
import type { Tell } from "./Notes";
import { send } from "./send";

export function NoteSheet({ onClose }: { onClose: () => void }) {
  const t = useTranslations("notes");
  const [kind, setKind] = useState<NoteKind>("note");
  const [notes, setNotes] = useState<OwnerNote[]>([]);
  const [kept, setKept] = useState(false);

  useEffect(() => {
    let alive = true;
    void fetch("/api/notes")
      .then(async (res) => (res.ok ? ((await res.json()) as { notes: OwnerNote[] }) : null))
      .then((read) => {
        if (alive && read) setNotes(read.notes);
      })
      .catch(() => undefined); // The list stays closed; the field works without it.
    return () => {
      alive = false;
    };
  }, []);

  const tell = useCallback<Tell>(async (body) => {
    setKept(false);
    const got = await send<{ notes: OwnerNote[] }>("/api/notes", body);
    if (!got.ok) return got.why;
    setNotes(got.data.notes);
    return null;
  }, []);

  return (
    <Sheet open onClose={onClose} title={t("title")} width={460}>
      <div className="sv">
        <div className="rp-chips" role="group" aria-label={t("kinds")}>
          {NOTE_KINDS.map((k) => (
            <button
              key={k}
              type="button"
              className={kind === k ? "rp-chip on" : "rp-chip"}
              aria-pressed={kind === k}
              onClick={() => {
                setKind(k);
                setKept(false);
              }}
            >
              {t(`kind.${k}`)}
            </button>
          ))}
        </div>
        <NoteForm kind={kind} about={null} tell={tell} onKept={() => setKept(true)} />
        <p className="sv-wait" role="status">
          {kept ? t("kept") : ""}
        </p>
        {notes.length > 0 && (
          <Fold label={t("told", { count: notes.length })}>
            <NoteList notes={notes} tell={tell} where />
          </Fold>
        )}
      </div>
    </Sheet>
  );
}
