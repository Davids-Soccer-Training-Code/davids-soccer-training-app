// The shape the model must answer in, per form. Strict JSON schemas: every
// key required, no extra keys, nullable where the form allows empty. Range
// rules (attempts 1-20, ratings 1-5) are checked in validate.ts, not here,
// because strict mode doesn't enforce them.
import {
  BASELINE_FIELDS,
  PROGRESS_SKILLS,
  PROGRESS_SUMMARY_FIELDS,
  type ReportType,
} from "@/lib/coachingReports";

export type AiTarget =
  | { form: "test" }
  | { form: "score" }
  | { form: "report"; reportType: ReportType };

export type AiFields = Record<string, unknown>;

const str = { type: "string" };
const strList = { type: "array", items: { type: "string" } };

function obj(properties: Record<string, unknown>) {
  return { type: "object", additionalProperties: false, properties, required: Object.keys(properties) };
}

function fieldsSchema(t: AiTarget): Record<string, unknown> {
  if (t.form === "test") {
    return obj({
      title: str,
      measure: str,
      unit: str,
      attempts: { type: "integer" },
      scoring: { type: "string", enum: ["best", "average", "total"] },
      direction: { type: "string", enum: ["higher", "lower"] },
      target: { type: ["number", "null"] },
      description: str,
    });
  }
  if (t.form === "score") {
    // null = a blank box: the model leaves it empty and asks for the missing score.
    return obj({ date: str, values: { type: "array", items: { type: ["number", "null"] } }, notes: str });
  }
  const head = { title: str, report_date: str };
  if (t.reportType === "blurb") return obj({ ...head, text: str });
  if (t.reportType === "baseline") {
    const props: Record<string, unknown> = { ...head };
    for (const f of BASELINE_FIELDS) props[f.key] = f.list ? strList : str;
    return obj(props);
  }
  const props: Record<string, unknown> = { ...head };
  for (const s of PROGRESS_SKILLS) props[s.key] = obj({ rating: { type: ["integer", "null"] }, notes: str });
  for (const f of PROGRESS_SUMMARY_FIELDS) props[f.key] = str;
  return obj(props);
}

export function answerSchema(t: AiTarget): Record<string, unknown> {
  return obj({ reply: str, fields: fieldsSchema(t) });
}

export function schemaName(t: AiTarget): string {
  return `ai_assist_${t.form === "report" ? t.reportType : t.form}`;
}
