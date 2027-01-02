// Where the clips' bytes are. Three jobs the small media store (../content/media)
// can't do: a clip of hundreds of megabytes goes to and from the disk as a
// stream, a grant lets a browser send straight to the store, and bytes can be
// deleted by their path alone, when nobody ever confirmed they landed.

import { createReadStream, createWriteStream, promises as fs } from "node:fs";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream } from "node:stream/web";
import type { HeadClip, MintClientToken } from "../content/footage";
import { blobClientToken, blobHead } from "../content/footage";
import type { MediaStore } from "../content/media";
import { LOCAL_MEDIA_ORIGIN, MediaError, configuredMediaStore } from "../content/media";
import { env } from "../env";

export interface ClipStore {
  /** The small store the same bytes sit in: what placing a finished video uses. */
  readonly media: MediaStore;
  /** Lets a browser send straight to the store. Null: files come through the route. */
  readonly mint: MintClientToken | null;
  readonly head: HeadClip;
  put(pathname: string, body: Uint8Array, contentType: string): Promise<{ url: string }>;
  /** From a file on disk. */
  save(
    pathname: string,
    file: string,
    contentType: string,
  ): Promise<{ url: string; bytes: number }>;
  /** To a file on disk. More than `most` bytes stops and throws. */
  fetchTo(url: string, file: string, most: number): Promise<number>;
  /** By address or by path. What is already gone is not an error. */
  del(urlOrPathname: string): Promise<void>;
}

export const BLOB_URL = /^https:\/\/[a-z0-9-]+\.public\.blob\.vercel-storage\.com\//;

/** Over this, the file is sent in parts, as the store advises. Every part counts as an upload. */
const PARTS_OVER = 100 * 1024 * 1024;
const SEND_MS = 180_000;
const SMALL_MS = 20_000;

/** Counts what passes, and stops at the limit: a store's word about a size isn't enough. */
function atMost(most: number, count: (bytes: number) => void): Transform {
  let seen = 0;
  return new Transform({
    transform(chunk: Buffer, _encoding, done) {
      seen += chunk.byteLength;
      count(seen);
      if (seen > most) done(new MediaError("the stored file is over the size cap", 413));
      else done(null, chunk);
    },
  });
}

export function blobClipStore(media: MediaStore): ClipStore {
  const token = env.BLOB_READ_WRITE_TOKEN;
  return {
    media,
    mint: blobClientToken,
    head: blobHead,
    put: (pathname, body, contentType) => media.put(pathname, body, contentType),
    async save(pathname, file, contentType) {
      const { size } = await fs.stat(file);
      const { put } = await import("@vercel/blob");
      const { url } = await put(
        pathname,
        size > PARTS_OVER ? createReadStream(file) : await fs.readFile(file),
        {
          access: "public",
          addRandomSuffix: false,
          contentType,
          token,
          multipart: size > PARTS_OVER,
          abortSignal: AbortSignal.timeout(SEND_MS),
        },
      );
      return { url, bytes: size };
    },
    async fetchTo(url, file, most) {
      if (!BLOB_URL.test(url)) throw new MediaError("that address isn't in the media store", 422);
      const res = await fetch(url, { signal: AbortSignal.timeout(SEND_MS) });
      if (!res.ok || !res.body) {
        throw new MediaError(`the stored file couldn't be read (${res.status})`, 502);
      }
      let bytes = 0;
      await pipeline(
        Readable.fromWeb(res.body as ReadableStream<Uint8Array>),
        atMost(most, (n) => (bytes = n)),
        createWriteStream(file),
      );
      return bytes;
    },
    async del(target) {
      const { del } = await import("@vercel/blob");
      await del(target, { token, abortSignal: AbortSignal.timeout(SMALL_MS) });
    },
  };
}

/** Over a store in memory or on a developer's disk: everything is small enough to hold. */
export function smallClipStore(
  media: MediaStore,
  origin: string,
  mint: MintClientToken | null = null,
): ClipStore {
  const read = (url: string, most: number) => {
    if (!media.get) throw new MediaError("no reading from this store", 503);
    return media.get(url, most);
  };
  return {
    media,
    mint,
    async head(pathname) {
      const url = `${origin}/${pathname}`;
      const body = await read(url, Number.MAX_SAFE_INTEGER).catch((error: unknown) => {
        if (error instanceof MediaError && error.status === 404) return null;
        throw error;
      });
      return body && { url, size: body.byteLength, contentType: "" };
    },
    put: (pathname, body, contentType) => media.put(pathname, body, contentType),
    async save(pathname, file, contentType) {
      const body = new Uint8Array(await fs.readFile(file));
      const { url } = await media.put(pathname, body, contentType);
      return { url, bytes: body.byteLength };
    },
    async fetchTo(url, file, most) {
      const body = await read(url, most);
      await fs.writeFile(file, body);
      return body.byteLength;
    },
    del: (target) => media.del(target.startsWith("http") ? target : `${origin}/${target}`),
  };
}

/** The store by environment, or null where uploads aren't set up (production without a token). */
export function configuredClipStore(): ClipStore | null {
  const media = configuredMediaStore();
  if (!media) return null;
  return media.kind === "vercel_blob"
    ? blobClipStore(media)
    : smallClipStore(media, LOCAL_MEDIA_ORIGIN);
}

export function uploadWay(store: ClipStore | null): "client" | "server" | "none" {
  return !store ? "none" : store.mint ? "client" : "server";
}
