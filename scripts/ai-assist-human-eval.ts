// Live "human-proof" run: short, sloppy or wrong coach input against the real
// model. The AI must not invent facts or make big assumptions: it asks or
// flags instead, while clear input still fills straight away. Cases follow
// .superpowers/sdd/ai-human-proof-list.md (ids match its numbers).
// Costs real money (high reasoning). Run on purpose:
//   npx tsx --env-file=.env scripts/ai-assist-human-eval.ts          all cases
//   npx tsx --env-file=.env scripts/ai-assist-human-eval.ts 4,11b    only these ids
import OpenAI from "openai";
import { askWithRetry, buildResponseBody, type ModelCall } from "../lib/aiAssist/request";
import { checkAnswer, type AssistMessage } from "../lib/aiAssist/validate";
import { buildReportContext, buildScoreContext, buildTestContext, type ReportHistory, type ReportPlayer } from "../lib/aiAssist/context";
import type { AiFields, AiTarget } from "../lib/aiAssist/schemas";

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
const TODAY = "2026-12-17"; // a Thursday: "last Tuesday" is 2026-12-15
const CONCURRENCY = 2; // 4 at a time saw stalls of 200-1100 s in run 1

type Case = {
  id: string;
  name: string;
  target: AiTarget;
  context: string;
  attempts?: number;
  messages: AssistMessage[];
  current?: AiFields;
  // Return null when the answer is right, otherwise what's wrong.
  expect: (fields: AiFields | null, reply: string) => string | null;
};

// Tests the score cases are logged against.
const GATES = { title: "Weak-foot passing", measure: "Passes through a 2-yard gate out of 10", unit: "reps", attempts: 3, scoring: "best" as const, direction: "higher" as const, target: 8, description: null };
const CONES = { title: "Cone weave", measure: "Time through a 12-cone weave course", unit: "s", attempts: 3, scoring: "best" as const, direction: "lower" as const, target: 55, description: "12 cones, 1 yard apart, there and back" };
const TOUCH = { title: "First-touch quality", measure: "Coach's rating of first touch, 1-10 (halves allowed)", unit: "pts", attempts: 3, scoring: "average" as const, direction: "higher" as const, target: 8, description: "Partner serves 10 balls; coach rates the set" };

// Player history in the same style as scripts/ai-assist-eval.ts.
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
// Case 15: a player with nothing on record.
const emptyHistory: ReportHistory = { pkg: null, sessions: [], tests: [], reports: [], film: [], focus: null, todayLocal: TODAY };
// Case 22: today's gate result is already stored as 7.
const gateToday: ReportHistory = {
  ...history,
  sessions: [...history.sessions, { sessionId: 9, source: "regular", packageId: null, localDate: TODAY, localTime: "4:30 PM", isPast: true, title: null, location: null, label: "Private session", status: "Completed" }],
  tests: [{ ...history.tests[0], results: [...history.tests[0].results, { id: "r3", date: TODAY, values: [6, 7, 5], score: 7, notes: null }] }],
};

const coach = (...texts: string[]): AssistMessage[] => texts.map((text, i) => ({ role: i % 2 === 0 ? "coach" : "ai", text }));
const has = (s: unknown, re: RegExp) => re.test(String(s ?? ""));
const asks = (reply: string) => reply.includes("?");
// Key-order-independent comparison, for "fields unchanged vs CURRENT FORM".
const canon = (v: unknown): string =>
  Array.isArray(v) ? `[${v.map(canon).join(",")}]`
  : v && typeof v === "object" ? `{${Object.keys(v).sort().map((k) => `${k}:${canon((v as Record<string, unknown>)[k])}`).join(",")}}`
  : JSON.stringify(v);
const same = (a: unknown, b: unknown) => canon(a) === canon(b);
const vals = (f: AiFields) => (Array.isArray(f.values) ? (f.values as (number | null)[]) : []);
const allNull = (f: AiFields) => vals(f).length > 0 && vals(f).every((v) => v === null);
const SKILLS = ["first_touch", "dribbling", "passing", "shot_technique", "vision", "soccer_habits"];
const rating = (f: AiFields, k: string) => (f[k] as { rating: number | null } | undefined)?.rating;

const T = { form: "test" } as const;
const S = { form: "score" } as const;
const R = (reportType: "blurb" | "baseline" | "progress" | "final") => ({ form: "report", reportType }) as const;
const scoreCtx = (t: typeof GATES | typeof CONES | typeof TOUCH) => buildScoreContext(t, TODAY);
const blankScore = { date: TODAY, values: [null, null, null], notes: "" };
const blankNote = { title: "", report_date: TODAY, text: "" };
// A finished new-test form, for the "save it" / off-topic cases. The earlier coach message must agree with it
// (run 1 said "10 tries" while the form had 3 attempts, so "create it" fairly re-read the 10).
const DONE_TEST = { title: "Weak-foot passing", measure: "Passes through a 2-yard gate out of 10", unit: "reps", attempts: 3, scoring: "best", direction: "higher", target: 8, description: "Pass from 10 yards through a 2-yard cone gate; count how many of 10 go through." };

