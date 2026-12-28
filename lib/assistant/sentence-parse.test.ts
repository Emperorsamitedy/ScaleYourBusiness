// TASKS-LEX LX-6..8: reading one sentence into an action's exact inputs.
// Each reader with a passing and a failing case: it finds what was said, or
// returns null so the action asks back, never guesses.

import { describe, expect, it } from "vitest";
import {
  amountsFor,
  ibanIn,
  lessAds,
  maskIbansIn,
  moneyIn,
  orderNumberIn,
  payeeIn,
  pickByWords,
  quotedChange,
  referenceIn,
  starsIn,
  subjectFromBody,
  subjectIn,
  urlIn,
  wordsToSay,
} from "./sentence-parse";
import { pickOrder, pickPost, pickReview, readPayment } from "./sentence-actions";

// A valid Hungarian IBAN (check digits pass) and a German one.
const HU = "HU42117730161111101800000000";
const DE = "DE89370400440532013000";

describe("quoted text and website changes", () => {
  it("passes: change “X” to “Y”, in any quotes", () => {
    expect(quotedChange('change "Open daily" to "Open Tue–Sun" on my site')).toEqual({
      find: "Open daily",
      replace: "Open Tue–Sun",
    });
    expect(quotedChange("replace “Free delivery” with “Free delivery over €50”")).toEqual({
      find: "Free delivery",
      replace: "Free delivery over €50",
    });
  });
  it("fails: unquoted words are a question back", () => {
    expect(quotedChange("change open daily to open tuesday to sunday")).toBeNull();
  });
  it("finds a web address, full or bare, but not an email", () => {
    expect(urlIn("on https://fernhill.example/about please")).toBe(
      "https://fernhill.example/about",
    );
    expect(urlIn("on fernhill.hu")).toBe("https://fernhill.hu");
    expect(urlIn("no address here")).toBeNull();
  });
});

describe("reviews and replies", () => {
  it("passes: stars and the words to say", () => {
    expect(starsIn("reply to the 2-star review")).toBe(2);
    expect(starsIn("the two star one")).toBe(2);
    expect(wordsToSay('reply to Anna saying "Thank you, see you soon"')).toBe(
      "Thank you, see you soon",
    );
    expect(wordsToSay("reply to the 1-star review saying sorry, we'll fix the kiln")).toBe(
      "sorry, we'll fix the kiln",
    );
  });
  it("fails: no stars, no words: the action uses its draft", () => {
    expect(starsIn("reply to the review")).toBeNull();
    expect(wordsToSay("reply to the latest review")).toBeNull();
  });
  const open = [
    {
      id: "a",
      platform: "google",
      stars: 2,
      reviewer: "Anna Kovács",
      text: "Slow",
      draft: null,
      reviewed_at: "2026-11-20",
    },
    {
      id: "b",
      platform: "google",
      stars: 5,
      reviewer: "Bence",
      text: "Lovely",
      draft: null,
      reviewed_at: "2026-11-25",
    },
    {
      id: "c",
      platform: "google",
      stars: 2,
      reviewer: "Csilla",
      text: "Cold",
      draft: null,
      reviewed_at: "2026-11-27",
    },
  ];
  it("picks the one review named, by stars, name or 'latest'", () => {
    expect(pickReview("reply to Anna's review", open)).toMatchObject({ id: "a" });
    expect(pickReview("reply to the 5-star review", open)).toMatchObject({ id: "b" });
    expect(pickReview("reply to the latest 2-star review", open)).toMatchObject({ id: "c" });
  });
  it("fails: two 2-star reviews and no other word is a question back", () => {
    expect(pickReview("reply to the 2-star review", open)).toBe("tie");
    expect(pickReview("reply to the 3-star review", open)).toBeNull();
  });
});

describe("posts", () => {
  const now = new Date("2026-12-01T09:00:00Z"); // a Tuesday
  const drafted = [
    { id: "p1", title: "Autumn menu", scheduled_for: "2026-12-04", platform: "instagram" }, // Friday
    { id: "p2", title: "Soup week", scheduled_for: "2026-12-05", platform: "facebook" }, // Saturday
  ];
  it("passes: by day or by title", () => {
    expect(pickPost("publish Friday's post", drafted, now)).toMatchObject({ id: "p1" });
    expect(pickPost("publish the soup week post", drafted, now)).toMatchObject({ id: "p2" });
  });
  it("fails: a day with no post, or two without a name", () => {
    expect(pickPost("publish Monday's post", drafted, now)).toBeNull();
    expect(pickPost("publish my posts", drafted, now)).toBe("tie");
  });
});

describe("emails", () => {
  it("passes: a named subject, else the body's first sentence", () => {
    expect(subjectIn('chase the leads, subject "Your quote from Fernhill"')).toBe(
      "Your quote from Fernhill",
    );
    expect(subjectFromBody("Hi Anna, just checking in on the quote. Let me know!")).toBe(
      "Hi Anna, just checking in on the quote",
    );
  });
  it("fails: no subject named", () => {
    expect(subjectIn("chase the leads")).toBeNull();
  });
});

