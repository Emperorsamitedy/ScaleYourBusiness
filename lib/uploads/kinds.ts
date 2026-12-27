// The files a person may give ScaleX on question 14.1 (TASKS-TEDI 49), and
// how each one is recognised. Pure: the browser checks a file with this
// before it is sent, and the server checks what actually arrived with the
// same rules, by the file's first bytes and never by its name alone.

const MB = 1024 * 1024;

/** The limits, stated once: the screen says them and the server holds them. */
export const UPLOAD_LIMITS = {
  /** A picture or a document. */
  file_bytes: 25 * MB,
  /** A video: about half a minute from a phone in 4K. */
  video_bytes: 200 * MB,
  /** What one business may keep in all. */
  total_bytes: 500 * MB,
  files: 40,
  /** How much of a file's start is looked at. */
  head_bytes: 64 * 1024,
} as const;

/** Extension → the type it is stored as. The browser's own type is often empty or wrong (a .csv, a .heic). */
const TYPES: Readonly<Record<string, string>> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  heic: "image/heic",
  heif: "image/heic",
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  csv: "text/csv",
  txt: "text/plain",
  mp4: "video/mp4",
  mov: "video/quicktime",
};

/** For the file picker's own filter. */
export const UPLOAD_ACCEPT = Object.keys(TYPES)
  .map((e) => `.${e}`)
  .join(",");

/** The extension a stored object carries, per type (the first one listed). */
export function extensionOf(contentType: string): string {
  return Object.keys(TYPES).find((e) => TYPES[e] === contentType) ?? "bin";
}

/** The type a file's name says it is, or null for one that isn't taken. */
export function uploadType(name: string): string | null {
  const dot = name.lastIndexOf(".");
  return dot === -1 ? null : (TYPES[name.slice(dot + 1).toLowerCase()] ?? null);
}

export function maxBytesFor(contentType: string): number {
  return contentType.startsWith("video/") ? UPLOAD_LIMITS.video_bytes : UPLOAD_LIMITS.file_bytes;
}

/** The file's own name, for the person's list only: no path, no control characters, 120 characters. */
export function cleanFileName(name: unknown): string {
  const base = (typeof name === "string" ? name : "").split(/[\\/]/).pop() ?? "";
  // eslint-disable-next-line no-control-regex
  const clean = base.replace(/[\u0000-\u001f\u007f<>"\u202a-\u202e\u2066-\u2069]/g, "").trim();
  if (clean.length <= 120) return clean;
  const dot = clean.lastIndexOf(".");
  const ext = dot > 0 ? clean.slice(dot) : "";
  return `${clean.slice(0, 120 - ext.length)}${ext}`;
}

const ascii = (head: Uint8Array, from: number, to: number): string =>
  String.fromCharCode(...head.subarray(from, to));

const startsWith = (head: Uint8Array, bytes: readonly number[]): boolean =>
  bytes.every((b, i) => head[i] === b);

const HEIC_BRANDS = new Set(["heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1"]);

/** A zip whose first entries are an Office document's, not any zip. */
function officeZip(head: Uint8Array, folder: string): boolean {
  if (!startsWith(head, [0x50, 0x4b, 0x03, 0x04])) return false;
  const names = new TextDecoder("latin1").decode(head);
  if (["word/", "xl/", "ppt/"].some((f) => f !== folder && names.includes(f))) return false;
  return (
    names.includes("[Content_Types].xml") || names.includes("_rels/") || names.includes(folder)
  );
}

/** Text in any usual encoding: no null bytes, nothing that opens another kind of file. */
function plainText(head: Uint8Array): boolean {
  // Excel saves "Unicode text" as UTF-16, which is half null bytes and opens with its mark.
  if (startsWith(head, [0xff, 0xfe]) || startsWith(head, [0xfe, 0xff])) return true;
  if (head.includes(0)) return false;
  if (startsWith(head, [0x50, 0x4b, 0x03, 0x04])) return false; // a zip
  if (/^(%PDF-|MZ|.ELF|#!|GIF8)/.test(ascii(head, 0, 8))) return false;
  const start = new TextDecoder("latin1").decode(head.subarray(0, 512)).trimStart().toLowerCase();
  return !/^(<!doctype html|<html|<script|<svg|<\?xml|<\?php)/.test(start);
}

/** Pure: whether a file's first bytes are the kind its type says. */
export function contentMatches(contentType: string, head: Uint8Array): boolean {
  if (head.byteLength === 0) return false;
  const ftyp = ascii(head, 4, 8) === "ftyp";
  switch (contentType) {
    case "image/jpeg":
      return startsWith(head, [0xff, 0xd8, 0xff]);
    case "image/png":
      return startsWith(head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case "image/gif":
      return /^GIF8[79]a$/.test(ascii(head, 0, 6));
    case "image/webp":
      return ascii(head, 0, 4) === "RIFF" && ascii(head, 8, 12) === "WEBP";
    case "image/heic":
      return ftyp && HEIC_BRANDS.has(ascii(head, 8, 12));
    case "application/pdf":
      // The mark may sit a little way in: some writers put bytes before it.
      return ascii(head, 0, 1024).includes("%PDF-");
    case "video/mp4":
      return ftyp && !HEIC_BRANDS.has(ascii(head, 8, 12));
    case "video/quicktime":
      return (
        (ftyp && !HEIC_BRANDS.has(ascii(head, 8, 12))) ||
        ["moov", "mdat", "wide", "free", "skip"].includes(ascii(head, 4, 8))
      );
    case "text/csv":
    case "text/plain":
      return plainText(head);
    case TYPES.docx:
      return officeZip(head, "word/");
    case TYPES.xlsx:
      return officeZip(head, "xl/");
    case TYPES.pptx:
      return officeZip(head, "ppt/");
    default:
      return false;
  }
}

/** Why a file isn't taken; each has its words in the catalogue (intake.files.why). */
export type UploadRefusal =
  | "type"
  | "empty"
  | "too_big"
  | "content"
  | "too_many"
  | "no_room"
  | "not_arrived"
  | "expired"
  | "wait"
  | "off"
  | "failed";

/** Pure: why a file can't be sent, from its name and size; null when it can. */
export function refusalFor(name: string, bytes: number): UploadRefusal | null {
  const type = uploadType(name);
  if (type === null) return "type";
  if (bytes <= 0) return "empty";
  return bytes > maxBytesFor(type) ? "too_big" : null;
}

/** The screens that already read a kind of spreadsheet a person may put here. */
export type FileReader = "bank_statement" | "stock";

/** Pure: the files an answer to a file question names ({ file_ids: [...] }); null for any other value. */
export function fileIdsOf(value: unknown): unknown[] | null {
  const ids =
    typeof value === "object" && value !== null ? (value as { file_ids?: unknown }).file_ids : null;
  return Array.isArray(ids) ? ids : null;
}

/** Pure: that answer as the record prints it, "3 files". */
export function fileCountWords(value: unknown): string | null {
  const n = fileIdsOf(value)?.length;
  return n === undefined ? null : `${n} file${n === 1 ? "" : "s"}`;
}

/** One saved file, as the person's own list shows it. */
export interface SavedFile {
  id: string;
  name: string;
  bytes: number;
  reader: FileReader | null;
}

/**
 * How a file travels: "blob" straight to private storage, "direct" through
 * ScaleX to this machine's disk (development), "off" when no storage is set
 * up, "sign_in" for someone with no account yet.
 */
export type UploadMode = "blob" | "direct" | "off" | "sign_in";

export interface FilesView {
  mode: UploadMode;
  files: SavedFile[];
}
