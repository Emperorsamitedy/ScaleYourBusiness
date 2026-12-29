// A permission being granted: short lines, the platform's limit, the approval
// line, and the recorded wording one press away (TASKS-TEDI 96).

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import { OFFERED_EXECUTION } from "../../lib/execution/setup";
import type { ConsentId } from "./ConsentFold";
import { ConsentFold } from "./ConsentFold";

const C = en.connections.consent;

function drawn(of: ConsentId, open: boolean, limit?: boolean): string {
  return renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale: "en", messages: en, timeZone: "UTC" } as never,
      createElement(ConsentFold, {
        of,
        open,
        ...(limit === undefined ? {} : { limit }),
        children: "THE RECORDED LINES",
      }),
    ),
  ).replace(/&#x27;/g, "'");
}

describe("a permission being granted", () => {
  it("every one says what ScaleX may do and that nothing happens without approval", () => {
    for (const of of Object.keys(C.may) as ConsentId[]) {
      const html = drawn(of, true);
      expect(html).toContain(C.may[of as keyof typeof C.may].a);
      expect(html).toContain(of === "email" ? C.approvalFor.email : C.approval);
      expect(html).toContain("THE RECORDED LINES");
    }
    for (const id of OFFERED_EXECUTION) expect(C.may).toHaveProperty(id);
  });

  it("only campaign email, which does nothing but send, speaks of sending alone (148)", () => {
    expect(Object.keys(C.approvalFor)).toEqual(["email"]);
    expect(drawn("email", true)).not.toContain(C.approval);
    expect(drawn("instagram", true)).not.toContain(C.approvalFor.email);
    expect(drawn("google", true)).not.toContain(C.approvalFor.email);
  });

  it("a platform's limit is shown only where it applies", () => {
    expect(drawn("tiktok_posting", true)).toContain(C.limit.tiktok_posting);
    expect(drawn("tiktok_posting", true, false)).not.toContain(C.limit.tiktok_posting);
  });

  it("at rest only the fold is drawn", () => {
    const html = drawn("instagram", false);
    expect(html).not.toContain(C.approval);
    expect(drawn("email", false)).not.toContain(C.approvalFor.email);
    expect(html).toContain(en.connections.write.allows);
    expect(html).toContain("THE RECORDED LINES");
  });
});
