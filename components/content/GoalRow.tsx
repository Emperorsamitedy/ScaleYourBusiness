"use client";

// One goal of "Post goals": what it says, and the two things a person can do
// with what they added themselves, change it or take it off. Taking one off
// asks once, in the row; what it said stays in History.

import { useId, useState } from "react";
import { useTranslations } from "next-intl";

export function GoalRow({
  statement,
  meta,
  busy,
  onSave,
  onRemove,
}: {
  statement: string | null;
  /** By when, and the figure it aims at; "" when neither was said. */
  meta: string;
  busy: boolean;
  /** Both say whether it was recorded: the row stays as it is when it wasn't. */
  onSave: (statement: string) => Promise<boolean>;
  onRemove: () => Promise<boolean>;
}) {
  const t = useTranslations("content.goals");
  const id = useId();
  const [open, setOpen] = useState<"change" | "remove" | null>(null);
  const [words, setWords] = useState(statement ?? "");
  const close = () => setOpen(null);

  if (open === "change") {
    const said = words.trim();
    return (
      <li>
        <form
          className="ct-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (said === "" || said === statement) return close();
            void onSave(said).then((kept) => kept && close());
          }}
        >
          <label className="cs-label" htmlFor={id}>
            {t("inputLabel")}
          </label>
          <input
            id={id}
            className="ct-input"
            autoFocus
            value={words}
            onChange={(e) => setWords(e.target.value)}
          />
          <button className="prop-btn" disabled={busy || said === ""}>
            {t("save")}
          </button>
          <button type="button" className="prop-btn quiet" onClick={close}>
            {t("cancel")}
          </button>
        </form>
      </li>
    );
  }
  return (
    <li>
      <span>{statement ?? "-"}</span>
      <span className="ct-goal-acts">
        {open === "remove" ? (
          <>
            <span role="status">{t("removeAsk")}</span>
            <button
              type="button"
              className="prop-btn"
              autoFocus
              disabled={busy}
              onClick={() => void onRemove()}
            >
              {t("removeYes")}
            </button>
            <button type="button" className="prop-btn quiet" onClick={close}>
              {t("keep")}
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className="prop-btn quiet"
              disabled={busy}
              onClick={() => {
                setWords(statement ?? "");
                setOpen("change");
              }}
            >
              {t("change")}
              <span className="sr-only">: {statement}</span>
            </button>
            <button
              type="button"
              className="prop-btn quiet"
              disabled={busy}
              onClick={() => setOpen("remove")}
            >
              {t("remove")}
              <span className="sr-only">: {statement}</span>
            </button>
          </>
        )}
      </span>
      {meta !== "" && <span className="ct-goal-meta">{meta}</span>}
    </li>
  );
}
