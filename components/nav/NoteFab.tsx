"use client";

// The button to tell ScaleX something, on every screen (TASKS-TEDI 174): it
// floats with Lex's face, in the same lane on a wide screen and above it on a
// phone, and steps off the page with it while someone reads down. Only for
// somebody who may add to the business's facts.

import dynamic from "next/dynamic";
import { useState } from "react";
import { Lightbulb } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRole } from "../auth/RoleContext";
import { LaterSheet } from "./LaterSheet";
import { useStepAside } from "./useStepAside";

// Fetched when it is first opened: not every screen's to carry.
const NoteSheet = dynamic(() => import("../notes/NoteSheet").then((m) => m.NoteSheet), {
  ssr: false,
});

export function NoteFab() {
  const t = useTranslations("notes");
  const aside = useStepAside();
  const may = useRole().can("profile.edit");
  const [open, setOpen] = useState(false);
  if (!may) return null;
  return (
    <>
      <button
        type="button"
        className="sx-note"
        data-aside={aside || undefined}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={t("title")}
        title={t("title")}
        onClick={() => setOpen(true)}
      >
        <Lightbulb size={19} strokeWidth={1.75} aria-hidden="true" />
      </button>
      {open && (
        <LaterSheet title={t("title")} onClose={() => setOpen(false)}>
          <NoteSheet onClose={() => setOpen(false)} />
        </LaterSheet>
      )}
    </>
  );
}
