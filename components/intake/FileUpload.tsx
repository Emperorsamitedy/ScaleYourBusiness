"use client";

// The files a person gives on question 14.1 (TASKS-TEDI 49), the same on the
// form and with Lex: one place that takes dropped files, with a button that
// opens the device's own file picker (all a phone gets, since nothing is
// dragged there), and a line per file with its size, how it stands and a way
// to take it back.
//
// A file is checked here first so a wrong one is refused at once, and again
// on the server by what arrived. In production it goes straight to private
// storage; the server only grants and confirms it (app/api/intake/files).
// With no storage set up there is no button: the question says so, and Skip
// is below as always.

import { useCallback, useEffect, useRef, useState } from "react";
import { intlTag } from "@/lib/i18n/locales";
import type { FilesView, SavedFile, UploadMode, UploadRefusal } from "@/lib/uploads/kinds";
import {
  UPLOAD_ACCEPT,
  UPLOAD_LIMITS,
  maxBytesFor,
  refusalFor,
  uploadType,
} from "@/lib/uploads/kinds";
import { useTranslations } from "next-intl";
import { FILES_API, Refused, sendFile, takeBack } from "./send-file";
import { useIntakeWords } from "./words";
import "@/app/uploads.css";

const MB = 1024 * 1024;
/** Sent side by side; the rest wait their turn. */
const AT_ONCE = 3;

interface Item {
  key: string;
  name: string;
  bytes: number;
  state: "sending" | "checking" | "saved" | "refused";
  percent: number;
  why: UploadRefusal | null;
  /** The server's own id for it, from the moment it is let in. */
  id: string | null;
  saved: SavedFile | null;
}

/** Where the page that reads this kind of file is. */
const READS: Record<NonNullable<SavedFile["reader"]>, { word: string; href: string }> = {
  bank_statement: { word: "files.statement", href: "/connections?tab=files" },
  stock: { word: "files.stock", href: "/stock" },
};

const savedItem = (f: SavedFile): Item => ({
  key: f.id,
  name: f.name,
  bytes: f.bytes,
  state: "saved",
  percent: 100,
  why: null,
  id: f.id,
  saved: f,
});

