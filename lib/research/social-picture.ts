// A profile picture reduced to 64 bits, so two platforms' pictures can be
// compared without keeping either (task 69 of TASKS-TEDI). The picture comes
// from the address the platform's own API gave for a connected account, on
// the platform's own picture host; anything else is not fetched.
//
// sharp comes with Next.js as an optional part. Where it isn't installed the
// answer is null, and the check says nothing about pictures.

/** The platforms' picture hosts. */
const PICTURE_HOST =
  /(^|\.)(fbcdn\.net|fbsbx\.com|cdninstagram\.com|tiktokcdn(-[a-z]+)?\.com|tiktokcdn-[a-z]+\.com)$/i;
const MAX_BYTES = 2_000_000;
const TIMEOUT_MS = 8_000;

/** Pure: whether a picture's address is on a platform's own picture host, over https. */
export function pictureAddress(raw: string): boolean {
  try {
    const url = new URL(raw);
    return url.protocol === "https:" && PICTURE_HOST.test(url.hostname);
  } catch {
    return false;
  }
}

/** Pure: 9 by 8 grey pixels as 16 hex digits: each bit says whether a pixel is brighter than the next. */
export function printOf(grey: Uint8Array): string | null {
  if (grey.length !== 72) return null;
  let hex = "";
  for (let row = 0; row < 8; row++) {
    let byte = 0;
    for (let col = 0; col < 8; col++) {
      byte = byte * 2 + (grey[row * 9 + col]! > grey[row * 9 + col + 1]! ? 1 : 0);
    }
    hex += byte.toString(16).padStart(2, "0");
  }
  return hex;
}

/** The body, or null once it passes the cap: a length nobody declared is counted as it arrives. */
async function capped(res: Response): Promise<Buffer | null> {
  const reader = res.body?.getReader();
  if (!reader) return null;
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(parts);
    size += value.byteLength;
    if (size > MAX_BYTES) {
      await reader.cancel();
      return null;
    }
    parts.push(value);
  }
}

/** The print of the picture at an address, or null when it can't be read. Never throws. */
export async function picturePrint(
  raw: string,
  fetchFn: typeof fetch = fetch,
): Promise<string | null> {
  if (!pictureAddress(raw)) return null;
  try {
    const res = await fetchFn(raw, {
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok || Number(res.headers.get("content-length") ?? 0) > MAX_BYTES) return null;
    const bytes = await capped(res);
    if (bytes === null || bytes.length === 0) return null;
    const { default: sharp } = await import("sharp");
    const grey = await sharp(bytes)
      .flatten({ background: "#ffffff" })
      .greyscale()
      .resize(9, 8, { fit: "fill" })
      .raw()
      .toBuffer();
    return printOf(grey);
  } catch {
    return null;
  }
}
