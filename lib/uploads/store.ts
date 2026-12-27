// Where a person's own files are kept (TASKS-TEDI 49): PRIVATE storage, never
// the public store that holds rendered posts (lib/content/media). A Vercel
// Blob store is public or private as a whole, chosen when it is made, so this
// is a second store with its own token, PRIVATE_BLOB_READ_WRITE_TOKEN. A
// private object's address opens nothing without that token
// (vercel.com/docs/vercel-blob/private-storage, read 2026-12-26).

import { promises as fs } from "node:fs";
import path from "node:path";
import { env, privateBlobTokenSet } from "../env";

export interface StoredFile {
  bytes: number;
  content_type: string | null;
  body: ReadableStream<Uint8Array>;
}

/** What a private file store does. No call returns an address. */
export interface PrivateFileStore {
  readonly kind: "vercel_blob_private" | "local_disk" | "memory";
  /** Only where files come through ScaleX: production's go straight to storage. */
  put?(pathname: string, body: Uint8Array): Promise<void>;
  /** Null when nothing is stored there. */
  open(pathname: string): Promise<StoredFile | null>;
  /** Deleting what is already gone is not an error. */
  del(pathname: string): Promise<void>;
}

const TIMEOUT_MS = 20_000;
/** A 200 MB video read back over a slow line. */
const READ_TIMEOUT_MS = 240_000;

function privateBlobStore(): PrivateFileStore {
  const token = () => env.PRIVATE_BLOB_READ_WRITE_TOKEN;
  return {
    kind: "vercel_blob_private",
    async open(pathname) {
      const { get, head } = await import("@vercel/blob");
      // The size comes from the store's record: a read may be compressed on the way.
      const meta = await head(pathname, {
        token: token(),
        abortSignal: AbortSignal.timeout(TIMEOUT_MS),
      }).catch((error: unknown) => {
        if (error instanceof Error && error.name === "BlobNotFoundError") return null;
        throw error;
      });
      if (meta === null) return null;
      const found = await get(pathname, {
        access: "private",
        token: token(),
        useCache: false,
        abortSignal: AbortSignal.timeout(READ_TIMEOUT_MS),
      });
      if (!found || found.statusCode !== 200) return null;
      return { bytes: meta.size, content_type: meta.contentType, body: found.stream };
    },
    async del(pathname) {
      const { del } = await import("@vercel/blob");
      await del(pathname, { token: token(), abortSignal: AbortSignal.timeout(TIMEOUT_MS) });
    },
  };
}

const streamOf = (body: Uint8Array): ReadableStream<Uint8Array> =>
  new ReadableStream({
    start(controller) {
      controller.enqueue(body);
      controller.close();
    },
  });

/** Only the shape filePath (./files) makes: no "..", no absolute path. */
const PATH = /^uploads\/[0-9a-f-]{36}\/[0-9a-f]{32}\.[a-z0-9]{2,4}$/;

/** A developer's machine with no token: files under .data (gitignored). */
export function localDiskFileStore(
  root = path.join(process.cwd(), ".data", "private-files"),
): PrivateFileStore {
  const at = (pathname: string): string => {
    if (!PATH.test(pathname)) throw new Error("not a path this store made");
    // Ignored by the build's tracing, or the whole project is packed into every
    // function that reads files, over Vercel's size limit (as lib/content/media).
    return path.join(/* turbopackIgnore: true */ root, ...pathname.split("/"));
  };
  return {
    kind: "local_disk",
    async put(pathname, body) {
      const file = at(pathname);
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, body, { flag: "wx" });
    },
    async open(pathname) {
      const body = await fs.readFile(at(pathname)).catch(() => null);
      return body && { bytes: body.byteLength, content_type: null, body: streamOf(body) };
    },
    async del(pathname) {
      await fs.rm(at(pathname), { force: true });
    },
  };
}

/** Tests: what production's store would hold, without a network. */
export function memoryFileStore(): PrivateFileStore & {
  objects: Map<string, { body: Uint8Array; content_type: string | null }>;
} {
  const objects = new Map<string, { body: Uint8Array; content_type: string | null }>();
  return {
    kind: "memory",
    objects,
    async put(pathname, body) {
      objects.set(pathname, { body, content_type: null });
    },
    async open(pathname) {
      const o = objects.get(pathname);
      return o
        ? { bytes: o.body.byteLength, content_type: o.content_type, body: streamOf(o.body) }
        : null;
    },
    async del(pathname) {
      objects.delete(pathname);
    },
  };
}

/**
 * The store files go to, by environment: the private Blob store when its
 * token is set, this machine's disk outside production, and none in
 * production without the token. Never the public store.
 */
export function configuredFileStore(): PrivateFileStore | null {
  if (privateBlobTokenSet()) return privateBlobStore();
  return process.env.NODE_ENV === "production" ? null : localDiskFileStore();
}
