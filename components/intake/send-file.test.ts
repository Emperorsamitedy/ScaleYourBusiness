// A file on its way (TASKS-TEDI 49): whatever stops it, what the server was
// given is handed back, so nothing off the screen is still kept.

import { afterEach, describe, expect, it, vi } from "vitest";
import { sendFile } from "./send-file";
import type { PutFile } from "./send-file";

/** The server's side: what it has let in, and what it has saved. */
function server() {
  const held = new Set<string>();
  const saved = new Set<string>();
  let confirming = () => {};
  const confirmed = new Promise<void>((resolve) => (confirming = resolve));
  let n = 0;
  const api = async (url: string, init?: RequestInit): Promise<Response> => {
    if (init?.method === "DELETE") {
      const id = url.split("/").pop() as string;
      saved.delete(id);
      return Response.json({}, { status: held.delete(id) ? 200 : 404 });
    }
    if (init?.body instanceof FormData) {
      held.add("direct");
      saved.add("direct");
      confirming();
      await new Promise((r) => setTimeout(r, 20));
      init.signal?.throwIfAborted();
      return Response.json({ id: "direct" });
    }
    const body = JSON.parse(String(init?.body)) as { action: string; id?: string };
    if (body.action === "grant") {
      const id = `f${(n += 1)}`;
      held.add(id);
      return Response.json({ id, pathname: "p", content_type: "text/csv", token: "t" });
    }
    // Saved whether or not the browser still listens, as the real one is.
    if (held.has(body.id!)) saved.add(body.id!);
    confirming();
    await new Promise((r) => setTimeout(r, 20));
    init?.signal?.throwIfAborted();
    return Response.json({ id: body.id });
  };
  vi.stubGlobal("fetch", api);
  return { held, saved, confirmed };
}
const run = (stop: AbortController, put: PutFile, mode: "blob" | "direct" = "blob") =>
  sendFile({
    file: new File(["a,b"], "a.csv"),
    mode,
    signal: stop.signal,
    onId: () => {},
    on: () => {},
    put,
  });

afterEach(() => vi.unstubAllGlobals());

describe("a file on its way", () => {
  it("is saved when nothing stops it", async () => {
    const s = server();
    expect(await run(new AbortController(), async () => {})).toMatchObject({ id: "f1" });
    expect([...s.saved]).toEqual(["f1"]);
  });

  it.each(["blob", "direct"] as const)(
    "taken back while it is checked, it is not kept (%s)",
    async (mode) => {
      const s = server();
      const stop = new AbortController();
      const sent = run(stop, async () => {}, mode);
      await s.confirmed;
      stop.abort();
      expect(await sent).toBeNull();
      expect([s.held.size, s.saved.size]).toEqual([0, 0]);
    },
  );

  it("gives its place back when the sending fails or is stopped", async () => {
    const s = server();
    const failed = run(new AbortController(), async () => {
      throw new Error("the line dropped");
    });
    await expect(failed).rejects.toThrow("the line dropped");
    expect(s.held.size).toBe(0);
    const stop = new AbortController();
    const stopped = run(stop, async (_grant, _file, signal) => {
      stop.abort();
      signal.throwIfAborted();
    });
    expect(await stopped).toBeNull();
    expect(s.held.size).toBe(0);
  });
});
