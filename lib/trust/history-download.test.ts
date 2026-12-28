// TASKS-TEDI 129: the history as a document.

import { describe, expect, it, vi } from "vitest";

vi.mock("../../db", () => ({ db: {} }));

import type { LedgerFilter, LedgerProposal } from "../../components/trust/ledger";
import { factRow, proposalRows } from "../../components/trust/ledger";
import type { AppLocale } from "../i18n/locales";
import { trFor } from "../i18n/server-tr";
import { historyDoc } from "./history-download";

const NOW = new Date("2026-10-17T14:00:00Z");
const proposal = (over: Partial<LedgerProposal> = {}): LedgerProposal => ({
  id: "f2333b52-29ec-40c2-849c-f56ddba2e4ca",
  status: "pending",
  module: "ads",
  created_at: "2026-10-17 10:20:35+00",
  decided_at: null,
  expires_at: "2026-10-31 15:20:35+00",
  execute_not_before: null,
  rejection_reason: null,
  blocked_by_limit: null,
  action: { summary: "=Pause the autumn campaign" },
  ...over,
});

const doc = (filter: LedgerFilter, p = proposal(), locale: AppLocale = "en") => {
  const w = { tr: trFor(locale, "ledgerWords"), locale };
  return historyDoc({
    rows: [
      ...proposalRows(p, null, NOW.getTime(), w),
      factRow(
        {
          id: "0c1d2e3f-0000-0000-0000-000000000000",
          key: "operations.shipping_cost",
          label: "shipping cost",
          from: "8.9 EUR",
          to: "9.38 EUR",
          at: "2026-10-14 09:00:00+00",
          by: "connector",
        },
        w,
      ),
    ],
    filter,
    business: "Fernhill",
    now: NOW,
    locale,
    words: {
      tr: trFor(locale, "exports"),
      history: trFor(locale, "history", "Lex"),
      plain: trFor(locale, "history.plain", "Lex"),
      ledger: w.tr,
    },
  });
};
const text = (c: unknown) => (c as { text: string }).text;

describe("historyDoc", () => {
  it("holds every line of the tab, newest first, in the screen's words", () => {
    const d = doc(
      "everything",
      proposal({ status: "rejected", decided_at: "2026-10-17 11:40:00+00" }),
    );
    expect(d.sections[0]!.rows.map((r) => text(r[1]))).toEqual([
      "You declined",
      "Lex suggested",
      "Figure updated from your connections",
    ]);
    expect(d.period).toBeUndefined();
    expect(d.filename).toBe("scalex-history-2026-10-17");
  });

  it("a chosen tab holds only its own lines and says which it is", () => {
    const d = doc("facts");
    expect(d.sections[0]!.rows).toHaveLength(1);
    expect(text(d.sections[0]!.rows[0]![2])).toBe("shipping cost: 8.9 EUR → 9.38 EUR");
    expect(d.period).toBe("Figures updated");
    expect(d.filename).toBe("scalex-history-facts-2026-10-17");
    expect(doc("ran").sections[0]!.rows).toEqual([]);
  });

  it("an approved change still to run says its day, not only a clock time", () => {
    const d = doc(
      "decisions",
      proposal({
        status: "approved",
        decided_at: "2026-10-17 13:00:00+00",
        execute_not_before: "2026-10-18 09:00:00+00",
      }),
    );
    const approved = d.sections[0]!.rows.find((r) => text(r[1]) === "You approved");
    expect(text(approved?.[3])).toMatch(/runs on .*18/i);
  });

  it("speaks the reader's language", () => {
    const d = doc("everything", proposal(), "hu-HU");
    expect(d.sections[0]!.columns[0]!.label).toBe("Mikor");
    expect(text(d.sections[0]!.rows[0]![1])).not.toBe("Lex suggested");
  });
});
