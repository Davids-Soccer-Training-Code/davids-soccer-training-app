import "server-only";

import { openai } from "@/lib/openai";
import { askWithRetry, buildResponseBody, type ModelCall, type Usage } from "./request";
import type { AiFields, AiTarget } from "./schemas";
import { checkAnswer, type AssistMessage } from "./validate";

// The route may run 300 s. Leave room to respond and log.
const DEADLINE_MS = 280_000;
// Don't start a retry with less than this left.
const MIN_RETRY_MS = 30_000;

export class AssistTimeout extends Error {}

export async function runAssist(args: {
  target: AiTarget;
  context: string;
  messages: AssistMessage[];
  current: AiFields;
  attempts?: number;
}) {
  const deadline = Date.now() + DEADLINE_MS;
  const call: ModelCall = async (retryNote) => {
    const remaining = deadline - Date.now();
    if (retryNote && remaining < MIN_RETRY_MS) throw new AssistTimeout("no time left to retry");
    const body = buildResponseBody({ ...args, retryNote });
    try {
      const res = await openai.responses.create(body, { timeout: remaining, maxRetries: 0 });
      const usage: Usage = {
        input: res.usage?.input_tokens ?? 0,
        output: res.usage?.output_tokens ?? 0,
        reasoning: res.usage?.output_tokens_details?.reasoning_tokens ?? 0,
      };
      return { text: res.output_text ?? "", usage };
    } catch (err) {
      if (Date.now() >= deadline - 1000) throw new AssistTimeout("model call ran out of time");
      throw err;
    }
  };
  return askWithRetry(call, (raw) => checkAnswer(args.target, raw, { attempts: args.attempts }));
}
