// TASKS-TEDI 40: what the words behind the "i" may not get wrong, held in all
// seven languages. Each of these sent an owner to the wrong answer once: an
// option the text leaves out, a core question it says to skip, a "none" it
// files as "Not sure" (rule 5), a row for a job instead of a person.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

interface Bank {
  questions: { id: string; priority: string; help_text: { en: string } }[];
  entity_schemas: Record<string, { fields: { key: string; help_text?: { en: string } }[] }>;
}
interface Overlay {
  questions: Record<string, { help_text: string }>;
  entity_schemas: Record<string, { field_help?: Record<string, string> }>;
  vocabularies: Record<string, Record<string, string>>;
}

const read = <T>(path: string): T => JSON.parse(readFileSync(path, "utf8")) as T;
const bank = read<Bank>("specs/question-bank-v1.json");
const english = read<{ labels: Record<string, Record<string, string>> }>(
  "specs/vocabulary-labels-en.json",
).labels;

/** Each language's own words for skipping a question, saying there is nothing, and "for each job". */
const LANGUAGES: [locale: string, skip: RegExp, saySo: RegExp, perJob: RegExp, onlyYou: RegExp][] =
  [
    ["en", /\bskip\b/i, /say so/i, /for each job/i, /only you see/i],
    ["de-DE", /überspringen/i, /schreiben Sie das/i, /pro Tätigkeit/i, /sehen nur Sie/i],
    ["es-ES", /omita/i, /dígalo/i, /por puesto/i, /no lo ven/i],
    ["fr-FR", /passez cette/i, /dites-le/i, /par poste/i, /vous seul/i],
    ["hu-HU", /hagyja ki ezt a/i, /írja azt/i, /munkakörnek/i, /nem látják/i],
    ["ru-RU", /пропустите/i, /так и напишите/i, /на должность/i, /не увидят/i],
    ["zh-Hans", /跳过/, /照实写就行|写“没有”/, /一个岗位写一行/, /看不到/],
  ];

function wordsOf(locale: string) {
  const overlay = locale === "en" ? null : read<Overlay>(`specs/question-bank-v1.${locale}.json`);
  return {
    help: (id: string): string =>
      overlay?.questions[id]?.help_text ??
      bank.questions.find((q) => q.id === id)?.help_text.en ??
      "",
    field: (schema: string, key: string): string =>
      overlay?.entity_schemas[schema]?.field_help?.[key] ??
      bank.entity_schemas[schema]?.fields.find((f) => f.key === key)?.help_text?.en ??
      "",
    /** An option as the screen prints it. */
    option: (vocabulary: string, code: string): string => {
      const plain = code.replaceAll("_", " ");
      return (
        overlay?.vocabularies[vocabulary]?.[code] ??
        english[vocabulary]?.[code] ??
        plain.charAt(0).toUpperCase() + plain.slice(1)
      );
    },
  };
}

/** The option named in the text, in that language's quotation marks. */
const names = (text: string, option: string): boolean => {
  const at = text.replace(/[\u00a0\u202f]/g, "");
  const word = option.replace(/[\u00a0\u202f]/g, "");
  return ['""', "„“", "„”", "«»", "“”"].some((q) => at.includes(`${q[0]}${word}${q[1]}`));
};

describe.each(LANGUAGES)('the "i" in %s', (locale, skip, saySo, perJob, onlyYou) => {
  const { help, field, option } = wordsOf(locale);

  it("4.1: tells an open business with no sales from one that hasn't opened", () => {
    for (const code of ["no", "previously", "not_launched"])
      expect(names(help("4.1"), option("revenue_status", code)), code).toBe(true);
  });

  it("4.2b: names the answer for money that goes straight to the bank", () => {
    expect(names(help("4.2b"), option("payment_provider", "bank_only"))).toBe(true);
  });

  it("9.2: asks for a row a person, since each employee row counts as one", () => {
    expect(help("9.2")).not.toMatch(perJob);
  });

  it("9.2: says who is Owner and who is Partner", () => {
    for (const code of ["owner", "partner"])
      expect(names(field("staff_role", "engagement"), option("engagement_type", code)), code).toBe(
        true,
      );
  });

  it("never tells anyone to skip a core question: a skipped one is not answered", () => {
    const core = bank.questions.filter((q) => q.priority === "core");
    expect(core.length).toBeGreaterThan(40);
    expect(core.filter((q) => skip.test(help(q.id))).map((q) => q.id)).toEqual([]);
    // The pattern does find the ones that are fine to skip.
    expect(help("7.3b")).toMatch(skip);
  });

  it("asks someone with nothing to report to say so: a none is not a gap", () => {
    for (const id of ["9.1c", "11.3", "12.2c", "13.5"]) expect(help(id), id).toMatch(saySo);
  });

  it("12.2c: doesn't promise that nobody else reads the answer; the team can", () => {
    expect(help("12.2c")).not.toMatch(onlyYou);
  });
});
