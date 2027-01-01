import { describe, expect, it } from "vitest";
import { attentionCount, attentionItems, bellList, needAt, needSteps } from "./attention";

describe("what the bell lists", () => {
  it("lists what needs the owner, the most urgent first, each with where it lives", () => {
    const items = attentionItems({ pending: 2, needs_reconnect: 1, support_open: 3 });
    expect(items).toEqual([
      { key: "decisions", count: 2, href: "/proposals" },
      { key: "fixing", count: 1, href: "/connections" },
      { key: "support", count: 3, href: "/support" },
    ]);
    expect(attentionCount(items)).toBe(6);
  });

  it("never lists a zero, and lists nothing before the counts have been read", () => {
    expect(attentionItems({ pending: 0, needs_reconnect: 0, support_open: 0 })).toEqual([]);
    expect(attentionItems({ pending: 0, needs_reconnect: 2, support_open: 0 })).toEqual([
      { key: "fixing", count: 2, href: "/connections" },
    ]);
    expect(attentionItems(null)).toEqual([]);
    expect(attentionCount([])).toBe(0);
  });
});

const quiet = { pending: 0, needs_reconnect: 0, support_open: 0 };
const question = (id: string) => ({ id, prompt: `Question ${id}?`, asked_at: null });
const shopify = {
  platform: "shopify" as const,
  name: "Shopify",
  href: "/connections?tab=read&focus=cn-src-shopify",
};

// TASKS-TEDI items 25, 26 and 28.
describe("the bell's whole list", () => {
  it("counts the decisions, the open questions and the accounts to connect together", () => {
    const list = bellList({
      ...quiet,
      pending: 2,
      open_questions: 40,
      open_first: ["1.1", "1.2", "1.3"].map(question),
      to_connect: [shopify],
    });
    expect(list.needs.map((i) => i.key)).toEqual(["decisions"]);
    expect(list.open).toBe(40);
    expect(list.questions).toHaveLength(3); // the first few, never all forty
    expect(list.total).toBe(43);
    expect(list.urgent).toBe(true);
  });

  // Levi's list of 30 December, point 14.
  it("names the first decisions one by one, and only while one waits", () => {
    const first = [{ id: "a", title: "Lower the price of the lamp to €24.90" }];
    const list = bellList({ ...quiet, pending: 3, pending_first: first });
    expect(list.decisions).toEqual(first);
    expect(list.total).toBe(3); // counted once, as decisions, never again by name
    expect(bellList({ ...quiet, pending: 0, pending_first: first }).decisions).toEqual([]);
    expect(bellList({ ...quiet, pending: 3 }).decisions).toEqual([]);
  });

  // TASKS-TEDI 173: a finding being solved waits for an answer or for the start.
  it("names each finding being solved that waits for them, counts it and is red for it", () => {
    const solving = [
      { id: "s1", title: "Nobody sees your work", status: "asking" as const },
      { id: "s2", title: "Post a short video every week", status: "ready" as const },
    ];
    const list = bellList({ ...quiet, pending: 1, solving });
    expect(list.needs.map((i) => i.key)).toEqual(["decisions", "solving"]);
    expect(list.solving).toEqual(solving);
    expect(list).toMatchObject({ total: 3, urgent: true });
    expect(needAt({ ...quiet, solving }, "/report")).toMatchObject({ key: "solving", count: 2 });
    expect(bellList({ ...quiet, solving: [] })).toMatchObject({ needs: [], solving: [], total: 0 });
  });

  it("is not red for questions and reminders alone: they can wait", () => {
    const list = bellList({ ...quiet, open_questions: 7, to_connect: [shopify] });
    expect(list.total).toBe(8);
    expect(list.urgent).toBe(false);
  });

  // TASKS-TEDI item 27.
  it("says the week's summary was sent, counts it until it was seen, and is never red for it", () => {
    const at = "2026-12-21T06:00:00.000Z";
    const news = { ...quiet, summary_sent: at };
    expect(bellList(news)).toMatchObject({ summary: at, total: 1, urgent: false });
    expect(bellList(news, at)).toMatchObject({ summary: at, total: 0, urgent: false });
    expect(bellList(news, "2026-12-14T06:00:00.000Z").total).toBe(1); // next week's is news again
  });

  it("lists nothing for unknown counts, and nothing before they are read", () => {
    const empty = {
      needs: [],
      decisions: [],
      solving: [],
      open: 0,
      questions: [],
      connect: [],
      summary: null,
      total: 0,
      urgent: false,
    };
    expect(bellList({ ...quiet, open_questions: null })).toEqual(empty);
    expect(bellList(null)).toEqual(empty);
  });
});

// TASKS-TEDI 178: History puts them in front of the person one at a time.
describe("what needs them, one by one", () => {
  it("is each by its own sentence, in the bell's order, and the rest as one step", () => {
    const steps = needSteps({
      ...quiet,
      pending: 5,
      pending_first: [{ id: "a", title: "Lower the price" }],
      solving: [{ id: "s", title: "Nobody sees your work", status: "asking" }],
      support_open: 2,
    });
    expect(steps).toEqual([
      { id: "a", key: "decisions", title: "Lower the price", count: 1, href: "/proposals/a" },
      { id: "decisions", key: "decisions", title: null, count: 4, href: "/proposals" },
      {
        id: "s",
        key: "solving",
        title: "Nobody sees your work",
        count: 1,
        href: "/report?solve=s",
      },
      { id: "support", key: "support", title: null, count: 2, href: "/support" },
    ]);
  });
  it("is nothing when nothing waits, or nothing has been read", () => {
    expect(needSteps(quiet)).toEqual([]);
    expect(needSteps(null)).toEqual([]);
  });
});

describe("the red light beside a menu item", () => {
  it("is on only where something needs the owner", () => {
    const counts = { ...quiet, needs_reconnect: 1 };
    expect(needAt(counts, "/connections")).toMatchObject({ key: "fixing", count: 1 });
    expect(needAt(counts, "/proposals")).toBeNull();
    expect(needAt(counts, "/profile")).toBeNull(); // open questions are not urgent
    expect(needAt(null, "/connections")).toBeNull();
  });
});