export function FileUpload({
  labelledBy,
  onFiles,
}: {
  /** The id of the question's own words. */
  labelledBy?: string;
  /** How many files are saved, and whether any is still on its way. */
  /** `read`: the files saved earlier have been listed (or could not be). */
  onFiles: (now: { saved: number; busy: boolean; read: boolean }) => void;
}) {
  const { tr, locale } = useIntakeWords();
  const t = useTranslations("intake");
  const [mode, setMode] = useState<UploadMode | "loading" | "failed">("loading");
  const [items, setItems] = useState<Item[]>([]);
  const [over, setOver] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const going = useRef(new Map<string, AbortController>());
  const line = useRef<Promise<void>[]>([]);
  const nth = useRef(0);

  const load = useCallback(async () => {
    setMode("loading");
    try {
      const res = await fetch(FILES_API, { cache: "no-store" });
      if (!res.ok) throw new Error();
      const view = (await res.json()) as FilesView;
      setItems(view.files.map(savedItem));
      setMode(view.mode);
    } catch {
      setMode("failed");
    }
  }, []);
  useEffect(() => {
    const sending = going.current;
    void load();
    return () => sending.forEach((c) => c.abort());
  }, [load]);

  const open = mode === "blob" || mode === "direct";
  // A file let go just beside the area would otherwise replace the page with itself.
  useEffect(() => {
    if (!open) return;
    const stay = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes("Files")) e.preventDefault();
    };
    window.addEventListener("dragover", stay);
    window.addEventListener("drop", stay);
    return () => {
      window.removeEventListener("dragover", stay);
      window.removeEventListener("drop", stay);
    };
  }, [open]);

  const saved = items.filter((i) => i.state === "saved").length;
  const busy = items.some((i) => i.state === "sending" || i.state === "checking");
  const report = useRef(onFiles);
  useEffect(() => {
    report.current = onFiles;
  });
  const read = mode !== "loading";
  useEffect(() => report.current({ saved, busy, read }), [saved, busy, read]);

  const change = (key: string, next: Partial<Item>) =>
    setItems((all) => all.map((i) => (i.key === key ? { ...i, ...next } : i)));

  const add = (files: FileList | null) => {
    if (!files || !open) return;
    setError(null);
    for (const file of Array.from(files)) {
      nth.current += 1;
      const key = `new-${nth.current}`;
      const why = refusalFor(file.name, file.size);
      const base = { key, name: file.name, bytes: file.size, percent: 0, id: null, saved: null };
      setItems((all) => [...all, { ...base, why, state: why === null ? "sending" : "refused" }]);
      if (why !== null) continue;
      const stop = new AbortController();
      going.current.set(key, stop);
      const slot = nth.current % AT_ONCE;
      line.current[slot] = (line.current[slot] ?? Promise.resolve()).then(async () => {
        try {
          if (stop.signal.aborted) return;
          const done = await sendFile({
            file,
            mode,
            signal: stop.signal,
            onId: (id) => change(key, { id }),
            on: (state, percent) => change(key, { state, percent }),
          });
          // Null: taken back meanwhile. Its line is gone, unless the server couldn't let go of it.
          if (done === null) change(key, { state: "refused", why: "failed" });
          else change(key, { state: "saved", saved: done, id: done.id, bytes: done.bytes });
        } catch (e) {
          change(key, { state: "refused", why: e instanceof Refused ? e.code : "failed" });
        } finally {
          going.current.delete(key);
        }
      });
    }
  };

  const remove = async (item: Item) => {
    setError(null);
    going.current.get(item.key)?.abort();
    // Saved or still on its way: what the server holds goes too, or the line stays.
    if (item.id !== null && !(await takeBack(item.id))) {
      setError(tr("files.removeFailed"));
      return;
    }
    setItems((all) => all.filter((i) => i.key !== item.key));
    button.current?.focus({ preventScroll: true });
  };

  const size = (bytes: number): string => {
    const big = bytes >= MB;
    return new Intl.NumberFormat(intlTag(locale), {
      style: "unit",
      unit: big ? "megabyte" : "kilobyte",
      maximumFractionDigits: big && bytes < 10 * MB ? 1 : 0,
    }).format(big ? bytes / MB : bytes === 0 ? 0 : Math.max(1, bytes / 1024));
  };

  const why = (item: Item): string => {
    const limit =
      item.why === "too_many"
        ? UPLOAD_LIMITS.files
        : item.why === "no_room"
          ? UPLOAD_LIMITS.total_bytes / MB
          : maxBytesFor(uploadType(item.name) ?? "") / MB;
    return tr(`files.why.${item.why ?? "failed"}`, { limit });
  };

  const standing = (item: Item): string => {
    switch (item.state) {
      case "sending":
        // Through ScaleX itself nothing tells how far it is; only storage does.
        return mode === "blob"
          ? tr("files.sending", { percent: item.percent })
          : tr("files.checking");
      case "checking":
        return tr("files.checking");
      case "saved":
        return tr("files.saved");
      case "refused":
        return why(item);
    }
  };

  if (mode === "loading") return null;
  if (mode === "failed") {
    return (
      <p className="fu-line" role="alert">
        {tr("error.unreachable")}{" "}
        <button type="button" className="fu-link" onClick={() => void load()}>
          {tr("files.again")}
        </button>
      </p>
    );
  }

  return (
    <div className="fu" role="group" aria-labelledby={labelledBy}>
      {open ? (
        <div
          className={over ? "fu-area over" : "fu-area"}
          onDragOver={(e) => {
            if (!e.dataTransfer.types.includes("Files")) return;
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
          }}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            add(e.dataTransfer.files);
          }}
        >
          <p className="fu-pick">
            <button
              ref={button}
              type="button"
              className="act"
              onClick={() => picker.current?.click()}
            >
              {tr("files.choose")}
            </button>
            <span className="fu-drag">{tr("files.drag")}</span>
          </p>
          <input
            ref={picker}
            className="fu-input"
            type="file"
            multiple
            accept={UPLOAD_ACCEPT}
            tabIndex={-1}
            aria-hidden="true"
            onChange={(e) => {
              add(e.target.files);
              // The same file can be chosen again after it is taken back.
              e.target.value = "";
            }}
          />
          <p className="fu-line">
            {tr("files.takes", {
              file: UPLOAD_LIMITS.file_bytes / MB,
              video: UPLOAD_LIMITS.video_bytes / MB,
            })}
          </p>
          <p className="fu-line">{tr("files.kept")}</p>
        </div>
      ) : (
        <p className="fu-line">{tr(mode === "off" ? "files.off" : "files.signIn")}</p>
      )}

      {items.length > 0 && (
        <ul className="fu-list" aria-label={tr("files.list")}>
          {items.map((item) => {
            const reads = item.saved?.reader ? READS[item.saved.reader] : null;
            return (
              <li key={item.key}>
                <span className="fu-name">
                  {item.saved && open ? (
                    <a href={`${FILES_API}/${item.saved.id}`} download={item.name}>
                      {item.name}
                    </a>
                  ) : (
                    item.name
                  )}
                </span>
                <span className="fu-size fig">{size(item.bytes)}</span>
                <span
                  className={`fu-state ${item.state}`}
                  aria-live={item.state === "sending" ? "off" : "polite"}
                >
                  {standing(item)}
                </span>
                <button
                  type="button"
                  className="fu-link"
                  aria-label={tr("files.remove", { name: item.name })}
                  onClick={() => void remove(item)}
                >
                  {tr("entity.remove")}
                </button>
                {reads && (
                  <span className="fu-reads">
                    {t.rich(reads.word as "files.stock", {
                      a: (words) => <a href={reads.href}>{words}</a>,
                    })}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {error && (
        <p className="fu-line bad" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
