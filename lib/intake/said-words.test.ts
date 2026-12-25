// TASKS-TEDI 41 and 44: a zero said in words, and "not sure" said in words.

import { describe, expect, it } from "vitest";
import { saysUnknown, saysZero } from "./said-words";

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
  ...["零", "还没有", "目前没有", "免费", "暂无"],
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
    for (const said of [...UNKNOWNS, "n/a", "N/A", "not applicable", "-", "", "yet", "noch"]) {
      expect(saysZero(said), said).toBe(false);
    }
    for (const said of ["free shipping over 50", "none of your business", "about ten", "no"]) {
      expect(saysZero(said), said).toBe(false);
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
