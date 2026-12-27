// Countries as owners type them, in the app's seven languages.

import { describe, expect, it } from "vitest";
import { zoneForCountry } from "../hours/timezone";
import { MULTI_ZONE, SINGLE_ZONE, countryCode, countryList } from "./country";

const LANGUAGES = ["en", "es-ES", "de-DE", "fr-FR", "hu-HU", "ru-RU", "zh-Hans"];

describe("countryCode", () => {
  it("reads every country it holds in each of the app's languages", () => {
    for (const language of LANGUAGES) {
      const names = new Intl.DisplayNames([language], { type: "region" });
      for (const code of [...Object.keys(SINGLE_ZONE), ...Object.keys(MULTI_ZONE)]) {
        expect(countryCode(names.of(code)!), `${language}: ${names.of(code)}`).toBe(code);
      }
    }
  });

  it("reads everyday names, missing accents and an article", () => {
    expect(countryCode("Németország")).toBe("DE");
    expect(countryCode("nemetorszag")).toBe("DE");
    expect(countryCode("Frankreich")).toBe("FR");
    expect(countryCode("les Pays-Bas")).toBe("NL");
    expect(countryCode("Nagy-Britannia")).toBe("GB");
    expect(countryCode("США")).toBe("US");
  });

  it('reads "No" as an answer, and "NO" as Norway\'s code', () => {
    for (const raw of ["No", "no", " No "]) expect(countryCode(raw), raw).toBeNull();
    expect(countryCode("NO")).toBe("NO");
  });

  it("reads a short form with full stops, and a part of the United Kingdom", () => {
    expect(countryCode("U.S.")).toBe("US");
    expect(countryCode("Skócia")).toBe("GB");
  });

  it("doesn't guess: a shared name, a city, a sentence or a country it doesn't hold is unread", () => {
    for (const raw of ["Congo", "Guinea", "Georgia", "Berlin", "valahol Németországban", "", "ZZ"])
      expect(countryCode(raw), raw).toBeNull();
  });
});

describe("countryList", () => {
  it("splits a list in the owner's language", () => {
    expect(countryList("Magyarország, Ausztria és Németország").codes).toEqual(["HU", "AT", "DE"]);
    expect(countryList("Francia e Italia")).toEqual({ codes: ["FR", "IT"], unread: [] });
    expect(countryList("德国、法国和奥地利").codes).toEqual(["DE", "FR", "AT"]);
    expect(countryList("Deutschland und Atlantis")).toEqual({
      codes: ["DE"],
      unread: ["Atlantis"],
    });
  });
});

describe("zoneForCountry", () => {
  it("follows the name in any of the languages, and still says why it can't", () => {
    expect(zoneForCountry("Deutschland")).toEqual({ zone: "Europe/Berlin", country: "DE" });
    expect(zoneForCountry("Németország")).toEqual({ zone: "Europe/Berlin", country: "DE" });
    expect(zoneForCountry("Spanyolország").zone).toBeNull();
    expect(zoneForCountry("Atlantis").zone).toBeNull();
  });
});
