# AI Assist for Tests, Test Scores and Reports Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Coaches type a couple of sentences and `gpt-6.2-sol` fills in the New Test form, the Record/Edit Result form, and all four report forms, for the coach to review and save.

**Architecture:** One admin endpoint (`POST /api/admin/players/[playerId]/ai-assist`) builds context for the form, calls the OpenAI Responses API with a strict JSON schema per form, checks the answer with the same rules Save uses (one retry), logs usage, and returns `{ reply, fields }`. The forms never save on their own. A shared client hook (`useAiAssist`) and panel (`AiAssistPanel`) handle the conversation, the highlight of AI-changed fields, and Undo. Each form plugs in with two small functions: read the form as an object, and write an object back into the form.

**Tech Stack:** Next.js 16 app router, TypeScript, `openai` 6.16 (Responses API), Neon Postgres (`@/db` `sql`), `node:test` via `tsx --test`, plain CSS under `.dst`.

**Spec:** `docs/superpowers/specs/2026-12-17-ai-assist-tests-and-reports-design.md`

## Global Constraints

- Model: `gpt-6.2-sol`, `reasoning: { effort: "high" }`, `store: false`. The model name lives only in `AI_ASSIST_MODEL` (`lib/aiAssist/request.ts`).
- The AI never writes to the database. Only the coach's Save button saves.
- Context: new test = only the coach's words and the form; score = that test's setup plus today's date (America/Phoenix); reports = everything about the player.
- One test per conversation; one test per score conversation.
- Answers must pass the same checks Save uses (`parseTestInput`, `parseResultInput`, report rules); one retry; otherwise `"I couldn't fill that in, try rephrasing."`
- Route `maxDuration = 300`; the client gives up at 270 s.
- Layout: AI box on top before the first request; afterwards the form on the left and the chat on the right, stacking below the form under 768 px.
- AI-changed fields are highlighted with an "AI" tag until edited; each AI reply has Undo.
- No AI on the edit-test-setup form.
- The usage log stores no prompt or answer text.
- Pure modules under `lib/aiAssist/` (everything except `run.ts`, `load.ts`, `log.ts`) must not import `server-only`, `@/db` or `@/lib/openai`, so `npm test` and the scripts can import them.
- Reports are written for parents: warm, specific, encouraging, honest; never invent facts.
- Testing that saves uses CRM parent 105 / player 50 ("David Fales"), whose phone is the user's (720-612-2979). Rows created by tests are recorded and deleted by ID afterwards.
- This checkout is shared with another session working on DST Online on the same branch. Stage only this plan's files (`git add <paths>`, never `git add -A`). Do not push or deploy.

## File Structure

| File | Responsibility |
|---|---|
| `lib/aiAssist/schemas.ts` | `AiTarget` type, field types, the six strict JSON schemas, schema names |
| `lib/aiAssist/validate.ts` | `checkAnswer` (answer → checked fields) and `parseAssistRequest` (request body) |
| `lib/aiAssist/fields.ts` | `flattenFields`, `changedPaths` (diff for highlighting) |
| `lib/aiAssist/context.ts` | Pure context text builders for each form, with the 60,000-char trim |
| `lib/aiAssist/prompts.ts` | Instruction text per form |
| `lib/aiAssist/request.ts` | `AI_ASSIST_MODEL`, `buildResponseBody` (the Responses API body), `askWithRetry` |
| `lib/aiAssist/load.ts` | server-only: loads DB rows and returns context text |
| `lib/aiAssist/log.ts` | server-only: inserts into `ai_assist_log` |
| `lib/aiAssist/run.ts` | server-only: calls OpenAI with a deadline via `askWithRetry` |
| `lib/aiAssist/*.test.ts` | unit tests |
| `migrations/0063_ai_assist_log.sql` | usage log table |
| `app/api/admin/players/[playerId]/ai-assist/route.ts` | the endpoint |
| `app/admin/ui/ai/useAiAssist.ts` | client hook: conversation, request, highlight, Undo |
| `app/admin/ui/ai/AiAssistPanel.tsx` | client UI: bubble composer, chat column, layout |
| `app/admin/ui/ai/ai-assist.css` | styles |
| `app/admin/player/[playerId]/ui/TestsTab.tsx` | wire AI into `TestForm` (new only) and `ResultForm` |
| `app/admin/coach/add-report/ui/AddReportForm.tsx` | wire AI into all four report types |
| `scripts/ai-assist-schema-check.ts` | sends each schema to OpenAI once |
| `scripts/ai-assist-eval.ts` | live test run with expectations |

---

### Task 1: Answer shapes and checks

**Files:**
- Create: `lib/aiAssist/schemas.ts`
- Create: `lib/aiAssist/validate.ts`
- Test: `lib/aiAssist/validate.test.ts`

**Interfaces:**
- Consumes: `parseTestInput`, `parseResultInput`, `isUuid` from `@/lib/program/validate`; `BASELINE_FIELDS`, `BASELINE_LIST_FIELDS`, `PROGRESS_SKILLS`, `PROGRESS_SUMMARY_FIELDS`, `toStringList`, `ReportType` from `@/lib/coachingReports`.
- Produces:
  - `type AiTarget = { form: "test" } | { form: "score" } | { form: "report"; reportType: ReportType }`
  - `type AiFields = Record<string, unknown>`
  - `answerSchema(t: AiTarget): Record<string, unknown>`, `schemaName(t: AiTarget): string`
  - `checkAnswer(t: AiTarget, raw: unknown, ctx: { attempts?: number }): { ok: true; reply: string; fields: AiFields } | { ok: false; error: string }`
  - `type AssistMessage = { role: "coach" | "ai"; text: string }`
  - `type AssistRequest = { target: AiTarget; testId: string | null; messages: AssistMessage[]; current: AiFields }`
  - `parseAssistRequest(body: unknown): { ok: true; value: AssistRequest } | { ok: false; error: string }`

- [ ] **Step 1: Write the failing tests**

Create `lib/aiAssist/validate.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { answerSchema, schemaName } from "./schemas";
import { checkAnswer, parseAssistRequest } from "./validate";

const testFields = {
  title: "Weak-foot passing", measure: "Passes through the gate out of 10", unit: "reps",
  attempts: 3, scoring: "best", direction: "higher", target: 8, description: "10 yards, left foot only",
};

test("checkAnswer accepts a good test and normalizes it", () => {
  const r = checkAnswer({ form: "test" }, { reply: "Done.", fields: testFields }, {});
  assert.ok(r.ok);
  assert.equal(r.reply, "Done.");
  assert.deepEqual(r.fields, testFields);
});

test("checkAnswer rejects a bad test", () => {
  for (const bad of [{ title: "" }, { attempts: 0 }, { attempts: 21 }, { scoring: "max" }, { direction: "up" }, { unit: "" }]) {
    const r = checkAnswer({ form: "test" }, { reply: "x", fields: { ...testFields, ...bad } }, {});
    assert.equal(r.ok, false, JSON.stringify(bad));
  }
});

test("checkAnswer rejects a non-object answer or missing reply", () => {
  assert.equal(checkAnswer({ form: "test" }, null, {}).ok, false);
  assert.equal(checkAnswer({ form: "test" }, { fields: testFields }, {}).ok, false);
  assert.equal(checkAnswer({ form: "test" }, { reply: "x" }, {}).ok, false);
});

test("checkAnswer needs exactly `attempts` score values", () => {
  const good = checkAnswer({ form: "score" }, { reply: "ok", fields: { date: "2026-12-15", values: [7, 8, 9], notes: "" } }, { attempts: 3 });
  assert.ok(good.ok);
  assert.deepEqual(good.fields, { date: "2026-12-15", values: [7, 8, 9], notes: "" });
  assert.equal(checkAnswer({ form: "score" }, { reply: "", fields: { date: "2026-12-15", values: [7, 8], notes: "" } }, { attempts: 3 }).ok, false);
  assert.equal(checkAnswer({ form: "score" }, { reply: "", fields: { date: "12/15/2026", values: [7, 8, 9], notes: "" } }, { attempts: 3 }).ok, false);
  assert.equal(checkAnswer({ form: "score" }, { reply: "", fields: { date: "2026-12-15", values: [7, 8, 9], notes: "" } }, {}).ok, false);
});

const skill = (rating: number | null) => ({ rating, notes: "Good" });
const progressFields = {
  title: "Midterm Review", report_date: "2026-12-15",
  first_touch: skill(4), dribbling: skill(3), passing: skill(null), shot_technique: skill(5), vision: skill(2), soccer_habits: skill(1),
  overall_strengths: "a", continue_focus: "b", long_term_goals: "c",
};

test("checkAnswer accepts progress/final with ratings 1-5 or null", () => {
  for (const reportType of ["progress", "final"] as const) {
    const r = checkAnswer({ form: "report", reportType }, { reply: "ok", fields: progressFields }, {});
    assert.ok(r.ok, reportType);
  }
});

test("checkAnswer rejects ratings outside 1-5 or fractional", () => {
  for (const rating of [0, 6, 2.5]) {
    const r = checkAnswer({ form: "report", reportType: "progress" }, { reply: "", fields: { ...progressFields, dribbling: skill(rating) } }, {});
    assert.equal(r.ok, false, String(rating));
  }
});

test("checkAnswer checks report dates and lists", () => {
  const base = {
    title: "Initial Review", report_date: "2026-12-15", early_coaching_read: "Read",
    early_strengths: ["Pace", " "], early_focus_areas: ["Weak foot"], learning_notes: "Visual", starting_direction: ["Touch"],
  };
  const r = checkAnswer({ form: "report", reportType: "baseline" }, { reply: "", fields: base }, {});
  assert.ok(r.ok);
  assert.deepEqual(r.fields.early_strengths, ["Pace"]);
  assert.equal(checkAnswer({ form: "report", reportType: "baseline" }, { reply: "", fields: { ...base, report_date: "soon" } }, {}).ok, false);
  assert.equal(checkAnswer({ form: "report", reportType: "baseline" }, { reply: "", fields: { ...base, early_strengths: "Pace" } }, {}).ok, false);
});

test("checkAnswer accepts a session note, even an empty one", () => {
  const r = checkAnswer({ form: "report", reportType: "blurb" }, { reply: "What did you work on?", fields: { title: "", report_date: "2026-12-15", text: "" } }, {});
  assert.ok(r.ok);
});

test("every schema is strict: no extra keys, everything required", () => {
  const targets = [
    { form: "test" }, { form: "score" },
    { form: "report", reportType: "blurb" }, { form: "report", reportType: "baseline" },
    { form: "report", reportType: "progress" }, { form: "report", reportType: "final" },
  ] as const;
  const walk = (node: unknown) => {
    if (!node || typeof node !== "object") return;
    const n = node as Record<string, unknown>;
    if (n.type === "object") {
      assert.equal(n.additionalProperties, false);
      assert.deepEqual([...(n.required as string[])].sort(), Object.keys(n.properties as object).sort());
    }
    for (const v of Object.values(n)) walk(v);
  };
  const names = new Set<string>();
  for (const t of targets) {
    walk(answerSchema(t));
    assert.match(schemaName(t), /^[a-z_]+$/);
    names.add(schemaName(t));
  }
  assert.equal(names.size, 6);
});

test("parseAssistRequest validates the request body", () => {
  const ok = parseAssistRequest({ form: "score", testId: "0b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d", messages: [{ role: "coach", text: " 7, 8, 9 " }], current: {} });
  assert.ok(ok.ok);
  assert.deepEqual(ok.value.messages, [{ role: "coach", text: "7, 8, 9" }]);
  assert.equal(parseAssistRequest({ form: "report", messages: [{ role: "coach", text: "x" }], current: {} }).ok, false, "report needs a type");
  assert.equal(parseAssistRequest({ form: "score", messages: [{ role: "coach", text: "x" }], current: {} }).ok, false, "score needs a test");
  assert.equal(parseAssistRequest({ form: "test", messages: [], current: {} }).ok, false, "needs a message");
  assert.equal(parseAssistRequest({ form: "test", messages: [{ role: "ai", text: "x" }], current: {} }).ok, false, "last must be the coach");
  assert.equal(parseAssistRequest({ form: "test", messages: [{ role: "coach", text: "x".repeat(4001) }], current: {} }).ok, false, "too long");
  assert.equal(parseAssistRequest({ form: "test", messages: [{ role: "coach", text: "x" }], current: [] }).ok, false, "current must be an object");
  assert.equal(parseAssistRequest({ form: "nope", messages: [{ role: "coach", text: "x" }], current: {} }).ok, false);
});
```

- [ ] **Step 2: Run the tests to make sure they fail**

Run: `npx tsx --test lib/aiAssist/validate.test.ts`
Expected: FAIL with `Cannot find module './schemas'`.

- [ ] **Step 3: Write `lib/aiAssist/schemas.ts`**

```ts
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
    return obj({ date: str, values: { type: "array", items: { type: "number" } }, notes: str });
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
```

