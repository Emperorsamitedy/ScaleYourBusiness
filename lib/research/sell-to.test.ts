// Item 51 of TASKS-TEDI — the countries in an answer, in the app's seven
// languages, and what can't be read given back as written.

import { describe, expect, it } from "vitest";
import { LOCALES } from "../i18n/locales";
import { countriesNamed, countryNamed } from "./sell-to";

describe("the countries a person named", () => {
  it("reads every member state's name in every language of the app", () => {
    for (const locale of LOCALES) {
      const of = new Intl.DisplayNames([locale], { type: "region" });
      for (const code of ["HU", "AT", "DE", "RO", "SK", "FR", "ES", "NL", "CZ", "GB", "US", "EU"]) {
        expect(countryNamed(of.of(code)!), `${locale} ${code}`).toBe(code);
      }
    }
  });

  it("reads a list as people write one", () => {
    const codes = (t: string) => countriesNamed(t).codes;
    expect(codes("Magyarország, Ausztria és Németország")).toEqual(["HU", "AT", "DE"]);
    expect(codes("Nemetorszag; Nagy-Britannia")).toEqual(["DE", "GB"]);
    expect(codes("匈牙利、德国和奥地利")).toEqual(["HU", "DE", "AT"]);
    expect(codes("the EU & UK")).toEqual(["EU", "GB"]);
    expect(codes("Bosnia and Herzegovina")).toEqual(["BA"]);
  });

  it("gives back what is no country, once, and guesses none", () => {
    expect(countriesNamed("Hungary, everywhere online, Narnia and Narnia")).toEqual({
      codes: ["HU"],
      unread: ["everywhere online", "Narnia"],
    });
    expect(countryNamed("")).toBeNull();
    expect(countryNamed("the")).toBeNull();
  });
});
