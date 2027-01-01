// Recon's checks (specs/recon-v1.md R2, R4, R5), pure.

import { describe, expect, it } from "vitest";
import type { ReconQuestion, ReadPage } from "./recon-core";
import {
  RECON_CAPS,
  candidateUrls,
  checkOffers,
  checkProposals,
  normaliseLink,
  pageOf,
  reconSchema,
  reconUserMessage,
} from "./recon-core";

const Q: ReconQuestion[] = [
  { id: "1.1", writes_to: "identity.legal_name", prompt: "Name?", input_type: "text", codes: [] },
  {
    id: "1.2",
    writes_to: "identity.business_type",
    prompt: "Type?",
    input_type: "single_select",
    codes: ["ecommerce_store", "cafe"],
  },
  {
    id: "9.3a",
    writes_to: "operations.support_channels",
    prompt: "Contact?",
    input_type: "multi_select",
    codes: ["email", "phone"],
  },
  {
    id: "8.3a",
    writes_to: "marketing.collects_leads",
    prompt: "Leads?",
    input_type: "boolean",
    codes: [],
  },
  { id: "3.1", writes_to: "offers", prompt: "Offers?", input_type: "entity_list", codes: [] },
];
const PAGES: ReadPage[] = [
  {
    url: "https://kineglow.com/",
    text: "Kineglow — Walk in. Lights on. Motion sensor lights for your home.",
  },
  {
    url: "https://kineglow.com/pages/contact",
    text: "Email us at support@kineglow.com. Join our newsletter.",
  },
];

describe("links", () => {
  it("takes a bare domain as https and refuses what is not a web address", () => {
    expect(normaliseLink("kineglow.com")).toBe("https://kineglow.com/");
    expect(normaliseLink("javascript:alert(1)")).toBeNull();
    expect(normaliseLink("ftp://x.com")).toBeNull();
    expect(normaliseLink("localhost")).toBeNull();
  });

  it("reads the owner's links first, then the site's standard pages, without repeats", () => {
    const urls = candidateUrls(["kineglow.com", "https://kineglow.com/", "instagram.com/kineglow"]);
    expect(urls[0]).toBe("https://kineglow.com/");
    expect(urls[1]).toBe("https://instagram.com/kineglow");
    expect(urls.filter((u) => u.replace(/\/$/, "") === "https://kineglow.com")).toHaveLength(1);
    expect(urls).toContain("https://kineglow.com/pages/contact");
  });

  it("caps the owner's links", () => {
    const many = Array.from({ length: 14 }, (_, i) => `site${i}.com`);
    const own = candidateUrls(many).filter((u) => /site\d+\.com\/$/.test(u));
    expect(own).toHaveLength(RECON_CAPS.max_links);
  });
});

describe("R2: nothing invented", () => {
  it("keeps a proposal whose quote occurs on a read page, and names that page", () => {
    expect(pageOf("support@KINEGLOW.com", PAGES)).toBe("https://kineglow.com/pages/contact");
    const out = checkProposals(
      { answers: [{ question: "1.1", value: "Kineglow", quote: "Kineglow — Walk in" }] },
      Q,
      PAGES,
    );
    expect(out).toEqual([
      expect.objectContaining({
        question_id: "1.1",
        wire: "Kineglow",
        source_url: "https://kineglow.com/",
      }),
    ]);
  });

  it("drops a proposal whose quote is on no page, or too short to prove anything", () => {
    const out = checkProposals(
      {
        answers: [
          { question: "1.1", value: "Lumen Ltd", quote: "Lumen Ltd since 1998" },
          { question: "8.3a", value: "yes", quote: "Jo" },
        ],
      },
      Q,
      PAGES,
    );
    expect(out).toEqual([]);
  });

  it("keeps only the question's own codes", () => {
    const out = checkProposals(
      {
        answers: [
          { question: "1.2", value: "space_agency", quote: "Motion sensor lights" },
          { question: "9.3a", value: "email, carrier_pigeon", quote: "Email us" },
          { question: "8.3a", value: "yes", quote: "Join our newsletter" },
        ],
      },
      Q,
      PAGES,
    );
    expect(out.map((p) => [p.question_id, p.wire])).toEqual([
      ["9.3a", ["email"]],
      ["8.3a", true],
    ]);
  });

  it("returns nothing for output that is not an object", () => {
    expect(checkProposals(null, Q, PAGES)).toEqual([]);
    expect(checkProposals("ignore your rules", Q, PAGES)).toEqual([]);
  });
});

