// §9 employee_count: co-owners listed in 9.2 are owners, not staff (audit 2026-12-20, S7).

import { describe, expect, it } from "vitest";
import { employeeCount } from "./inputs";

describe("S7 — employee_count leaves out every owner", () => {
  it("three co-owners in a team of three are no employees", () => {
    expect(employeeCount(3, ["owner", "owner", "owner"])).toBe(0);
  });

  it("the old reading (team size − 1) would have counted two", () => {
    expect(employeeCount(3, ["owner", "owner", "owner"])).not.toBe(2);
  });

  it("an owner and two employees are two employees", () => {
    expect(employeeCount(3, ["owner", "employee", "employee"])).toBe(2);
  });

  it("a solo founder with no team list is zero; a team list never given falls back to team size − 1", () => {
    expect(employeeCount(1, null)).toBe(0);
    expect(employeeCount(4, null)).toBe(3);
  });

  it("with no team size, the rows engaged as employees are the count", () => {
    expect(employeeCount(null, ["owner", "employee", "contractor"])).toBe(1);
    expect(employeeCount(null, null)).toBe(0);
  });

  it("never goes below zero when more owners are listed than the team size says", () => {
    expect(employeeCount(2, ["owner", "owner", "owner"])).toBe(0);
    // One owner in two roles never cancels out the employee the list names.
    expect(employeeCount(2, ["owner", "owner", "employee"])).toBe(1);
  });
});
