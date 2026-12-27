// TASKS-TEDI 70: the steps at the top of /simulate, open until the first plan
// is in the queue, in every language, with the missing facts as links.

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { NextIntlClientProvider } from "next-intl";
import type { AbstractIntlMessages } from "next-intl";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { bare } from "../../lib/simulate/fixtures";
import { PlanSteps } from "./PlanSteps";

interface Words {
  nav: { item: { proposals: string } };
  simulate: {
    option: { propose: string };
    start: { heading: string; s3: string; missing: string };
  };
}

const DIR = join(process.cwd(), "messages");
const LOCALES = readdirSync(DIR)
  .filter((f) => f.endsWith(".json"))
  .map((f) => f.slice(0, -".json".length));
const read = (locale: string) =>
  JSON.parse(readFileSync(join(DIR, `${locale}.json`), "utf8")) as Words & AbstractIntlMessages;

function html(props: Parameters<typeof PlanSteps>[0]): string {
  return renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale: "en", messages: read("en"), timeZone: "UTC" } as never,
      createElement(PlanSteps, props),
    ),
  );
}

describe("the steps on /simulate", () => {
  it("are three, one tap away, and name each missing fact with its link on the page", () => {
    const out = html({ inputs: bare() });
    expect(out.match(/<li>/g)).toHaveLength(3);
    expect(out).toContain('href="/intake?ask=5.3a"');
    expect(out).toContain('href="/customers"');
    // The links stand outside the closed line.
    expect(out.indexOf('href="/customers"')).toBeLessThan(out.indexOf("<details"));
  });

  it("fold to one closed line", () => {
    const out = html({ inputs: bare() });
    expect(out).toContain("<details");
    expect(out).not.toMatch(/<details[^>]* open/);
    // It stands on the dark desk, so it takes the desk's ink.
    expect(out).toContain('<details class="fold on-desk"');
    expect(out).toContain(`<summary>${read("en").simulate.start.heading}</summary>`);
  });

  it("name nothing missing when nothing was read", () => {
    const out = html({ inputs: null });
    expect(out).not.toContain(read("en").simulate.start.missing);
  });

  it("quote the button and the queue by their own names in every language", () => {
    expect(LOCALES).toHaveLength(7);
    for (const locale of LOCALES) {
      const m = read(locale);
      expect(m.simulate.start.s3, locale).toContain(m.simulate.option.propose);
      expect(m.simulate.start.s3, locale).toContain(m.nav.item.proposals);
    }
  });
});
