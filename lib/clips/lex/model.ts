// The one place Lex's calls leave from. Everything else takes this as an
// argument, so the tests run a stand-in with written turns and no key.
//
// What the API asks for (read on 2 January 2027 at platform.claude.com/docs):
//   - Sonnet 5.6: no `thinking` setting, no forced tool_choice; the effort is said
//   - a stream that ends without message_stop is no answer: nothing of it is kept
//   - a declined or a cut call still costs what went in, and what was written

import Anthropic from "@anthropic-ai/sdk";
import { anthropicClient } from "../../llm/client";
import type { UsageTokens } from "../../llm/pricing";
import { promptTokens } from "../../llm/pricing";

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

/** A call that broke off, with what it has cost as far as anybody can know. Null: it went out, and nothing came back. */
export class CutCall extends Error {
  constructor(
    readonly usage: UsageTokens | null,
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
/** The whole of a call, its last word included: the SDK's own timeout ends with the first one. */
const EDIT_MS = 240_000;
const ASK_MS = 60_000;
const REST_MS = 1_500;

const NOTHING = (): UsageTokens => usageOf(null);
/** Refused at the door for being too many, or too busy: never begun, never billed, and worth asking once more. */
const BUSY = new Set([429, 503, 529]);
const statusOf = (error: unknown): number | undefined =>
  error instanceof Anthropic.APIError ? (error.status as number | undefined) : undefined;
const isBusy = (error: unknown): boolean =>
  error instanceof CutCall &&
  error.usage !== null &&
  promptTokens(error.usage) === 0 &&
  BUSY.has(statusOf(error.cause) ?? 0);

/** One call. What it cost is known from its own first and last lines, also when it breaks in between. */
async function once(
  params: Params,
  heard: Heard | null,
  signal: AbortSignal,
  ms: number,
): Promise<Reply> {
  if (signal.aborted) throw new CutCall(NOTHING(), true);
  const started = Date.now();
  let client: Anthropic;
  try {
    client = anthropicClient();
  } catch (error) {
    throw new CutCall(NOTHING(), false, error);
  }
  const seen: { usage: UsageTokens | null } = { usage: null };
  const stream = client.messages.stream(params, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(ms)]),
    timeout: ms,
    // The SDK would ask again after a line that broke, and what the first one cost would be lost.
    maxRetries: 0,
  });
  if (heard) stream.on("text", heard.text);
  stream.on("streamEvent", (e) => {
    if (e.type === "message_start") seen.usage = usageOf(e.message.usage);
    if (e.type === "message_delta" && seen.usage) seen.usage.output_tokens = e.usage.output_tokens;
    if (e.type === "content_block_start" && e.content_block.type === "tool_use") {
      heard?.tool(e.content_block.id, e.content_block.name);
    }
  });
  try {
    return await stream.finalMessage();
  } catch (error) {
    const { usage } = seen;
    if (usage) {
      const guess = Math.ceil(((Date.now() - started) / 1000) * TOKENS_A_SECOND);
      usage.output_tokens = Math.max(usage.output_tokens, Math.min(params.max_tokens, guess));
      throw new CutCall(usage, signal.aborted, error);
    }
    const status = statusOf(error) ?? 0;
    const refused = (status >= 400 && status < 500) || BUSY.has(status);
    throw new CutCall(refused ? NOTHING() : null, signal.aborted, error);
  }
}

/** Once more when the API was too busy to take it. Never after a line that broke: that one may be billed. */
async function asked(
  params: Params,
  heard: Heard | null,
  signal: AbortSignal,
  ms: number,
): Promise<Reply> {
  try {
    return await once(params, heard, signal, ms);
  } catch (error) {
    if (!isBusy(error) || signal.aborted) throw error;
    await new Promise((r) => setTimeout(r, REST_MS));
    return once(params, heard, signal, ms);
  }
}

export const liveLexLlm: LexLlm = {
  edit: (params, heard, signal) => asked(params, heard, signal, EDIT_MS),
  ask: (params, signal) => asked(params, null, signal, ASK_MS),
};
