// The door to the model, with the real SDK and a wire played by the test: what
// a call that breaks is known to have cost, and what is never asked twice.

import Anthropic from "@anthropic-ai/sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CutCall, Params } from "./model";
import { liveLexLlm } from "./model";

const wire = vi.hoisted(() => ({
  play: [] as ((signal?: AbortSignal | null) => Promise<Response>)[],
  asked: 0,
}));
vi.mock("../../llm/client", () => ({
  anthropicClient: () =>
    new Anthropic({
      apiKey: "test",
      maxRetries: 5,
      fetch: (_url, init) => {
        wire.asked += 1;
        const next = wire.play.shift();
        if (!next) throw new Error("asked once too often");
        return next(init?.signal);
      },
    }),
}));
beforeEach(() => {
  wire.play = [];
  wire.asked = 0;
});

const event = (e: { type: string }) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`;
const START = event({
  type: "message_start",
  message: {
    ...{ id: "m", type: "message", role: "assistant", model: "claude-sonnet-5-6", content: [] },
    ...{ stop_reason: null, stop_sequence: null },
    usage: {
      ...{ input_tokens: 3, output_tokens: 1 },
      ...{ cache_read_input_tokens: 9_000, cache_creation_input_tokens: 200 },
    },
  },
} as { type: string });
const REST = [
  { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
  { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Hi" } },
  { type: "content_block_stop", index: 0 },
  { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 7 } },
  { type: "message_stop" },
]
  .map(event)
  .join("");
/** A stream that says this much and then ends, breaks, or says nothing more. */
const stream = (
  text: string,
  then: "end" | "break" | "hang" = "end",
  signal?: AbortSignal | null,
) =>
  Promise.resolve(
    new Response(
      new ReadableStream({
        start(out) {
          out.enqueue(new TextEncoder().encode(text));
          if (then === "end") out.close();
          // As a real one: what is being read ends with its signal.
          signal?.addEventListener("abort", () => out.error(signal.reason));
          if (then === "break") setTimeout(() => out.error(new TypeError("terminated")), 20);
        },
      }),
      { headers: { "content-type": "text/event-stream" } },
    ),
  );
const refused = (status: number) =>
  Promise.resolve(Response.json({ type: "error", error: { type: "x", message: "x" } }, { status }));

const PARAMS: Params = {
  ...{ model: "claude-sonnet-5-6", max_tokens: 4_000 },
  messages: [{ role: "user", content: "x" }],
};
const run = (signal = new AbortController().signal) => liveLexLlm.ask(PARAMS, signal);
const broke = (r: Promise<unknown>) =>
  r.then(
    () => {
      throw new Error("it didn't break");
    },
    (e: unknown) => e as CutCall,
  );

describe("a call to the model", () => {
  it("gives the whole answer and what it cost", async () => {
    wire.play = [() => stream(START + REST)];
    expect(await run()).toMatchObject({
      stop_reason: "end_turn",
      usage: { output_tokens: 7, cache_read_input_tokens: 9_000 },
    });
  });
  it("that was refused costs nothing, and isn't asked again", async () => {
    wire.play = [() => refused(400)];
    expect((await broke(run())).usage).toMatchObject({ input_tokens: 0, output_tokens: 0 });
    expect(wire.asked).toBe(1);
  });
  it("that found the API too busy is asked once more, not five times", async () => {
    wire.play = [() => refused(529), () => stream(START + REST)];
    expect((await run()).stop_reason).toBe("end_turn");
    wire.play = [() => refused(529), () => refused(529), () => stream(START + REST)];
    wire.asked = 0;
    await broke(run());
    expect(wire.asked).toBe(2);
  });
  it("whose line went dead before a word has a cost nobody knows, and isn't asked twice", async () => {
    wire.play = [() => Promise.reject(new TypeError("fetch failed")), () => stream(START + REST)];
    expect((await broke(run())).usage).toBeNull();
    expect(wire.asked).toBe(1);
  });
  it.each([["break"], ["end"]] as const)(
    "that %ss in the middle costs what went in and what was written",
    async (then) => {
      wire.play = [() => stream(START, then)];
      const e = await broke(run());
      expect(e.usage).toMatchObject({ input_tokens: 3, cache_read_input_tokens: 9_000 });
      expect(e.usage!.output_tokens).toBeGreaterThan(0);
      expect(e.stopped).toBe(false);
      expect(wire.asked).toBe(1);
    },
  );
  it("that is stopped ends at once, and says it was stopped", async () => {
    const stop = new AbortController();
    wire.play = [(signal) => stream(START, "hang", signal)];
    setTimeout(() => stop.abort(), 50);
    expect(await broke(run(stop.signal))).toMatchObject({ stopped: true });
    // Stopped before it went out: nothing went out.
    expect((await broke(run(stop.signal))).usage).toMatchObject({ input_tokens: 0 });
    expect(wire.asked).toBe(1);
  });
});
