// The bell's last few lines are History's own (TASKS-TEDI 178).

import { describe, expect, it } from "vitest";
import type { LedgerRow } from "../../components/trust/ledger";
import { trFor } from "../i18n/server-tr";
import { LATEST, latestLines } from "./latest";

const words = { ledger: trFor("en", "ledgerWords"), plain: trFor("en", "history.plain", "Lex") };
const NOW = Date.parse("2027-01-01T12:00:00Z");
const row = (over: Partial<LedgerRow>): LedgerRow => ({
  key: "k",
  kind: "approved",
  at: NOW - 60_000,
  timed: true,
  title: "Lower the price of the lamp",
  ref: "r",
  detail: null,
  actor: "you",
  note: "",
  tone: null,
  ...over,
});
const latest = (...rows: LedgerRow[]) => latestLines(rows, words, NOW);

describe("latestLines", () => {
  it("says the newest few, each with what happened and where it opens", () => {
    const rows = Array.from({ length: LATEST + 2 }, (_, i) =>
      row({ key: `k${i}`, at: NOW - (i + 1) * 60_000, href: `/proposals/${i}` }),
    );
    const said = latest(...rows.reverse());
    expect(said.map((l) => l.key)).toEqual(["k0", "k1", "k2"]);
    expect(said[0]).toEqual({
      key: "k0",
      what: "You approved",
      title: "Lower the price of the lamp",
      at: new Date(NOW - 60_000).toISOString(),
      href: "/proposals/0",
    });
  });

  it("leaves out what the bell lists above them, what goes on, and what has not happened yet", () => {
    expect(
      latest(
        row({ kind: "proposed", waiting: true }),
        row({ kind: "report", percent: 40 }),
        row({ kind: "measured" }),
        row({ at: NOW + 60_000 }),
        row({ at: Number.NaN }),
      ),
    ).toEqual([]);
  });

  it("says figures updated together once, with how many", () => {
    const figure = (key: string) =>
      row({ key, kind: "superseded", actor: "ScaleX", at: NOW - 60_000 });
    expect(latest(figure("a"), figure("b"))).toMatchObject([
      { what: "2 figures updated", title: null },
    ]);
  });
});
