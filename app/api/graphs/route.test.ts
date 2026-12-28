// The door of GET /api/graphs: signed out it is refused and nothing is read;
// signed in it reads the session's own business, whatever the address says.
// The session lookup and the loaders are stubbed, so a read that slipped past
// the door would show.

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Access } from "../../../lib/auth/access";
import { FIGURE_KEYS } from "../../../lib/graphs/kinds";
import type { FigureContext } from "../../../lib/graphs/model";

const resolveAccess = vi.fn<() => Promise<Access | null>>(async () => null);
vi.mock("../../../lib/auth/access", () => ({ resolveAccess }));
const loadFigures = vi.fn<(keys: readonly string[], ctx: FigureContext) => Promise<unknown[]>>(
  async (keys) => keys.map((key) => ({ key, status: "none" })),
);
vi.mock("../../../lib/graphs/load", () => ({ loadFigures }));

const { GET } = await import("./route");

const MINE = "11111111-1111-4111-8111-111111111111";
const THEIRS = "22222222-2222-4222-8222-222222222222";
const signedIn = { profile_id: MINE, account_id: "acc-mine", owned: true } as unknown as Access;
const get = (query = "") => GET(new Request(`https://scalex.test/api/graphs${query}`));

beforeEach(() => {
  resolveAccess.mockResolvedValue(null);
  loadFigures.mockClear();
});

describe("GET /api/graphs", () => {
  it("answers 401 signed out, and reads nothing", async () => {
    const res = await get(`?keys=cash&profile_id=${MINE}`);
    expect(res.status).toBe(401);
    expect(loadFigures).not.toHaveBeenCalled();
    expect(await res.json()).not.toHaveProperty("figures");
  });

  it("reads the signed-in business only, never one named in the address", async () => {
    resolveAccess.mockResolvedValue(signedIn);
    const res = await get(`?keys=cash&profile_id=${THEIRS}&account_id=acc-theirs&subject=x`);
    expect(res.status).toBe(200);
    const [, ctx] = loadFigures.mock.calls[0]!;
    expect(ctx).toMatchObject({ profile_id: MINE, account_id: "acc-mine", subject: "x" });
    expect(JSON.stringify(ctx)).not.toContain("theirs");
    expect(JSON.stringify(ctx)).not.toContain(THEIRS);
  });

  it("reads the known figures asked for, each once, and all of them when none is named", async () => {
    resolveAccess.mockResolvedValue(signedIn);
    await get("?keys=cash,moon,flow,cash");
    expect(loadFigures.mock.calls[0]![0]).toEqual(["cash", "flow"]);
    await get();
    expect(loadFigures.mock.calls[1]![0]).toEqual([...FIGURE_KEYS]);
  });

  it("says only that something went wrong when the read fails", async () => {
    resolveAccess.mockResolvedValue(signedIn);
    loadFigures.mockRejectedValueOnce(new Error("secret table name"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await get("?keys=cash");
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain("secret");
    log.mockRestore();
  });
});