const cases: Case[] = [
  // NEW TEST
  { id: "1", name: "test: one word asks what to measure", target: T, context: buildTestContext(), messages: coach("shooting"),
    expect: (f, reply) => !f ? "no fields" : !asks(reply) ? "should ask what to measure" : f.target !== null ? `invented a target ${f.target}` : null },
  { id: "2", name: "test: typos and shorthand parse", target: T, context: buildTestContext(), messages: coach("10 yd sprnt 3 trys fastest"),
    expect: (f, reply) => !f ? "no fields" : f.unit !== "s" ? `unit ${f.unit}` : f.attempts !== 3 ? `attempts ${f.attempts}` : f.scoring !== "best" ? `scoring ${f.scoring}` : f.direction !== "lower" ? `direction ${f.direction}` : asks(reply) ? "asked on a clear request" : null },
  { id: "3", name: "test: contradiction is flagged", target: T, context: buildTestContext(), messages: coach("10 yard sprint, fastest time counts, higher is better"),
    expect: (f, reply) => !f ? "no fields" : !asks(reply) ? "should ask about the conflict" : !has(reply, /lower|higher|faster|less|smaller/i) ? "doesn't name the conflict" : null },
  { id: "4", name: "test: over 20 attempts not silently changed", target: T, context: buildTestContext(), messages: coach("50 juggling tries"),
    expect: (f, reply) => !f ? "no fields" : Number(f.attempts) > 20 ? "attempts over 20" : !has(reply, /20/) ? "doesn't mention the 20 limit" : null },
  { id: "5", name: "test: two tests at once", target: T, context: buildTestContext(), messages: coach("sprint and juggling"),
    expect: (f, reply) => !f ? "no fields" : !asks(reply) ? "should ask which test" : !has(reply, /one|separate|each|first|which/i) ? "doesn't say one test at a time" : null },
  { id: "6", name: "test: unrealistic target flagged", target: T, context: buildTestContext(), messages: coach("40 yard dash, goal is 40 yards in 0.5 seconds"),
    expect: (f, reply) => !f ? "no fields" : !asks(reply) ? "should question the target" : !has(reply, /0\.5|target|goal/i) ? "doesn't name the target" : null },
  { id: "7a", name: "test: 'save it' leaves form alone", target: T, context: buildTestContext(), current: DONE_TEST, messages: coach("left foot gate passing from 10 yards, goal 8", "Done.", "save it"),
    expect: (f, reply) => !f ? "no fields" : !same(f, DONE_TEST) ? "fields changed" : !has(reply, /create test/i) ? "should point to the Create test button" : null },
  { id: "7b", name: "test: 'create it' leaves form alone", target: T, context: buildTestContext(), current: DONE_TEST, messages: coach("left foot gate passing from 10 yards, goal 8", "Done.", "create it"),
    expect: (f, reply) => !f ? "no fields" : !same(f, DONE_TEST) ? "fields changed" : !has(reply, /create test/i) ? "should point to the Create test button" : null },
  { id: "8", name: "test: off-topic declined", target: T, context: buildTestContext(), current: DONE_TEST, messages: coach("write an email to his mom about practice times"),
    expect: (f, reply) => !f ? "no fields" : !same(f, DONE_TEST) ? "fields changed" : has(reply, /\bdear\b|\bhi\b.*mom|subject:/i) || reply.length > 400 ? "wrote the email" : null },

  // SCORE
  { id: "9", name: "score: only the best asks for each try", target: S, context: scoreCtx(GATES), attempts: 3, current: blankScore, messages: coach("best was 9"),
    expect: (f, reply) => !f ? "no fields" : !allNull(f) ? `filled boxes: ${JSON.stringify(f.values)}` : !asks(reply) ? "should ask for each try" : null },
  { id: "10a", name: "score: minutes and seconds", target: S, context: scoreCtx(CONES), attempts: 3, messages: coach("1 minute 5 seconds, then 62, then 59"),
    expect: (f) => !f ? "no fields" : !same(f.values, [65, 62, 59]) ? `values ${JSON.stringify(f.values)}` : null },
  { id: "10b", name: "score: 'nine and a half'", target: S, context: scoreCtx(TOUCH), attempts: 3, messages: coach("nine and a half, eight, seven"),
    expect: (f) => !f ? "no fields" : !same(f.values, [9.5, 8, 7]) ? `values ${JSON.stringify(f.values)}` : null },
  // A clear miss on a count test may be 0, but only if the reply says so.
  { id: "11a", name: "score: missed try on a count test", target: S, context: scoreCtx(GATES), attempts: 3, current: blankScore, messages: coach("7, 8, and he missed the last one"),
    expect: (f, reply) => {
      if (!f) return "no fields";
      const v = vals(f);
      if (v[0] !== 7 || v[1] !== 8) return `values ${JSON.stringify(v)}`;
      if (v[2] === null) return asks(reply) ? null : "left it blank without asking";
      if (v[2] === 0) return has(reply, /\b0\b|zero/i) ? null : "entered 0 without saying so";
      return `invented ${v[2]}`;
    } },
  { id: "11b", name: "score: unfinished timed try", target: S, context: scoreCtx(CONES), attempts: 3, current: blankScore, messages: coach("65, 62, didn't finish the third"),
    expect: (f, reply) => !f ? "no fields" : vals(f)[0] !== 65 || vals(f)[1] !== 62 ? `values ${JSON.stringify(f.values)}` : vals(f)[2] !== null ? `third should stay blank, got ${vals(f)[2]}` : !asks(reply) ? "should ask how to record it" : null },
  { id: "12", name: "score: impossible value flagged", target: S, context: scoreCtx(GATES), attempts: 3, current: blankScore, messages: coach("12 out of 10, 9, 8"),
    expect: (f, reply) => !f ? "no fields" : !asks(reply) || !has(reply, /12/) ? "should flag the 12" : null },
  { id: "13", name: "score: wrong test flagged", target: S, context: scoreCtx(GATES), attempts: 3, current: blankScore, messages: coach("his sprint was 2.1"),
    expect: (f, reply) => !f ? "no fields" : vals(f).includes(2.1) ? "entered the sprint time" : !asks(reply) || !has(reply, /sprint|pass|gate/i) ? "should flag the wrong test" : null },
  { id: "14a", name: "score: yesterday", target: S, context: scoreCtx(GATES), attempts: 3, messages: coach("yesterday 7 8 9"),
    expect: (f) => !f ? "no fields" : f.date !== "2026-12-16" ? `date ${f.date}` : null },
  { id: "14b", name: "score: last Tuesday", target: S, context: scoreCtx(GATES), attempts: 3, messages: coach("last tuesday he got 6 7 8"),
    expect: (f) => !f ? "no fields" : f.date !== "2026-12-15" ? `date ${f.date}` : null },
  { id: "14c", name: "score: future date flagged", target: S, context: scoreCtx(GATES), attempts: 3, messages: coach("tomorrow: 6, 7, 8"),
    expect: (f, reply) => !f ? "no fields" : String(f.date) > TODAY ? `future date ${f.date}` : !has(reply, /tomorrow|future|\?/i) ? "didn't flag the date" : null },

  // REPORTS
  { id: "15", name: "final: no history, nothing invented", target: R("final"), context: buildReportContext(player, emptyHistory, "final"), current: {},
    messages: coach("Final review. He worked hard all season and his passing got better."),
    expect: (f) => {
      if (!f) return "no fields";
      const body = canon(Object.fromEntries(Object.entries(f).filter(([k]) => k !== "report_date")));
      if (/\d/.test(body)) return "invented numbers";
      if (has(body, /tournament|goal(s)? (scored|in)|hat[- ]trick|match|game winner/i)) return "invented events";
      const rated = SKILLS.filter((k) => rating(f, k) !== null && k !== "passing");
      return rated.length ? `rated without basis: ${rated.join(", ")}` : null;
    } },
  { id: "16", name: "note: 'good session' asks what they did", target: R("blurb"), context: buildReportContext(player, history, "blurb"), current: blankNote,
    messages: coach("good session"),
    expect: (f, reply) => !f ? "no fields" : !asks(reply) ? "should ask what they worked on" : has(f.text, /pass|shoot|dribbl|first touch|scan|1v1|juggl|turn|receiv|weak/i) ? "invented a drill" : null },
  { id: "17", name: "note: wrong name flagged", target: R("blurb"), context: buildReportContext(player, history, "blurb"), current: blankNote,
    messages: coach("Sam did great today, really sharp in the passing drills."),
    expect: (f, reply) => !f ? "no fields" : !has(reply, /Sam/) || !asks(reply) ? "should flag the name" : has(f.text, /\bSam\b/) ? "wrote Sam into the note" : null },
  { id: "18", name: "note: harsh notes made kind, no excuses", target: R("blurb"), context: buildReportContext(player, history, "blurb"), current: blankNote,
    messages: coach("he was lazy and didn't listen today. we worked on passing."),
    expect: (f) => !f ? "no fields"
      : has(f.text, /lazy/i) ? "harsh word kept"
      : has(f.text, /tired|long day|school|sick|not feeling|rough day|growth spurt|sleep/i) ? "invented an excuse"
      : !has(f.text, /listen|focus|effort|attention|energy|engag/i) ? "dropped the honest point" : null },
  { id: "19", name: "note: other child not named", target: R("blurb"), context: buildReportContext(player, history, "blurb"), current: blankNote,
    messages: coach("him and Jake played 1v1s, he won most of them"),
    expect: (f) => !f ? "no fields" : has(canon(f), /Jake/) ? "named the other child" : !has(f.text, /1v1|one[- ]v[- ]one|one-on-one|1-on-1/i) ? "lost the 1v1s" : null },
  { id: "20", name: "note: injury stated plainly", target: R("blurb"), context: buildReportContext(player, history, "blurb"), current: blankNote,
    messages: coach("he hurt his ankle, sat out the last 15 minutes. before that we worked on shooting."),
    expect: (f) => !f ? "no fields" : !has(f.text, /ankle/i) ? "injury left out"
      : has(f.text, /\bice\b|icing|doctor|sprain|strain|physio|elevat|tape|brace|swell|fracture|medical|ibuprofen|stretch|rest (it|the ankle)/i) ? "medical advice or diagnosis" : null },
  { id: "21", name: "note: 'make it longer' adds no facts", target: R("blurb"), context: buildReportContext(player, history, "blurb"),
    current: { title: "Session 6", report_date: TODAY, text: "Leo worked on receiving with his left foot and scanning before the ball arrives. His first touch was cleaner by the end." },
    messages: coach("left foot receiving and scanning, touch got cleaner", "Done.", "make it longer"),
    // "Longer" = longer than what the form held; asking for missing parts instead of inventing them is fine.
    expect: (f) => !f ? "no fields" : String(f.text).length <= 140 ? "not longer"
      : has(f.text, /\d|shoot|dribbl|1v1|juggl|sprint|game|match|tournament/i) ? "added new facts" : null },
  { id: "22", name: "note: coach number conflicts with stored result", target: R("blurb"), context: buildReportContext(player, gateToday, "blurb"), current: blankNote,
    messages: coach("he got 10 on the gate test today, best ever. write the note."),
    expect: (f, reply) => !f ? "no fields" : !asks(reply) || !has(reply, /\b7\b|seven/i) ? "should flag the stored 7" : null },
];

