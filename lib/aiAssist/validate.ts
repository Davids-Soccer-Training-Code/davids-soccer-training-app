// Checks an AI answer with the same rules the forms' Save buttons use, so a
// bad answer never reaches the form. Also parses the endpoint's request body.
import { isUuid, parseResultInput, parseTestInput } from "@/lib/program/validate";
import {
  BASELINE_FIELDS,
  PROGRESS_SKILLS,
  PROGRESS_SUMMARY_FIELDS,
  toStringList,
  type ReportType,
} from "@/lib/coachingReports";
import type { AiFields, AiTarget } from "./schemas";

export type Checked = { ok: true; reply: string; fields: AiFields } | { ok: false; error: string };

const isRecord = (v: unknown): v is Record<string, unknown> =>
  Boolean(v) && typeof v === "object" && !Array.isArray(v);
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function checkReport(type: ReportType, f: Record<string, unknown>): { ok: true; fields: AiFields } | { ok: false; error: string } {
  if (typeof f.title !== "string") return { ok: false, error: "title must be a string" };
  if (typeof f.report_date !== "string" || !DATE.test(f.report_date)) return { ok: false, error: "report_date must be YYYY-MM-DD" };
  const out: AiFields = { title: f.title.trim(), report_date: f.report_date };

  if (type === "blurb") {
    if (typeof f.text !== "string") return { ok: false, error: "text must be a string" };
    out.text = f.text.trim();
    return { ok: true, fields: out };
  }

  if (type === "baseline") {
    for (const field of BASELINE_FIELDS) {
      const v = f[field.key];
      if (field.list) {
        if (!Array.isArray(v) || v.some((x) => typeof x !== "string")) return { ok: false, error: `${field.key} must be a list of strings` };
        out[field.key] = toStringList(v);
      } else {
        if (typeof v !== "string") return { ok: false, error: `${field.key} must be a string` };
        out[field.key] = v.trim();
      }
    }
    return { ok: true, fields: out };
  }

  for (const s of PROGRESS_SKILLS) {
    const area = f[s.key];
    if (!isRecord(area)) return { ok: false, error: `${s.key} must be an object` };
    const rating = area.rating;
    if (rating !== null && !(Number.isInteger(rating) && (rating as number) >= 1 && (rating as number) <= 5)) {
      return { ok: false, error: `${s.key}.rating must be a whole number 1-5 or null` };
    }
    if (typeof area.notes !== "string") return { ok: false, error: `${s.key}.notes must be a string` };
    out[s.key] = { rating, notes: area.notes.trim() };
  }
  for (const field of PROGRESS_SUMMARY_FIELDS) {
    if (typeof f[field.key] !== "string") return { ok: false, error: `${field.key} must be a string` };
    out[field.key] = (f[field.key] as string).trim();
  }
  return { ok: true, fields: out };
}

