// The one place Lex's calls leave from. Everything else takes this as an
// argument, so the tests run a stand-in with written turns and no key.
//
// What the API asks for (read on 2 January 2027 at platform.claude.com/docs):
//   - Sonnet 5.6: no `thinking` setting, no forced tool_choice; the effort is said
//   - a stream that ends without message_stop is no answer: nothing of it is kept
//   - a declined or a cut call still costs what went in, and what was written

import type Anthropic from "@anthropic-ai/sdk";
import { anthropicClient } from "../../llm/client";
import type { UsageTokens } from "../../llm/pricing";

export type Params = Omit<Anthropic.MessageCreateParamsNonStreaming, "stream">;
export type Reply = Pick<Anthropic.Message, "content" | "usage" | "model"> & {
  /** As it came: newer reasons than the SDK's own list arrive here too. */
  stop_reason: string | null;
  stop_details?: { category?: string | null } | null;
};

export interface Heard {
  text: (more: string) => void;
  tool: (id: string, name: string) => void;
}

/** A call that broke off, with what it has cost as far as anybody can know. */
export class CutCall extends Error {
  constructor(
    readonly usage: UsageTokens,
    readonly stopped: boolean,
    cause?: unknown,
  ) {
    super(stopped ? "stopped" : "the answer broke off", { cause });
    this.name = "CutCall";
  }
}

export interface LexLlm {
  /** One turn of the edit, streamed. */
  edit: (params: Params, heard: Heard, signal: AbortSignal) => Promise<Reply>;
  /** One short answer: a clip's card, or the second reader. */
  ask: (params: Params, signal: AbortSignal) => Promise<Reply>;
}

export const usageOf = (u: Partial<Anthropic.Usage> | null | undefined): UsageTokens => ({
  input_tokens: u?.input_tokens ?? 0,
  output_tokens: u?.output_tokens ?? 0,
  cache_creation_input_tokens: u?.cache_creation_input_tokens ?? 0,
  cache_read_input_tokens: u?.cache_read_input_tokens ?? 0,
});

/** What a second of thinking or writing comes to, when nobody counted it. Counted high. */
const TOKENS_A_SECOND = 100;
const EDIT_MS = 240_000;
const ASK_MS = 60_000;

export const liveLexLlm: LexLlm = {
  async edit(params, heard, signal) {
    const started = Date.now();
    let usage = usageOf(null);
    const stream = anthropicClient().messages.stream(params, {
      signal,
      timeout: EDIT_MS,
      maxRetries: 1,
    });
    stream.on("text", heard.text);
    stream.on("streamEvent", (e) => {
      if (e.type === "message_start") usage = usageOf(e.message.usage);
      if (e.type === "message_delta") usage.output_tokens = e.usage.output_tokens;
      if (e.type === "content_block_start" && e.content_block.type === "tool_use") {
        heard.tool(e.content_block.id, e.content_block.name);
      }
    });
    try {
      return await stream.finalMessage();
    } catch (error) {
      // Nothing came at all: it never started, and costs nothing.
      const begun =
        usage.input_tokens + usage.cache_read_input_tokens + usage.cache_creation_input_tokens;
      if (begun > 0) {
        const guess = Math.ceil(((Date.now() - started) / 1000) * TOKENS_A_SECOND);
        usage.output_tokens = Math.max(usage.output_tokens, Math.min(params.max_tokens, guess));
      }
      throw new CutCall(usage, signal.aborted, error);
    }
  },
  ask: (params, signal) =>
    anthropicClient().messages.create(params, { signal, timeout: ASK_MS, maxRetries: 1 }),
};
