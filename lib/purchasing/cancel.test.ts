// LX-O3 (the owner, 2026-11-29) — a sent order's cancellation, the pure half:
// the email's words in the business's language, the fingerprint, the route,
// the proposal's labels, and the refusals that need no database. Each rule
// has a passing and a failing case. The database half (proposing one for a
// sent order and running it through the engine) is purchase-order-cancel.test.ts.

import "dotenv/config";
process.env.CONNECTOR_KEY ??= "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

import { describe, expect, it } from "vitest";
import { englishWords, wordsFor } from "../i18n/recipient";
import type { PoCancellation } from "./po";
import { PO_CANCEL_KIND, PO_CANCEL_OP, poCancelEmail, poCancelSha256 } from "./po";
import {
  CANCEL_NEEDS_CONFIRMING,
  PO_CANCEL_REF_PREFIX,
  isPoCancellationProposal,
  openCancellation,
  poCancellationPlanFor,
  poCancellationProposal,
  staleCancellation,
  storedCancellation,
} from "./cancel";
import { PO_WORDS } from "./send";

const c = (over: Partial<PoCancellation> = {}): PoCancellation => ({
  po_proposal_id: "11111111-2222-4333-8444-555555555555",
  number: "PO-0007",
  business: "Fernhill Ceramics",
  supplier: { id: "sup-1", name: "Midland Clay", email: "orders@midland.test" },
  sent_on: "2026-11-20",
  reason: null,
  replaced: false,
  prepared_on: "2026-12-01",
  ...over,
});

const EN = () => englishWords(PO_WORDS);

describe("LX-O3 the cancellation email", () => {
  it("asks the supplier to cancel order <number> of <date>, from the business, in plain words", () => {
    const mail = poCancelEmail(c(), EN());
    expect(mail.subject).toBe("Cancellation of purchase order PO-0007");
    expect(mail.text).toBe(
      [
        "Hello Midland Clay,",
        "Fernhill Ceramics asks you to cancel purchase order PO-0007, sent to you on 20 Nov 2026.",
        "Please reply to this email to confirm the order is cancelled, and say if anything from it has already been shipped or invoiced.",
        "Thank you,\nFernhill Ceramics",
        "This cancellation was prepared with ScaleX, an AI assistant, and approved by the business before it was sent. Replies go to the business directly.",
      ].join("\n\n"),
    );
    // No reason given, no replacement: neither line appears.
    expect(mail.text).not.toContain("Reason:");
    expect(mail.text).not.toContain("new order");
  });

  it("carries the owner's reason and says a replacement follows, when there is one", () => {
    const mail = poCancelEmail(c({ reason: "We ordered the wrong glaze.", replaced: true }), EN());
    expect(mail.text).toContain("Reason:\nWe ordered the wrong glaze.");
    expect(mail.text).toContain("A new order replacing it follows in a separate email.");
    expect(mail.html).toContain("<strong>Reason:</strong><br>We ordered the wrong glaze.");
  });

  it("escapes every value from data in the HTML part", () => {
    const mail = poCancelEmail(
      c({ business: "A&B <Ltd>", reason: "<script>x</script>\nline two" }),
      EN(),
    );
    expect(mail.html).not.toContain("<script>");
    expect(mail.html).toContain("A&amp;B &lt;Ltd&gt;");
    expect(mail.html).toContain("&lt;script&gt;x&lt;/script&gt;<br>line two");
  });

  it("is in the business's language, the way the order's email is", async () => {
    const hu = poCancelEmail(c(), await wordsFor("hu-HU", PO_WORDS));
    expect(hu.subject).toBe("Megrendelés lemondása: PO-0007");
    expect(hu.text).toContain("Fernhill Ceramics kéri a(z) PO-0007 számú megrendelés lemondását");
    expect(hu.text).not.toContain("Please reply");
    const de = poCancelEmail(c({ reason: "Falsch" }), await wordsFor("de-DE", PO_WORDS));
    expect(de.subject).toBe("Stornierung der Bestellung PO-0007");
    expect(de.text).toContain("Grund:\nFalsch");
  });
});

