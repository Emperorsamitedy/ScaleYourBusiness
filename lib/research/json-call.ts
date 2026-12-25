// One Haiku call that answers in a JSON schema, metered against the
// research cap: the workload is one of RESEARCH_WORKLOADS, so the daily
// allowance (lib/research/competitor.ts) counts it. The caller holds the
// allowance; this makes one call and never retries.

import { readAnswer } from "../llm/answer";
import { anthropicClient } from "../llm/client";
import { buildCallRecord, recordLlmCall } from "../llm/cost-log";
import type { RESEARCH_WORKLOADS } from "./competitor";
import { RESEARCH_MODEL, ResearchError, declined } from "./competitor";

export interface JsonAsk {
  accountId: string;
  workload: (typeof RESEARCH_WORKLOADS)[keyof typeof RESEARCH_WORKLOADS];
  system: string;
  user: string;
  schema: Record<string, unknown>;
  maxTokens: number;
}

/** The seam: tests answer for the model. */
export type JsonLlm = (ask: JsonAsk) => Promise<unknown>;

/** The live call. A refusal, a cut-off answer or broken JSON is a ResearchError, never data. */
export const liveJsonLlm: JsonLlm = async (ask) => {
  const started = Date.now();
  const response = await anthropicClient().messages.create({
    model: RESEARCH_MODEL,
    max_tokens: ask.maxTokens,
    system: ask.system,
    output_config: { effort: "low", format: { type: "json_schema", schema: ask.schema } },
    messages: [{ role: "user", content: ask.user }],
  });
  const record = buildCallRecord({
    workload: ask.workload,
    account_id: ask.accountId,
    model: RESEARCH_MODEL,
    duration_ms: Date.now() - started,
    usage: {
      input_tokens: response.usage.input_tokens,
      output_tokens: response.usage.output_tokens,
      cache_creation_input_tokens: response.usage.cache_creation_input_tokens ?? 0,
      cache_read_input_tokens: response.usage.cache_read_input_tokens ?? 0,
    },
  });
  await recordLlmCall(record);
  const { text, refusal } = readAnswer(response, record);
  if (refusal !== null) throw new ResearchError(declined(refusal));
  if (response.stop_reason !== "end_turn") {
    throw new ResearchError("the research model didn't finish its answer; nothing was recorded");
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new ResearchError("the research model's answer couldn't be read; nothing was recorded");
  }
};
