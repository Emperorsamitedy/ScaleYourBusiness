// What the editor keeps when something is in the way: no line, another device,
// a second tab, no room at ScaleX, a page closed in the middle of an upload.
// The server here is a small one in memory that keeps one project.

import { beforeEach, describe, expect, it } from "vitest";
import { checkDocument, emptyDocument } from "../clips/document";
import type { Stage } from "./stage";
import { Browser, TEST_FILES, openStage, openTestProject, settle } from "./stage";

type Doc = { items: { id: string; kind: string; src?: string; text?: string }[] };
interface File1 {
  id: string;
  status: string;
  name: string;
  tags?: string[];
  ai?: boolean;
  rating?: number;
}

/** One project at ScaleX, and what it says when it has no room. */
class Server {
  doc = emptyDocument("9:16") as unknown as Doc;
  version = 1;
  files = new Map<string, File1>();
  /** Refusals for the next grants, one each: [status, sentence]. */
  refusals: [number, string][] = [];
  up = true;
  /** Files whose bytes are in the file store. */
  landed = new Set<string>();
  granted = 0;

  answer = (url: string, method: string, body: unknown): { status: number; data?: unknown } => {
    if (!this.up) return { status: 0 };
    const b = (body ?? {}) as Record<string, unknown>;
    if (/\/files$/.test(url)) {
      if (method === "GET")
        return { status: 200, data: { files: [...this.files.values()], version: this.version } };
      const id = String(b.file_id);
      if (b.action === "grant") {
        const no = this.refusals.shift();
        if (no) return { status: no[0], data: { error: no[1] } };
        const file = `file-${++this.granted}`;
        this.files.set(file, this.file(file, String(b.name), "issued"));
        return {
          status: 201,
          data: {
            file_id: file,
            pathname: `clips/p/${file}.mp4`,
            token: "vercel_blob_client_store_x",
            content_type: "video/mp4",
            valid_until: new Date(Date.now() + 30 * 60_000).toISOString(),
          },
        };
      }
      if (b.action === "confirm") {
        const f = this.files.get(id);
        if (!f) return { status: 404, data: { error: "gone" } };
        if (!this.landed.has(id)) return { status: 409, data: { error: "not arrived" } };
        f.status = "uploaded";
        return { status: 200, data: f };
      }
      if (b.action === "set") {
        const f = this.files.get(id);
        Object.assign(f ?? {}, b.set);
        return { status: 200, data: f };
      }
      if (b.action === "remove") this.files.delete(id);
      return { status: 200, data: {} };
    }
    if (method === "PUT") {
      if (b.version !== this.version)
        return {
          status: 409,
          data: { version: this.version, updated_at: "2027-01-02T10:00:00Z", error: "changed" },
        };
      this.doc = b.doc as Doc;
      this.version++;
      return { status: 200, data: { version: this.version } };
    }
    if (method === "GET" && /\/clips\/[^/]+$/.test(url))
      return {
        status: 200,
        data: {
          project: {
            id: "p",
            item_id: null,
            title: "A test",
            version: this.version,
            updated_at: "2027-01-02T10:00:00Z",
            doc: structuredClone(this.doc),
          },
          files: [...this.files.values()].map((f) => ({ ...f })),
          limits: null,
          can: { edit: true, use: true },
        },
      };
    return { status: 200, data: {} };
  };
  file(id: string, name: string, status: string): File1 {
    const base = TEST_FILES[0]! as unknown as Record<string, unknown>;
    return { ...base, id, name, status, small: null, full: null } as unknown as File1;
  }
}

let server: Server;
let browser: Browser;
const open = async (): Promise<Stage> => {
  const stage = openStage({ browser });
  stage.answer(server.answer);
  await stage.run<Promise<unknown>>("openProject()");
  await settle();
  return stage;
};
const save = async (stage: Stage): Promise<void> => {
  await stage.run<Promise<unknown>>("saveNow()");
  await settle();
};
const texts = (stage: Stage): string =>
  stage.run<string>(`S.items.filter((i) => i.kind === "text").map((i) => i.text).join("|")`);
