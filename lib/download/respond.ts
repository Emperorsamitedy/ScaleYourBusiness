// A download as an answer to a request (TASKS-TEDI 129): Excel or PDF, with
// the right type and name. It holds the business's own figures, so nothing
// between here and the person may keep a copy.

import { toPdf } from "./pdf";
import type { DownloadDoc } from "./types";
import { toXlsx } from "./xlsx";

export type DownloadFormat = "xlsx" | "pdf";

const TYPES: Readonly<Record<DownloadFormat, string>> = {
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pdf: "application/pdf",
};

/** The format a request asks for (?format=), or null when it is neither. */
export function formatFrom(value: string | null): DownloadFormat | null {
  return value === "xlsx" || value === "pdf" ? value : null;
}

/**
 * Pure: the Content-Disposition of a file. Its real name goes in filename*
 * (RFC 6266), and an ASCII one beside it for whatever can't read that.
 */
export function disposition(filename: string, format: DownloadFormat): string {
  // What a path, a header or Windows would trip on.
  const safe = filename
    .normalize("NFC")
    .replace(/[\p{Cc}\p{Cf}\p{Cs}"<>:|?*/\\]/gu, " ")
    .replace(/\s+/g, " ")
    .replace(/^[. ]+|[. ]+$/g, "");
  const name = [...safe].slice(0, 100).join("").trim() || "scalex";
  const ascii =
    name
      .normalize("NFKD")
      .replace(/\p{M}/gu, "")
      .replace(/[^A-Za-z0-9 ._()-]+/g, "-")
      .replace(/^[-. ]+|[-. ]+$/g, "") || "scalex";
  const whole = encodeURIComponent(`${name}.${format}`).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `attachment; filename="${ascii}.${format}"; filename*=UTF-8''${whole}`;
}

export async function respond(doc: DownloadDoc, format: DownloadFormat): Promise<Response> {
  const bytes = format === "xlsx" ? toXlsx(doc) : await toPdf(doc);
  return new Response(Buffer.from(bytes), {
    status: 200,
    headers: {
      "Content-Type": TYPES[format],
      "Content-Length": String(bytes.byteLength),
      "Content-Disposition": disposition(doc.filename, format),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
