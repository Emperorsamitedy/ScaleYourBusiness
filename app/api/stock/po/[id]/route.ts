// GET /api/stock/po/:id — a purchase order as a document (P6-04).
//
// The order the owner made (and approved, or not yet), laid out as a
// printable page in the business's language: what they download, keep,
// print or save as a PDF from the browser. With ?download=1, an old link,
// it comes as a file. With ?format=pdf (P6-09) it is a real PDF, always as a
// file (PO-0007.pdf): the same order and words, in the business's language
// when the PDF's font covers it, else English (lib/purchasing/pdf). With
// ?format=xlsx it is the order as an Excel file (TASKS-TEDI 129,
// lib/purchasing/order-download), in the business's language. Read-only,
// behind the one door (lib/auth/access), and only the caller's own
// business's order: a foreign id is "no such order" (404).

import { type NextRequest, NextResponse } from "next/server";
import { resolveAccess } from "../../../../../lib/auth/access";
import { logSafeError } from "../../../../../lib/core/log-safe";
import { formatFrom, respond } from "../../../../../lib/download/respond";
import { wordsFor } from "../../../../../lib/i18n/recipient";
import { orderDoc } from "../../../../../lib/purchasing/order-download";
import {
  pdfLocale,
  poPdfFilename,
  renderPurchaseOrderPdf,
} from "../../../../../lib/purchasing/pdf";
import { poDocument } from "../../../../../lib/purchasing/po";
import { PO_WORDS, poForDocument } from "../../../../../lib/purchasing/send";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const access = await resolveAccess();
  if (!access) return NextResponse.json({ error: "no intake session" }, { status: 401 });
  const { id } = await params;
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "no such order" }, { status: 404 });
  const format = request.nextUrl.searchParams.get("format");
  // Without a format it is the page to print; one ScaleX doesn't make is refused, as everywhere.
  if (format !== null && formatFrom(format) === null) {
    return NextResponse.json({ error: "format must be xlsx or pdf" }, { status: 400 });
  }
  try {
    const found = await poForDocument(access.profile_id, id);
    if (!found) return NextResponse.json({ error: "no such order" }, { status: 404 });
    if (format === "xlsx") {
      const doc = orderDoc({
        po: found.po,
        status: found.status,
        words: await wordsFor(found.locale, PO_WORDS),
        tr: (await wordsFor(found.locale, "exports")).t,
        now: new Date(),
      });
      return await respond(doc, "xlsx");
    }
    if (format === "pdf") {
      const pdf = await renderPurchaseOrderPdf(
        found.po,
        await wordsFor(pdfLocale(found.locale), PO_WORDS),
        found.status,
      );
      return new NextResponse(Buffer.from(pdf), {
        status: 200,
        headers: {
          "Content-Type": "application/pdf",
          "Content-Length": String(pdf.byteLength),
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
          "Content-Disposition": `attachment; filename="${poPdfFilename(found.po)}"`,
        },
      });
    }
    const html = poDocument(found.po, await wordsFor(found.locale, PO_WORDS), found.status);
    const download = request.nextUrl.searchParams.get("download") === "1";
    return new NextResponse(html, {
      status: 200,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "private, no-store",
        // The page carries no script and loads nothing from anywhere else.
        "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'",
        "X-Content-Type-Options": "nosniff",
        ...(download
          ? { "Content-Disposition": `attachment; filename="${found.po.number}.html"` }
          : {}),
      },
    });
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "purchase_order_document_failed",
        account_id: access.account_id,
        ...logSafeError(error),
      }),
    );
    return NextResponse.json({ error: "something went wrong on our side" }, { status: 500 });
  }
}