const say = (stage: Stage, text: string) =>
  stage.run(`run("text.add", ${JSON.stringify({ text })})`);
/** A clip picked from this computer, as importFile hands it on. */
const pickClip = (stage: Stage, name: string): void => {
  stage.run(`(() => {
    const m = { id: newId(), name: ${JSON.stringify(name)}, kind: "video", dur: 8, url: "blob:x", best: [],
      wave: null, strip: null, bin: FOLDER.video, tags: [], rating: 0, added: 1 };
    media.unshift(m);
    sendFile(m, new Blob(["bytes"], { type: "video/mp4" }));
    return 0;
  })()`);
};
const drafts = () =>
  [...(browser.kept.get("drafts")?.values() ?? [])] as { text: string; sent: boolean }[];

beforeEach(() => {
  server = new Server();
  browser = new Browser();
});

describe("a page closed in the middle of an upload", () => {
  const closeWhileSending = async (): Promise<void> => {
    const first = await open();
    pickClip(first, "one.mp4");
    await settle();
    first.run(`run("item.add", { src: media[0].id, at: 0, in: 0, dur: 4 })`);
    await save(first);
    expect(server.doc.items.map((i) => i.src)).toEqual(["file-1"]);
    first.close();
  };
  const seen = (stage: Stage) =>
    JSON.parse(
      stage.run<string>(
        `JSON.stringify({ files: media.map((m) => m.id), items: S.items.map((i) => i.src), lost: media.filter((m) => m.lost).length })`,
      ),
    ) as { files: string[]; items: string[]; lost: number };

  it("has one file and its shot when the bytes had arrived, and sends nothing again", async () => {
    await closeWhileSending();
    server.landed.add("file-1");
    const again = await open();
    expect(seen(again)).toEqual({ files: ["file-1"], items: ["file-1"], lost: 0 });
    expect(server.granted).toBe(1);
    await settle();
    expect([...browser.kept.get("files")!.keys()]).toEqual([]);
  });

  it("has one file and its shot when they hadn't, and sends them once more", async () => {
    await closeWhileSending();
    const again = await open();
    const now = seen(again);
    expect(now.files).toHaveLength(1);
    expect(now.items).toEqual(now.files);
    expect(now.lost).toBe(0);
    await save(again);
    expect(server.doc.items.map((i) => i.src)).toEqual(now.files);
    expect([...server.files.keys()]).toEqual(now.files);
  });
});

