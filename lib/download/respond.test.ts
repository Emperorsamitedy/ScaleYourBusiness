import { describe, expect, it } from "vitest";
import { unzip } from "./read-xlsx.test-util";
import { disposition, formatFrom, respond } from "./respond";
import { sample } from "./sample.test-util";

describe("answering with a download", () => {
  it("knows its two formats and no other", () => {
    expect([formatFrom("xlsx"), formatFrom("pdf")]).toEqual(["xlsx", "pdf"]);
    expect([null, "", "csv", "PDF", "xlsx "].map(formatFrom)).toEqual(Array(5).fill(null));
  });

  it("sends each with its own type, name and no copy kept", async () => {
    const excel = await respond(sample(), "xlsx");
    expect(excel.status).toBe(200);
    expect(excel.headers.get("content-type")).toContain("spreadsheetml.sheet");
    expect(excel.headers.get("cache-control")).toBe("private, no-store");
    expect(excel.headers.get("content-disposition")).toContain('filename="money.xlsx"');
    const bytes = new Uint8Array(await excel.arrayBuffer());
    expect(excel.headers.get("content-length")).toBe(String(bytes.length));
    expect(unzip(bytes).has("xl/workbook.xml")).toBe(true);

    const pdf = await respond(sample(), "pdf");
    expect(pdf.headers.get("content-type")).toBe("application/pdf");
    expect((await pdf.text()).startsWith("%PDF-")).toBe(true);
  });

  it("names a file in any language, with a plain name beside it", () => {
    expect(disposition("Pénzügyek őszi", "pdf")).toBe(
      `attachment; filename="Penzugyek oszi.pdf"; filename*=UTF-8''P%C3%A9nz%C3%BCgyek%20%C5%91szi.pdf`,
    );
    expect(disposition("收支", "xlsx")).toBe(
      `attachment; filename="scalex.xlsx"; filename*=UTF-8''%E6%94%B6%E6%94%AF.xlsx`,
    );
  });

  it("lets nothing out of the name into the header or a path", () => {
    const d = disposition('../../a"; x=\r\nSet-Cookie: b=1', "pdf");
    expect(d).not.toMatch(/[\r\n/\\]/);
    expect(d.match(/"/g)).toHaveLength(2);
    expect(disposition("", "pdf")).toContain('filename="scalex.pdf"');
    expect(disposition("a".repeat(500), "pdf").length).toBeLessThan(300);
  });
});
