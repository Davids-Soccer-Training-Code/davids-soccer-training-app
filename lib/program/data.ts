import "server-only";
import { cache } from "react";

import { sql } from "@/db";
import { ensureDstCode, getDstState } from "@/lib/dstOnline";
import { arizonaDate, type DstState } from "@/lib/dstOnlineParse";
import {
  buildCalendar, coachDisplayName, numberSessions, packageUsage, pickPackage, programFor,
  type CalendarEvent, type Direction, type NumberedSession, type PackageRow, type PlayerSessionRow,
  type ProgramConfig, type ReportKind, type Scoring, type Usage,
} from "./rules";

export type TestResult = { id: string; date: string; values: number[]; score: number; notes: string | null };
export type CustomTest = {
  id: string; title: string; description: string | null; measure: string; unit: string; attempts: number;
  scoring: Scoring; direction: Direction; target: number | null; sortOrder: number; results: TestResult[];
};
export type ReportRow = { id: string; type: ReportKind; title: string; date: string; content: Record<string, unknown> };
export type FilmRow = {
  id: string; title: string; notes: string | null; source: "upload" | "link"; videoUrl: string;
  fileName: string | null; sizeBytes: number | null; durationSeconds: number | null;
  status: "submitted" | "reviewed"; responseKind: "upload" | "youtube" | null; responseUrl: string | null;
  responseNotes: string | null; submittedDate: string; reviewedDate: string | null; packageId: number | null; number: number;
};
export type ProgramSnapshot = {
  pkg: (PackageRow & { config: ProgramConfig | null; usage: Usage; coach: string }) | null;
  sessions: NumberedSession[];
  tests: CustomTest[];
  reports: ReportRow[];
  film: FilmRow[];
  filmAllowance: number;
  filmUsed: number;
  focus: { text: string; updatedDate: string } | null;
  events: CalendarEvent[];
  dst: { status: "not_eligible" } | { status: "unreachable" } | { status: "ok"; state: DstState };
  todayLocal: string;
};

type Player = { id: number; parentId: number };

async function loadActivePackages(parentId: number): Promise<PackageRow[]> {
  const rows = (await sql`
    SELECT p.id, p.package_type, p.total_sessions, st.name AS coach_name
    FROM crm_packages p LEFT JOIN crm_staff st ON st.id = p.coach_id
    WHERE p.parent_id = ${parentId} AND p.is_active
  `) as unknown as Array<{ id: number; package_type: string; total_sessions: number; coach_name: string | null }>;
  return rows.map((r) => ({
    id: Number(r.id), packageType: r.package_type, totalSessions: Number(r.total_sessions), coachName: r.coach_name,
  }));
}

async function loadPlayerSessions(playerId: number): Promise<PlayerSessionRow[]> {
  const rows = (await sql`
    SELECT 'regular'::text AS source, cs.id AS session_id, cs.package_id, cs.title, cs.location,
      to_char((cs.session_date::timestamptz) AT TIME ZONE 'America/Phoenix', 'YYYY-MM-DD') AS local_date,
      to_char((cs.session_date::timestamptz) AT TIME ZONE 'America/Phoenix', 'FMHH12:MI AM') AS local_time,
      (cs.session_date::timestamptz) <= now() AS is_past
    FROM crm_session_attendees a JOIN crm_sessions cs ON a.source = 'regular' AND cs.id = a.session_id
    WHERE a.player_id = ${playerId} AND cs.cancelled = false
    UNION ALL
    SELECT 'first', fs.id, NULL, fs.title, fs.location,
      to_char((fs.session_date::timestamptz) AT TIME ZONE 'America/Phoenix', 'YYYY-MM-DD'),
      to_char((fs.session_date::timestamptz) AT TIME ZONE 'America/Phoenix', 'FMHH12:MI AM'),
      (fs.session_date::timestamptz) <= now()
    FROM crm_session_attendees a JOIN crm_first_sessions fs ON a.source = 'first' AND fs.id = a.session_id
    WHERE a.player_id = ${playerId} AND fs.cancelled = false
  `) as unknown as Array<{
    source: "regular" | "first"; session_id: number; package_id: number | null; title: string | null;
    location: string | null; local_date: string; local_time: string; is_past: boolean;
  }>;
  return rows.map((r) => ({
    sessionId: Number(r.session_id),
    source: r.source,
    packageId: r.package_id === null ? null : Number(r.package_id),
    localDate: r.local_date,
    localTime: r.local_time,
    isPast: r.is_past === true,
    title: r.title,
    location: r.location,
  }));
}

