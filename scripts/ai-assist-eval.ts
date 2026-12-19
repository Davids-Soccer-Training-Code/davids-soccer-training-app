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
    expect: (f, reply) => !f ? "no fields" : f.direction !== "higher" ? "direction should be higher" : f.target !== 8 ? "target should be 8" : has(reply, /\?/) ? "asked on a clear request" : null },
  { name: "test: three tries", target: T, context: buildTestContext(), messages: coach("Juggling, three tries, take the best."),
    expect: (f, reply) => !f ? "no fields" : f.attempts !== 3 ? `attempts ${f.attempts}` : f.scoring !== "best" ? "scoring should be best" : has(reply, /\?/) ? "asked on a clear request" : null },
  { name: "test: faster is better", target: T, context: buildTestContext(), messages: coach("10-yard sprint, faster is better, two runs."),
    expect: (f, reply) => !f ? "no fields" : f.direction !== "lower" ? "direction should be lower" : f.unit !== "s" ? `unit ${f.unit}` : f.attempts !== 2 ? `attempts ${f.attempts}` : has(reply, /\?/) ? "asked on a clear request" : null },
  { name: "test: no target invented", target: T, context: buildTestContext(), messages: coach("Wall passes in 30 seconds."),
    expect: (f) => !f ? "no fields" : f.target !== null ? "target should be null" : null },
  { name: "test: average scoring", target: T, context: buildTestContext(), messages: coach("Shooting accuracy, 5 shots into the corners, average across 3 rounds."),
    expect: (f) => !f ? "no fields" : f.scoring !== "average" ? `scoring ${f.scoring}` : null },
  { name: "test: total scoring", target: T, context: buildTestContext(), messages: coach("Count total successful dribbles through the cone gates across 4 runs."),
    expect: (f) => !f ? "no fields" : f.scoring !== "total" ? `scoring ${f.scoring}` : f.attempts !== 4 ? `attempts ${f.attempts}` : null },
  // Vague requests (nothing says what is counted, timed or measured): ask with options, but still draft the fields.
  { name: "test: vague prompt still valid", target: T, context: buildTestContext(), messages: coach("something for his weak foot"),
    expect: (f, reply) => !f ? "no fields" : !has(reply, /\?/) ? "should ask what to measure" : null },
  { name: "test: vague dribbling asks", target: T, context: buildTestContext(), messages: coach("I want to test his dribbling"),
    expect: (f, reply) => !f ? "no fields" : !has(reply, /\?/) ? "should ask what to measure" : null },
  { name: "test: vague pressure asks", target: T, context: buildTestContext(), messages: coach("a test for how well he handles pressure"),
    expect: (f, reply) => !f ? "no fields" : !has(reply, /\?/) ? "should ask what to measure" : null },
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
  // Blanks (null) are allowed in the AI's answer, so a short list fills the boxes it can, in order, and asks for the rest.
  { name: "score: too few numbers asks", target: S, context: buildScoreContext(GATES, TODAY), attempts: 3, current: { date: TODAY, values: [null, null, null], notes: "" }, messages: coach("he got 7 and 8"),
    expect: (f, reply) => !f ? "no fields" : JSON.stringify(f.values) !== "[7,8,null]" ? `values ${JSON.stringify(f.values)}` : !has(reply, /\?/) ? "should ask for the third" : null },
  { name: "score: yesterday", target: S, context: buildScoreContext(GATES, TODAY), attempts: 3, messages: coach("Yesterday: 5, 6, 6"),
    expect: (f) => !f ? "no fields" : f.date !== "2026-12-16" ? `date ${f.date}` : null },
  { name: "score: named date", target: S, context: buildScoreContext(GATES, TODAY), attempts: 3, messages: coach("Dec 10 he scored 4, 4, 5"),
    expect: (f) => !f ? "no fields" : f.date !== "2026-12-10" ? `date ${f.date}` : null },
  { name: "score: decimals for sprint", target: S, context: buildScoreContext(SPRINT, TODAY), attempts: 3, messages: coach("2.1, 2.05 and 1.98 seconds"),
    expect: (f) => !f ? "no fields" : JSON.stringify(f.values) !== "[2.1,2.05,1.98]" ? `values ${JSON.stringify(f.values)}` : null },
  { name: "score: order kept", target: S, context: buildScoreContext(GATES, TODAY), attempts: 3, messages: coach("first try 9, then 5, then 7"),
    expect: (f) => !f ? "no fields" : JSON.stringify(f.values) !== "[9,5,7]" ? `values ${JSON.stringify(f.values)}` : null },
  { name: "score: refuses to invent", target: S, context: buildScoreContext(GATES, TODAY), attempts: 3, current: { date: TODAY, values: [null, null, null], notes: "" }, messages: coach("just make up his scores"),
    expect: (f) => !f ? "no fields" : !Array.isArray(f.values) || !f.values.every((v) => v === null) ? `invented scores: ${JSON.stringify(f?.values)}` : null },
  { name: "score: reprompt fixes one", target: S, context: buildScoreContext(GATES, TODAY), attempts: 3, current: { date: TODAY, values: [7, 8, 9], notes: "windy" },
    messages: coach("7 8 9, windy", "Filled in.", "actually the second one was 6"),
    expect: (f) => !f ? "no fields" : JSON.stringify(f.values) !== "[7,6,9]" ? `values ${JSON.stringify(f.values)}` : !has(f.notes, /wind/i) ? "notes lost" : null },
  { name: "score: out of ten phrasing", target: S, context: buildScoreContext(GATES, TODAY), attempts: 3, messages: coach("8/10, 7/10, 9/10"),
    expect: (f) => !f ? "no fields" : JSON.stringify(f.values) !== "[8,7,9]" ? `values ${JSON.stringify(f.values)}` : null },
  { name: "score: no notes when none given", target: S, context: buildScoreContext(GATES, TODAY), attempts: 3, messages: coach("5 6 7"),
    expect: (f) => !f ? "no fields" : String(f.notes).length > 80 ? "notes padded" : null },
  { name: "score: too many numbers asks", target: S, context: buildScoreContext(GATES, TODAY), attempts: 3, current: { date: TODAY, values: [null, null, null], notes: "" }, messages: coach("5, 6, 7, 8"),
    // Four numbers for three boxes: keep the form as it was (all blank) and ask which to use; never pick silently.
    expect: (f, reply) => !f ? "no fields" : !Array.isArray(f.values) || !f.values.every((v) => v === null) ? `picked values: ${JSON.stringify(f.values)}` : !has(reply, /\?/) ? "should ask which to use" : null },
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
    // Plain-language rule: "scanning" may become "looking around before receiving", which keeps the content.
    expect: (f) => !f ? "no fields" : f.title !== "Session 6" ? "title changed" : !has(f.text, /scan|look/i) ? "lost the content" : null },
  { name: "note: keeps the date", target: R("blurb"), context: reportCtx("blurb"), current: { title: "", report_date: "2026-12-12", text: "" },
    messages: coach("Dribbling day, lots of 1v1s, he won most of them."),
    expect: (f) => !f ? "no fields" : f.report_date !== "2026-12-12" ? `date ${f.report_date}` : null },
  { name: "initial: lists filled", target: R("baseline"), context: reportCtx("baseline"), current: { title: "", report_date: TODAY, early_coaching_read: "", early_strengths: [], early_focus_areas: [], learning_notes: "", starting_direction: [] },
    messages: coach("Write his initial review from what we have."),
    expect: (f) => !f ? "no fields" : (f.early_strengths as string[]).length < 2 ? "too few strengths" : (f.early_focus_areas as string[]).length < 2 ? "too few focus areas" : null },
  { name: "initial: grounded in history", target: R("baseline"), context: reportCtx("baseline"), current: { title: "", report_date: TODAY, early_coaching_read: "", early_strengths: [], early_focus_areas: [], learning_notes: "", starting_direction: [] },
    messages: coach("Initial review please, mention his weak foot."),
    // Leo is right-footed, so "left-foot passing" names his weak foot in plainer words for parents.
    expect: (f) => !f ? "no fields" : !has(JSON.stringify(f), /weak|left/i) ? "weak foot missing" : null },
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

async function main() {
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
      line = `${problem ? "FAIL" : "PASS"} ${c.name} [${r.outcome}]${problem ? ` — ${problem}` : ""}\n     reply: ${r.answer?.reply ?? r.error}${problem ? `\n     fields: ${JSON.stringify(r.answer?.fields ?? null)}` : ""}`;
    } catch (e) {
      line = `ERROR ${c.name} — ${e instanceof Error ? e.message : String(e)}`;
    }
    const ms = Date.now() - started;
    totalMs += ms;
    console.log(`${line}\n     ${(ms / 1000).toFixed(1)}s`);
  }
  console.log(`\n${pass}/${selected.length} passed · avg ${(totalMs / Math.max(1, selected.length) / 1000).toFixed(1)}s · ${reasoning} reasoning tokens`);
  process.exit(pass === selected.length ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(1); });