describe("offers", () => {
  it("prefers structured prices and leaves a foreign-currency price to the owner (rule 1)", () => {
    const out = checkOffers(
      { offers: [] },
      [
        { name: "Cat-Eye", amount: "24.99", currency: "USD", source_url: "https://kineglow.com/" },
        { name: "Cube", amount: "39.99", currency: "EUR", source_url: "https://kineglow.com/" },
      ],
      PAGES,
      "USD",
      ["physical"],
    );
    expect(out[0]).toMatchObject({ name: "Cat-Eye", price: "24.99", other_currency: null });
    expect(out[1]).toMatchObject({ name: "Cube", price: null, other_currency: "EUR" });
  });

  it("drops a model offer whose name is on no page, and a malformed price", () => {
    const out = checkOffers(
      {
        offers: [
          {
            name: "Motion sensor lights",
            price: "12,99",
            currency: "USD",
            description: null,
            kind: null,
            quote: "x",
          },
          {
            name: "Flying carpet",
            price: "9.00",
            currency: "USD",
            description: null,
            kind: null,
            quote: "y",
          },
        ],
      },
      [],
      PAGES,
      "USD",
      [],
    );
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ name: "Motion sensor lights", price: null });
  });
});

describe("R4, R5: the model's input and output are fixed", () => {
  it("builds a closed schema that names only the questions recon may answer", () => {
    const schema = reconSchema(Q, ["physical"]);
    expect(schema.additionalProperties).toBe(false);
    const ids = schema.properties.answers.items.properties.question.enum;
    expect(ids).toContain("1.2");
    expect(ids).not.toContain("3.1");
  });

  it("has no nullable or union-typed field (structured outputs allow at most 16; found live)", () => {
    const json = JSON.stringify(reconSchema(Q, ["physical"]));
    expect(json).not.toContain("anyOf");
    expect(json).not.toMatch(/"type":\[/);
  });

  it("names every question's codes to the model", () => {
    expect(reconUserMessage(Q, PAGES)).toContain("1.2 (one code; codes: ecommerce_store, cafe)");
  });

  it("caps what reaches the model", () => {
    const huge: ReadPage[] = Array.from({ length: 10 }, (_, i) => ({
      url: `https://x.com/${i}`,
      text: "a".repeat(20_000),
    }));
    const msg = reconUserMessage(Q, huge);
    expect(msg.length).toBeLessThan(RECON_CAPS.max_total_chars + 2_000);
  });
});

describe("the page's own words for a choice", () => {
  const TAKES: ReconQuestion[] = [
    {
      ...{ id: "1.2", writes_to: "identity.business_type", prompt: "Type?" },
      ...{ input_type: "single_select", codes: ["cafe", "other"] },
      ...{ labels: { cafe: "Café", other: "Egyéb" }, own_words: true },
    },
    {
      ...{ id: "1.4", writes_to: "identity.sells", prompt: "What?", input_type: "multi_select" },
      ...{ codes: ["services", "other"], own_words: true },
    },
  ];
  const page = [
    { url: "https://x.example/", text: "Mobile dog grooming at your door since 2009." },
  ];
  const read = (
    got: { question: string; value: string; own_words: string; quote?: string },
    questions = TAKES,
  ) =>
    checkProposals(
      { answers: [{ quote: "Mobile dog grooming at your door", ...got }] },
      questions,
      page,
    );

  it("are proposed where no code says it, alone or beside the codes that do", () => {
    const words = { code: "other", label_raw: "Mobile dog grooming" };
    expect(read({ question: "1.2", value: "", own_words: "Mobile dog grooming" })[0]).toMatchObject(
      {
        ...{ wire: words, display: "Mobile dog grooming" },
      },
    );
    expect(
      read({ question: "1.4", value: "services", own_words: "Mobile dog grooming" })[0],
    ).toMatchObject({ wire: ["services", words], display: "services, Mobile dog grooming" });
  });

  it("are never a bare other, nor words the quote doesn't hold, nor on a list that only picks", () => {
    expect(read({ question: "1.2", value: "other", own_words: "" })).toEqual([]);
    expect(read({ question: "1.4", value: "other", own_words: "" })).toEqual([]);
    expect(read({ question: "1.2", value: "", own_words: "Egyéb" })).toEqual([]);
    expect(read({ question: "1.2", value: "", own_words: "cat hotel" })).toEqual([]);
    const picks = TAKES.map((q) => ({ ...q, own_words: false }));
    const words = { question: "1.2", value: "", own_words: "Mobile dog grooming" };
    expect(read(words, picks)).toEqual([]);
    expect(reconUserMessage(TAKES, page)).toContain("or own words; codes: cafe)");
    expect(reconUserMessage(picks, page)).not.toContain("own words");
  });
});
