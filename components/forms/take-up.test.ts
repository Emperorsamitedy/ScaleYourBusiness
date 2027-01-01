// A field filled in before the page worked: what it shows is taken up
// (components/forms/useTakeUp.ts). The effect itself needs a browser; here
// its reading, what each form does with it, and that each form asks for it.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../messages/en.json";
import type * as TakeUp from "./useTakeUp";
import type { PickerData } from "../../lib/i18n/picker";

const asked = vi.hoisted(() => ({ count: 0 }));
vi.mock("./useTakeUp", async (original) => {
  const real = await original<typeof TakeUp>();
  return {
    ...real,
    useTakeUp: (take: never) => {
      asked.count++;
      return real.useTakeUp(take);
    },
  };
});
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => undefined, push: () => undefined }),
  usePathname: () => "/",
}));

const { shownIn } = await import("./useTakeUp");
const { FirstStep, firstStepShown } = await import("../locale/LocalePicker");
const { LoginScreen } = await import("../auth/Login");
const { IdeaForm, ideaShown } = await import("../ideas/IdeaForm");
const { EntryForm } = await import("../entry/EntryForm");
const { AssistantForm } = await import("../watch/AssistantForm");
const { ReconScreen } = await import("../intake/Recon");

const picker: PickerData = {
  languages: [
    { code: "en", name: "English", checking: false },
    { code: "de-DE", name: "Deutsch", checking: false },
  ],
  language: "en",
  currencies: [
    { code: "EUR", name: "euro" },
    { code: "HUF", name: "forint" },
  ],
  currency: null,
  canSetBusiness: true,
};

const field = (take: string | undefined, value: string, type = "text", checked = false) => ({
  dataset: { take },
  value,
  type,
  checked,
});

describe("what the fields show", () => {
  it("text, a list, the radio button picked and a tick box", () => {
    expect(
      shownIn([
        field("currency", "HUF", "select-one"),
        field("language", "en", "radio"),
        field("language", "de-DE", "radio", true),
        field("noSite", "on", "checkbox", true),
        field("unknown", "on", "checkbox"),
        field(undefined, "not ours"),
      ]),
    ).toEqual({ currency: "HUF", language: "de-DE", noSite: "yes", unknown: "" });
  });

  it("the first step takes a language and a currency it offers, and nothing else", () => {
    expect(firstStepShown({ currency: "HUF", language: "de-DE" }, picker)).toEqual({
      currency: "HUF",
      language: "de-DE",
    });
    expect(firstStepShown({ currency: "", language: "xx" }, picker)).toEqual({
      currency: null,
      language: null,
    });
  });

  it("the idea check: a country picked brings its money, unless that was picked too", () => {
    const now = { ...blankIdea, currency: "EUR" };
    const money = { HU: "HUF" };
    expect(ideaShown(now, { country: "HU", sector: "" }, money)).toMatchObject({
      country: "HU",
      currency: "HUF",
      sector: "",
    });
    expect(ideaShown(now, { country: "HU", currency: "USD" }, money).currency).toBe("USD");
    expect(ideaShown(now, {}, money)).toEqual(now);
  });
});

const blankIdea = {
  sector: "",
  country: "",
  city: "",
  town: "",
  customer: "",
  revenue_model: "",
  currency: "",
  price: "",
  variable_cost: "",
  customers_month: "",
  fixed_month: "",
  startup: "",
  capital: "",
  team: "1",
  ramp_months: "",
};

describe("each form a new visitor meets asks for it", () => {
  beforeEach(() => {
    asked.count = 0;
  });
  const drawn = (form: ReturnType<typeof createElement>) =>
    renderToStaticMarkup(
      createElement(NextIntlClientProvider, {
        locale: "en",
        messages: en,
        timeZone: "UTC",
        children: form,
      }),
    );
  const marks = (html: string) =>
    [...new Set([...html.matchAll(/data-take="([^"]+)"/g)].map((m) => m[1]))].sort();

  it("the first step", () => {
    expect(marks(drawn(createElement(FirstStep, { data: picker })))).toEqual([
      "currency",
      "language",
    ]);
    expect(asked.count).toBe(1);
  });
  it.each(["signin", "signup"] as const)(
    "%s: the email, and the language at the foot",
    (variant) => {
      const html = drawn(
        createElement(LoginScreen, { variant, languages: picker.languages, language: "en" }),
      );
      expect(marks(html)).toEqual(["email", "language"]);
      expect(asked.count).toBe(2);
    },
  );
  it("the idea check", () => {
    const html = drawn(
      createElement(IdeaForm, {
        sectors: [],
        countries: [],
        currencies: ["EUR"],
        currencyByCountry: {},
        citiesByCountry: {},
      }),
    );
    // Every field that is drawn is one that is taken up.
    const fields = [...html.matchAll(/<(?:input|select|textarea)\b[^>]*>/g)].map((m) => m[0]);
    expect(fields.filter((f) => !f.includes("data-take="))).toEqual([]);
    expect(asked.count).toBe(2);
  });
  it("the free check", () => {
    const html = drawn(
      createElement(EntryForm, {
        sectors: [],
        countries: [],
        questions: {},
        country: "",
        people: { min: 1, max: 100 },
        sitePages: 3,
        referredBy: null,
      }),
    );
    expect(marks(html)).toEqual(["country", "noSite", "sector", "site"]);
    expect(asked.count).toBe(1);
  });
  it("what the assistant is called, on Getting started", () => {
    const html = drawn(createElement(AssistantForm, { name: "Lex", manner: "friendly" as never }));
    expect(marks(html)).toEqual(["manner", "name"]);
    expect(asked.count).toBe(1);
  });
  it("the links ScaleX reads first", () => {
    expect(marks(drawn(createElement(ReconScreen, {})))).toEqual(["0", "1"]);
    expect(asked.count).toBe(1);
  });
});