describe("LX-O3 the fingerprint, the route and the stored shape", () => {
  it("the fingerprint is stable over key order and changes with any value", () => {
    const a = c();
    const reordered = JSON.parse(JSON.stringify({ ...a, supplier: { ...a.supplier } }));
    expect(poCancelSha256(reordered)).toBe(poCancelSha256(a));
    expect(poCancelSha256(c({ supplier: { ...a.supplier, email: "x@evil.test" } }))).not.toBe(
      poCancelSha256(a),
    );
  });

  it("routes only a stock cancellation, to the purchase order provider's cancellation op", () => {
    const row = { id: "p1", module: "stock", action: { kind: PO_CANCEL_KIND } };
    expect(isPoCancellationProposal(row)).toBe(true);
    expect(poCancellationPlanFor(row)).toEqual({
      provider: "purchase_order",
      op: PO_CANCEL_OP,
      params: { proposal_id: "p1" },
    });
    // The order itself, or the kind under another module, isn't routed here.
    expect(poCancellationPlanFor({ ...row, action: { kind: "purchase_order" } })).toBeNull();
    expect(poCancellationPlanFor({ ...row, module: "diagnosis" })).toBeNull();
  });

  it("reads back what it stored, and nothing without a fingerprint", () => {
    const stored = {
      kind: PO_CANCEL_KIND,
      detail: { cancellation: c(), cancellation_sha256: "x" },
    };
    expect(storedCancellation(stored)).toEqual({ cancellation: c(), sha: "x" });
    expect(storedCancellation({ kind: PO_CANCEL_KIND, detail: { cancellation: c() } })).toBeNull();
    expect(storedCancellation(null)).toBeNull();
  });
});

describe("LX-O3 the refusals that need no database", () => {
  it("one cancellation at a time: pending, approved or executed holds the next; rejected and expired don't", () => {
    for (const status of ["pending", "approved", "executed"]) {
      expect(openCancellation([{ status: "rejected" }, { status }])).toEqual({ status });
    }
    expect(openCancellation([{ status: "rejected" }, { status: "expired" }])).toBeNull();
    expect(openCancellation([])).toBeNull();
  });

  it("a yes older than 14 days needs confirming again; a fresh one doesn't", () => {
    const now = new Date("2026-12-01T12:00:00Z");
    expect(staleCancellation("2026-11-25T12:00:00Z", now)).toBeNull();
    expect(staleCancellation(null, now)).toBeNull();
    expect(staleCancellation("2026-11-10T12:00:00Z", now)).toMatch(
      new RegExp(`^${CANCEL_NEEDS_CONFIRMING}`),
    );
  });
});

describe("LX-O3 the proposal", () => {
  const verdict = { verdict: "pass" as const, manual: [] };
  const po = { supplier: { ...c().supplier, email_field: "suppliers.sup-1.email" } };

  it("is irreversible, labelled 'hard' before approval, and names the order, the supplier and the address", () => {
    const now = new Date("2026-12-01T12:00:00Z");
    const p = poCancellationProposal(
      "prof",
      `${PO_CANCEL_REF_PREFIX}${c().po_proposal_id}:1`,
      c({ reason: "Wrong glaze" }),
      po,
      now,
      verdict,
    );
    expect(p.module).toBe("stock");
    expect(p.originating_finding).toMatch(/^stock:po-cancel:/);
    // Never the order's own ref prefix: it isn't counted as an order or listed as one.
    expect(p.originating_finding!.startsWith("stock:po:")).toBe(false);
    expect(p.reversibility.level).toBe("hard");
    expect(p.action.kind).toBe(PO_CANCEL_KIND);
    expect(p.action.summary).toBe(
      "Email Midland Clay to cancel purchase order PO-0007, sent on 2026-11-20",
    );
    expect(p.action.detail).toMatchObject({
      po_proposal_id: c().po_proposal_id,
      number: "PO-0007",
      supplier_name: "Midland Clay",
      supplier_email: "orders@midland.test",
      execute_on_approval: true,
      cancellation_sha256: poCancelSha256(c({ reason: "Wrong glaze" })),
    });
    expect(p.blocked_by_limit).toBeNull();
    expect(Date.parse(p.expires_at) - now.getTime()).toBe(7 * 86_400_000);
    expect(p.scenario.assumptions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ source_field: "suppliers.sup-1.email" }),
        expect.objectContaining({ statement: "Your reason, told to Midland Clay: Wrong glaze" }),
      ]),
    );
  });

  it("a standing rule that blocks it is shown on the proposal, not hidden", () => {
    const p = poCancellationProposal("prof", "stock:po-cancel:x:1", c(), po, new Date(), {
      verdict: "blocked",
      limit: { code: "other", quote: "Never cancel orders.", enforcement: "auto" },
      manual: [],
    });
    expect(p.blocked_by_limit).not.toBeNull();
  });
});
