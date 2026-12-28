// TASKS-MARKETING G-2: every setup step has its words in every language, and
// the steps say what the platforms' own pages say today, never an old button.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PROVIDER_IDS } from "../../lib/connectors/scopes";
import { LOCALES } from "../../lib/i18n/locales";
import type { Scene } from "./guide";
import { GUIDE_SCENES, guideScene } from "./guide-scenes";
import { INSTAGRAM_STEPS, SETUP_STEPS } from "./setup-steps";

interface Words {
  steps: Record<string, Record<string, string>>;
  stepNotes: Record<string, string>;
  instagram: { steps: Record<string, string> };
  write: { ownAppSteps: Record<string, Record<string, string>> };
}
const load = (l: string): Words =>
  (
    JSON.parse(readFileSync(join(process.cwd(), "messages", `${l}.json`), "utf8")) as {
      connections: Words;
    }
  ).connections;

describe("the setup steps", () => {
  it("cover every platform an owner connects with a key, and the fixture has none", () => {
    for (const id of PROVIDER_IDS) {
      expect(SETUP_STEPS[id] !== undefined, id).toBe(id !== "fixture");
    }
  });

  it("have words for each step and note in every language, and none left over", () => {
    for (const l of LOCALES) {
      const w = load(l);
      const notes = new Set<string>();
      for (const [id, plan] of Object.entries(SETUP_STEPS)) {
        expect(Object.keys(w.steps[id] ?? {}), `${l} ${id}`).toEqual([...plan.steps]);
        if (plan.guideAfter === null) expect(plan.reads, id).toBeDefined();
        else expect(plan.steps, id).toContain(plan.guideAfter);
        const said = [...(plan.before ?? []), ...(plan.after ?? [])];
        for (const n of plan.reads === undefined ? said : [...said, plan.reads]) notes.add(n);
      }
      expect(Object.keys(w.stepNotes).sort(), l).toEqual([...notes].sort());
      expect(Object.keys(w.instagram.steps), l).toEqual([...INSTAGRAM_STEPS]);
    }
  });

  it("introduce the list of permissions with a colon, in every language", () => {
    for (const l of LOCALES) {
      const w = load(l);
      for (const [id, plan] of Object.entries(SETUP_STEPS)) {
        const lead =
          plan.guideAfter === null ? w.stepNotes[plan.reads ?? ""] : w.steps[id]?.[plan.guideAfter];
        expect(lead, `${l} ${id}`).toMatch(/[:：]$/);
      }
    }
  });

  it("name the buttons as they are now, in every language", () => {
    for (const l of LOCALES) {
      const { steps, instagram, stepNotes, write } = load(l);
      const all = (id: string) => Object.values(steps[id] ?? {}).join(" ");
      expect(all("stripe"), l).toContain("<b>Create secret key</b>");
      expect(all("stripe"), l).not.toMatch(/create restricted key/i);
      expect(all("shopify"), l).toContain("https://shopify.dev/apps/default-app-home");
      expect(Object.values(write.ownAppSteps["shopify_write"] ?? {}).join(" "), l).toContain(
        "https://shopify.dev/apps/default-app-home",
      );
      expect(all("meta_ads"), l).toContain("<link>developers.facebook.com/apps/creation</link>");
      expect(all("meta_ads"), l).toContain("<b>Manage app</b>");
      // A first-timer signs up first, and orders stay hidden until they are asked for.
      expect(steps["meta_ads"]?.["s1"], l).toContain("<b>Get Started</b>");
      expect(all("shopify"), l).toContain("<b>Request access</b>");
      expect(all("woocommerce"), l).toContain("<b>Create an API key</b>");
      // Square's token can't be limited: no step names a permission to give it.
      expect(all("square"), l).not.toMatch(/_READ|permission/i);
      expect(stepNotes["square_before"], l).toContain("Square");
      expect(Object.keys(instagram.steps).length, l).toBe(4);
    }
    expect(load("en").instagram.steps["s1"]).toContain("<b>Account type and tools</b>");
  });
});

describe("a step's picture", () => {
  const scene: Scene = {
    address: "example.com",
    title: "Example",
    rows: [{ kind: "button", text: "Create", target: true }],
    action: "press",
  };

  it("is looked up by platform and step, and is nothing when there is none", () => {
    const scenes = { stripe: { s2: scene } };
    expect(guideScene("stripe", "s2", scenes)).toBe(scene);
    expect(guideScene("stripe", "s3", scenes)).toBeNull();
    expect(guideScene("shopify", "s2", scenes)).toBeNull();
  });

  it("belongs to a step that exists", () => {
    const own = load("en").write.ownAppSteps;
    for (const [id, steps] of Object.entries(GUIDE_SCENES)) {
      const known = id.startsWith("own_app.")
        ? Object.keys(own[id.slice("own_app.".length)] ?? {})
        : id === "instagram"
          ? INSTAGRAM_STEPS
          : (SETUP_STEPS[id]?.steps ?? []);
      for (const step of Object.keys(steps)) expect(known, `${id} ${step}`).toContain(step);
    }
  });
});
