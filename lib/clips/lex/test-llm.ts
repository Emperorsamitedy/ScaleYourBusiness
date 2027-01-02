// A stand-in for the model, with its turns written down, for Lex's tests. Only
// test files import this. It keeps every request it was sent, and it holds the
// loop to what the real API refuses: a thinking block that was changed, a call
// without its answer, and words before the answers.

import type { Params, Reply } from "./model";
import { CutCall, usageOf } from "./model";
import type { Heard, LexLlm } from "./model";

/** The smallest thing that reads as a JPEG of this size. */
export const jpeg = (w: number, h: number): string =>
  Buffer.from([
    ...[0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00],
    ...[0xff, 0xc0, 0x00, 0x11, 0x08, h >> 8, h & 255, w >> 8, w & 255, 0x03],
    ...[0x01, 0x11, 0x00, 0x02, 0x11, 0x00, 0x03, 0x11, 0x00, 0xff, 0xd9],
  ]).toString("base64");

const USAGE = { input_tokens: 2, output_tokens: 300, cache_read_input_tokens: 9_000 };
let n = 0;
export const answers = {
  calls: (...calls: [name: string, input: unknown][]): Reply =>
    ({
      model: "claude-sonnet-5-6",
      stop_reason: "tool_use",
      usage: { ...USAGE, cache_creation_input_tokens: 500 },
      content: [
        // Keys out of the alphabet's order: a store that sorts them would break the real thing.
        { type: "thinking", thinking: "", signature: `sig-${++n}` },
        ...calls.map(([name, input]) => ({ type: "tool_use", id: `toolu_${++n}`, name, input })),
      ],
    }) as unknown as Reply,
  done: (text: string): Reply =>
    ({
      model: "claude-sonnet-5-6",
      stop_reason: "end_turn",
      usage: { ...USAGE, cache_creation_input_tokens: 500 },
      content: [{ type: "text", text, citations: null }],
    }) as unknown as Reply,
  ends: (stop_reason: string, more: object = {}): Reply =>
    ({
      model: "claude-sonnet-5-6",
      stop_reason,
      usage: { ...USAGE, cache_creation_input_tokens: 500 },
      content: [],
      ...more,
    }) as unknown as Reply,
};

type Step = Reply | Error | ((params: Params, signal: AbortSignal) => Promise<Reply> | Reply);
export interface StandIn extends LexLlm {
  asked: Params[];
  looked: Params[];
}

/** What the API would answer with a 400. */
function held(p: Params, before: Params | undefined): void {
  p.messages.forEach((m, i) => {
    const blocks = m.content as { type: string; id?: string; tool_use_id?: string }[];
    if (m.role !== (i % 2 ? "assistant" : "user")) throw new Error(`400: turn ${i} out of order`);
    if (m.role === "user") {
      const first = blocks.findIndex((b) => b.type !== "tool_result");
      if (first >= 0 && blocks.slice(first).some((b) => b.type === "tool_result")) {
        throw new Error("400: words before an answer");
      }
    }
    const open = blocks.filter((b) => b.type === "tool_use").map((b) => b.id);
    const next = (p.messages[i + 1]?.content ?? []) as typeof blocks;
    const given = next.filter((b) => b.type === "tool_result").map((b) => b.tool_use_id);
    if (open.length > 0 && JSON.stringify(open) !== JSON.stringify(given)) {
      throw new Error("400: a call without its answer");
    }
  });
  if (!before || before.messages[0] === undefined) return;
  const plain = (x: unknown) =>
    JSON.stringify(x).replaceAll(',"cache_control":{"type":"ephemeral"}', "");
  const same = plain(before.messages[0]) === plain(p.messages[0]);
  if (!same) return;
  for (const [i, m] of before.messages.entries()) {
    if (plain(m) !== plain(p.messages[i])) throw new Error("400: an earlier turn was changed");
  }
  if (plain([before.system, before.tools]) !== plain([p.system, p.tools])) {
    throw new Error("400: the fixed part was changed");
  }
}

export function standIn(edit: Step[] = [], ask: Step[] = []): StandIn {
  const asked: Params[] = [];
  const looked: Params[] = [];
  const play = async (steps: Step[], p: Params, signal: AbortSignal): Promise<Reply> => {
    const step = steps.shift();
    if (step === undefined) throw new Error("the stand-in was asked once too often");
    if (step instanceof Error) throw step;
    return typeof step === "function" ? step(p, signal) : step;
  };
  return {
    asked,
    looked,
    async edit(p: Params, heard: Heard, signal: AbortSignal) {
      held(p, asked.at(-1));
      asked.push(structuredClone(p));
      const r = await play(edit, p, signal);
      for (const b of r.content) {
        if (b.type === "text") heard.text(b.text);
        if (b.type === "tool_use") heard.tool(b.id, b.name);
      }
      return r;
    },
    ask(p: Params, signal: AbortSignal) {
      looked.push(structuredClone(p));
      return play(ask, p, signal);
    },
  };
}

/** A line that broke after the model had begun. */
export const cut = (stopped = false) =>
  new CutCall(
    { ...usageOf(null), input_tokens: 10, cache_read_input_tokens: 9_000, output_tokens: 400 },
    stopped,
  );
