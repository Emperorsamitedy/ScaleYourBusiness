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
import { useIntakeWords } from "./words";
import "@/app/uploads.css";

const API = "/api/intake/files";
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
  saved: SavedFile | null;
}

/** Where the page that reads this kind of file is. */
const READS: Record<NonNullable<SavedFile["reader"]>, { word: string; href: string }> = {
  bank_statement: { word: "files.statement", href: "/connections?tab=files" },
  stock: { word: "files.stock", href: "/stock" },
};

class Refused extends Error {
  constructor(readonly code: UploadRefusal) {
    super(code);
  }
}

async function ask<T>(init: RequestInit): Promise<T> {
  const res = await fetch(API, { method: "POST", ...init });
  const body = (await res.json().catch(() => ({}))) as T & { code?: UploadRefusal };
  if (!res.ok) throw new Refused(body.code ?? "failed");
  return body;
}

const jsonOf = (body: Record<string, unknown>, signal: AbortSignal): RequestInit => ({
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
  signal,
});

/** One file on its way: granted, sent, then confirmed by what arrived. */
async function send(
  file: File,
  mode: UploadMode,
  signal: AbortSignal,
  on: (state: "sending" | "checking", percent: number) => void,
): Promise<SavedFile> {
  if (mode === "direct") {
    const form = new FormData();
    form.set("file", file);
    return ask<SavedFile>({ body: form, signal });
  }
  const grant = await ask<{ id: string; pathname: string; content_type: string; token: string }>(
    jsonOf({ action: "grant", name: file.name, bytes: file.size }, signal),
  );
  const { put } = await import("@vercel/blob/client");
  await put(grant.pathname, file, {
    access: "private",
    token: grant.token,
    contentType: grant.content_type,
    multipart: file.size > 20 * MB,
    abortSignal: signal,
    onUploadProgress: (p) => on("sending", Math.floor(p.percentage)),
  });
  on("checking", 100);
  return ask<SavedFile>(jsonOf({ action: "confirm", id: grant.id }, signal));
}

const savedItem = (f: SavedFile): Item => ({
  key: f.id,
  name: f.name,
  bytes: f.bytes,
  state: "saved",
  percent: 100,
  why: null,
  saved: f,
});

export function FileUpload({
  labelledBy,
  onFiles,
}: {
  /** The id of the question's own words. */
  labelledBy?: string;
  /** How many files are saved, and whether any is still on its way. */
  onFiles: (now: { saved: number; busy: boolean }) => void;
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
      const res = await fetch(API, { cache: "no-store" });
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
  useEffect(() => report.current({ saved, busy }), [saved, busy]);

  const change = (key: string, next: Partial<Item>) =>
    setItems((all) => all.map((i) => (i.key === key ? { ...i, ...next } : i)));

  const add = (files: FileList | null) => {
    if (!files || !open) return;
    setError(null);
    for (const file of Array.from(files)) {
      nth.current += 1;
      const key = `new-${nth.current}`;
      const why = refusalFor(file.name, file.size);
      const base = { key, name: file.name, bytes: file.size, percent: 0, saved: null };
      setItems((all) => [...all, { ...base, why, state: why === null ? "sending" : "refused" }]);
      if (why !== null) continue;
      const stop = new AbortController();
      going.current.set(key, stop);
      const slot = nth.current % AT_ONCE;
      line.current[slot] = (line.current[slot] ?? Promise.resolve()).then(async () => {
        try {
          if (stop.signal.aborted) return;
          const done = await send(file, mode, stop.signal, (state, percent) =>
            change(key, { state, percent }),
          );
          // Taken back while it was being checked: it is saved by now, so it goes again.
          if (stop.signal.aborted) await fetch(`${API}/${done.id}`, { method: "DELETE" });
          else change(key, { state: "saved", saved: done, bytes: done.bytes });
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
    if (item.saved) {
      const res = await fetch(`${API}/${item.saved.id}`, { method: "DELETE" }).catch(() => null);
      // 404: it is already gone.
      if (!res || (!res.ok && res.status !== 404)) {
        setError(tr("files.removeFailed"));
        return;
      }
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
    }).format(big ? bytes / MB : Math.max(1, bytes / 1024));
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
                    <a href={`${API}/${item.saved.id}`} download={item.name}>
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
