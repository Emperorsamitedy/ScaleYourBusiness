// L-3a: a recorded fact named in the person's language from the bank's
// overlay — and English left exactly as the screens always printed it.

import "dotenv/config";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { entityTextValue, factWords, labelFactMap, labelHistory, valueWordsOf } from "./fact-words";
import type { OverlayWords } from "./words";
import { ENGLISH_WORDS, bankWords } from "./words";
import { trFor } from "../i18n/server-tr";
import { LOCALES } from "../i18n/locales";
import { factLabel, factValue } from "../../components/intake/record";
import { ENGLISH_FS, valueView } from "../../components/profile/model";
import { valueText } from "../../components/report/panel";
import type { RecordFact } from "../intake/types";
import { optionLabelsOf } from "../profile/factsheet";

const overlay = (l: string) =>
  JSON.parse(
    readFileSync(join(process.cwd(), "specs", `question-bank-v1.${l}.json`), "utf8"),
  ) as OverlayWords;
const DE = factWords(bankWords("de-DE", overlay("de-DE")));
const ID = "0f8fad5b-d9cb-469f-a165-70867728950e";

describe("factWords", () => {
  it("English keeps the key's own words and names a code as the option the owner chose", () => {
    const en = factWords(ENGLISH_WORDS);
    expect(en.label("revenue.monthly_revenue")).toBeNull();
    expect(en.value("identity.business_type", { code: "salon_beauty" })).toBe(
      "Hair or beauty salon",
    );
    expect(en.value("identity.business_type", { code: "restaurant" })).toBe("Restaurant");
    expect(en.value("identity.stage", { code: "operating" })).toBe("Operating");
    expect(en.value("identity.sells", [{ code: "physical_products" }, { code: "services" }])).toBe(
      "Physical products, Services",
    );
    // Owner text is never a code, so it keeps its own words.
    expect(en.textValue("identity.description", "we make mugs")).toBeNull();
    const map = { "a.b": { value: "x" } };
    expect(labelFactMap(map, en)).toBe(map);
    expect(labelFactMap({ "identity.business_type": { value: "ecommerce store" } }, en)).toEqual({
      "identity.business_type": { value: "ecommerce store", value_words: "Online shop" },
    });
  });

  it("labels a fact by its question's prompt, and an entity field by its own", () => {
    const de = overlay("de-DE");
    expect(DE.label("identity.legal_name")).toBe(de.questions?.["1.1"]?.prompt);
    expect(DE.label(`offers.${ID}.price`, "Becher")).toBe(
      `Becher · ${de.entity_schemas?.offer?.fields?.price}`,
    );
    expect(DE.label(`offers.${ID}.price`)).toBe(
      `${de.entity_schemas?.offer?.label} · ${de.entity_schemas?.offer?.fields?.price}`,
    );
    expect(DE.label("connector.only.key")).toBeNull();
  });

  it("names the margin given in money, which no question writes, in every other language", () => {
    for (const l of LOCALES.filter((x) => x !== "en")) {
      const fw = factWords(bankWords(l, overlay(l)));
      const name = trFor(l, "factsheet.plain")("marginAmount");
      expect(fw.field("offers", "margin_amount_stated"), l).toBe(name);
      expect(fw.label(`offers.${ID}.margin_amount_stated`, "Bögre"), l).toBe(`Bögre · ${name}`);
      const margin = trFor(l, "factsheet.plain")("margin");
      expect(fw.label(`offers.${ID}.margin_stated`, "Bögre"), l).toBe(`Bögre · ${margin}`);
    }
    // Only a product has it, and a field nobody named stays unnamed.
    expect(DE.field("suppliers", "margin_amount_stated")).toBeNull();
    expect(DE.label(`offers.${ID}.not_a_field`, "Becher")).toBeNull();
  });

  it("words a coded value, and never owner text", () => {
    const words = overlay("de-DE").vocabularies?.business_size ?? {};
    const own = overlay("de-DE").questions?.["1.6a"]?.option_labels?.solo;
    expect(DE.value("identity.size_band", "solo")).toBe(own ?? words.solo);
    expect(DE.value("identity.legal_name", "Acme Kft")).toBeNull();
    expect(DE.textValue("identity.legal_name", "acme")).toBeNull();
    expect(DE.value("identity.size_band", "not_a_code")).toBeNull();
    // A multi-select is stored as [{ code }, …].
    const sells = overlay("de-DE").vocabularies?.sells_type?.physical_products;
    expect(DE.value("identity.sells", [{ code: "physical_products" }])).toBe(sells);
  });

  it("shows a choice's own words as they were typed, beside the ticked options (TASKS-TEDI 100)", () => {
    const en = factWords(ENGLISH_WORDS);
    const own = { code: "other", label_raw: "its free" };
    for (const fw of [en, DE]) {
      expect(fw.value("fulfilment.shipping_paid_by", own)).toBe("its free");
      expect(fw.value(`offers.${ID}.price_model`, own)).toBe("its free");
      const products = fw.value("identity.sells", [{ code: "physical_products" }]);
      expect(fw.value("identity.sells", [{ code: "physical_products" }, own])).toBe(
        `${products}, its free`,
      );
      // The same from the text the fact sheet already made of it.
      expect(fw.textValue("identity.sells", "physical products, its free")).toBe(
        `${products}, its free`,
      );
      expect(fw.textValue("fulfilment.shipping_paid_by", "its free")).toBeNull();
    }
    // A code is still worded, "other" with no words of its own among them.
    expect(DE.value("fulfilment.shipping_paid_by", { code: "business_pays" })).not.toBeNull();
    expect(en.value("identity.sells", [{ code: "other" }])).toBe("Other");
  });

  it("reads a date question's answer as a date, never as a figure (TASKS-TEDI 43)", () => {
    const en = factWords(ENGLISH_WORDS);
    const sheet = (fw: typeof DE, value: string, locale: "en" | "de-DE") => {
      const fact = { value, status: "answered", source_kind: "owner_input" };
      const w = { ...ENGLISH_FS(), locale };
      return valueView({ ...fact, value_words: fw.textValue("identity.founded", value) }, w);
    };
    for (const [fw, locale] of [[en, "en"] as const, [DE, "de-DE"] as const]) {
      expect(sheet(fw, "2019", locale)).toEqual({ text: "2019", figure: false, gap: false });
      const map = labelFactMap({ "identity.founded": { value: "2019" } }, fw);
      expect(valueText(map["identity.founded"] as never, locale)).toBe("2019");
      const was = labelHistory({ x: [{ key: "identity.founded", value: "2019" }] }, fw).x?.[0];
      expect(was?.value_words).toBe("2019");
    }
    expect(sheet(en, "2019-03", "en").text).toBe("Mar 2019");
    expect(sheet(DE, "2019-03", "de-DE").text).toBe("März 2019");
    expect(sheet(DE, "14 Mar 2019", "de-DE").text).toBe("14. März 2019");
    // A figure is still a figure, and a year in owner text is left alone.
    expect(en.textValue("revenue.monthly_revenue", "2019")).toBeNull();
    expect(en.textValue("identity.legal_name", "2019")).toBeNull();
    const units = { value: "2019", status: "answered", source_kind: "owner_input" };
    expect(valueView(units)).toMatchObject({ text: "2,019", figure: true });
  });

  it("words every option the sheet already named in English, in every language", () => {
    const { questions } = JSON.parse(
      readFileSync(join(process.cwd(), "specs", "question-bank-v1.json"), "utf8"),
    ) as { questions: { id: string; writes_to: string; input: never }[] };
    const labels = optionLabelsOf(questions);
    expect(labels.get("identity.size_band")?.small).toBe("A small team");
    for (const locale of LOCALES.filter((l) => l !== "en")) {
      const fw = factWords(bankWords(locale, overlay(locale)));
      const left: string[] = [];
      for (const [key, options] of labels) {
        for (const [code, words] of Object.entries(options)) {
          const said = fw.value(key, { code });
          if (said !== null && fw.textValue(key, words) !== said) left.push(`${key}: ${words}`);
        }
        // Several at once, words with a comma of their own among them.
        const codes = Object.keys(options).slice(0, 3);
        const said = fw.value(
          key,
          codes.map((code) => ({ code })),
        );
        const text = codes.map((c) => options[c]).join(", ");
        if (said !== null && fw.textValue(key, text) !== said) left.push(`${key}: ${text}`);
      }
      expect(left, locale).toEqual([]);
    }
    expect(DE.textValue("identity.size_band", "A small team of friends")).toBeNull();
  });

  it("reads a humanised code back to its words, and an entity field by spine", () => {
    const kind = overlay("de-DE").vocabularies?.offer_kind?.physical;
    expect(entityTextValue(DE, "offers", "kind", { value: "physical" })).toBe(kind);
    expect(DE.field("offers", "price")).toBe(overlay("de-DE").entity_schemas?.offer?.fields?.price);
  });
});