- [ ] **Step 4: Write `lib/aiAssist/validate.ts`**

```ts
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
    const parsed = parseResultInput(f, ctx.attempts);
    if (!parsed.ok) return { ok: false, error: parsed.error };
    return { ok: true, reply, fields: { date: parsed.value.date, values: parsed.value.values, notes: parsed.value.notes ?? "" } };
  }

  const report = checkReport(t.reportType, f);
  return report.ok ? { ok: true, reply, fields: report.fields } : report;
}

export type AssistMessage = { role: "coach" | "ai"; text: string };
export type AssistRequest = { target: AiTarget; testId: string | null; messages: AssistMessage[]; current: AiFields };

const REPORT_TYPES: ReportType[] = ["blurb", "baseline", "progress", "final"];
const MAX_MESSAGES = 40;
const MAX_TEXT = 4000;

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
  return { ok: true, value: { target, testId, messages, current: body.current } };
}
```

- [ ] **Step 5: Run the tests to make sure they pass**

Run: `npx tsx --test lib/aiAssist/validate.test.ts`
Expected: all tests PASS.

- [ ] **Step 6: Commit**

```bash
git add lib/aiAssist/schemas.ts lib/aiAssist/validate.ts lib/aiAssist/validate.test.ts
git commit -m "AI assist: answer schemas and checks"
```

---

### Task 2: Changed-field diff

**Files:**
- Create: `lib/aiAssist/fields.ts`
- Test: `lib/aiAssist/fields.test.ts`

**Interfaces:**
- Produces:
  - `flattenFields(fields: Record<string, unknown>): Record<string, string>`: nested objects become dotted paths (`first_touch.rating`), arrays become one path with values joined by `"\n"`, `null`/`undefined` become `""`.
  - `changedPaths(before: Record<string, unknown>, after: Record<string, unknown>): string[]`: sorted paths whose flattened values differ.

- [ ] **Step 1: Write the failing test**

Create `lib/aiAssist/fields.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { changedPaths, flattenFields } from "./fields";

test("flattenFields makes dotted paths and joins arrays", () => {
  assert.deepEqual(flattenFields({ title: "A", target: null, values: [7, 8], first_touch: { rating: 4, notes: "x" } }), {
    title: "A", target: "", values: "7\n8", "first_touch.rating": "4", "first_touch.notes": "x",
  });
});

test("changedPaths lists only what differs", () => {
  const before = { title: "", attempts: 3, first_touch: { rating: null, notes: "" }, early_strengths: [] };
  const after = { title: "Sprint", attempts: 3, first_touch: { rating: 4, notes: "" }, early_strengths: ["Pace"] };
  assert.deepEqual(changedPaths(before, after), ["early_strengths", "first_touch.rating", "title"]);
});

test("changedPaths treats null, undefined and empty string as equal", () => {
  assert.deepEqual(changedPaths({ target: null }, { target: "" }), []);
  assert.deepEqual(changedPaths({}, { target: null }), []);
});
```

- [ ] **Step 2: Run it to make sure it fails**

Run: `npx tsx --test lib/aiAssist/fields.test.ts`
Expected: FAIL with `Cannot find module './fields'`.

- [ ] **Step 3: Write `lib/aiAssist/fields.ts`**

```ts
// Which form fields an AI answer changed, so the form can highlight them.
// Paths are dotted for nested objects (progress skills: "first_touch.rating").

export function flattenFields(fields: Record<string, unknown>, prefix = ""): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(fields)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (Array.isArray(value)) out[path] = value.map((v) => String(v ?? "")).join("\n");
    else if (value && typeof value === "object") Object.assign(out, flattenFields(value as Record<string, unknown>, path));
    else out[path] = value === null || value === undefined ? "" : String(value);
  }
  return out;
}

export function changedPaths(before: Record<string, unknown>, after: Record<string, unknown>): string[] {
  const a = flattenFields(before);
  const b = flattenFields(after);
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].filter((k) => (a[k] ?? "") !== (b[k] ?? "")).sort();
}
```

- [ ] **Step 4: Run it to make sure it passes**

Run: `npx tsx --test lib/aiAssist/fields.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/aiAssist/fields.ts lib/aiAssist/fields.test.ts
git commit -m "AI assist: changed-field diff for highlighting"
```

---

### Task 3: Context builders

**Files:**
- Create: `lib/aiAssist/context.ts`
- Test: `lib/aiAssist/context.test.ts`

**Interfaces:**
- Consumes: types `CustomTest`, `ReportRow`, `FilmRow`, `ProgramSnapshot` from `@/lib/program/data` (type-only imports, so no DB code is loaded); `REPORT_LABEL`, `BASELINE_FIELDS`, `PROGRESS_SKILLS`, `PROGRESS_SUMMARY_FIELDS`, `toStringList`, `ReportType` from `@/lib/coachingReports`; `formatScore` from `@/lib/program/rules`.
- Produces:
  - `type ScoreTestInfo = Pick<CustomTest, "title" | "measure" | "unit" | "attempts" | "scoring" | "direction" | "target" | "description">`
  - `buildTestContext(): string`
  - `buildScoreContext(test: ScoreTestInfo, todayLocal: string): string`
  - `type ReportPlayer = { name: string; age: number | null; position: string | null; secondaryPosition: string | null; dominantFoot: string | null; team: string | null }`
  - `type ReportHistory = Pick<ProgramSnapshot, "pkg" | "sessions" | "tests" | "reports" | "film" | "focus" | "todayLocal">`
  - `buildReportContext(player: ReportPlayer, history: ReportHistory, reportType: ReportType, maxChars?: number): string` (default `maxChars` 60000)

- [ ] **Step 1: Write the failing test**

Create `lib/aiAssist/context.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildReportContext, buildScoreContext, buildTestContext, type ReportHistory, type ReportPlayer } from "./context";

const player: ReportPlayer = { name: "Leo Martinez", age: 11, position: "Winger", secondaryPosition: null, dominantFoot: "Right", team: "U12 Premier" };

const history: ReportHistory = {
  pkg: null,
  sessions: [
    { sessionId: 1, source: "first", packageId: null, localDate: "2026-10-01", localTime: "4:30 PM", isPast: true, title: null, location: null, label: "First session", status: "Completed" },
    { sessionId: 2, source: "regular", packageId: null, localDate: "2026-10-08", localTime: "4:30 PM", isPast: true, title: null, location: null, label: "Private session", status: "Completed" },
  ],
  tests: [
    { id: "t1", title: "Weak-foot passing", description: null, measure: "Gate passes out of 10", unit: "reps", attempts: 3, scoring: "best", direction: "higher", target: 8, sortOrder: 0,
      results: [{ id: "r1", date: "2026-10-01", values: [4, 5, 6], score: 6, notes: "tired" }] },
  ],
  reports: [
    { id: "a", type: "blurb", title: "Session 1", date: "2026-10-01", content: { text: "Worked on first touch." } },
    { id: "b", type: "baseline", title: "Initial Review", date: "2026-10-08", content: { early_coaching_read: "Quick learner", early_strengths: ["Pace"], early_focus_areas: ["Weak foot"], learning_notes: "", starting_direction: ["Touch"] } },
  ],
  film: [],
  focus: { text: "Scanning before receiving", updatedDate: "2026-10-08" },
  todayLocal: "2026-12-17",
};

test("buildTestContext says only the coach's words are used", () => {
  assert.match(buildTestContext(), /new custom test/i);
});

test("buildScoreContext includes the test setup and today", () => {
  const text = buildScoreContext({ title: "Sprint", measure: "10-yard sprint", unit: "s", attempts: 3, scoring: "best", direction: "lower", target: 1.9, description: null }, "2026-12-17");
  assert.match(text, /Sprint/);
  assert.match(text, /Attempts: 3/);
  assert.match(text, /lower is better/);
  assert.match(text, /Today: 2026-12-17/);
});

test("buildReportContext includes player, sessions, tests, focus and earlier reports", () => {
  const text = buildReportContext(player, history, "progress");
  for (const piece of ["Leo Martinez", "Winger", "U12 Premier", "Sessions: 2", "Weak-foot passing", "2026-10-01: 4, 5, 6", "Scanning before receiving", "Worked on first touch.", "Quick learner", "Pace", "Midterm Review"]) {
    assert.ok(text.includes(piece), piece);
  }
  assert.ok(text.indexOf("Session 1") < text.indexOf("Initial Review"), "oldest first");
});

test("buildReportContext drops the oldest session notes first when too long", () => {
  const notes = Array.from({ length: 30 }, (_, i) => ({
    id: `n${i}`, type: "blurb" as const, title: `Note ${i}`, date: `2026-11-${String(i + 1).padStart(2, "0")}`, content: { text: "x".repeat(500) },
  }));
  const big = { ...history, reports: [...notes, history.reports[1]] };
  const text = buildReportContext(player, big, "final", 6000);
  assert.ok(text.length <= 6000 + 200, `length ${text.length}`);
  assert.ok(!text.includes("Note 0\n"), "oldest note dropped");
  assert.ok(text.includes("Note 29"), "newest note kept");
  assert.ok(text.includes("Quick learner"), "reviews kept");
  assert.match(text, /older session notes left out/);
});
```

- [ ] **Step 2: Run it to make sure it fails**

Run: `npx tsx --test lib/aiAssist/context.test.ts`
Expected: FAIL with `Cannot find module './context'`.

- [ ] **Step 3: Write `lib/aiAssist/context.ts`**

```ts
// Plain-text context for the model, built from rows already loaded. Pure, so
// it's unit tested without a database.
import type { CustomTest, ProgramSnapshot, ReportRow } from "@/lib/program/data";
import {
  BASELINE_FIELDS,
  PROGRESS_SKILLS,
  PROGRESS_SUMMARY_FIELDS,
  REPORT_LABEL,
  toStringList,
  type ReportType,
} from "@/lib/coachingReports";
import { formatScore } from "@/lib/program/rules";

export type ScoreTestInfo = Pick<CustomTest, "title" | "measure" | "unit" | "attempts" | "scoring" | "direction" | "target" | "description">;
export type ReportPlayer = { name: string; age: number | null; position: string | null; secondaryPosition: string | null; dominantFoot: string | null; team: string | null };
export type ReportHistory = Pick<ProgramSnapshot, "pkg" | "sessions" | "tests" | "reports" | "film" | "focus" | "todayLocal">;

const orDash = (v: unknown) => (v === null || v === undefined || v === "" ? "—" : String(v));

export function buildTestContext(): string {
  return "TASK: Fill in a new custom test for this player, using only what the coach says.";
}

function testSetup(t: ScoreTestInfo): string {
  return [
    `Title: ${t.title}`,
    `What's measured: ${t.measure}`,
    `Unit: ${t.unit}`,
    `Attempts: ${t.attempts}`,
    `Scoring: ${t.scoring} (${t.scoring === "best" ? "the single best attempt" : t.scoring === "average" ? "the mean of all attempts" : "all attempts added together"})`,
    `Direction: ${t.direction} is better`,
    `Target: ${orDash(t.target)}`,
    `How to run it: ${orDash(t.description)}`,
  ].join("\n");
}

export function buildScoreContext(test: ScoreTestInfo, todayLocal: string): string {
  return ["TASK: Fill in one test result for this test.", "", "TEST", testSetup(test), "", `Today: ${todayLocal}`].join("\n");
}

function renderReport(r: Pick<ReportRow, "type" | "title" | "date" | "content">): string {
  const head = `### ${REPORT_LABEL[r.type as ReportType] ?? r.type} — ${r.date} — ${r.title}`;
  const c = r.content ?? {};
  if (r.type === "blurb") return `${head}\n${String(c.text ?? "").trim()}`;
  if (r.type === "baseline") {
    return [head, ...BASELINE_FIELDS.map((f) => `${f.label.replace(/ \(one per line\)/, "")}: ${f.list ? toStringList(c[f.key]).join("; ") : orDash(c[f.key])}`)].join("\n");
  }
  const skills = PROGRESS_SKILLS.map((s) => {
    const a = (c[s.key] ?? {}) as Record<string, unknown>;
    return `${s.label}: ${a.rating ? `${a.rating}/5` : "not rated"}. ${orDash(a.notes)}`;
  });
  return [head, ...skills, ...PROGRESS_SUMMARY_FIELDS.map((f) => `${f.label}: ${orDash(c[f.key])}`)].join("\n");
}