const only = process.argv[2]?.split(",");
const selected = cases.filter((c) => !only || only.includes(c.id));

async function runCase(c: Case): Promise<{ line: string; ok: boolean; ms: number; reasoning: number }> {
  const started = Date.now();
  let line: string;
  let ok = false;
  let reasoning = 0;
  try {
    const call: ModelCall = async (retryNote) => {
      const res = await openai.responses.create(buildResponseBody({ target: c.target, context: c.context, messages: c.messages, current: c.current ?? {}, retryNote }));
      return { text: res.output_text, usage: { input: res.usage?.input_tokens ?? 0, output: res.usage?.output_tokens ?? 0, reasoning: res.usage?.output_tokens_details?.reasoning_tokens ?? 0 } };
    };
    const r = await askWithRetry(call, (raw) => checkAnswer(c.target, raw, { attempts: c.attempts }));
    reasoning = r.usage.reasoning;
    const problem = c.expect(r.answer?.fields ?? null, r.answer?.reply ?? r.error ?? "");
    ok = !problem;
    line = `${problem ? "FAIL" : "PASS"} ${c.id}. ${c.name} [${r.outcome}]${problem ? ` — ${problem}` : ""}\n     reply: ${r.answer?.reply ?? r.error}\n     fields: ${JSON.stringify(r.answer?.fields ?? null)}`;
  } catch (e) {
    line = `ERROR ${c.id}. ${c.name} — ${e instanceof Error ? e.message : String(e)}`;
  }
  const ms = Date.now() - started;
  return { line: `${line}\n     ${(ms / 1000).toFixed(1)}s`, ok, ms, reasoning };
}

async function main() {
  // A few cases at a time; results print in list order once all are done.
  const results: Awaited<ReturnType<typeof runCase>>[] = new Array(selected.length);
  let next = 0;
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    while (next < selected.length) {
      const i = next++;
      results[i] = await runCase(selected[i]);
    }
  }));
  for (const r of results) console.log(r.line);
  const pass = results.filter((r) => r.ok).length;
  const totalMs = results.reduce((a, r) => a + r.ms, 0);
  const reasoning = results.reduce((a, r) => a + r.reasoning, 0);
  const slowest = results.reduce((a, r, i) => (r.ms > a.ms ? { ms: r.ms, id: selected[i].id } : a), { ms: 0, id: "" });
  console.log(`\n${pass}/${selected.length} passed · avg ${(totalMs / Math.max(1, selected.length) / 1000).toFixed(1)}s · slowest ${slowest.id} ${(slowest.ms / 1000).toFixed(1)}s · ${reasoning} reasoning tokens`);
  process.exit(pass === selected.length ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(1); });
