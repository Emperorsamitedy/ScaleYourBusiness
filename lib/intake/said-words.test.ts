// TASKS-TEDI 41 and 44: a zero said in words, and "not sure" said in words.

import { describe, expect, it } from "vitest";
import { saysNobody, saysNotApplicable, saysUnknown, saysZero } from "./said-words";

const ZEROS = [
  ...[
    "free",
    "Zero",
    "none",
    "None yet",
    "nothing yet",
    "zero yet",
    "Nothing so far.",
    "still none",
  ],
  ...["null", "noch keine", "Bisher nichts", "kostenlos", "gratis"],
  ...["cero", "ninguno todavía", "aún nada", "gratuito"],
  ...["zéro", "aucun pour l’instant", "encore rien", "gratuit"],
  ...["nulla", "még nincs", "nincs még", "semmi", "ingyenes", "Egyelőre semmi", "még egy sem"],
  ...["ноль", "пока нет", "ещё ничего", "бесплатно"],
  // "Not yet", and Hungarian's other ways of saying there is none.
  ...["not yet", "noch nicht", "kein", "todavía no", "aún no", "pas encore", "Pas encore."],
  ...["még egy sincs", "egy se", "még egy se", "nincsenek", "még nincsenek", "még nem"],
  ...["零", "还没有", "目前没有", "免费", "暂无"],
];
const NOT_FOR_US = [
  ...["n/a", "N/A", "n.a.", "NA", "Not applicable", "doesn’t apply", "entfällt", "k. A."],
  ...["trifft nicht zu", "no aplica", "sans objet", "s.o.", "nem értelmezhető", "Nem releváns."],
  ...["не применимо", "н/п", "不适用"],
];
const UNKNOWNS = [
  ...["Not sure", "I don't know", "I don’t know yet", "dont know", "no idea"],
  ...["Nicht sicher", "weiß ich nicht", "noch keine Ahnung"],
  ...["No lo sé", "no lo tengo claro", "Pas sûr", "je ne sais pas encore"],
  ...["Nem vagyok biztos benne", "nem tudom", "még nem tudom", "Nem biztos"],
  ...["не знаю", "Затрудняюсь ответить", "不确定", "还不知道"],
];

describe("a zero said in words", () => {
  it("is zero in every language, with or without its 'yet'", () => {
    for (const said of ZEROS) expect(saysZero(said), said).toBe(true);
  });

  it("is never a 'not sure', an 'n/a', a bare 'yet' or a sentence about something else", () => {
    for (const said of [...UNKNOWNS, ...NOT_FOR_US, "-", "", "yet", "noch"]) {
      expect(saysZero(said), said).toBe(false);
    }
    for (const said of ["free shipping over 50", "none of your business", "about ten", "no"]) {
      expect(saysZero(said), said).toBe(false);
    }
  });
});

describe("nobody, said for a list", () => {
  it("is the list's 'None' in every language, with or without its 'yet'", () => {
    for (const said of [
      ...["Nobody", "no one yet", "None.", "Niemand", "noch keine", "Nadie", "Personne"],
      ...["Senki", "még senki", "senkitől sem", "Ни у кого", "没有人"],
    ]) {
      expect(saysNobody(said), said).toBe(true);
    }
  });

  it("is never a 'not sure', a refusal, or a sentence that says more", () => {
    for (const said of [
      ...[...UNKNOWNS, ...NOT_FOR_US, "", "free", "I don't want to say", "Nem szeretném elmondani"],
      ...["nobody but Nord Wholesale", "Nobody Ltd", "senki más, csak a Nord"],
    ]) {
      expect(saysNobody(said), said).toBe(false);
    }
  });
});

describe("'not sure' said in words", () => {
  it("is the person not knowing, in every language", () => {
    for (const said of UNKNOWNS) expect(saysUnknown(said), said).toBe(true);
  });

  it("is never a zero, an 'n/a' or an answer that only holds the words", () => {
    for (const said of [...ZEROS, "n/a", "", "I don't know much about ads, a friend runs them"]) {
      expect(saysUnknown(said), said).toBe(false);
    }
  });
});

describe("'n/a' said in words", () => {
  it("is known for what it is, in every language", () => {
    for (const said of NOT_FOR_US) expect(saysNotApplicable(said), said).toBe(true);
  });

  it("is never a zero, a 'not sure' or a figure", () => {
    for (const said of [...ZEROS, ...UNKNOWNS, "", "12", "nap", "n/a of the 40"]) {
      expect(saysNotApplicable(said), said).toBe(false);
    }
    for (const said of NOT_FOR_US) expect(saysUnknown(said), said).toBe(false);
  });
});