describe("a clip a person marks as made by AI", () => {
  const mark = (stage: Stage, id = "media[0].id") =>
    stage.run(`run("media.set", { src: ${id}, set: { ai: true } })`);
  const menuOf = (stage: Stage, id: string) =>
    stage.run<string>(`(() => {
      closeMenu();
      ACT["clip-menu"]({ dataset: { id: ${id} }, getBoundingClientRect: () => ({ right: 9, bottom: 9 }) });
      return menu.innerHTML;
    })()`);
  const card = (stage: Stage, id: string) => stage.run<string>(`clipCard(src(${id}))`);

  it("keeps the mark when the server hadn't named it yet", async () => {
    const stage = await open();
    pickClip(stage, "one.mp4");
    mark(stage);
    stage.run(`run("media.set", { src: media[0].id, set: { rating: 4, name: "The kiln" } })`);
    await settle();
    expect(server.files.get("file-1")).toMatchObject({ ai: true, rating: 4, name: "The kiln" });
    // An answer that was on its way before the mark reached the server.
    stage.run(
      `arrived(media[0], ${JSON.stringify({ ...server.file("file-1", "one.mp4", "uploaded"), ai: false })})`,
    );
    expect(stage.run("[media[0].ai, media[0].rating, media[0].name].join()")).toBe(
      "true,4,The kiln",
    );
  });

  it("keeps it when the page is closed before the clip has a name there", async () => {
    server.refusals = [[503, "There is no room right now."]];
    const first = await open();
    pickClip(first, "one.mp4");
    await settle();
    mark(first);
    await settle();
    first.close();
    const again = await open();
    expect(again.run("media[0].ai")).toBe(true);
    expect(server.files.get("file-1")?.ai).toBe(true);
  });

  it("keeps it when the clip gets a new place to go to", async () => {
    const first = await open();
    pickClip(first, "one.mp4");
    await settle();
    mark(first);
    await settle();
    first.close();
    const again = await open();
    expect(again.run("media[0].id")).toBe("file-2");
    expect(again.run("media[0].ai")).toBe(true);
    expect(server.files.get("file-2")?.ai).toBe(true);
  });

  it("is marked whole from a part of it, and shows it on both", async () => {
    server.files.set("whole", server.file("whole", "one.mp4", "ready"));
    const stage = await open();
    const part = `media.find((m) => m.of).id`;
    stage.run(`partOf("whole", 1, 3, "The best bit")`);
    expect(card(stage, part)).not.toContain("Made by AI");
    expect(menuOf(stage, part)).toContain("Mark as made by AI");
    stage.run(`ACT["clip-ai"]({ dataset: { id: ${part} } })`);
    await settle();
    expect(server.files.get("whole")?.ai).toBe(true);
    for (const id of [part, `"whole"`]) {
      expect(card(stage, id)).toContain("Made by AI");
      expect(menuOf(stage, id)).toContain("Remove the AI mark");
    }
    stage.run(`src("whole").aiMarked = true`);
    expect(menuOf(stage, part)).not.toContain("clip-ai");
  });

  it("keeps it when the file is added again", async () => {
    server.files.set("old", {
      ...server.file("old", "one.mp4", "released"),
      ai: true,
      rating: 4,
    });
    const stage = await open();
    await stage.run<Promise<unknown>>(`(async () => {
      const make = document.createElement;
      let input;
      document.createElement = (tag) => (input = make(tag));
      importFile = async () => {
        const m = { id: newId(), name: "again", kind: "video", dur: 8, url: "blob:x", best: [],
          wave: null, strip: null, bin: FOLDER.video, tags: [], rating: 0, added: 1 };
        media.unshift(m);
        sendFile(m, new Blob(["bytes"], { type: "video/mp4" }));
        return m;
      };
      ACT.again({ dataset: { id: "old" } });
      document.createElement = make;
      input.files = [{}];
      await input.onchange();
    })()`);
    await settle();
    expect(stage.run("media.map((m) => [m.id, m.ai, m.rating].join()).join()")).toBe(
      "file-1,true,4",
    );
    expect(server.files.get("file-1")).toMatchObject({ ai: true, rating: 4, name: "one.mp4" });
  });
});

describe("another device saved first", () => {
  it("keeps every change made after the question was closed", async () => {
    const stage = await open();
    server.version = 7;
    say(stage, "first line");
    await save(stage);
    expect(stage.run("Store.state")).toBe("conflict");
    const puts = stage.sent.filter((s) => s.method === "PUT").length;
    say(stage, "second line");
    await save(stage);
    expect(stage.sent.filter((s) => s.method === "PUT")).toHaveLength(puts);
    expect(drafts().some((d) => !d.sent && d.text.includes("second line"))).toBe(true);
    // The page is closed without an answer: both are still there for the next one.
    stage.close();
    const next = await open();
    expect(texts(next)).toContain("second line");
    expect(next.run("Store.state")).toBe("conflict");
    expect(server.version).toBe(7);
  });

  it("never lays theirs over a change that came in while it was asking", async () => {
    const stage = await open();
    server.doc = structuredClone(server.doc);
    server.version = 4;
    stage.run(`hold("dragging")`);
    await stage.run<Promise<unknown>>("lookAgain()");
    await settle();
    expect(stage.run("Store.state")).toBe("conflict");
    expect(stage.run("Store.version")).toBe(1);
  });
});