async function countFilmUsed(playerId: number, packageId: number): Promise<number> {
  const rows = (await sql`
    SELECT count(*)::int AS n FROM player_film_submissions
    WHERE crm_player_id = ${playerId} AND crm_package_id = ${packageId}
  `) as unknown as Array<{ n: number }>;
  return rows[0]?.n ?? 0;
}

export async function getFilmQuota(player: Player): Promise<{ allowance: number; used: number; packageId: number | null }> {
  const [active, sessions] = await Promise.all([loadActivePackages(player.parentId), loadPlayerSessions(player.id)]);
  const pkg = pickPackage(active, sessions);
  if (!pkg) return { allowance: 0, used: 0, packageId: null };
  const allowance = programFor(pkg.packageType)?.filmReviews ?? 0;
  const used = await countFilmUsed(player.id, pkg.id);
  return { allowance, used, packageId: pkg.id };
}

type FilmDb = {
  id: string; crm_package_id: number | null; title: string; notes: string | null; source: "upload" | "link";
  video_url: string; file_name: string | null; size_bytes: string | number | null; duration_seconds: number | null;
  status: "submitted" | "reviewed"; response_kind: "upload" | "youtube" | null; response_url: string | null;
  response_notes: string | null; submitted_date: string; reviewed_date: string | null;
};

// loadProgram only reads player.id and player.parentId, so a request-scoped
// cache keyed on those primitives lets the layout and the page share one load.
const loadProgramCached = cache((playerId: number, parentId: number | null) =>
  loadProgram({ id: playerId, parentId } as Player),
);
export function loadProgramFor(player: Player): Promise<ProgramSnapshot> {
  return loadProgramCached(player.id, player.parentId);
}

