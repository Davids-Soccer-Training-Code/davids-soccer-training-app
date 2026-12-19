// Sends each of the six answer schemas to OpenAI once, with a trivial prompt,
// to prove strict mode accepts them and the model returns parseable JSON.
// Costs a little money. Run: npx tsx --env-file=.env scripts/ai-assist-schema-check.ts
import OpenAI from "openai";
import { buildResponseBody } from "../lib/aiAssist/request";
import type { AiTarget } from "../lib/aiAssist/schemas";

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
const targets: AiTarget[] = [
  { form: "test" }, { form: "score" },
  { form: "report", reportType: "blurb" }, { form: "report", reportType: "baseline" },
  { form: "report", reportType: "progress" }, { form: "report", reportType: "final" },
];

async function main() {
  let failed = 0;
  for (const target of targets) {
    const started = Date.now();
    try {
      const body = buildResponseBody({ target, context: "TASK: schema check. Today: 2026-12-17", messages: [{ role: "coach", text: "Fill in anything sensible." }], current: {}, retryNote: null });
      const res = await openai.responses.create({ ...body, reasoning: { effort: "low" } });
      JSON.parse(res.output_text);
      console.log(`PASS ${body.text.format.name} (${Date.now() - started} ms)`);
    } catch (err) {
      failed += 1;
      console.log(`FAIL ${JSON.stringify(target)}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return failed;
}

main().then((failed) => process.exit(failed ? 1 : 0));