describe("payments (rule 1: Money; rule 26 amended)", () => {
  const now = new Date("2026-12-01T09:00:00Z");
  it("passes: payee, IBAN, amount and reference from one sentence", () => {
    const p = readPayment(
      `prepare a payment of 450 EUR to Kovács Kft, IBAN ${HU}, reference invoice 1234`,
      now,
    );
    expect(p).toMatchObject({
      iban: HU,
      amount: { amount_minor: 45000, currency: "EUR" },
      payee: "Kovács Kft",
      reference: "invoice 1234",
      execution_date: "2026-12-01",
      missing: [],
    });
    // HUF keeps fillér as its minor unit (rule 1), so 120 000 Ft is 12 000 000.
    expect(moneyIn("120 000 Ft")).toEqual({ amount_minor: 12_000_000, currency: "HUF" });
    expect(ibanIn(`IBAN DE89 3704 0044 0532 0130 00 INV`)).toBe(DE);
  });
  it("fails: what's missing is named, and an IBAN that fails its check is no IBAN", () => {
    expect(readPayment("prepare a payment to Kovács Kft", now).missing).toEqual([
      "iban",
      "amount",
      "reference",
    ]);
    expect(ibanIn("HU42117730161111101800000001")).toBeNull();
    expect(moneyIn("pay 450")).toBeNull();
  });
  it("a stored message never keeps the full IBAN", () => {
    const masked = maskIbansIn(`to Kovács Kft, IBAN ${HU}, ref 7`);
    expect(masked).not.toContain(HU);
    expect(masked).toContain("0000");
  });
  it("reads payee and reference words", () => {
    expect(payeeIn("pay 450 EUR to Kovács Kft for invoice 12")).toBe("Kovács Kft");
    expect(referenceIn("pay 450 EUR to Kovács Kft for invoice 12")).toBe("invoice 12");
    expect(payeeIn("prepare a payment")).toBeNull();
  });
});

describe("picking one of several", () => {
  const orders = [
    { number: "PO-0012", supplier: "Fernhill Farms" },
    { number: "PO-0013", supplier: "Clay & Co" },
  ];
  it("passes: by number or by name", () => {
    expect(orderNumberIn("cancel PO 12")).toBe("12");
    expect(pickOrder("cancel order 13", orders)).toMatchObject({ supplier: "Clay & Co" });
    expect(pickOrder("cancel the Fernhill order", orders)).toMatchObject({ number: "PO-0012" });
  });
  it("fails: neither named is a question back", () => {
    expect(pickOrder("cancel my order", orders)).toBe("tie");
    expect(pickByWords("nothing in common", ["alpha beta"], (s) => s)).toBeNull();
  });
});

describe("how many of what", () => {
  const lines = [
    { key: "a", name: "Coffee mug" },
    { key: "b", name: "Dinner plate" },
  ];
  it("passes: the amount said, on the line it names, and no other line", () => {
    expect(amountsFor("Order 40 more mugs from the supplier", lines)).toEqual({ a: 40 });
    expect(amountsFor("order 1,200 mugs and 20 plates from the mill", lines)).toEqual({
      a: 1200,
      b: 20,
    });
    expect(amountsFor("Order 40 more from the mill", [lines[0]!])).toEqual({ a: 40 });
  });
  it("fails: no amount leaves the suggested ones, and an amount of something else is asked", () => {
    expect(amountsFor("Order more mugs from the supplier", lines)).toBeNull();
    expect(amountsFor("Send order 12 to the mill", [lines[0]!])).toBeNull();
    expect(amountsFor("Order 3 days before the holiday", lines)).toBeNull();
    expect(amountsFor("Order 40 chairs from the mill", lines)).toBe("unknown");
    expect(amountsFor("Order 40 more from the mill", lines)).toBe("unknown");
    expect(amountsFor("Order 0 mugs", lines)).toBe("unknown");
  });
});

describe("less advertising", () => {
  const cuts = ["Summer sale", "Winter coats"];
  const pick = (text: string, list = cuts) => lessAds(text, list, (c) => c);
  it("passes: the one named, the only one, or all of them", () => {
    expect(pick("Pause the winter coats ad")).toEqual(["Winter coats"]);
    expect(pick("Pause the losing ad", ["Summer sale"])).toEqual(["Summer sale"]);
    expect(pick("Pause my losing ads")).toEqual(cuts);
    expect(pick("Cut my ad spend")).toEqual(cuts);
  });
  it("fails: one of several isn't guessed, and another wish takes nothing away", () => {
    expect(pick("Pause the losing ad")).toBe("which");
    expect(pick("Pause the spring ad")).toBe("which");
    expect(pick("Review my ads")).toBeNull();
    expect(pick("Pause the losing ad", [])).toEqual([]);
  });
});
