// "Which website is yours?" as arithmetic: one website, one choice (task 120).

import { describe, expect, it } from "vitest";
import { hostOf, preselected, websitesFrom } from "./websites";

const from = (
  properties: [string, string, string[] | null][],
  sites: string[],
  ownAddress: string | null = null,
) =>
  websitesFrom({
    properties: properties.map(([id, name, addresses]) => ({ id, name, addresses })),
    sites,
    ownAddress,
  });

describe("a website's address", () => {
  it("is read without www, whichever way Google writes it", () => {
    for (const a of [
      "https://www.Ember-Oak.com/",
      "http://ember-oak.com/shop",
      "ember-oak.com",
      "sc-domain:ember-oak.com",
    ]) {
      expect(hostOf(a), a).toBe("ember-oak.com");
    }
  });
  it("is nothing where there is none", () => {
    for (const a of ["", "  ", "Main property", "localhost"]) expect(hostOf(a), a).toBeNull();
  });
});

describe("the choices", () => {
  it("puts visitors and searches of one website together", () => {
    expect(
      from([["1001", "Shop", ["https://www.ember-oak.com"]]], ["sc-domain:ember-oak.com"]),
    ).toEqual([
      {
        id: "1001|sc-domain:ember-oak.com",
        name: "ember-oak.com",
        property_name: "Shop",
        property_id: "1001",
        site_url: "sc-domain:ember-oak.com",
        own: false,
      },
    ]);
  });

  it("takes the widest Search Console site: the domain, then https, then http", () => {
    const pick = (sites: string[]) =>
      from([["1001", "", ["https://ember-oak.com"]]], sites)[0]?.site_url;
    const domain = "sc-domain:ember-oak.com";
    const https = "https://www.ember-oak.com/";
    const http = "http://ember-oak.com/";
    expect(pick([http, https, domain])).toBe(domain);
    expect(pick([http, https])).toBe(https);
    expect(pick(["https://ember-oak.com/blog/", http])).toBe(http);
    expect(pick(["https://other.com/"])).toBeNull();
  });

  it("covers a shop on a subdomain with its domain, and never another's", () => {
    const [shop] = from(
      [["1001", "", ["https://shop.ember-oak.com"]]],
      ["sc-domain:ember-oak.com", "sc-domain:oak.com"],
    );
    expect(shop?.site_url).toBe("sc-domain:ember-oak.com");
    expect(
      from([["1001", "", ["https://notoak.com"]]], ["sc-domain:oak.com"])[0]?.site_url,
    ).toBeNull();
  });

  it("leaves out a property that measures only an app, and names one with no address", () => {
    const list = from(
      [
        ["1001", "The app", []],
        ["1002", "Old property", [""]],
        ["1003", "Not looked up", null],
      ],
      [],
    );
    expect(list.map((w) => w.name)).toEqual(["Not looked up", "Old property"]);
  });

  it("lists a website Google only knows from Search Console, once", () => {
    const list = from([], ["https://ember-oak.com/", "sc-domain:ember-oak.com"]);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ property_id: null, site_url: "sc-domain:ember-oak.com" });
  });

  it("tells two properties of one address apart by their names", () => {
    const list = from(
      [
        ["1001", "ember-oak.com", ["https://ember-oak.com"]],
        ["1002", "", ["https://ember-oak.com"]],
      ],
      [],
    );
    expect(list.map((w) => w.property_name).sort()).toEqual(["1002", "ember-oak.com"]);
  });
});

describe("the one chosen already", () => {
  const three: [string, string, string[]][] = [
    ["1001", "", ["https://a.com"]],
    ["1002", "", ["https://www.ember-oak.com"]],
    ["1003", "", ["https://b.com"]],
  ];
  it("is the business's own, which also comes first", () => {
    const list = from(three, [], "https://ember-oak.com/hu");
    expect(list[0]?.name).toBe("ember-oak.com");
    expect(preselected(list)).toBe(list[0]?.id);
  });
  it("is the only one there is", () => {
    expect(preselected(from(three.slice(0, 1), []))).toBe("1001|");
  });
  it("is nobody's guess when several could be it", () => {
    expect(preselected(from(three, [], "https://elsewhere.com"))).toBeNull();
    expect(preselected([])).toBeNull();
  });
});