describe("words of the person's own are never read as an option's", () => {
  const STAFF = "operations.3f2b8a54-6f0e-4b1f-9a53-0f2a5f3f8c11.replaceability";
  const own = (label_raw: string) => ({ code: "other", label_raw });

  it("says them as they wrote them, where the stored answer comes with the text", () => {
    for (const fw of [factWords(ENGLISH_WORDS), DE]) {
      expect(valueWordsOf(fw, STAFF, { value: "hard", choice: own("hard") })).toBe("hard");
      const both = [{ code: "cafe" }, own("bar, cafe")];
      const words = valueWordsOf(fw, "identity.sells", { value: "x", choice: both });
      expect(words === null || words.endsWith("bar, cafe")).toBe(true);
    }
  });

  it("still words an option the text alone names", () => {
    const words = valueWordsOf(DE, STAFF, { value: "hard" });
    expect(words).toBe(overlay("de-DE").vocabularies?.replaceability?.hard);
    expect(words).not.toBe("hard");
  });
});

describe("the record panel in another language", () => {
  const fact = (over: Partial<RecordFact>): RecordFact => ({
    key: "identity.founded",
    entity: null,
    field: "identity.founded",
    value: "2019-03-01",
    text: "2019-03-01",
    status: "answered",
    source_kind: "owner_input",
    provider: null,
    note: null,
    confidence: 1,
    observed_at: "2026-10-01",
    recorded_at: "2026-10-01",
    method: null,
    question_id: null,
    ...over,
  });

  it("prints the server's label, the option's words, a date and a count in the language", () => {
    const tr = (k: string, v?: Record<string, string | number>) => `${k}:${v?.count ?? ""}`;
    expect(factLabel(fact({ label: "Gründung" }))).toBe("Gründung");
    expect(factValue(fact({}), tr, "de-DE").text).toBe("1. März 2019");
    expect(factValue(fact({ value: "b2c", text: "b2c", value_words: "Privatkunden" })).text).toBe(
      "Privatkunden",
    );
    expect(factValue(fact({ value: { entity_ids: ["a", "b"] } }), tr, "de-DE").text).toBe(
      "fact.entityCount:2",
    );
    // English writes the date out too.
    expect(factValue(fact({})).text).toBe("1 Mar 2019");
    expect(factValue(fact({ value: { entity_ids: ["a"] }, text: "1 on file" })).text).toBe(
      "1 on file",
    );
  });
});
