"use client";

// Copies a page's share link (the v1 spec §4.2): the first 30 days' summary,
// and a checked idea. Where the browser won't let a page write to the
// clipboard, the link itself is shown, selected, so the press still gives it.

import { useState } from "react";
import "../../app/shadow-summary.css";

export function ShareLink({
  path,
  label,
  done,
  className = "next",
}: {
  path: string;
  label: string;
  done: string;
  /** The button's look: filled unless the screen asks for an outlined one. */
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  const [link, setLink] = useState<string | null>(null);
  if (link !== null) {
    return (
      <input
        className="share-link"
        type="text"
        readOnly
        autoFocus
        aria-label={label}
        value={link}
        onFocus={(e) => e.currentTarget.select()}
      />
    );
  }
  return (
    <button
      type="button"
      className={className}
      onClick={() => {
        const url = new URL(path, window.location.origin).toString();
        const written = navigator.clipboard?.writeText(url) ?? Promise.reject(new Error("none"));
        written.then(() => setCopied(true)).catch(() => setLink(url));
      }}
    >
      {copied ? done : label}
    </button>
  );
}