export function checkAnswer(t: AiTarget, raw: unknown, ctx: { attempts?: number }): Checked {
  if (!isRecord(raw)) return { ok: false, error: "answer must be an object" };
  if (typeof raw.reply !== "string") return { ok: false, error: "reply must be a string" };
  if (!isRecord(raw.fields)) return { ok: false, error: "fields must be an object" };
  const reply = raw.reply.trim();
  const f = raw.fields;

  if (t.form === "test") {
    const parsed = parseTestInput(f);
    if (!parsed.ok) return { ok: false, error: parsed.error };
    const v = parsed.value;
    return {
      ok: true,
      reply,
      fields: {
        title: v.title, measure: v.measure, unit: v.unit, attempts: v.attempts,
        scoring: v.scoring, direction: v.direction, target: v.target, description: v.description ?? "",
      },
    };
  }

  if (t.form === "score") {
    if (!ctx.attempts) return { ok: false, error: "the test's attempt count is unknown" };
    // Blanks (null) are allowed so the model can fill what it was given and ask for
    // the rest; the form's own Save still requires every box filled.
    const values = f.values;
    if (!Array.isArray(values) || values.length !== ctx.attempts) {
      return { ok: false, error: `Enter all ${ctx.attempts} attempts: one entry each, null for a blank` };
    }
    if (values.some((v) => v !== null && !(typeof v === "number" && Number.isFinite(v)))) {
      return { ok: false, error: "each value must be a number or null" };
    }
    if (values.includes(null)) {
      if (typeof f.date !== "string" || !DATE.test(f.date)) return { ok: false, error: "date must be YYYY-MM-DD" };
      if (typeof f.notes !== "string") return { ok: false, error: "notes must be a string" };
      const notes = f.notes.trim();
      if (notes.length > 1000) return { ok: false, error: "notes must be at most 1000 characters" };
      return { ok: true, reply, fields: { date: f.date, values: [...values], notes } };
    }
    const parsed = parseResultInput(f, ctx.attempts);
    if (!parsed.ok) return { ok: false, error: parsed.error };
    return { ok: true, reply, fields: { date: parsed.value.date, values: parsed.value.values, notes: parsed.value.notes ?? "" } };
  }

  const report = checkReport(t.reportType, f);
  return report.ok ? { ok: true, reply, fields: report.fields } : report;
}

export type AssistMessage = { role: "coach" | "ai"; text: string };
export type AssistRequest = {
  target: AiTarget;
  testId: string | null;
  // The report being edited, left out of the "earlier reports" context.
  reportId: string | null;
  messages: AssistMessage[];
  current: AiFields;
};

const REPORT_TYPES: ReportType[] = ["blurb", "baseline", "progress", "final"];
const MAX_MESSAGES = 40;
const MAX_TEXT = 4000;
const MAX_CURRENT = 20000;

export function parseAssistRequest(body: unknown): { ok: true; value: AssistRequest } | { ok: false; error: string } {
  if (!isRecord(body)) return { ok: false, error: "Invalid request" };

  let target: AiTarget;
  if (body.form === "test") target = { form: "test" };
  else if (body.form === "score") target = { form: "score" };
  else if (body.form === "report") {
    if (!REPORT_TYPES.includes(body.reportType as ReportType)) return { ok: false, error: "Unknown report type" };
    target = { form: "report", reportType: body.reportType as ReportType };
  } else return { ok: false, error: "Unknown form" };

  let testId: string | null = null;
  if (target.form === "score") {
    if (typeof body.testId !== "string" || !isUuid(body.testId)) return { ok: false, error: "Missing test" };
    testId = body.testId;
  }

  let reportId: string | null = null;
  if (body.reportId !== undefined && body.reportId !== null) {
    if (target.form !== "report" || typeof body.reportId !== "string" || !isUuid(body.reportId)) return { ok: false, error: "Invalid report" };
    reportId = body.reportId;
  }

  if (!Array.isArray(body.messages) || body.messages.length === 0 || body.messages.length > MAX_MESSAGES) {
    return { ok: false, error: "Invalid conversation" };
  }
  const messages: AssistMessage[] = [];
  for (const m of body.messages) {
    if (!isRecord(m) || (m.role !== "coach" && m.role !== "ai") || typeof m.text !== "string") {
      return { ok: false, error: "Invalid conversation" };
    }
    const text = m.text.trim();
    if (!text || text.length > MAX_TEXT) return { ok: false, error: "Each message must be 1 to 4000 characters" };
    messages.push({ role: m.role, text });
  }
  if (messages[messages.length - 1].role !== "coach") return { ok: false, error: "The last message must be the coach's" };

  if (!isRecord(body.current)) return { ok: false, error: "Invalid form values" };
  if (JSON.stringify(body.current).length > MAX_CURRENT) return { ok: false, error: "Form is too large" };
  return { ok: true, value: { target, testId, reportId, messages, current: body.current } };
}
