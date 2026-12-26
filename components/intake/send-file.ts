// One file on its way to ScaleX (TASKS-TEDI 49): granted, sent, then
// confirmed by what arrived. Whatever stops it half-way, taken back by the
// person or failed, the place it was given is handed back: a file that is not
// on the screen is not kept either.
//
// Only the sending itself is cut off. A grant or a confirmation is always
// waited for: the server has acted on it by the time the browser drops it.

import type { SavedFile, UploadMode, UploadRefusal } from "@/lib/uploads/kinds";

export const FILES_API = "/api/intake/files";
const PARTS_OVER = 20 * 1024 * 1024;

export class Refused extends Error {
  constructor(readonly code: UploadRefusal) {
    super(code);
  }
}

interface Grant {
  id: string;
  pathname: string;
  content_type: string;
  token: string;
}

async function ask<T>(init: RequestInit): Promise<T> {
  const res = await fetch(FILES_API, { method: "POST", ...init });
  const body = (await res.json().catch(() => ({}))) as T & { code?: UploadRefusal };
  if (!res.ok) throw new Refused(body.code ?? "failed");
  return body;
}

const jsonOf = (body: Record<string, unknown>): RequestInit => ({
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

/** Take a file back, saved or not. False when the server didn't do it; one already gone is done. */
export async function takeBack(id: string): Promise<boolean> {
  const res = await fetch(`${FILES_API}/${id}`, { method: "DELETE" }).catch(() => null);
  return res !== null && (res.ok || res.status === 404);
}

export type PutFile = (
  grant: Grant,
  file: File,
  signal: AbortSignal,
  onPercent: (percent: number) => void,
) => Promise<unknown>;

/** Straight to private storage: a function takes no body over 4.5 MB. */
const putFile: PutFile = async (grant, file, signal, onPercent) => {
  const { put } = await import("@vercel/blob/client");
  return put(grant.pathname, file, {
    access: "private",
    token: grant.token,
    contentType: grant.content_type,
    multipart: file.size > PARTS_OVER,
    abortSignal: signal,
    onUploadProgress: (p) => onPercent(Math.floor(p.percentage)),
  });
};

/** The saved file, or null when it was taken back meanwhile. Throws Refused or the network's own error. */
export async function sendFile(args: {
  file: File;
  mode: UploadMode;
  signal: AbortSignal;
  /** Its id, as soon as it has one. */
  onId: (id: string) => void;
  on: (state: "sending" | "checking", percent: number) => void;
  put?: PutFile;
}): Promise<SavedFile | null> {
  const { file, mode, signal, on } = args;
  let id: string | null = null;
  try {
    let saved: SavedFile;
    if (mode === "direct") {
      const form = new FormData();
      form.set("file", file);
      saved = await ask<SavedFile>({ body: form });
      id = saved.id;
    } else {
      const grant = await ask<Grant>(
        jsonOf({ action: "grant", name: file.name, bytes: file.size }),
      );
      id = grant.id;
      args.onId(id);
      signal.throwIfAborted();
      await (args.put ?? putFile)(grant, file, signal, (percent) => on("sending", percent));
      on("checking", 100);
      saved = await ask<SavedFile>(jsonOf({ action: "confirm", id }));
    }
    signal.throwIfAborted();
    return saved;
  } catch (error) {
    if (id !== null) await takeBack(id);
    if (signal.aborted) return null;
    throw error;
  }
}
