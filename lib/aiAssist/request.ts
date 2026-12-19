// The Responses API request and the one-retry loop. Pure: the caller supplies
// the function that actually talks to OpenAI, so this is unit tested.
import { instructionsFor } from "./prompts";
import { answerSchema, schemaName, type AiFields, type AiTarget } from "./schemas";
import type { AssistMessage, Checked } from "./validate";

export const AI_ASSIST_MODEL = "gpt-6.2-sol";

type InputMessage = { role: "user" | "assistant"; content: string };

export type ResponseBody = {
  model: string;
  reasoning: { effort: "high" };
  store: false;
  instructions: string;
  input: InputMessage[];
  text: { format: { type: "json_schema"; name: string; schema: Record<string, unknown>; strict: true } };
};

export function buildResponseBody(args: {
  target: AiTarget;
  context: string;
  messages: AssistMessage[];
  current: AiFields;
  retryNote: string | null;
}): ResponseBody {
  const input: InputMessage[] = [
    { role: "user", content: `${args.context}\n\nCURRENT FORM (JSON):\n${JSON.stringify(args.current)}` },
    ...args.messages.map((m): InputMessage => ({ role: m.role === "coach" ? "user" : "assistant", content: m.text })),
  ];
  if (args.retryNote) input.push({ role: "user", content: args.retryNote });
  return {
    model: AI_ASSIST_MODEL,
    reasoning: { effort: "high" },
    store: false,
    instructions: instructionsFor(args.target),
    input,
    text: { format: { type: "json_schema", name: schemaName(args.target), schema: answerSchema(args.target), strict: true } },
  };
}

export type Usage = { input: number; output: number; reasoning: number };
export type ModelCall = (retryNote: string | null) => Promise<{ text: string; usage: Usage }>;
type Good = Extract<Checked, { ok: true }>;

function parse(text: string, check: (raw: unknown) => Checked): Checked {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: "the answer was not valid JSON" };
  }
  return check(raw);
}

const add = (a: Usage, b: Usage): Usage => ({ input: a.input + b.input, output: a.output + b.output, reasoning: a.reasoning + b.reasoning });

export type AskResult = {
  outcome: "ok" | "retried_ok" | "invalid" | "error" | "timeout";
  answer: Good | null;
  usage: Usage;
  error: string | null;
};

// A throw from the first call propagates (nothing was spent that we know of).
// A throw from the retry keeps the first call's usage so it still gets logged.
export async function askWithRetry(
  call: ModelCall,
  check: (raw: unknown) => Checked,
  opts: { isTimeout?: (err: unknown) => boolean } = {},
): Promise<AskResult> {
  const first = await call(null);
  const firstChecked = parse(first.text, check);
  if (firstChecked.ok) return { outcome: "ok", answer: firstChecked, usage: first.usage, error: null };

  const note = `Your last answer was rejected: ${firstChecked.error}. Answer again, following the required shape and the rules exactly.`;
  let second: Awaited<ReturnType<ModelCall>>;
  try {
    second = await call(note);
  } catch (err) {
    return {
      outcome: opts.isTimeout?.(err) ? "timeout" : "error",
      answer: null,
      usage: first.usage,
      error: err instanceof Error ? err.message : String(err),
    };
  }
  const secondChecked = parse(second.text, check);
  const usage = add(first.usage, second.usage);
  if (secondChecked.ok) return { outcome: "retried_ok", answer: secondChecked, usage, error: null };
  return { outcome: "invalid", answer: null, usage, error: secondChecked.error };
}
