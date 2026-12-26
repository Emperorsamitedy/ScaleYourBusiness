// The free check's amounts in the reader's money: forints in Hungarian, at the
// last stored rate; euros everywhere else, and whenever there is no rate.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { EntryResultView } from "../../components/entry/EntryResultView";
import entryFile from "../../specs/entry-v1.json";
import { entryOptions } from "../entry/options";
import { oneLeak } from "../entry/one-number";
import { trFor } from "../i18n/server-tr";
import { shownRate } from "./ecb";
import { eurShownAs, eurText, type ShownRate } from "./shown";

const RATE: ShownRate = { currency: "HUF", date: "2026-12-23", per_eur: "384.52" };
/** Spaces of every width as one, so the assertions read. */
const plain = (s: string) => s.replace(/\s/g, " ");

describe("a euro amount shown in forints", () => {
  it("is converted exactly, then rounded to two leading figures", () => {
    // €4,167 × 384.52 = 1 602 294.84 Ft → 1 600 000 Ft
    expect(eurShownAs(416_700, RATE)).toEqual({ amount_minor: 160_000_000, currency: "HUF" });
    expect(eurShownAs(416_700, RATE, 3)).toEqual({ amount_minor: 160_000_000, currency: "HUF" });
    // €10 × 384.52 = 3 845.20 Ft → 3 800 Ft
    expect(eurShownAs(1_000, RATE)).toEqual({ amount_minor: 380_000, currency: "HUF" });
    expect(eurShownAs(0, RATE)).toEqual({ amount_minor: 0, currency: "HUF" });
  });

  it("is a whole number of forints, however small", () => {
    expect(eurShownAs(1, RATE).amount_minor % 100).toBe(0);
  });

  it("reads in forints in Hungarian only, and in euros without a rate", () => {
    expect(plain(eurText(416_700, "hu-HU", RATE))).toBe("1 600 000 Ft");
    expect(eurText(416_700, "hu-HU", null)).not.toMatch(/Ft/);
    expect(eurText(416_700, "en", RATE)).toBe("€4,167");
  });
});

describe("the rate the page is given", () => {
  it("is the last stored one, for a Hungarian reader", async () => {
    const read = vi.fn(async () => ({ ...RATE, source: "ECB daily reference" }));
    expect(await shownRate("hu-HU", "2026-12-25", read)).toEqual(RATE);
    expect(read).toHaveBeenCalledWith("HUF", "2026-12-25");
  });

  it("is never fetched: no language reaches the network, and the others read nothing", async () => {
    const net = vi.spyOn(globalThis, "fetch");
    const read = vi.fn(async () => null);
    expect(await shownRate("en", "2026-12-25", read)).toBeNull();
    expect(read).not.toHaveBeenCalled();
    expect(await shownRate("hu-HU", "2026-12-25", read)).toBeNull();
    expect(net).not.toHaveBeenCalled();
    net.mockRestore();
  });

  it("is euros once the last stored one is more than ten days old", async () => {
    const read = vi.fn(async () => ({ ...RATE, source: "ECB daily reference" }));
    expect(await shownRate("hu-HU", "2027-01-02", read)).toEqual(RATE);
    expect(await shownRate("hu-HU", "2027-01-03", read)).toBeNull();
    expect(await shownRate("hu-HU", "2027-06-01", read)).toBeNull();
  });

  it("is euros when the table can't be read", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const read = vi.fn(async () => {
      throw new Error("down");
    });
    expect(await shownRate("hu-HU", "2026-12-25", read)).toBeNull();
    quiet.mockRestore();
  });
});

describe("the free check in Hungarian", () => {
  it("shows its bands in forints, meeting edge to edge, and sends the same band ids", async () => {
    const tr = trFor("hu-HU", "entry");
    const ft = (await entryOptions("hu-HU", tr, RATE)).bands;
    const eur = (await entryOptions("hu-HU", tr, null)).bands;
    expect(ft.map((b) => plain(b.label))).toEqual([
      "1 600 000 Ft alatt",
      "1 600 000 Ft és 4 800 000 Ft között",
      "4 800 000 Ft és 16 000 000 Ft között",
      "16 000 000 Ft és 48 000 000 Ft között",
      "48 000 000 Ft és 160 000 000 Ft között",
      "160 000 000 Ft fölött",
    ]);
    expect(ft.map((b) => b.value)).toEqual(eur.map((b) => b.value));
    expect(eur.map((b) => b.label).join()).not.toMatch(/Ft/);
    expect(entryFile.monthly_revenue_bands.under_4k.to).toBe(416_700);
  });

  it("shows the result in forints with the rate's day, and leaves the result in euro cents", () => {
    const leak = oneLeak({
      sector: "cafe",
      country: "HU",
      revenue_band: "4k_12k",
      employees: 3,
      channel: "social",
      operations: "by_feel",
    });
    const result = {
      leak,
      comparison: {
        status: "not_enough" as const,
        metric: "revenue_per_employee" as const,
        month: "",
        source: "syb_peer_cohort" as const,
        as_of: "",
      },
      own_minor: 277_800,
    };
    const html = (rate: ShownRate | null) =>
      plain(
        renderToStaticMarkup(
          createElement(EntryResultView, {
            result,
            tr: trFor("hu-HU", "entry"),
            locale: "hu-HU",
            rate,
          }),
        ),
      );
    expect(html(RATE)).toMatch(/\d Ft/);
    expect(html(RATE)).toContain("2026. dec. 23.");
    expect(html(null)).not.toMatch(/ Ft|Központi Bank/);
    expect(result.leak.currency).toBe("EUR");
  });
});