export async function loadProgram(player: Player): Promise<ProgramSnapshot> {
  const playerId = player.id;
  const [active, rawSessions, testRows, resultRows, reportRows, filmRows, focusRows, todayRows] = await Promise.all([
    loadActivePackages(player.parentId),
    loadPlayerSessions(playerId),
    sql`SELECT id, title, description, measure, unit, attempts, scoring, direction, target::float8 AS target, sort_order
        FROM player_custom_tests WHERE crm_player_id = ${playerId} AND archived_at IS NULL
        ORDER BY sort_order, created_at`,
    sql`SELECT r.id, r.test_id, r.result_date::text AS date, r.attempt_values::float8[] AS vals, r.score::float8 AS score, r.notes
        FROM player_custom_test_results r JOIN player_custom_tests t ON t.id = r.test_id
        WHERE t.crm_player_id = ${playerId} AND t.archived_at IS NULL ORDER BY r.result_date, r.created_at`,
    sql`SELECT id, type, title, report_date::text AS date, content FROM player_coaching_reports
        WHERE crm_player_id = ${playerId} ORDER BY report_date DESC, created_at DESC`,
    sql`SELECT *, to_char(submitted_at AT TIME ZONE 'America/Phoenix','YYYY-MM-DD') AS submitted_date,
          to_char(reviewed_at AT TIME ZONE 'America/Phoenix','YYYY-MM-DD') AS reviewed_date
        FROM player_film_submissions WHERE crm_player_id = ${playerId} ORDER BY submitted_at ASC`,
    sql`SELECT focus, to_char(updated_at AT TIME ZONE 'America/Phoenix','YYYY-MM-DD') AS d FROM player_program_focus WHERE crm_player_id = ${playerId}`,
    sql`SELECT to_char(now() AT TIME ZONE 'America/Phoenix','YYYY-MM-DD') AS today`,
  ]);

  const pickedPkg = pickPackage(active, rawSessions);

  let pkg: ProgramSnapshot["pkg"] = null;
  if (pickedPkg) {
    const flagRows = (await sql`
      SELECT (session_date::timestamptz) <= now() AS is_past FROM crm_sessions
      WHERE package_id = ${pickedPkg.id} AND cancelled = false
    `) as unknown as Array<{ is_past: boolean }>;
    pkg = {
      ...pickedPkg,
      config: programFor(pickedPkg.packageType),
      usage: packageUsage(pickedPkg.totalSessions, flagRows.map((r) => r.is_past === true)),
      coach: coachDisplayName(pickedPkg.coachName),
    };
  }

  const sessions = numberSessions(pkg?.id ?? null, rawSessions);

  const resultsByTest = new Map<string, TestResult[]>();
  for (const r of resultRows as unknown as Array<{ id: string; test_id: string; date: string; vals: number[]; score: number; notes: string | null }>) {
    const list = resultsByTest.get(r.test_id) ?? [];
    list.push({ id: r.id, date: r.date, values: (r.vals ?? []).map(Number), score: Number(r.score), notes: r.notes });
    resultsByTest.set(r.test_id, list);
  }
  const tests: CustomTest[] = (testRows as unknown as Array<{
    id: string; title: string; description: string | null; measure: string; unit: string; attempts: number;
    scoring: Scoring; direction: Direction; target: number | null; sort_order: number;
  }>).map((t) => ({
    id: t.id, title: t.title, description: t.description, measure: t.measure, unit: t.unit,
    attempts: Number(t.attempts), scoring: t.scoring, direction: t.direction,
    target: t.target === null ? null : Number(t.target), sortOrder: Number(t.sort_order),
    results: resultsByTest.get(t.id) ?? [],
  }));

  const reports: ReportRow[] = (reportRows as unknown as Array<{ id: string; type: ReportKind; title: string; date: string; content: Record<string, unknown> | null }>)
    .map((r) => ({ id: r.id, type: r.type, title: r.title, date: r.date, content: r.content ?? {} }));

  const filmOldestFirst: FilmRow[] = (filmRows as unknown as FilmDb[]).map((f, i) => ({
    id: f.id, title: f.title, notes: f.notes, source: f.source, videoUrl: f.video_url, fileName: f.file_name,
    sizeBytes: f.size_bytes === null ? null : Number(f.size_bytes),
    durationSeconds: f.duration_seconds === null ? null : Number(f.duration_seconds),
    status: f.status, responseKind: f.response_kind, responseUrl: f.response_url, responseNotes: f.response_notes,
    submittedDate: f.submitted_date, reviewedDate: f.reviewed_date,
    packageId: f.crm_package_id === null ? null : Number(f.crm_package_id), number: i + 1,
  }));
  const filmUsed = pkg ? filmOldestFirst.filter((f) => f.packageId === pkg.id).length : 0;
  const film = filmOldestFirst.slice().reverse();

  const dayCounts = new Map<string, Set<string>>();
  for (const t of tests) for (const r of t.results) {
    const s = dayCounts.get(r.date) ?? new Set<string>();
    s.add(t.id);
    dayCounts.set(r.date, s);
  }
  const testDays = [...dayCounts.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([date, s]) => ({ date, tests: s.size }));

  const focusRow = (focusRows as unknown as Array<{ focus: string; d: string }>)[0];
  const focus = focusRow ? { text: focusRow.focus, updatedDate: focusRow.d } : null;

  let dst: ProgramSnapshot["dst"];
  if (pkg?.packageType !== "complete_player_program") {
    dst = { status: "not_eligible" };
  } else {
    let s = await getDstState(player.id);
    if (s && !s.link && !s.code) {
      // Cache is bypassed (not revalidateTag): tags can't be revalidated during render.
      await ensureDstCode(player.id);
      s = (await getDstState(player.id, { fresh: true })) ?? s;
    }
    dst = s ? { status: "ok", state: s } : { status: "unreachable" };
  }
  const online = dst.status === "ok"
    ? dst.state.lessons.flatMap((l) => {
        const date = arizonaDate(l.completedAt);
        return date ? [{ number: l.number, title: l.title, date }] : [];
      })
    : [];

  const events = buildCalendar({
    sessions,
    testDays,
    reports: reports.map((r) => ({ id: r.id, type: r.type, title: r.title, date: r.date })),
    film: film.map((f) => ({ id: f.id, title: f.title, submittedDate: f.submittedDate, reviewedDate: f.reviewedDate, number: f.number })),
    online,
  });

  return {
    pkg, sessions, tests, reports, film,
    filmAllowance: pkg?.config?.filmReviews ?? 0,
    filmUsed, focus, events, dst,
    todayLocal: (todayRows as unknown as Array<{ today: string }>)[0].today,
  };
}