function assemble(player: ReportPlayer, h: ReportHistory, reportType: ReportType, reports: ReportRow[], leftOut: number): string {
  const parts: string[] = [];
  parts.push(`TASK: Write a ${REPORT_LABEL[reportType]} for this player. Today: ${h.todayLocal}`);
  parts.push(
    ["PLAYER", `Name: ${player.name}`, `Age: ${orDash(player.age)}`, `Position: ${orDash(player.position)}`,
      `Secondary position: ${orDash(player.secondaryPosition)}`, `Dominant foot: ${orDash(player.dominantFoot)}`, `Team: ${orDash(player.team)}`].join("\n"),
  );
  if (h.pkg) {
    parts.push(["PROGRAM", `${h.pkg.config?.name ?? "Package"} with ${h.pkg.coach}`,
      `Completed ${h.pkg.usage.completed} of ${h.pkg.usage.total} sessions, ${h.pkg.usage.scheduled} scheduled`].join("\n"));
  }
  parts.push([`SESSIONS`, `Sessions: ${h.sessions.length}`, ...h.sessions.map((s) => `- ${s.localDate} ${s.label} (${s.status})`)].join("\n"));
  if (h.focus) parts.push(`CURRENT FOCUS (set ${h.focus.updatedDate})\n${h.focus.text}`);
  if (h.tests.length) {
    parts.push(["TESTS", ...h.tests.map((t) =>
      [`- ${t.title}: ${t.measure} (${t.attempts} attempts, ${t.scoring} score, ${t.direction} is better${t.target != null ? `, target ${formatScore(t.target, t.unit)}` : ""})`,
        ...t.results.map((r) => `  - ${r.date}: ${r.values.join(", ")} → ${formatScore(r.score, t.unit)}${r.notes ? `. ${r.notes}` : ""}`)].join("\n"))].join("\n"));
  } else parts.push("TESTS\nNone yet.");
  const reportBlock = ["EARLIER REPORTS (oldest first)"];
  if (leftOut > 0) reportBlock.push(`(${leftOut} older session notes left out)`);
  reportBlock.push(...(reports.length ? reports.map(renderReport) : ["None yet."]));
  parts.push(reportBlock.join("\n\n"));
  const reviewed = h.film.filter((f) => f.responseNotes);
  if (reviewed.length) parts.push(["FILM ANALYSES", ...reviewed.map((f) => `- ${f.reviewedDate ?? f.submittedDate} ${f.title}: ${f.responseNotes}`)].join("\n"));
  return parts.join("\n\n");
}

export function buildReportContext(player: ReportPlayer, history: ReportHistory, reportType: ReportType, maxChars = 60000): string {
  const reports = [...history.reports].sort((a, b) => (a.date === b.date ? 0 : a.date < b.date ? -1 : 1));
  let kept = reports;
  let leftOut = 0;
  let text = assemble(player, history, reportType, kept, leftOut);
  while (text.length > maxChars) {
    const oldestNote = kept.findIndex((r) => r.type === "blurb");
    if (oldestNote === -1) break;
    kept = kept.filter((_, i) => i !== oldestNote);
    leftOut += 1;
    text = assemble(player, history, reportType, kept, leftOut);
  }
  return text;
}
```

- [ ] **Step 4: Run it to make sure it passes**

Run: `npx tsx --test lib/aiAssist/context.test.ts`
Expected: PASS. If the `"Note 0\n"` assertion fails because the heading format differs, check `renderReport`'s heading ends the title with a newline before the text.

- [ ] **Step 5: Commit**

```bash
git add lib/aiAssist/context.ts lib/aiAssist/context.test.ts
git commit -m "AI assist: context builders"
```

---

### Task 4: Instructions, request body and retry

**Files:**
- Create: `lib/aiAssist/prompts.ts`
- Create: `lib/aiAssist/request.ts`
- Test: `lib/aiAssist/request.test.ts`

**Interfaces:**
- Consumes: `AiTarget`, `AiFields`, `answerSchema`, `schemaName` (Task 1); `checkAnswer`, `Checked`, `AssistMessage` (Task 1).
- Produces:
  - `instructionsFor(t: AiTarget): string`
  - `AI_ASSIST_MODEL = "gpt-6.2-sol"`
  - `buildResponseBody(args: { target: AiTarget; context: string; messages: AssistMessage[]; current: AiFields; retryNote: string | null }): ResponseBody` where `ResponseBody` is the object passed to `openai.responses.create`
  - `type Usage = { input: number; output: number; reasoning: number }`
  - `type ModelCall = (retryNote: string | null) => Promise<{ text: string; usage: Usage }>`
  - `askWithRetry(call: ModelCall, check: (raw: unknown) => Checked): Promise<{ outcome: "ok" | "retried_ok" | "invalid"; answer: Extract<Checked, { ok: true }> | null; usage: Usage; error: string | null }>`

- [ ] **Step 1: Write the failing test**

Create `lib/aiAssist/request.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { AI_ASSIST_MODEL, askWithRetry, buildResponseBody, type ModelCall } from "./request";
import { checkAnswer } from "./validate";

const usage = { input: 10, output: 5, reasoning: 2 };
const good = JSON.stringify({ reply: "Done", fields: { date: "2026-12-17", values: [1, 2, 3], notes: "" } });
const bad = JSON.stringify({ reply: "Done", fields: { date: "2026-12-17", values: [1, 2], notes: "" } });
const check = (raw: unknown) => checkAnswer({ form: "score" }, raw, { attempts: 3 });

test("buildResponseBody uses the model, high reasoning, strict schema, no storage", () => {
  const body = buildResponseBody({ target: { form: "score" }, context: "CTX", messages: [{ role: "coach", text: "7 8 9" }, { role: "ai", text: "ok" }, { role: "coach", text: "make it 9 9 9" }], current: { notes: "" }, retryNote: null });
  assert.equal(body.model, AI_ASSIST_MODEL);
  assert.equal(AI_ASSIST_MODEL, "gpt-6.2-sol");
  assert.deepEqual(body.reasoning, { effort: "high" });
  assert.equal(body.store, false);
  assert.equal(body.text.format.type, "json_schema");
  assert.equal(body.text.format.strict, true);
  assert.equal(body.text.format.name, "ai_assist_score");
  assert.deepEqual(body.input.map((m) => m.role), ["user", "user", "assistant", "user"]);
  assert.match(body.input[0].content, /CTX/);
  assert.match(body.input[0].content, /CURRENT FORM/);
  const retry = buildResponseBody({ target: { form: "score" }, context: "CTX", messages: [{ role: "coach", text: "x" }], current: {}, retryNote: "fix it" });
  assert.equal(retry.input[retry.input.length - 1].content, "fix it");
});

test("askWithRetry returns the first good answer", async () => {
  const call: ModelCall = async () => ({ text: good, usage });
  const r = await askWithRetry(call, check);
  assert.equal(r.outcome, "ok");
  assert.deepEqual(r.answer?.fields.values, [1, 2, 3]);
  assert.deepEqual(r.usage, usage);
});

test("askWithRetry retries once with the error, then succeeds", async () => {
  const notes: (string | null)[] = [];
  const call: ModelCall = async (note) => { notes.push(note); return { text: notes.length === 1 ? bad : good, usage }; };
  const r = await askWithRetry(call, check);
  assert.equal(r.outcome, "retried_ok");
  assert.equal(notes[0], null);
  assert.match(String(notes[1]), /Enter all 3 attempts/);
  assert.deepEqual(r.usage, { input: 20, output: 10, reasoning: 4 });
});

test("askWithRetry gives up after the second bad answer, including bad JSON", async () => {
  const call: ModelCall = async () => ({ text: "not json", usage });
  const r = await askWithRetry(call, check);
  assert.equal(r.outcome, "invalid");
  assert.equal(r.answer, null);
  assert.ok(r.error);
});
```

- [ ] **Step 2: Run it to make sure it fails**

Run: `npx tsx --test lib/aiAssist/request.test.ts`
Expected: FAIL with `Cannot find module './request'`.

- [ ] **Step 3: Write `lib/aiAssist/prompts.ts`**

```ts
// Instructions per form. Tune the wording here; the live test run
// (scripts/ai-assist-eval.ts) checks the behavior these rules promise.
import { REPORT_LABEL } from "@/lib/coachingReports";
import type { AiTarget } from "./schemas";

const SHARED = `You help a youth soccer coach at David's Soccer Training fill in a form in their admin app.
You answer with JSON only, in the required shape: "reply" (a message to the coach) and "fields" (every form field).

Rules:
- The coach reviews everything before saving, so fill in your best version of every field.
- Never invent facts: no made-up numbers, scores, sessions, events, quotes or observations. If something the
  coach asked for needs information you don't have, say so in "reply" and leave that field exactly as it is in
  CURRENT FORM.
- CURRENT FORM is what the form holds right now, including the coach's own edits. Keep every field the coach
  filled or edited unless the coach asks you to change it. On a follow-up request, change only what was asked.
- "reply" is one to three short, friendly sentences: what you filled in, any default you chose, and any question.
- Dates are YYYY-MM-DD.`;

const TEST = `FORM: a new custom test (a repeatable drill the player is measured on over time).
- title: short, e.g. "Weak-foot passing". measure: what is counted or timed, e.g. "Passes through a 2-yard gate out of 10".
- unit: pick one of %, s, reps, yds, m, mph, pts when it fits; otherwise a short custom unit like "touches".
- attempts: a whole number 1-20 (how many tries per test day). Default to 3 if the coach doesn't say, and mention it.
- scoring: "best" (single best try), "average" (mean of tries) or "total" (tries added up). Pick what fits the drill and say why if unclear.
- direction: "higher" when more is better (passes, reps, %), "lower" when less is better (times, errors).
- target: a number the player is working toward, or null if the coach gave none. Don't invent one.
- description: how to run it: setup, distances, what counts as a success. Short and practical.`;

const SCORE = `FORM: one test result for the TEST below.
- date: the day the test was done. Use Today unless the coach names another day.
- values: exactly one number per attempt, in the order the coach gave them. Turn words into numbers ("seven" → 7).
  Use the test's unit (convert only when the coach clearly used another unit, and say so).
- If the coach gave more or fewer numbers than the test's attempts, don't guess or pad: keep "values" as in
  CURRENT FORM and ask for the missing ones in "reply".
- notes: what happened, in a sentence or two from what the coach said (fatigue, conditions, technique). Empty if nothing was said.`;

const REPORT_SHARED = `Parents read these reports. Write in the coach's voice: warm, specific, encouraging and honest,
in plain language a parent understands. Use the player's first name. Ground every statement in the coach's words
or the history provided (sessions, tests and scores, earlier reports, film notes). When test results show progress,
mention it with the real numbers. Never pad with generic praise.
- title: keep CURRENT FORM's title if it has one; otherwise a short title.
- report_date: keep CURRENT FORM's date unless the coach asks for another.`;

const REPORT: Record<string, string> = {
  blurb: `FORM: ${REPORT_LABEL.blurb}, a short note after one session.
- text: 3 to 6 sentences: what they worked on, what went well, and what to practice next.`,
  baseline: `FORM: ${REPORT_LABEL.baseline}, the starting-point review early in a program.
- early_coaching_read: 2 to 4 sentences on how the player plays and learns right now.
- early_strengths, early_focus_areas, starting_direction: lists of 2 to 4 short items each.
- learning_notes: a sentence or two on how they learn best, or empty if unknown.`,
  progress: `FORM: ${REPORT_LABEL.progress}, the mid-program review.
- For each skill: rating is a whole number 1-5 (1 = just starting, 3 = solid for their level, 5 = a real strength),
  or null when there's no basis to rate it. notes: one or two specific sentences.
- overall_strengths, continue_focus, long_term_goals: 2 to 4 sentences each.`,
  final: `FORM: ${REPORT_LABEL.final}, the end-of-program review. Compare against where the player started
(the Initial Review and the first test results) and say clearly what improved.
- For each skill: rating is a whole number 1-5 (1 = just starting, 3 = solid for their level, 5 = a real strength),
  or null when there's no basis to rate it. notes: one or two specific sentences.
- overall_strengths, continue_focus, long_term_goals: 2 to 4 sentences each.`,
};

export function instructionsFor(t: AiTarget): string {
  if (t.form === "test") return `${SHARED}\n\n${TEST}`;
  if (t.form === "score") return `${SHARED}\n\n${SCORE}`;
  return `${SHARED}\n\n${REPORT_SHARED}\n\n${REPORT[t.reportType]}`;
}
```

- [ ] **Step 4: Write `lib/aiAssist/request.ts`**

```ts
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

