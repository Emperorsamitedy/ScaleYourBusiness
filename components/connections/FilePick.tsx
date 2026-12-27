"use client";

// Choosing a file, in ScaleX's words and look: a bare file input draws the
// browser's own button, in the browser's language. The input itself lies over
// the row, unseen, so a click, a dropped file, the keyboard and a screen
// reader all work as they do on any other one.

import { useCn } from "./useCn";

export function FilePick({
  accept,
  disabled,
  name,
  onPick,
}: {
  accept: string;
  disabled: boolean;
  /** The file chosen, or null when none is yet. */
  name: string | null;
  onPick: (file: File) => void;
}) {
  const { t } = useCn("connections.filePick");
  return (
    <span className="cn-input cn-file">
      <input
        type="file"
        accept={accept}
        disabled={disabled}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onPick(file);
        }}
      />
      <span className="cn-file-choose" aria-hidden="true">
        {t("choose")}
      </span>
      <span className="cn-file-name" aria-hidden="true">
        {name ?? t("none")}
      </span>
    </span>
  );
}
