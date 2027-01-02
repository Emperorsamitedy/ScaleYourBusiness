// TASKS-TEDI 187: the special ad category a trade the owner typed puts their ads
// in, in the seven languages. Where hiring and lending, or things and money,
// can't be told apart, the category stays: the safe side.

import { describe, expect, it } from "vitest";
import { specialCategories } from "./targeting";

const categories = (words: string): readonly string[] =>
  specialCategories({
    kind: null,
    own_words: [words],
    restrictions_text: null,
    item_text: "Open day",
  }).categories;

describe("the category of a trade in own words", () => {
  it.each([
    ...["Leiharbeit", "Arbeitnehmerüberlassung", "Stellenvermittlung", "Personaldienstleister"],
    ...["temping agency", "labour hire", "we place nurses in hospitals, staff agency"],
    ...["állásközvetítő", "diákszövetkezet", "HR szolgáltató, toborzás", "bérmunkások kölcsönzése"],
    ...["reclutamiento", "agencia de colocación", "bolsa de trabajo"],
    ...["agence de placement", "chasseur de têtes"],
    ...["аутстаффинг", "агентство по трудоустройству", "劳务派遣", "职业介绍所"],
  ])("staffing: %s", (words) => {
    expect(categories(words)).toContain("EMPLOYMENT");
  });

  it.each([
    ...["payday lender", "money lender", "debt collection", "Leasing", "Autoleasing"],
    ...["lízing", "pénzváltó", "autó kölcsönzés és finanszírozás", "Baufinanzierung"],
    ...["casa de empeños", "préstamos de herramientas y dinero", "crédit-bail"],
    ...["микрофинансовая организация", "лизинг автомобилей", "小贷公司"],
    // Hungarian hire of a person's trade, not of a listed thing.
    ...["gépész kölcsönzés", "könyvelő kölcsönzés", "autós kölcsönzés"],
  ])("lending, or it can't be told: %s", (words) => {
    expect(categories(words)).toContain("FINANCIAL_PRODUCTS_SERVICES");
  });

  it.each([
    ...["we rent out flats", "landlord", "apartments for rent", "Hausverwaltung, Mietwohnungen"],
    ...["lakást adok ki", "alquilo pisos", "location appartements", "location de maisons"],
    ...["сдаю квартиры", "出租公寓"],
  ])("housing: %s", (words) => {
    expect(categories(words)).toContain("HOUSING");
  });

  it.each([
    ...["bike leasing", "Fahrradleasing", "office furniture leasing", "trailer hire"],
    ...["party room rental", "hair salon, we rent out chairs", "we clean houses and apartments"],
    ...["Wohnungsreinigung", "Zimmerei", "ház körüli munkák", "házhoz szállítás"],
    ...["limpieza de casas", "location de vélos", "уборка квартир", "家政服务"],
    ...["blender repair", "calendar printing", "personal trainer", "könyvelőiroda"],
    ...["kerékpár kölcsönzés", "szerszámok kölcsönzése"],
  ])("none of them: %s", (words) => {
    expect(categories(words)).toEqual([]);
  });
});