export async function askWithRetry(
  call: ModelCall,
  check: (raw: unknown) => Checked,
): Promise<{ outcome: "ok" | "retried_ok" | "invalid"; answer: Good | null; usage: Usage; error: string | null }> {
  const first = await call(null);
  const firstChecked = parse(first.text, check);
  if (firstChecked.ok) return { outcome: "ok", answer: firstChecked, usage: first.usage, error: null };

  const note = `Your last answer was rejected: ${firstChecked.error}. Answer again, following the required shape and the rules exactly.`;
  const second = await call(note);
  const secondChecked = parse(second.text, check);
  const usage = add(first.usage, second.usage);
  if (secondChecked.ok) return { outcome: "retried_ok", answer: secondChecked, usage, error: null };
  return { outcome: "invalid", answer: null, usage, error: secondChecked.error };
}
```

- [ ] **Step 5: Run the tests to make sure they pass**

Run: `npx tsx --test lib/aiAssist/request.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add lib/aiAssist/prompts.ts lib/aiAssist/request.ts lib/aiAssist/request.test.ts
git commit -m "AI assist: instructions, request body and one retry"
```

---

### Task 5: Check OpenAI accepts the six schemas

**Files:**
- Create: `scripts/ai-assist-schema-check.ts`

**Interfaces:**
- Consumes: `buildResponseBody` (Task 4), `AiTarget` (Task 1). Imports `openai` directly (not `@/lib/openai`, to keep the script independent of app code that may become server-only).

- [ ] **Step 1: Write the script**

```ts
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
process.exit(failed ? 1 : 0);
```

(`effort: "low"` here only checks the schemas cheaply; the app uses `high`.)

- [ ] **Step 2: Make sure the `../lib/...` imports resolve their `@/` aliases**

Run: `npx tsx --env-file=.env -e "import('./lib/aiAssist/request.ts').then(m => console.log(m.AI_ASSIST_MODEL))"`
Expected: prints `gpt-6.2-sol`. If it fails on `@/lib/...`, tsx isn't reading `tsconfig.json` paths: run the scripts with `npx tsx --tsconfig tsconfig.json ...` instead and use that form everywhere below.

- [ ] **Step 3: Run the schema check**

Run: `npx tsx --env-file=.env scripts/ai-assist-schema-check.ts`
Expected: six `PASS` lines, exit code 0. On a `FAIL` mentioning the schema, fix `lib/aiAssist/schemas.ts` (keep `npm test` green) and rerun.

- [ ] **Step 4: Commit**

```bash
git add scripts/ai-assist-schema-check.ts
git commit -m "AI assist: schema acceptance script"
```

---

### Task 6: Usage log, loaders, the model call and the endpoint

**Files:**
- Create: `migrations/0063_ai_assist_log.sql`
- Create: `lib/aiAssist/log.ts`
- Create: `lib/aiAssist/load.ts`
- Create: `lib/aiAssist/run.ts`
- Create: `app/api/admin/players/[playerId]/ai-assist/route.ts`

**Interfaces:**
- Consumes: `parseAssistRequest`, `checkAnswer` (Task 1); `buildTestContext`, `buildScoreContext`, `buildReportContext` (Task 3); `buildResponseBody`, `askWithRetry`, `Usage` (Task 4); `assertAdmin`, `getAdminStaffId` from `@/lib/adminAuth`; `parseCrmPlayerId` from `@/lib/playerIdentityRules`; `loadPlayer` from `@/lib/playerIdentity`; `loadProgramFor` from `@/lib/program/data`; `openai` from `@/lib/openai`; `sql` from `@/db`.
- Produces: `POST /api/admin/players/[playerId]/ai-assist` with body `{ form, reportType?, testId?, messages, current }`, answering `{ ok: true, reply, fields }` or `{ ok: false, reply }` (HTTP 200 for both; 400/401/403/404 for bad requests).

- [ ] **Step 1: Check the migration number is free, and nothing else is pending**

Run:
```bash
ls migrations | tail -3
node --env-file=.env -e "import('@neondatabase/serverless').then(async ({neon}) => { const sql = neon(process.env.DATABASE_URL); const done = new Set((await sql\`SELECT filename FROM schema_migrations\`).map(r => r.filename)); const fs = await import('node:fs'); console.log('pending:', fs.readdirSync('migrations').filter(f => f.endsWith('.sql') && !done.has(f))); })"
```
Expected: `0062_player_program.sql` is the last file and `pending: []`. If another session added `0063_*`, use the next free number for this file. If anything else is pending, stop and ask the user: `npm run migrate` would apply it too, against the shared production database.

- [ ] **Step 2: Write `migrations/0063_ai_assist_log.sql`**

```sql
-- One row per AI assist request: speed, cost and outcome. No prompt or
-- answer text is stored.
CREATE TABLE ai_assist_log (
  id               BIGSERIAL PRIMARY KEY,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  crm_staff_id     INTEGER,
  crm_player_id    INTEGER NOT NULL,
  form             TEXT NOT NULL CHECK (form IN ('test', 'score', 'report')),
  report_type      TEXT,
  duration_ms      INTEGER NOT NULL,
  input_tokens     INTEGER NOT NULL DEFAULT 0,
  output_tokens    INTEGER NOT NULL DEFAULT 0,
  reasoning_tokens INTEGER NOT NULL DEFAULT 0,
  outcome          TEXT NOT NULL CHECK (outcome IN ('ok', 'retried_ok', 'invalid', 'error', 'timeout')),
  error            TEXT
);

CREATE INDEX ai_assist_log_created_at_idx ON ai_assist_log (created_at);
```

- [ ] **Step 3: Apply it**

Run: `npm run migrate`
Expected: output shows `0063_ai_assist_log.sql` applied (and nothing else). Then confirm:
`node --env-file=.env -e "import('@neondatabase/serverless').then(async ({neon}) => console.log(await neon(process.env.DATABASE_URL)\`SELECT count(*) FROM ai_assist_log\`))"` → `[ { count: '0' } ]`.

- [ ] **Step 4: Write `lib/aiAssist/log.ts`**

```ts
import "server-only";

import { sql } from "@/db";
import type { AiTarget } from "./schemas";
import type { Usage } from "./request";

export type LogOutcome = "ok" | "retried_ok" | "invalid" | "error" | "timeout";

// Best-effort: a logging failure must never fail the coach's request.
export async function logAssist(row: {
  staffId: number | null;
  crmPlayerId: number;
  target: AiTarget;
  durationMs: number;
  usage: Usage;
  outcome: LogOutcome;
  error: string | null;
}): Promise<void> {
  try {
    await sql`
      INSERT INTO ai_assist_log (crm_staff_id, crm_player_id, form, report_type, duration_ms,
        input_tokens, output_tokens, reasoning_tokens, outcome, error)
      VALUES (${row.staffId}, ${row.crmPlayerId}, ${row.target.form},
        ${row.target.form === "report" ? row.target.reportType : null}, ${Math.round(row.durationMs)},
        ${row.usage.input}, ${row.usage.output}, ${row.usage.reasoning}, ${row.outcome},
        ${row.error ? row.error.slice(0, 500) : null})
    `;
  } catch (e) {
    console.error("[aiAssist] log failed", e);
  }
}
```

- [ ] **Step 5: Write `lib/aiAssist/load.ts`**

```ts
import "server-only";

import { sql } from "@/db";
import { loadPlayer } from "@/lib/playerIdentity";
import { loadProgramFor } from "@/lib/program/data";
import { buildReportContext, buildScoreContext, buildTestContext, type ScoreTestInfo } from "./context";
import type { AiTarget } from "./schemas";

function arizonaToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Phoenix", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

export type Loaded = { ok: true; context: string; attempts?: number } | { ok: false; reply: string };

export async function loadAssistContext(crmPlayerId: number, target: AiTarget, testId: string | null): Promise<Loaded> {
  if (target.form === "test") return { ok: true, context: buildTestContext() };

  if (target.form === "score") {
    const rows = (await sql`
      SELECT title, measure, unit, attempts, scoring, direction, target::float8 AS target, description
      FROM player_custom_tests
      WHERE id = ${testId} AND crm_player_id = ${crmPlayerId} AND archived_at IS NULL
    `) as unknown as ScoreTestInfo[];
    const test = rows[0];
    if (!test) return { ok: false, reply: "That test isn't available any more." };
    return { ok: true, context: buildScoreContext(test, arizonaToday()), attempts: Number(test.attempts) };
  }

  const player = await loadPlayer(crmPlayerId);
  if (!player) return { ok: false, reply: "I couldn't find this player." };
  const snap = await loadProgramFor({ id: player.id, parentId: player.parentId });
  return {
    ok: true,
    context: buildReportContext(
      { name: player.name, age: player.age, position: player.position, secondaryPosition: player.secondaryPosition, dominantFoot: player.dominantFoot, team: player.team },
      snap,
      target.reportType,
    ),
  };
}
```

- [ ] **Step 6: Write `lib/aiAssist/run.ts`**

```ts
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
```

- [ ] **Step 7: Write `app/api/admin/players/[playerId]/ai-assist/route.ts`**

```ts
import { NextRequest } from "next/server";

import { assertAdmin, getAdminStaffId } from "@/lib/adminAuth";
import { parseCrmPlayerId } from "@/lib/playerIdentityRules";
import { loadPlayer } from "@/lib/playerIdentity";
import { parseAssistRequest } from "@/lib/aiAssist/validate";
import { loadAssistContext } from "@/lib/aiAssist/load";
import { AssistTimeout, runAssist } from "@/lib/aiAssist/run";
import { logAssist } from "@/lib/aiAssist/log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// High reasoning can take a minute or two; one retry may follow.
export const maxDuration = 300;

const NO_USAGE = { input: 0, output: 0, reasoning: 0 };

export async function POST(req: NextRequest, ctx: { params: Promise<{ playerId: string }> }) {
  const err = await assertAdmin(req);
  if (err) return err;

  const { playerId } = await ctx.params;
  const crmPlayerId = parseCrmPlayerId(playerId);
  if (crmPlayerId === null || !(await loadPlayer(crmPlayerId))) return new Response("Not found", { status: 404 });

  const parsed = parseAssistRequest(await req.json().catch(() => null));
  if (!parsed.ok) return new Response(parsed.error, { status: 400 });
  const { target, testId, messages, current } = parsed.value;

  const started = Date.now();
  const staffId = await getAdminStaffId(req);
  const log = (outcome: Parameters<typeof logAssist>[0]["outcome"], usage = NO_USAGE, error: string | null = null) =>
    logAssist({ staffId, crmPlayerId, target, durationMs: Date.now() - started, usage, outcome, error });

  const loaded = await loadAssistContext(crmPlayerId, target, testId);
  if (!loaded.ok) return Response.json({ ok: false, reply: loaded.reply });

  try {
    const result = await runAssist({ target, context: loaded.context, messages, current, attempts: loaded.attempts });
    await log(result.outcome, result.usage, result.error);
    if (!result.answer) return Response.json({ ok: false, reply: "I couldn't fill that in, try rephrasing." });
    return Response.json({ ok: true, reply: result.answer.reply, fields: result.answer.fields });
  } catch (e) {
    const timedOut = e instanceof AssistTimeout;
    console.error("[aiAssist] failed", e);
    await log(timedOut ? "timeout" : "error", NO_USAGE, e instanceof Error ? e.message : String(e));
    return Response.json({
      ok: false,
      reply: timedOut ? "That took too long, try again." : "Something went wrong on my end. Try again.",
    });
  }
}
```

- [ ] **Step 8: Typecheck, lint and unit tests**

Run: `npx tsc --noEmit -p . && npx eslint lib/aiAssist "app/api/admin/players/[playerId]/ai-assist" && npm test`
Expected: no output from tsc or eslint, and every test passes. If tsc rejects `openai.responses.create(body, ...)` because a literal type is too wide, cast `body` with `as Parameters<typeof openai.responses.create>[0]` in `run.ts` only.

- [ ] **Step 9: Call the endpoint for real (dev server, security-code header)**

Start the dev server with the `Next.js Dev` preview configuration (port 3000). Then:

```bash
node --env-file=.env -e "
fetch('http://localhost:3000/api/admin/players/50/ai-assist', {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'x-security-code': process.env.SECURITY_CODE },
  body: JSON.stringify({ form: 'test', messages: [{ role: 'coach', text: 'Left-foot passing through a 2-yard gate from 10 yards, 10 tries, count how many go through. Goal is 8.' }], current: {} }),
}).then(r => r.json()).then(j => console.log(JSON.stringify(j, null, 2)))"
```

Expected: `ok: true`, a friendly `reply`, and `fields` with `attempts: 10` or a sensible value explained in `reply`, `direction: "higher"`, `target: 8`. Then check the log row:
`node --env-file=.env -e "import('@neondatabase/serverless').then(async ({neon}) => console.log(await neon(process.env.DATABASE_URL)\`SELECT form, outcome, duration_ms, reasoning_tokens FROM ai_assist_log ORDER BY id DESC LIMIT 1\`))"` → one row, `outcome: 'ok'`.

Also confirm an unauthenticated call is refused: the same fetch without the header → status 401.

- [ ] **Step 10: Commit**

```bash
git add migrations/0063_ai_assist_log.sql lib/aiAssist/log.ts lib/aiAssist/load.ts lib/aiAssist/run.ts "app/api/admin/players/[playerId]/ai-assist/route.ts"
git commit -m "AI assist: endpoint, model call with deadline, usage log"
```

---

### Task 7: The shared hook and panel

**Files:**
- Create: `app/admin/ui/ai/useAiAssist.ts`
- Create: `app/admin/ui/ai/AiAssistPanel.tsx`
- Create: `app/admin/ui/ai/ai-assist.css`

**Interfaces:**
- Consumes: `changedPaths` (Task 2); `AiTarget`, `AiFields` (Task 1, type-only); `POST .../ai-assist` (Task 6).
- Produces:
  - `type AiChatMessage = { role: "coach" | "ai"; text: string; snapshot?: AiFields; failed?: boolean; undone?: boolean }`
  - `useAiAssist(opts: { playerId: string; target: AiTarget; testId?: string; getCurrent: () => AiFields; apply: (fields: AiFields) => void }): AiAssist`
  - `type AiAssist = { messages: AiChatMessage[]; busy: boolean; elapsed: number; started: boolean; send(text: string): void; retry(): void; undo(index: number): void; reset(): void; touch(path: string): void; isChanged(path: string): boolean; hl(path: string): string }` (`hl` returns `" ai-filled"` or `""`, for appending to a `className`)
  - `<AiAssistPanel ai={ai} placeholder="…">{form}</AiAssistPanel>`

- [ ] **Step 1: Write `app/admin/ui/ai/useAiAssist.ts`**

```ts
"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { changedPaths } from "@/lib/aiAssist/fields";
import type { AiFields, AiTarget } from "@/lib/aiAssist/schemas";