describe("two tabs of one project, closed without a line", () => {
  it("offers both, the newest on the timeline and the other one to put there", async () => {
    const one = await open();
    const two = await open();
    server.up = false;
    say(one, "from the first tab");
    await save(one);
    await new Promise((ok) => setTimeout(ok, 5));
    say(two, "from the second tab");
    await save(two);
    expect(drafts().filter((d) => !d.sent)).toHaveLength(2);
    one.close();
    two.close();
    server.up = true;
    const next = await open();
    expect(texts(next)).toBe("from the second tab");
    expect(next.run("Store.left.length")).toBe(1);
    expect(next.run<string>("Store.left[0].text")).toContain("from the first tab");
    expect(next.run<string>(`$("#dlg").innerHTML`)).toContain(`data-act="left-use"`);
    await next.run<Promise<unknown>>(`ACT["left-use"]({ dataset: { id: Store.left[0].id } })`);
    await settle();
    expect(texts(next)).toBe("from the first tab");
    next.run(`run("edit.undo")`);
    expect(texts(next)).toBe("from the second tab");
  });

  it("leaves the copy of a tab that is still open alone", async () => {
    const one = await open();
    server.up = false;
    say(one, "still writing");
    await save(one);
    server.up = true;
    const two = await open();
    expect(texts(two)).toBe("");
    expect(two.run("Store.left.length")).toBe(0);
    expect(drafts().some((d) => d.text.includes("still writing"))).toBe(true);
  });
});

describe("a save while a file is made", () => {
  it("keeps the person's own project, not the one the file is made from", async () => {
    const page = await open();
    say(page, "the person's own");
    page.run(`globalThis.go = null;
      globalThis.long = expWithLong({ ...expParse(), items: [] }, () => new Promise((ok) => (go = ok)));`);
    expect(page.run("S.items.length")).toBe(0);
    await save(page);
    expect(server.doc.items.map((i) => i.text)).toEqual(["the person's own"]);
    expect(() => checkDocument(server.doc, new Set(server.files.keys()))).not.toThrow();
    expect(page.run("S.items.length")).toBe(0);
    page.run("go()");
    await page.run<Promise<unknown>>("long");
    expect(texts(page)).toBe("the person's own");
    expect(page.run("expOwn")).toBeNull();
  });

  it("gives the project for the file no start and no end where the person set none", async () => {
    const page = await open();
    const seen = await page.run<Promise<string>>(
      `expWithLong({ ...expParse(), in: null, out: null }, async () => JSON.stringify([S.in, S.out]))`,
    );
    expect(seen).toBe("[null,null]");
  });
});

describe("no room at ScaleX", () => {
  it("says why a clip stays here, goes on to the next one, and takes another try", async () => {
    server.refusals = [[503, "There is no room right now."]];
    const stage = await open();
    pickClip(stage, "large.mp4");
    pickClip(stage, "small.mp4");
    await settle();
    const up = () =>
      JSON.parse(
        stage.run<string>(`JSON.stringify(media.map((m) => [m.name, m.id, m.up?.no || ""]))`),
      ) as [string, string, string][];
    const [refused] = up().filter(([, , no]) => no);
    expect(refused?.[2]).toBe("There is no room right now.");
    expect(up().filter(([, id]) => id === "file-1")).toHaveLength(1);
    expect(stage.run<string>("PANELS.clips.html()")).toContain("There is no room right now.");

    stage.run(`run("item.add", { src: media.find((m) => m.up?.no).id, at: 0, in: 0, dur: 4 })`);
    await save(stage);
    expect(stage.run("Store.state")).toBe("kept");
    expect(server.version).toBe(1);
    stage.run("upAgain()");
    await settle();
    await save(stage);
    expect(stage.run("Store.state")).toBe("saved");
    expect(server.doc.items).toHaveLength(1);
  });

  it("says before files are picked that this month's room is used", async () => {
    const stage = await open();
    expect(stage.run<string>("PANELS.clips.html()")).not.toContain("none-now");
    stage.run("Store.limits = { month_full: true, files: 60 }");
    expect(stage.run<string>("PANELS.clips.html()")).toContain("none-now");
    expect(stage.run(`refuse({ name: "a.mp4", type: "video/mp4", size: 5 }, "video")`)).toBe(
      stage.run("noneNow()"),
    );
  });
});

