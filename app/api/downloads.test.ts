// TASKS-TEDI 129 — the door of every download: no session reads nothing, the
// business is always the session's own whatever the address says, a format
// ScaleX doesn't make is refused, and an address without one gives Excel.
// The reads and the file writers are stubbed; what each document says is
// held next to its builder (lib/**/*-download.test.ts), and the money file's
// own door in lib/profile/money-export.test.ts.

import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { baseInputs } from "../../lib/cash/fixtures";
import type { DownloadDoc } from "../../lib/download/types";

const OWN = "11111111-1111-4111-8111-111111111111";
const OTHER = "33333333-3333-4333-8333-333333333333";

type Read = (...args: string[]) => Promise<unknown>;

vi.mock("../../db", () => ({ db: {} }));
const resolveAccess = vi.fn();
vi.mock("../../lib/auth/access", () => ({ resolveAccess }));
vi.mock("../../lib/assistant/name-store", () => ({ requestAssistantName: async () => "Lex" }));
vi.mock("../../lib/i18n/server", () => ({ requestLocale: async () => "en" }));
const readCurrentField = vi.fn<Read>(async () => null);
vi.mock("../../lib/profile/field-store", () => ({ readCurrentField }));
const respond = vi.fn(
  async (doc: DownloadDoc, format: string) => new Response(`${doc.filename}.${format}`),
);
vi.mock("../../lib/download/respond", () => ({
  respond,
  formatFrom: (v: string | null) => (v === "xlsx" || v === "pdf" ? v : null),
}));

const buildTrustView = vi.fn<Read>(async () => ({ history: [] }));
vi.mock("../../lib/trust/scorecard", () => ({ buildTrustView }));
vi.mock("../../lib/trust/fact-changes", () => ({ factChanges: async () => [] }));
const reportLines = vi.fn<Read>(async () => []);
vi.mock("../../lib/report/runs", () => ({ reportLines }));
const solutionLines = vi.fn<Read>(async () => []);
vi.mock("../../lib/solutions/lines", () => ({ solutionLines }));
vi.mock("../../lib/bank/words", () => ({ loadFactWords: async () => ({ label: () => null }) }));

const stockApplies = vi.fn<Read>(async () => true);
vi.mock("../../lib/stock/load", () => ({ stockApplies }));
const loadCover = vi.fn<Read>(async () => ({
  today: "2026-12-28",
  rows: [],
  stock: { slow: [] },
}));
vi.mock("../../lib/stock/cover-load", () => ({ loadCover }));

const loadCashInputs = vi.fn<Read>(async () => baseInputs());
vi.mock("../../lib/cash/load", () => ({ loadCashInputs }));

const monthlyStatement = vi.fn<Read>(async (...args) => ({
  month: args[1],
  did: { actions: 0, undone: 0 },
  worth: {
    verified: [],
    losses: [],
    net_of_fee: [],
    not_yet_proven: { inconclusive: 0, unmeasurable: 0 },
  },
  fee: null,
  queued: 0,
  decision: null,
}));
vi.mock("../../lib/diagnosis/statement", () => ({ monthlyStatement }));
vi.mock("../../lib/diagnosis/leaks", () => ({ leaksOf: async () => [] }));

const ROUTES = [
  {
    path: "trust/download",
    get: async () => (await import("./trust/download/route")).GET,
    read: buildTrustView,
    ids: [OWN],
  },
  {
    path: "stock/download",
    get: async () => (await import("./stock/download/route")).GET,
    read: loadCover,
    ids: ["acc", OWN],
  },
  {
    path: "cash/download",
    get: async () => (await import("./cash/download/route")).GET,
    read: loadCashInputs,
    ids: ["acc", OWN],
  },
  {
    path: "statement/download",
    get: async () => (await import("./statement/download/route")).GET,
    read: monthlyStatement,
    ids: [OWN],
  },
];

const ask = (path: string, query = "") =>
  new NextRequest(`http://localhost:3000/api/${path}${query}`);

beforeEach(() => {
  vi.clearAllMocks();
  resolveAccess.mockResolvedValue({ account_id: "acc", profile_id: OWN, owned: true });
});

describe.each(ROUTES)("GET /api/$path", ({ path, get, read, ids }) => {
  it("without a session: refused, and nothing is read", async () => {
    resolveAccess.mockResolvedValue(null);
    const res = await (await get())(ask(path, "?format=pdf"));
    expect(res.status).toBe(401);
    expect(read).not.toHaveBeenCalled();
    expect(respond).not.toHaveBeenCalled();
  });

  it("reads the session's own business, whatever other one the address names", async () => {
    const res = await (await get())(ask(path, `?format=pdf&profile_id=${OTHER}&id=${OTHER}`));
    expect(res.status).toBe(200);
    expect(read.mock.calls[0]!.slice(0, ids.length)).toEqual(ids);
    expect(JSON.stringify(read.mock.calls)).not.toContain(OTHER);
    expect(respond.mock.calls[0]![1]).toBe("pdf");
  });

  it("gives Excel without a format, and refuses one ScaleX doesn't make", async () => {
    expect((await (await get())(ask(path))).status).toBe(200);
    expect(respond.mock.calls[0]![1]).toBe("xlsx");
    expect((await (await get())(ask(path, "?format=csv"))).status).toBe(400);
  });
});

describe("the reports in the history", () => {
  it("are the session's own business's too", async () => {
    const { GET } = await import("./trust/download/route");
    expect((await GET(ask("trust/download", `?format=pdf&profile_id=${OTHER}`))).status).toBe(200);
    expect(reportLines.mock.calls[0]![0]).toBe(OWN);
  });
});

describe("what a download refuses to make up", () => {
  it("no stock to list, no file", async () => {
    stockApplies.mockResolvedValueOnce(false);
    const { GET } = await import("./stock/download/route");
    expect((await GET(ask("stock/download"))).status).toBe(404);
    expect(respond).not.toHaveBeenCalled();
  });

  it("too little history for a forecast, no file (rule 25)", async () => {
    loadCashInputs.mockResolvedValueOnce(baseInputs({ cash: { status: "missing" } }));
    const { GET } = await import("./cash/download/route");
    expect((await GET(ask("cash/download"))).status).toBe(409);
    expect(respond).not.toHaveBeenCalled();
  });

  it("a part of the history or a month that isn't one", async () => {
    const trust = await import("./trust/download/route");
    expect((await trust.GET(ask("trust/download", "?show=all"))).status).toBe(400);
    const statement = await import("./statement/download/route");
    expect((await statement.GET(ask("statement/download", "?month=2026-13"))).status).toBe(400);
    expect(monthlyStatement).not.toHaveBeenCalled();
  });
});