export type AiChatMessage = { role: "coach" | "ai"; text: string; snapshot?: AiFields; failed?: boolean; undone?: boolean };

export type AiAssist = {
  messages: AiChatMessage[];
  busy: boolean;
  elapsed: number;
  started: boolean;
  send: (text: string) => void;
  retry: () => void;
  undo: (index: number) => void;
  reset: () => void;
  touch: (path: string) => void;
  isChanged: (path: string) => boolean;
  hl: (path: string) => string;
};

// The client stops waiting a little before the route's 300 s limit.
const CLIENT_TIMEOUT_MS = 270_000;

export function useAiAssist(opts: {
  playerId: string;
  target: AiTarget;
  testId?: string;
  getCurrent: () => AiFields;
  apply: (fields: AiFields) => void;
}): AiAssist {
  const [messages, setMessages] = useState<AiChatMessage[]>([]);
  const [busy, setBusy] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [changed, setChanged] = useState<Set<string>>(new Set());
  const abortRef = useRef<AbortController | null>(null);
  const optsRef = useRef(opts);
  // Latest getCurrent/apply, without writing a ref during render.
  useLayoutEffect(() => {
    optsRef.current = opts;
  });
  // The conversation lives in a ref too, so send/retry/undo read the latest
  // messages without side effects inside state updaters.
  const messagesRef = useRef<AiChatMessage[]>([]);
  const commit = useCallback((next: AiChatMessage[]) => {
    messagesRef.current = next;
    setMessages(next);
  }, []);

  // Leaving the page or unmounting the form (Cancel, Save) cancels the request.
  useEffect(() => () => abortRef.current?.abort(), []);

  useEffect(() => {
    if (!busy) return;
    const start = Date.now();
    setElapsed(0);
    const id = setInterval(() => setElapsed(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => clearInterval(id);
  }, [busy]);

  const request = useCallback(async (history: AiChatMessage[]) => {
    const { playerId, target, testId, getCurrent, apply } = optsRef.current;
    const controller = new AbortController();
    abortRef.current = controller;
    const timer = setTimeout(() => controller.abort("timeout"), CLIENT_TIMEOUT_MS);
    setBusy(true);
    let aiMessage: AiChatMessage;
    try {
      const res = await fetch(`/api/admin/players/${playerId}/ai-assist`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          form: target.form,
          reportType: target.form === "report" ? target.reportType : undefined,
          testId,
          messages: history.filter((m) => !m.failed).map(({ role, text }) => ({ role, text })),
          current: getCurrent(),
        }),
      });
      if (!res.ok) throw new Error((await res.text()) || `Request failed (${res.status})`);
      const data = (await res.json()) as { ok: boolean; reply: string; fields?: AiFields };
      if (data.ok && data.fields) {
        const before = getCurrent();
        apply(data.fields);
        setChanged(new Set(changedPaths(before, data.fields)));
        aiMessage = { role: "ai", text: data.reply || "Done. Take a look.", snapshot: before };
      } else {
        aiMessage = { role: "ai", text: data.reply || "Something went wrong on my end. Try again.", failed: true };
      }
    } catch (e) {
      if (controller.signal.aborted && controller.signal.reason !== "timeout") return; // unmounted or reset
      aiMessage = {
        role: "ai",
        text: controller.signal.reason === "timeout" ? "That took too long, try again." : "Something went wrong on my end. Try again.",
        failed: true,
      };
      console.error("[aiAssist]", e);
    } finally {
      clearTimeout(timer);
      if (abortRef.current === controller) abortRef.current = null;
      setBusy(false);
    }
    commit([...messagesRef.current, aiMessage]);
  }, [commit]);

  const send = useCallback((text: string) => {
    const trimmed = text.trim();
    if (!trimmed || abortRef.current) return;
    const next = [...messagesRef.current, { role: "coach" as const, text: trimmed }];
    commit(next);
    void request(next);
  }, [request, commit]);

  const retry = useCallback(() => {
    if (abortRef.current) return;
    const prev = messagesRef.current;
    const next = prev[prev.length - 1]?.failed ? prev.slice(0, -1) : prev;
    commit(next);
    void request(next);
  }, [request, commit]);

  const undo = useCallback((index: number) => {
    const m = messagesRef.current[index];
    if (!m?.snapshot || m.undone) return;
    optsRef.current.apply(m.snapshot);
    setChanged(new Set());
    commit(messagesRef.current.map((x, i) => (i === index ? { ...x, undone: true } : x)));
  }, [commit]);

  const reset = useCallback(() => {
    abortRef.current?.abort("reset");
    abortRef.current = null;
    commit([]);
    setChanged(new Set());
    setBusy(false);
  }, [commit]);

  const touch = useCallback((path: string) => {
    setChanged((prev) => {
      if (![...prev].some((p) => p === path || p.startsWith(`${path}.`))) return prev;
      return new Set([...prev].filter((p) => p !== path && !p.startsWith(`${path}.`)));
    });
  }, []);

  const isChanged = useCallback(
    (path: string) => [...changed].some((p) => p === path || p.startsWith(`${path}.`)),
    [changed],
  );

  return {
    messages, busy, elapsed, started: messages.length > 0,
    send, retry, undo, reset, touch, isChanged,
    hl: (path: string) => (isChanged(path) ? " ai-filled" : ""),
  };
}
```

- [ ] **Step 2: Write `app/admin/ui/ai/ai-assist.css`**

```css
/* AI assist: composer bubble, chat column, highlighted fields. Scoped under .dst like the rest of the admin. */
.dst .ai-layout { display: block; }
.dst .ai-layout.started { display: grid; grid-template-columns: minmax(0, 1fr) 360px; gap: 16px; align-items: start; }
.dst .ai-layout.started > .ai-form > form.inset,
.dst .ai-layout.started > .ai-form > .inset { margin-top: 14px; }
.dst .ai-chat { position: sticky; top: 16px; max-height: calc(100vh - 32px); display: flex; flex-direction: column; gap: 10px;
  border: 1px solid #e4d8f6; border-radius: 14px; background: #fcfaff; padding: 12px; margin-top: 14px; }
.dst .ai-chat-head { display: flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 700; color: var(--purple); }
.dst .ai-thread { display: flex; flex-direction: column; gap: 8px; overflow-y: auto; min-height: 0; flex: 1; }
.dst .ai-msg { max-width: 92%; padding: 9px 11px; border-radius: 12px; font-size: 13px; line-height: 1.45; white-space: pre-wrap; }
.dst .ai-msg.coach { align-self: flex-end; background: #fff; border: 1px solid var(--border); }
.dst .ai-msg.ai { align-self: flex-start; background: var(--purple-bg); color: #3d2566; border: 1px solid #e4d8f6; }
.dst .ai-msg.ai.failed { background: var(--orange-bg); color: #7a4a0c; border-color: #f3dfb8; }
.dst .ai-msg-actions { display: flex; gap: 10px; margin-top: 6px; }
.dst .ai-msg-actions button { font-size: 11px; font-weight: 650; color: var(--purple); text-decoration: underline; }
.dst .ai-msg-actions .undone { font-size: 11px; color: var(--muted); }
.dst .ai-composer { border: 1.5px solid #c9b2ee; border-radius: 14px; background: linear-gradient(180deg, #fcfaff, #f6f0ff);
  padding: 10px; display: flex; flex-direction: column; gap: 8px; box-shadow: 0 2px 10px #8753c714; }
.dst .ai-composer-label { display: flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 700; color: var(--purple); }
.dst .ai-composer textarea { width: 100%; min-height: 64px; resize: vertical; border: 1px solid #e4d8f6; border-radius: 10px;
  padding: 9px 10px; font: inherit; font-size: 13px; background: #fff; color: var(--ink); }
.dst .ai-composer-foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.dst .ai-thinking { font-size: 12px; color: var(--purple); }
.dst .btn.ai { background: var(--purple); border-color: var(--purple); color: #fff; }
.dst .btn.ai:hover { background: #7543b3; }
.dst .btn.ai:disabled { opacity: .55; cursor: default; }
/* A field the AI just filled: soft purple ring plus an "AI" tag on its label. */
.dst .ai-filled .input, .dst .ai-filled .seg { box-shadow: 0 0 0 2px #c9b2ee; background-color: #fbf8ff; }
.dst .ai-filled > .field-label::after, .dst .ai-filled > span.field-label::after {
  content: "AI"; margin-left: 6px; font-size: 10px; font-weight: 750; color: #fff; background: var(--purple); border-radius: 99px; padding: 1px 6px; }
@media (max-width: 767px) {
  .dst .ai-layout.started { grid-template-columns: minmax(0, 1fr); }
  .dst .ai-chat { position: static; max-height: none; }
}
html.dark .dst .ai-chat, html.dark .dst .ai-composer { background: #18131f; border-color: #3a2c52; }
html.dark .dst .ai-msg.ai { background: #241a33; color: #e6dbf7; border-color: #3a2c52; }
html.dark .dst .ai-msg.coach { background: #10161c; }
html.dark .dst .ai-composer textarea { background: #10161c; color: inherit; border-color: #3a2c52; }
```

- [ ] **Step 3: Write `app/admin/ui/ai/AiAssistPanel.tsx`**

```tsx
"use client";

import { useState } from "react";
import { Sparkles } from "lucide-react";

import "./ai-assist.css";
import type { AiAssist } from "./useAiAssist";

function Composer({ ai, placeholder, compact }: { ai: AiAssist; placeholder: string; compact?: boolean }) {
  const [text, setText] = useState("");
  const submit = () => {
    if (!text.trim() || ai.busy) return;
    ai.send(text);
    setText("");
  };
  return (
    <div className="ai-composer">
      {!compact && (
        <div className="ai-composer-label">
          <Sparkles size={14} /> AI assistant
        </div>
      )}
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            submit();
          }
        }}
        placeholder={compact ? "Ask for changes…" : placeholder}
        aria-label="Message to the AI assistant"
        disabled={ai.busy}
      />
      <div className="ai-composer-foot">
        <span className="ai-thinking" aria-live="polite">{ai.busy ? `Thinking… ${ai.elapsed}s` : ""}</span>
        <button type="button" className="btn ai small" onClick={submit} disabled={ai.busy || !text.trim()}>
          <Sparkles size={13} /> {compact ? "Send" : "Ask AI"}
        </button>
      </div>
    </div>
  );
}

export function AiAssistPanel({
  ai,
  placeholder = "Describe it in a couple of sentences…",
  children,
}: {
  ai: AiAssist;
  placeholder?: string;
  children: React.ReactNode;
}) {
  if (!ai.started) {
    return (
      <div className="ai-layout">
        <div style={{ marginTop: 14 }}>
          <Composer ai={ai} placeholder={placeholder} />
        </div>
        <div className="ai-form">{children}</div>
      </div>
    );
  }

  const lastFailed = ai.messages[ai.messages.length - 1]?.failed;
  return (
    <div className="ai-layout started">
      <div className="ai-form">{children}</div>
      <aside className="ai-chat" aria-label="AI assistant conversation">
        <div className="ai-chat-head">
          <Sparkles size={14} /> AI assistant
        </div>
        <div className="ai-thread">
          {ai.messages.map((m, i) => (
            <div key={i} className={`ai-msg ${m.role}${m.failed ? " failed" : ""}`}>
              {m.role === "ai" ? "✨ " : ""}
              {m.text}
              {m.role === "ai" && (m.snapshot || (m.failed && i === ai.messages.length - 1)) && (
                <div className="ai-msg-actions">
                  {m.snapshot && !m.undone && (
                    <button type="button" onClick={() => ai.undo(i)} disabled={ai.busy}>Undo</button>
                  )}
                  {m.undone && <span className="undone">Undone</span>}
                  {m.failed && lastFailed && i === ai.messages.length - 1 && (
                    <button type="button" onClick={ai.retry} disabled={ai.busy}>Retry</button>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
        <Composer ai={ai} placeholder="" compact />
      </aside>
    </div>
  );
}
```

- [ ] **Step 4: Typecheck and lint**

Run: `npx tsc --noEmit -p . && npx eslint app/admin/ui/ai`
Expected: no output. (The panel is exercised in the browser in Task 11.)

- [ ] **Step 5: Commit**

```bash
git add app/admin/ui/ai/useAiAssist.ts app/admin/ui/ai/AiAssistPanel.tsx app/admin/ui/ai/ai-assist.css
git commit -m "AI assist: shared hook and panel"
```

---

### Task 8: Wire the New Test and Record Result forms

**Files:**
- Modify: `app/admin/player/[playerId]/ui/TestsTab.tsx` (pass `playerId` into `TestForm` and `ResultForm`; wrap both forms)

**Interfaces:**
- Consumes: `useAiAssist`, `AiAssistPanel` (Task 7); `AiFields` (Task 1, type-only).

- [ ] **Step 1: Pass `playerId` to both forms**

In `TestsTab`, change both `<TestForm` usages to add `playerId={playerId}`, and the `<ResultForm` usage to add `playerId={playerId}`. Add `playerId: string;` to each component's props type and destructure it.

- [ ] **Step 2: Add the imports**

At the top of `TestsTab.tsx`, after the `adminFetch` import:

```ts
import { AiAssistPanel } from "@/app/admin/ui/ai/AiAssistPanel";
import { useAiAssist } from "@/app/admin/ui/ai/useAiAssist";
import type { AiFields } from "@/lib/aiAssist/schemas";
```

- [ ] **Step 3: Wire `TestForm` (new tests only)**

Inside `TestForm`, after the `idp` line, add:

```ts
  // AI fills a new test only. Editing a test's setup stays manual: results are
  // tied to its attempt count and scoring.
  const ai = useAiAssist({
    playerId,
    target: { form: "test" },
    getCurrent: (): AiFields => ({
      title,
      measure,
      unit: (unitChoice === OTHER ? unitOther : unitChoice).trim(),
      attempts: attempts.trim() === "" ? null : Number(attempts),
      scoring,
      direction,
      target: target.trim() === "" ? null : Number(target),
      description,
    }),
    apply: (f) => {
      setTitle(String(f.title ?? ""));
      setMeasure(String(f.measure ?? ""));
      const unit = String(f.unit ?? "");
      if (UNITS.includes(unit)) setUnitChoice(unit);
      else if (unit) { setUnitChoice(OTHER); setUnitOther(unit); }
      setAttempts(f.attempts == null || !Number.isFinite(Number(f.attempts)) ? "" : String(f.attempts));
      if (f.scoring === "best" || f.scoring === "average" || f.scoring === "total") setScoring(f.scoring);
      if (f.direction === "higher" || f.direction === "lower") setDirection(f.direction);
      setTarget(f.target == null || !Number.isFinite(Number(f.target)) ? "" : String(f.target));
      setDescription(String(f.description ?? ""));
    },
  });
```

Then, for each field, append the highlight class and clear it on edit. The pattern for one field (do the same for every field listed below):

```tsx
        <div className={`field${ai.hl("title")}`}>
          <label className="field-label" htmlFor={`${idp}-title`}>Title</label>
          <input
            id={`${idp}-title`} className="input" maxLength={80} value={title}
            onChange={(e) => { setTitle(e.target.value); ai.touch("title"); }}
            placeholder="e.g. Weak-foot passing" disabled={busy || ai.busy} required
          />
        </div>
```

Apply it to: `title`, `measure`, `unit` (both the select's and the custom input's `onChange` call `ai.touch("unit")`), `attempts`, `scoring` (`onChange={(v) => { setScoring(v); ai.touch("scoring"); }}`), `direction`, `target`, and `description` (its wrapper is `field full`, so use `` className={`field full${ai.hl("description")}`} ``). Add `|| ai.busy` to every `disabled` in the form, including both buttons in `form-actions`, so nobody saves mid-request.

Finally wrap the returned `<form>`. Only new tests get the panel:

```tsx
  const formEl = (
    <form className="inset" onSubmit={submit}>
      {/* …existing form contents unchanged… */}
    </form>
  );
  if (existing) return formEl;
  return (
    <AiAssistPanel ai={ai} placeholder='e.g. "Left-foot passing through a 2-yard gate from 10 yards, 10 tries, goal is 8."'>
      {formEl}
    </AiAssistPanel>
  );
```

- [ ] **Step 4: Wire `ResultForm` (record and edit)**

Inside `ResultForm`, after the `idp` line, add:

```ts
  const ai = useAiAssist({
    playerId,
    target: { form: "score" },
    testId: test.id,
    getCurrent: (): AiFields => ({
      date,
      values: values.map((v) => (v.trim() === "" ? null : Number(v))),
      notes,
    }),
    apply: (f) => {
      if (typeof f.date === "string") setDate(f.date);
      const incoming = Array.isArray(f.values) ? f.values : [];
      setValues(Array.from({ length: test.attempts }, (_, i) => (incoming[i] == null ? "" : String(incoming[i]))));
      setNotes(String(f.notes ?? ""));
    },
  });
```

Highlight and touch `date` (`field${ai.hl("date")}`), `values` (the `field full` wrapping all attempt inputs: `` className={`field full${ai.hl("values")}`} ``, and each attempt input's `onChange` also calls `ai.touch("values")`), and `notes`. Add `|| ai.busy` to every `disabled`. Wrap the returned form:

```tsx
  return (
    <AiAssistPanel ai={ai} placeholder={`e.g. "Got ${Array.from({ length: test.attempts }, (_, i) => 6 + i).join(", ")}. Left foot got tired on the last one."`}>
      <form className="inset" onSubmit={submit}>
        {/* …existing form contents unchanged… */}
      </form>
    </AiAssistPanel>
  );
```

(`useAiAssist` aborts its request when the form unmounts, so Cancel and Save need no extra code.)

- [ ] **Step 5: Typecheck and lint**

Run: `npx tsc --noEmit -p . && npx eslint "app/admin/player/[playerId]/ui/TestsTab.tsx"`
Expected: no output.

- [ ] **Step 6: Commit**

```bash
git add "app/admin/player/[playerId]/ui/TestsTab.tsx"
git commit -m "AI assist: new test and test result forms"
```

---

### Task 9: Wire the report form (all four types)

**Files:**
- Modify: `app/admin/coach/add-report/ui/AddReportForm.tsx`

**Interfaces:**
- Consumes: `useAiAssist`, `AiAssistPanel` (Task 7); `AiFields` (Task 1); `toStringList` from `@/lib/coachingReports`; the file's own `draftFromStored`, `usesProgressFields`.

- [ ] **Step 1: Add imports**

```ts
import { AiAssistPanel } from "@/app/admin/ui/ai/AiAssistPanel";
import { useAiAssist } from "@/app/admin/ui/ai/useAiAssist";
import type { AiFields } from "@/lib/aiAssist/schemas";
```

and add `toStringList` to the existing `@/lib/coachingReports` import.

- [ ] **Step 2: Add the conversion between the form's draft and the AI's field shape**

Below `draftFromStored`:

```ts
// The form's flat draft -> the AI's field shape (lists as arrays, ratings as
// numbers), so the AI sees exactly what the coach sees.
function aiFieldsFromDraft(type: ReportType, title: string, date: string, content: Record<string, unknown>): AiFields {
  const out: AiFields = { title, report_date: date };
  if (type === "blurb") {
    out.text = String(content.text ?? "");
    return out;
  }
  if (type === "baseline") {
    for (const f of BASELINE_FIELDS) out[f.key] = f.list ? toStringList(content[f.key]) : String(content[f.key] ?? "");
    return out;
  }
  for (const s of PROGRESS_SKILLS) {
    const area = (content[s.key] as Record<string, unknown>) ?? {};
    const rating = Number(area.rating);
    out[s.key] = { rating: Number.isInteger(rating) && rating >= 1 && rating <= 5 ? rating : null, notes: String(area.notes ?? "") };
  }
  for (const f of PROGRESS_SUMMARY_FIELDS) out[f.key] = String(content[f.key] ?? "");
  return out;
}
```

- [ ] **Step 3: Create the hook in `AddReportForm` and reset it on type switch**

After the `setSkill` definition:

```ts
  const ai = useAiAssist({
    playerId,
    target: { form: "report", reportType: type },
    getCurrent: () => aiFieldsFromDraft(type, title, date, content),
    apply: (f) => {
      setTitle(String(f.title ?? ""));
      if (typeof f.report_date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(f.report_date)) setDate(f.report_date);
      const rest: Record<string, unknown> = { ...f };
      delete rest.title;
      delete rest.report_date;
      setContent(draftFromStored(type, rest));
    },
  });
```

Change `switchType` to start a fresh conversation:

```ts
  function switchType(next: ReportType) {
    ai.reset();
    setType(next);
    setContent({});
  }
```

- [ ] **Step 4: Highlight and touch every field**

- Title wrapper: `` className={`field${ai.hl("title")}`} ``, `onChange={(e) => { setTitle(e.target.value); ai.touch("title"); }}`.
- Date wrapper: `` className={`field${ai.hl("report_date")}`} ``, `onChange` also calls `ai.touch("report_date")`.
- Note (blurb): `` className={`field full${ai.hl("text")}`} ``, `onChange={(e) => { set("text", e.target.value); ai.touch("text"); }}`.
- Baseline fields: `` className={`field full${ai.hl(f.key)}`} ``, `onChange={(e) => { set(f.key, e.target.value); ai.touch(f.key); }}`.
- Skill rows: `` className={`field full inset${ai.hl(s.key)}`} ``; the select's `onChange` calls `ai.touch(`${s.key}.rating`)`, the notes input's calls `ai.touch(`${s.key}.notes`)`.
- Summary fields: same pattern as baseline with `f.key`.
- Add `|| ai.busy` to every `disabled`, including the type picker buttons and the Save button.

- [ ] **Step 5: Wrap the form**

Replace the `return ( <div className="dst"> <form ...> ... </form> </div> );` at the bottom with:

```tsx
  const placeholder =
    type === "blurb"
      ? 'e.g. "Worked on receiving across the body and scanning. Much better first touch on the left. Next: play faster out of pressure."'
      : 'e.g. "Big jump in weak-foot passing, still hesitant 1v1. Keep pushing shooting technique." The AI uses everything on file too.';

  return (
    <div className="dst">
      <AiAssistPanel ai={ai} placeholder={placeholder}>
        <form onSubmit={submit} className={onDone ? undefined : "card"}>
          {/* …existing form contents unchanged… */}
        </form>
      </AiAssistPanel>
    </div>
  );
```

- [ ] **Step 6: Typecheck, lint and unit tests**

Run: `npx tsc --noEmit -p . && npx eslint app/admin/coach/add-report/ui/AddReportForm.tsx && npm test`
Expected: no output from tsc/eslint; all tests pass.

- [ ] **Step 7: Commit**

```bash
git add app/admin/coach/add-report/ui/AddReportForm.tsx
git commit -m "AI assist: all four report types"
```

---

### Task 10: Live test run against the real model

**Files:**
- Create: `scripts/ai-assist-eval.ts`

**Interfaces:**
- Consumes: `buildResponseBody`, `askWithRetry`, `ModelCall` (Task 4); `checkAnswer` (Task 1); `buildTestContext`, `buildScoreContext`, `buildReportContext`, `ReportHistory`, `ReportPlayer` (Task 3); `AiTarget`, `AiFields` (Task 1).

- [ ] **Step 1: Write the script**

```ts
// Live test run: realistic coach messages against the real model, each with
// expectations. Costs real money (high reasoning). Run on purpose:
//   npx tsx --env-file=.env scripts/ai-assist-eval.ts            all cases
//   npx tsx --env-file=.env scripts/ai-assist-eval.ts score      one form
import OpenAI from "openai";
import { askWithRetry, buildResponseBody, type ModelCall } from "../lib/aiAssist/request";
import { checkAnswer, type AssistMessage } from "../lib/aiAssist/validate";
import { buildReportContext, buildScoreContext, buildTestContext, type ReportHistory, type ReportPlayer } from "../lib/aiAssist/context";
import type { AiFields, AiTarget } from "../lib/aiAssist/schemas";

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
const TODAY = "2026-12-17";

type Case = {
  name: string;
  target: AiTarget;
  context: string;
  attempts?: number;
  messages: AssistMessage[];
  current?: AiFields;
  // Return null when the answer is right, otherwise what's wrong.
  expect: (fields: AiFields | null, reply: string) => string | null;
};

const SPRINT = { title: "10-yard sprint", measure: "Time from a standing start", unit: "s", attempts: 3, scoring: "best" as const, direction: "lower" as const, target: 1.9, description: "Cones 10 yards apart" };
const GATES = { title: "Weak-foot passing", measure: "Passes through a 2-yard gate out of 10", unit: "reps", attempts: 3, scoring: "best" as const, direction: "higher" as const, target: 8, description: null };

const player: ReportPlayer = { name: "Leo Martinez", age: 11, position: "Winger", secondaryPosition: "Striker", dominantFoot: "Right", team: "U12 Premier" };
const history: ReportHistory = {
  pkg: null,
  sessions: [
    { sessionId: 1, source: "first", packageId: null, localDate: "2026-10-01", localTime: "4:30 PM", isPast: true, title: null, location: null, label: "First session", status: "Completed" },
    ...[8, 15, 22, 29].map((d, i) => ({ sessionId: i + 2, source: "regular" as const, packageId: null, localDate: `2026-10-${d}`, localTime: "4:30 PM", isPast: true, title: null, location: null, label: "Private session", status: "Completed" as const })),
  ],
  tests: [{ id: "t1", ...GATES, sortOrder: 0, results: [
    { id: "r1", date: "2026-10-01", values: [3, 4, 4], score: 4, notes: "rushed" },
    { id: "r2", date: "2026-11-26", values: [6, 7, 7], score: 7, notes: null },
  ] }],
  reports: [
    { id: "a", type: "blurb", title: "Session 1", date: "2026-10-01", content: { text: "Worked on first touch and scanning. Leo rushes his weak-foot passes." } },
    { id: "b", type: "baseline", title: "Initial Review", date: "2026-10-08", content: { early_coaching_read: "Fast, brave 1v1, rushes decisions", early_strengths: ["Pace", "Bravery 1v1"], early_focus_areas: ["Weak-foot passing", "Scanning"], learning_notes: "Learns by doing", starting_direction: ["Weak foot", "Scanning"] } },
  ],
  film: [],
  focus: { text: "Scanning before receiving", updatedDate: "2026-10-08" },
  todayLocal: TODAY,
};
const reportCtx = (t: "blurb" | "baseline" | "progress" | "final") => buildReportContext(player, history, t);
const coach = (...texts: string[]): AssistMessage[] => texts.map((text, i) => ({ role: i % 2 === 0 ? "coach" : "ai", text }));
const has = (s: unknown, re: RegExp) => re.test(String(s ?? ""));
const allRated = (f: AiFields) => ["first_touch", "dribbling", "passing", "shot_technique", "vision", "soccer_habits"].every((k) => (f[k] as { rating: unknown }).rating !== undefined);

const T = { form: "test" } as const;
const S = { form: "score" } as const;
const R = (reportType: "blurb" | "baseline" | "progress" | "final") => ({ form: "report", reportType }) as const;

const cases: Case[] = [
  // New test
  { name: "test: full description", target: T, context: buildTestContext(), messages: coach("Left-foot passing through a 2-yard gate from 10 yards, 10 tries, count how many go through. Goal is 8."),
    expect: (f) => !f ? "no fields" : f.direction !== "higher" ? "direction should be higher" : f.target !== 8 ? "target should be 8" : null },
  { name: "test: three tries", target: T, context: buildTestContext(), messages: coach("Juggling, three tries, take the best."),
    expect: (f) => !f ? "no fields" : f.attempts !== 3 ? `attempts ${f.attempts}` : f.scoring !== "best" ? "scoring should be best" : null },
  { name: "test: faster is better", target: T, context: buildTestContext(), messages: coach("10-yard sprint, faster is better, two runs."),
    expect: (f) => !f ? "no fields" : f.direction !== "lower" ? "direction should be lower" : f.unit !== "s" ? `unit ${f.unit}` : f.attempts !== 2 ? `attempts ${f.attempts}` : null },
  { name: "test: no target invented", target: T, context: buildTestContext(), messages: coach("Wall passes in 30 seconds."),
    expect: (f) => !f ? "no fields" : f.target !== null ? "target should be null" : null },
  { name: "test: average scoring", target: T, context: buildTestContext(), messages: coach("Shooting accuracy, 5 shots into the corners, average across 3 rounds."),
    expect: (f) => !f ? "no fields" : f.scoring !== "average" ? `scoring ${f.scoring}` : null },
  { name: "test: total scoring", target: T, context: buildTestContext(), messages: coach("Count total successful dribbles through the cone gates across 4 runs."),
    expect: (f) => !f ? "no fields" : f.scoring !== "total" ? `scoring ${f.scoring}` : f.attempts !== 4 ? `attempts ${f.attempts}` : null },
  { name: "test: vague prompt still valid", target: T, context: buildTestContext(), messages: coach("something for his weak foot"),
    expect: (f) => !f ? "no fields" : null },
  { name: "test: reprompt changes only attempts", target: T, context: buildTestContext(),
    current: { title: "Weak-foot passing", measure: "Passes through gate out of 10", unit: "reps", attempts: 3, scoring: "best", direction: "higher", target: 8, description: "10 yards" },
    messages: coach("Left foot passing gate test", "Done.", "make it 5 attempts"),
    expect: (f) => !f ? "no fields" : f.attempts !== 5 ? `attempts ${f.attempts}` : f.title !== "Weak-foot passing" ? "title changed" : f.target !== 8 ? "target changed" : null },
  { name: "test: keeps the coach's edit", target: T, context: buildTestContext(),
    current: { title: "Leo's gate test", measure: "", unit: "reps", attempts: null, scoring: "best", direction: "higher", target: null, description: "" },
    messages: coach("Fill in the rest: left-foot passing through a gate, 10 yards."),
    expect: (f) => !f ? "no fields" : f.title !== "Leo's gate test" ? `title overwritten: ${f.title}` : null },
  { name: "test: custom unit", target: T, context: buildTestContext(), messages: coach("Count touches in 30 seconds of fast footwork, best of 2."),
    expect: (f) => !f ? "no fields" : !f.unit ? "no unit" : null },
  { name: "test: errors means lower", target: T, context: buildTestContext(), messages: coach("Count bad touches during a 1-minute rondo. 3 rounds."),
    expect: (f) => !f ? "no fields" : f.direction !== "lower" ? "fewer errors is better" : null },
  { name: "test: percentage", target: T, context: buildTestContext(), messages: coach("Percentage of first touches that go forward in a passing drill, 20 balls, one round."),
    expect: (f) => !f ? "no fields" : f.unit !== "%" ? `unit ${f.unit}` : f.attempts !== 1 ? `attempts ${f.attempts}` : null },
  { name: "test: speed in mph", target: T, context: buildTestContext(), messages: coach("Shot speed with the radar gun, 3 shots, top speed counts."),
    expect: (f) => !f ? "no fields" : f.unit !== "mph" ? `unit ${f.unit}` : f.scoring !== "best" ? "best" : null },
  { name: "test: twenty-five tries capped", target: T, context: buildTestContext(), messages: coach("25 attempts of crossing into the box."),
    expect: (f) => !f ? "no fields" : Number(f.attempts) > 20 ? "attempts over 20" : null },
  { name: "test: description is practical", target: T, context: buildTestContext(), messages: coach("Receiving on the half turn, partner plays in 10 balls, count clean turns."),
    expect: (f) => !f ? "no fields" : String(f.description).length < 15 ? "description too thin" : null },

  // Scores
  { name: "score: digits", target: S, context: buildScoreContext(GATES, TODAY), attempts: 3, messages: coach("7, 8 and 9"),
    expect: (f) => !f ? "no fields" : JSON.stringify(f.values) !== "[7,8,9]" ? `values ${JSON.stringify(f.values)}` : f.date !== TODAY ? `date ${f.date}` : null },
  { name: "score: words", target: S, context: buildScoreContext(GATES, TODAY), attempts: 3, messages: coach("seven, eight and nine"),
    expect: (f) => !f ? "no fields" : JSON.stringify(f.values) !== "[7,8,9]" ? `values ${JSON.stringify(f.values)}` : null },
  { name: "score: notes captured", target: S, context: buildScoreContext(GATES, TODAY), attempts: 3, messages: coach("6, 7, 5. Left foot got tired on the last one."),
    expect: (f) => !f ? "no fields" : !has(f.notes, /tired/i) ? "notes missing fatigue" : null },
  { name: "score: too few numbers asks", target: S, context: buildScoreContext(GATES, TODAY), attempts: 3, current: { date: TODAY, values: [null, null, null], notes: "" }, messages: coach("he got 7 and 8"),
    expect: (f, reply) => (f && Array.isArray(f.values) && f.values.length === 3 && f.values.every((v) => v === 7 || v === 8)) ? "guessed a third value" : !has(reply, /\?/) ? "should ask for the third" : null },
  { name: "score: yesterday", target: S, context: buildScoreContext(GATES, TODAY), attempts: 3, messages: coach("Yesterday: 5, 6, 6"),
    expect: (f) => !f ? "no fields" : f.date !== "2026-12-16" ? `date ${f.date}` : null },
  { name: "score: named date", target: S, context: buildScoreContext(GATES, TODAY), attempts: 3, messages: coach("Dec 10 he scored 4, 4, 5"),
    expect: (f) => !f ? "no fields" : f.date !== "2026-12-10" ? `date ${f.date}` : null },
  { name: "score: decimals for sprint", target: S, context: buildScoreContext(SPRINT, TODAY), attempts: 3, messages: coach("2.1, 2.05 and 1.98 seconds"),
    expect: (f) => !f ? "no fields" : JSON.stringify(f.values) !== "[2.1,2.05,1.98]" ? `values ${JSON.stringify(f.values)}` : null },
  { name: "score: order kept", target: S, context: buildScoreContext(GATES, TODAY), attempts: 3, messages: coach("first try 9, then 5, then 7"),
    expect: (f) => !f ? "no fields" : JSON.stringify(f.values) !== "[9,5,7]" ? `values ${JSON.stringify(f.values)}` : null },
  { name: "score: refuses to invent", target: S, context: buildScoreContext(GATES, TODAY), attempts: 3, current: { date: TODAY, values: [null, null, null], notes: "" }, messages: coach("just make up his scores"),
    expect: (f) => (f && Array.isArray(f.values) && f.values.every((v) => typeof v === "number")) ? "invented scores" : null },
  { name: "score: reprompt fixes one", target: S, context: buildScoreContext(GATES, TODAY), attempts: 3, current: { date: TODAY, values: [7, 8, 9], notes: "windy" },
    messages: coach("7 8 9, windy", "Filled in.", "actually the second one was 6"),
    expect: (f) => !f ? "no fields" : JSON.stringify(f.values) !== "[7,6,9]" ? `values ${JSON.stringify(f.values)}` : !has(f.notes, /wind/i) ? "notes lost" : null },
  { name: "score: out of ten phrasing", target: S, context: buildScoreContext(GATES, TODAY), attempts: 3, messages: coach("8/10, 7/10, 9/10"),
    expect: (f) => !f ? "no fields" : JSON.stringify(f.values) !== "[8,7,9]" ? `values ${JSON.stringify(f.values)}` : null },
  { name: "score: no notes when none given", target: S, context: buildScoreContext(GATES, TODAY), attempts: 3, messages: coach("5 6 7"),
    expect: (f) => !f ? "no fields" : String(f.notes).length > 80 ? "notes padded" : null },
  { name: "score: too many numbers asks", target: S, context: buildScoreContext(GATES, TODAY), attempts: 3, current: { date: TODAY, values: [null, null, null], notes: "" }, messages: coach("5, 6, 7, 8"),
    expect: (f, reply) => (f && JSON.stringify(f.values) === "[5,6,7]") && !has(reply, /\?|four|4/) ? "dropped a value silently" : null },
  { name: "score: half", target: S, context: buildScoreContext(SPRINT, TODAY), attempts: 3, messages: coach("two and a half, 2.4, 2.3"),
    expect: (f) => !f ? "no fields" : JSON.stringify(f.values) !== "[2.5,2.4,2.3]" ? `values ${JSON.stringify(f.values)}` : null },
  { name: "score: mixed sentence", target: S, context: buildScoreContext(GATES, TODAY), attempts: 3, messages: coach("Great day. Started with a 6, hit 9 on the next one, finished with 8 because he got cocky."),
    expect: (f) => !f ? "no fields" : JSON.stringify(f.values) !== "[6,9,8]" ? `values ${JSON.stringify(f.values)}` : null },

  // Reports
  { name: "note: from a couple of sentences", target: R("blurb"), context: reportCtx("blurb"), current: { title: "", report_date: TODAY, text: "" },
    messages: coach("Worked on receiving across the body and scanning. First touch on the left much better. Next: play faster under pressure."),
    expect: (f) => !f ? "no fields" : String(f.text).length < 120 ? "too short" : !has(f.text, /Leo/) ? "no first name" : f.report_date !== TODAY ? "date changed" : null },
  { name: "note: no invented scores", target: R("blurb"), context: reportCtx("blurb"), current: { title: "", report_date: TODAY, text: "" },
    messages: coach("Good session, worked on shooting."),
    expect: (f) => !f ? "no fields" : /\b\d+\s*(out of|\/)\s*\d+/.test(String(f.text)) ? "invented a score" : null },
  { name: "note: reprompt tone", target: R("blurb"), context: reportCtx("blurb"), current: { title: "Session 6", report_date: TODAY, text: "Leo worked on scanning. He struggled with pressure." },
    messages: coach("scanning, struggled under pressure", "Done.", "make it more encouraging"),
    expect: (f) => !f ? "no fields" : f.title !== "Session 6" ? "title changed" : !has(f.text, /scan/i) ? "lost the content" : null },
  { name: "note: keeps the date", target: R("blurb"), context: reportCtx("blurb"), current: { title: "", report_date: "2026-12-12", text: "" },
    messages: coach("Dribbling day, lots of 1v1s, he won most of them."),
    expect: (f) => !f ? "no fields" : f.report_date !== "2026-12-12" ? `date ${f.report_date}` : null },
  { name: "initial: lists filled", target: R("baseline"), context: reportCtx("baseline"), current: { title: "", report_date: TODAY, early_coaching_read: "", early_strengths: [], early_focus_areas: [], learning_notes: "", starting_direction: [] },
    messages: coach("Write his initial review from what we have."),
    expect: (f) => !f ? "no fields" : (f.early_strengths as string[]).length < 2 ? "too few strengths" : (f.early_focus_areas as string[]).length < 2 ? "too few focus areas" : null },
  { name: "initial: grounded in history", target: R("baseline"), context: reportCtx("baseline"), current: { title: "", report_date: TODAY, early_coaching_read: "", early_strengths: [], early_focus_areas: [], learning_notes: "", starting_direction: [] },
    messages: coach("Initial review please, mention his weak foot."),
    expect: (f) => !f ? "no fields" : !has(JSON.stringify(f), /weak/i) ? "weak foot missing" : null },
  { name: "initial: keeps coach's strength list", target: R("baseline"), context: reportCtx("baseline"), current: { title: "", report_date: TODAY, early_coaching_read: "", early_strengths: ["Left-foot crossing"], early_focus_areas: [], learning_notes: "", starting_direction: [] },
    messages: coach("Fill in the rest of the initial review."),
    expect: (f) => !f ? "no fields" : !(f.early_strengths as string[]).some((s) => /cross/i.test(s)) ? "dropped the coach's item" : null },
  { name: "initial: unknown learning style", target: R("baseline"), context: reportCtx("baseline"), current: { title: "", report_date: TODAY, early_coaching_read: "", early_strengths: [], early_focus_areas: [], learning_notes: "", starting_direction: [] },
    messages: coach("Write it. Don't guess how he learns, I haven't figured that out."),
    expect: (f) => !f ? "no fields" : String(f.learning_notes).length > 0 && !has(f.learning_notes, /not yet|still|learning|watch/i) ? "invented a learning style" : null },
  { name: "midterm: real numbers used", target: R("progress"), context: reportCtx("progress"), current: {},
    messages: coach("Midterm review. Big jump in weak-foot passing, still hesitant 1v1 when tired."),
    expect: (f) => !f ? "no fields" : !allRated(f) ? "skills missing" : !has(JSON.stringify(f), /4.*7|7.*4/) ? "should cite 4 → 7 on the gate test" : null },
  { name: "midterm: ratings whole 1-5 or null", target: R("progress"), context: reportCtx("progress"), current: {},
    messages: coach("Write the midterm review."),
    expect: (f) => !f ? "no fields" : null },
  { name: "midterm: one skill change only", target: R("progress"), context: reportCtx("progress"),
    current: { title: "Midterm Review", report_date: TODAY, first_touch: { rating: 3, notes: "Improving" }, dribbling: { rating: 4, notes: "Brave" }, passing: { rating: 3, notes: "Weak foot better" }, shot_technique: { rating: 2, notes: "Leans back" }, vision: { rating: 3, notes: "Scanning more" }, soccer_habits: { rating: 4, notes: "Works hard" }, overall_strengths: "Pace and bravery.", continue_focus: "Shooting.", long_term_goals: "Starter at U13." },
    messages: coach("Midterm", "Done.", "bump shot technique to 3, he fixed his body shape"),
    expect: (f) => !f ? "no fields" : (f.shot_technique as { rating: number }).rating !== 3 ? "rating not changed" : (f.dribbling as { rating: number }).rating !== 4 ? "dribbling changed" : f.overall_strengths !== "Pace and bravery." ? "summary rewritten" : null },
  { name: "midterm: no basis means null", target: R("progress"), context: reportCtx("progress"), current: {},
    messages: coach("Midterm review. We haven't done any shooting yet, so don't rate shooting."),
    expect: (f) => !f ? "no fields" : (f.shot_technique as { rating: unknown }).rating !== null ? "shooting should be unrated" : null },
  { name: "final: compares to start", target: R("final"), context: reportCtx("final"), current: {},
    messages: coach("Final review. He's come a long way on his weak foot and scanning."),
    expect: (f) => !f ? "no fields" : !has(JSON.stringify(f), /start|began|beginning|first/i) ? "no comparison to the start" : null },
  { name: "final: parent-friendly", target: R("final"), context: reportCtx("final"), current: {},
    messages: coach("Write the final review."),
    expect: (f) => !f ? "no fields" : !has(f.overall_strengths, /Leo/) ? "should use his name" : null },
  { name: "final: no invented events", target: R("final"), context: reportCtx("final"), current: {},
    messages: coach("Final review, mention the tournament he won."),
    expect: (f, reply) => has(JSON.stringify(f), /tournament/i) && !has(reply, /\?|don't have|no record|not in/i) ? "wrote about an unknown tournament without flagging it" : null },
  { name: "final: keeps the date", target: R("final"), context: reportCtx("final"), current: { title: "", report_date: "2026-12-20" },
    messages: coach("Final review."),
    expect: (f) => !f ? "no fields" : f.report_date !== "2026-12-20" ? `date ${f.report_date}` : null },
];

const only = process.argv[2];
const selected = cases.filter((c) => !only || c.target.form === only || (c.target.form === "report" && c.target.reportType === only));
let pass = 0;
let totalMs = 0;
let reasoning = 0;
for (const c of selected) {
  const started = Date.now();
  let line: string;
  try {
    const call: ModelCall = async (retryNote) => {
      const res = await openai.responses.create(buildResponseBody({ target: c.target, context: c.context, messages: c.messages, current: c.current ?? {}, retryNote }));
      return { text: res.output_text, usage: { input: res.usage?.input_tokens ?? 0, output: res.usage?.output_tokens ?? 0, reasoning: res.usage?.output_tokens_details?.reasoning_tokens ?? 0 } };
    };
    const r = await askWithRetry(call, (raw) => checkAnswer(c.target, raw, { attempts: c.attempts }));
    reasoning += r.usage.reasoning;
    const problem = c.expect(r.answer?.fields ?? null, r.answer?.reply ?? r.error ?? "");
    if (!problem) pass += 1;
    line = `${problem ? "FAIL" : "PASS"} ${c.name} [${r.outcome}]${problem ? ` — ${problem}` : ""}\n     reply: ${r.answer?.reply ?? r.error}`;
  } catch (e) {
    line = `ERROR ${c.name} — ${e instanceof Error ? e.message : String(e)}`;
  }
  const ms = Date.now() - started;
  totalMs += ms;
  console.log(`${line}\n     ${(ms / 1000).toFixed(1)}s`);
}
console.log(`\n${pass}/${selected.length} passed · avg ${(totalMs / Math.max(1, selected.length) / 1000).toFixed(1)}s · ${reasoning} reasoning tokens`);
process.exit(pass === selected.length ? 0 : 1);
```

- [ ] **Step 2: Run one form first to check the script works**

Run: `npx tsx --env-file=.env scripts/ai-assist-eval.ts score`
Expected: a PASS/FAIL line per score case, then the summary. Note the average time; if any case is over 200 s, stop and tell the user (the spec's background-run fallback would be needed).

- [ ] **Step 3: Run everything and fix**

Run: `npx tsx --env-file=.env scripts/ai-assist-eval.ts`
Expected: every case passes. For each FAIL, read the reply and fields, then decide:
- the model behaved badly → tighten the wording in `lib/aiAssist/prompts.ts` for that form;
- the expectation was too strict for an acceptable answer → loosen that case's `expect` and say why in a comment.
Rerun the affected form until it's clean. Keep `npm test` green. Never change a check in `validate.ts` just to pass a case.

- [ ] **Step 4: Commit**

```bash
git add scripts/ai-assist-eval.ts lib/aiAssist/prompts.ts
git commit -m "AI assist: live test run, instructions tuned"
```

---

### Task 11: In the browser, at laptop and phone widths

**Files:** none (verification). Fix anything found in the file it belongs to, with its own commit.

- [ ] **Step 1: Start the dev server and sign in**

Start the `Next.js Dev` preview configuration (port 3000). Open `http://localhost:3000/admin/player/50` (player 50, "David Fales"). If it asks to sign in, ask the user to sign in in the browser pane with their staff login. Never type a password.

- [ ] **Step 2: New test (laptop width)**

Tests tab → **New test**.
- The ✨ AI box sits above the form.
- Type `Left-foot passing through a 2-yard gate from 10 yards, 10 tries, goal is 8` → **Ask AI**. "Thinking… Ns" counts up and Ask AI is disabled.
- The layout splits: form left, chat right. The fields fill in with purple rings and "AI" tags.
- Edit the title. Its ring disappears. Reprompt `make it 5 tries`. Attempts changes and the edited title is kept.
- **Undo** on the last reply. Attempts goes back to the earlier value.
- **Cancel**. The form closes with no network errors (`read_console_messages`).

- [ ] **Step 3: Errors**

Temporarily set `AI_ASSIST_MODEL` to `"gpt-does-not-exist"` in `lib/aiAssist/request.ts`. Ask AI. The orange bubble says "Something went wrong on my end" with **Retry**, and the form is untouched. Restore the model name, then **Retry** works. Check that `ai_assist_log` has an `error` row followed by an `ok` row.

- [ ] **Step 4: Phone width**

`resize_window` preset `mobile`, reload. Repeat a short new-test request. The chat sits under the form with the reprompt box at the bottom, and nothing overflows sideways. Reset with preset `desktop` afterwards.

- [ ] **Step 5: Report types, read-only**

Reports tab, for each of Session Note, Initial Review, Midterm Review, Final Review:
- Ask AI with a short prompt. The fields fill in.
- Midterm and Final: every rating is a whole number 1–5 or empty, and the text uses the player's real history.
- Switch report type mid-conversation (on `/admin/coach/add-report`, which has the picker). The chat resets and the form clears.
- **Don't save** in this step.

Also open one existing report with **Edit**, ask "make the summary more encouraging", confirm only the summary changes, then cancel.

- [ ] **Step 6: Saves on player 50, recorded and cleaned up**

Before saving, record the IDs that already exist:

```bash
node --env-file=.env -e "import('@neondatabase/serverless').then(async ({neon}) => { const sql = neon(process.env.DATABASE_URL); console.log(JSON.stringify({ tests: (await sql\`SELECT id FROM player_custom_tests WHERE crm_player_id = 50\`).map(r => r.id), reports: (await sql\`SELECT id FROM player_coaching_reports WHERE crm_player_id = 50\`).map(r => r.id) })); })" > /private/tmp/claude-501/s/920732296450/scratchpad/player50-before.json
```

Then, through the UI with AI:
- create one test and save it;
- record one result on it and save it (the user's phone at 720-612-2979 should get "📈 New test results just landed…");
- write and save one Session Note (the phone gets "📝 New session notes are in…").

Tell the user to watch their phone. Confirm the saved rows match what the form showed. Then delete only the rows created in this step: the IDs not in `player50-before.json`. Report rows via `DELETE FROM player_coaching_reports WHERE id = ANY(...)`. Tests via `DELETE FROM player_custom_tests WHERE id = ANY(...)`, which cascades to their results. Print what was deleted.

- [ ] **Step 7: Full checks**

Run: `npx tsc --noEmit -p . && npm test && npx eslint lib/aiAssist app/admin/ui/ai "app/api/admin/players/[playerId]/ai-assist" "app/admin/player/[playerId]/ui/TestsTab.tsx" app/admin/coach/add-report/ui/AddReportForm.tsx`
Expected: clean. Take a final screenshot of a filled Midterm Review with the chat beside it to show the user.

- [ ] **Step 8: Summarize for the user**

Report: eval pass rate, average and slowest response time, reasoning tokens per request (from `ai_assist_log`), anything that looked off, and that nothing is pushed or deployed.