describe("files", () => {
  it("come back with their shot when taking them out is undone", async () => {
    const stage = openStage();
    await openTestProject(stage);
    const id = TEST_FILES[0]!.id;
    stage.run(`run("item.add", { src: "${id}", at: 0, in: 0, dur: 4 })`);
    stage.run(`run("item.remove", { ids: [S.items[0].id] })`);
    stage.run(`run("media.remove", { src: "${id}" })`);
    expect(stage.run(`media.some((m) => m.id === "${id}")`)).toBe(false);
    for (let n = 0; n < 3 && stage.run("S.items.length") === 0; n++) stage.run(`run("edit.undo")`);
    expect(stage.run("S.items.length")).toBe(1);
    expect(stage.run(`media.find((m) => m.id === "${id}")?.lost`)).toBe(true);
    // And it is saved as it is: the shot isn't dropped because its file is away.
    expect((JSON.parse(stage.run<string>("docNow().text")) as Doc).items).toHaveLength(1);
  });

  it("nobody has keep their place on the timeline, and can be added again", async () => {
    const stage = openStage();
    const doc = emptyDocument("9:16") as unknown as Doc & { tracks: { id: string }[] };
    doc.items = [
      { id: "i1", kind: "clip", src: "gone-1", tr: "v1", at: 0, dur: 3, in: 0 } as never,
    ];
    await openTestProject(stage, doc);
    expect(stage.run("S.items.length")).toBe(1);
    expect(stage.run(`src("gone-1").lost`)).toBe(true);
    expect((JSON.parse(stage.run<string>("docNow().text")) as Doc).items).toHaveLength(1);
  });

  it("tell the server what reading them found out", async () => {
    const stage = openStage();
    await openTestProject(stage);
    const song = TEST_FILES[2]!.id;
    stage.run(`src("${song}").music = true; tellMarks(src("${song}"))`);
    const set = stage.sent.at(-1)!;
    expect(set.url).toMatch(/\/files$/);
    expect(set.body).toMatchObject({ action: "set", file_id: song });
    expect((set.body as { set: { tags: string[] } }).set.tags).toContain("~music");
  });

  it("are read one at a time on a phone and two at a time on a computer", async () => {
    for (const computer of [false, true]) {
      const stage = openStage({ computer });
      const most = await stage.run<Promise<number>>(`(async () => {
        let now = 0, most = 0;
        const jobs = [1, 2, 3, 4, 5].map(() => reading(async () => {
          most = Math.max(most, ++now);
          await Promise.resolve();
          await Promise.resolve();
          now--;
        }));
        await Promise.all(jobs);
        return most;
      })()`);
      expect(most).toBe(computer ? 2 : 1);
    }
  });

  it("are counted once when fetched from the file store", async () => {
    const stage = openStage();
    await openTestProject(stage);
    const waits = stage.run<number>(`(() => {
      Store.limits = { upload: "client" };
      const all = [];
      globalThis.setTimeout = (fn) => all.push(fn);
      fetchedOne(media[0], "small");
      fetchedOne(media[1], "full");
      all.forEach((fn) => fn());
      return all.length;
    })()`);
    expect(waits).toBe(1);
    expect(stage.sent.at(-1)!.body).toMatchObject({
      action: "fetched",
      got: [{ copy: "small" }, { copy: "full" }],
    });
  });
});
