import "server-only";

import { openai } from "@/lib/openai";
import { askWithRetry, buildResponseBody, type ModelCall, type Usage } from "./request";
import type { AiFields, AiTarget } from "./schemas";
import { checkAnswer, type AssistMessage } from "./validate";

// Don't start a retry with less than this left.
const MIN_RETRY_MS = 30_000;

export class AssistTimeout extends Error {}
export class AssistAborted extends Error {}

export async function runAssist(args: {
  target: AiTarget;
  context: string;
  messages: AssistMessage[];
  current: AiFields;
  attempts?: number;
  // Absolute time (ms since epoch) by which the answer must be in. The route
  // counts it from request arrival so it always beats the client's timeout.
  deadline: number;
  // The incoming request's signal: the coach leaving, resetting, stopping or
  // timing out cancels the model call.
  signal?: AbortSignal;
}) {
  const { deadline, signal } = args;
  const call: ModelCall = async (retryNote) => {
    if (signal?.aborted) throw new AssistAborted("client aborted");
    const remaining = deadline - Date.now();
    if (remaining < 1000 || (retryNote && remaining < MIN_RETRY_MS)) {
      throw new AssistTimeout(retryNote ? "no time left to retry" : "no time left to ask");
    }
    const body = buildResponseBody({ ...args, retryNote });
    try {
      const res = await openai.responses.create(body, { timeout: remaining, maxRetries: 0, signal });
      const usage: Usage = {
        input: res.usage?.input_tokens ?? 0,
        output: res.usage?.output_tokens ?? 0,
        reasoning: res.usage?.output_tokens_details?.reasoning_tokens ?? 0,
      };
      return { text: res.output_text ?? "", usage };
    } catch (err) {
      if (signal?.aborted) throw new AssistAborted("client aborted");
      if (Date.now() >= deadline - 1000) throw new AssistTimeout("model call ran out of time");
      throw err;
    }
  };
  return askWithRetry(call, (raw) => checkAnswer(args.target, raw, { attempts: args.attempts }), {
    isTimeout: (err) => err instanceof AssistTimeout,
  });
}
