// Pure program rules. No DB access, so everything here is unit tested.

/** The development reviews a program promises, in order. 6-week programs skip the midterm. */
export type MilestoneKind = "baseline" | "progress" | "final";

export type ProgramConfig = { name: string; filmReviews: number; reviews: MilestoneKind[] };

const SHORT_REVIEWS: MilestoneKind[] = ["baseline", "final"];
const FULL_REVIEWS: MilestoneKind[] = ["baseline", "progress", "final"];

export function programFor(packageType: string | null): ProgramConfig | null {
  if (!packageType) return null;
  if (packageType === "complete_player_program")
    return { name: "The Complete Player Program", filmReviews: 2, reviews: [...FULL_REVIEWS] };
  if (packageType.startsWith("12_week_")) return { name: "12-Week Program", filmReviews: 1, reviews: [...FULL_REVIEWS] };
  if (packageType.startsWith("6_week_")) return { name: "6-Week Program", filmReviews: 0, reviews: [...SHORT_REVIEWS] };
  return null;
}

export type PackageRow = { id: number; packageType: string; totalSessions: number; coachName: string | null };

export type PlayerSessionRow = {
  sessionId: number;
  source: "regular" | "first";
  packageId: number | null;
  localDate: string;
  localTime: string;
  isPast: boolean;
  title: string | null;
  location: string | null;
};

const byDate = (a: { localDate: string; localTime: string }, b: { localDate: string; localTime: string }) =>
  a.localDate === b.localDate ? toMinutes(a.localTime) - toMinutes(b.localTime) : a.localDate < b.localDate ? -1 : 1;

function toMinutes(t: string): number {
  const m = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(t.trim());
  if (!m) return 0;
  const h = (Number(m[1]) % 12) + (m[3].toUpperCase() === "PM" ? 12 : 0);
  return h * 60 + Number(m[2]);
}

export function pickPackage(active: PackageRow[], playerSessions: PlayerSessionRow[]): PackageRow | null {
  const activeIds = new Map(active.map((p) => [p.id, p]));
  const onActive = playerSessions
    .filter((x) => x.source === "regular" && x.packageId !== null && activeIds.has(x.packageId))
    .sort(byDate);
  const latest = onActive[onActive.length - 1];
  if (latest) return activeIds.get(latest.packageId!)!;
  return active.length === 1 ? active[0] : null;
}

export type Usage = { total: number; completed: number; scheduled: number; remaining: number };

export function packageUsage(total: number, packageSessionsPast: boolean[]): Usage {
  const completed = packageSessionsPast.filter(Boolean).length;
  const scheduled = packageSessionsPast.length - completed;
  return { total, completed, scheduled, remaining: Math.max(0, total - completed - scheduled) };
}

export type NumberedSession = PlayerSessionRow & { label: string; status: "Completed" | "Scheduled" };

export function numberSessions(pkgId: number | null, sessions: PlayerSessionRow[]): NumberedSession[] {
  let n = 0;
  return sessions
    .slice()
    .sort(byDate)
    .map((x) => {
      const label =
        x.source === "first" ? "First session"
        : pkgId !== null && x.packageId === pkgId ? `Session ${++n}`
        : "Private session";
      return { ...x, label, status: x.isPast ? "Completed" : "Scheduled" };
    });
}

export type Scoring = "best" | "average" | "total";
export type Direction = "higher" | "lower";

export function scoreAttempts(values: number[], scoring: Scoring, direction: Direction): number {
  if (values.length === 0 || values.some((v) => !Number.isFinite(v))) throw new Error("Need at least one number");
  if (scoring === "total") return round(values.reduce((a, b) => a + b, 0));
  if (scoring === "average") return round(values.reduce((a, b) => a + b, 0) / values.length);
  return direction === "lower" ? Math.min(...values) : Math.max(...values);
}

const round = (n: number, places = 2) => Math.round(n * 10 ** places) / 10 ** places;

const TIME_UNITS = new Set(["s", "sec", "secs", "second", "seconds", "min", "mins", "minutes"]);

export type Change = { pct: number | null; improved: boolean | null; label: string };

export function changeFromBaseline(baseline: number, latest: number, direction: Direction, unit: string): Change {
  if (latest === baseline) return { pct: 0, improved: null, label: "No change" };
  const improved = direction === "higher" ? latest > baseline : latest < baseline;
  if (baseline === 0) {
    const d = round(latest - baseline);
    return { pct: null, improved, label: `${d > 0 ? "+" : ""}${formatScore(d, unit)}` };
  }
  if (direction === "higher") {
    const pct = round(((latest - baseline) / Math.abs(baseline)) * 100, 1);
    return { pct, improved, label: `${pct > 0 ? "+" : ""}${pct.toFixed(1)}%` };
  }
  const pct = round(((baseline - latest) / Math.abs(baseline)) * 100, 1);
  const word = TIME_UNITS.has(unit.trim().toLowerCase()) ? (pct > 0 ? "faster" : "slower") : pct > 0 ? "lower" : "higher";
  return { pct, improved, label: `${Math.abs(pct).toFixed(1)}% ${word}` };
}

export function formatScore(n: number, unit: string): string {
  const v = String(round(n));
  const u = unit.trim();
  if (!u) return v;
  return u === "%" || u === "s" ? `${v}${u}` : `${v} ${u}`;
}

export function parseYouTubeId(url: string): string | null {
  let u: URL;
  try { u = new URL(url); } catch { return null; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  const host = u.hostname.replace(/^www\.|^m\./, "");
  const ok = (id: string | null | undefined) => (id && /^[\w-]{11}$/.test(id) ? id : null);
  if (host === "youtu.be") return ok(u.pathname.slice(1).split("/")[0]);
  if (host !== "youtube.com") return null;
  if (u.pathname === "/watch") return ok(u.searchParams.get("v"));
  const m = /^\/(shorts|embed|live)\/([\w-]+)/.exec(u.pathname);
  return ok(m?.[2]);
}

export function coachDisplayName(name: string | null): string {
  const first = name?.trim().split(/\s+/)[0];
  return `Coach ${first || "David"}`;
}

export type ReportKind = "baseline" | "progress" | "final" | "blurb";

export const REPORT_NAME: Record<ReportKind, string> = {
  baseline: "Initial Review",
  progress: "Midterm Review",
  final: "Final Review",
  blurb: "Session Note",
};

export type EventKind = "session" | "test" | "report" | "film" | "online";

export type CalendarEvent = {
  id: string; date: string; time: string | null; kind: EventKind;
  title: string; fullTitle: string; status: string; detail: string;
};

export type CalendarInput = {
  sessions: NumberedSession[];
  testDays: { date: string; tests: number }[];
  reports: { id: string; type: ReportKind; title: string; date: string }[];
  film: { id: string; title: string; submittedDate: string; reviewedDate: string | null; number: number }[];
  online: { number: number; title: string; date: string }[];
};

const KIND_ORDER: Record<EventKind, number> = { report: 0, session: 1, test: 2, film: 3, online: 4 };

export function buildCalendar(input: CalendarInput): CalendarEvent[] {
  const out: CalendarEvent[] = [];
  for (const x of input.sessions) {
    out.push({
      id: `session-${x.source}-${x.sessionId}`, date: x.localDate, time: x.localTime, kind: "session",
      title: x.label, fullTitle: `Private Training · ${x.label}`, status: x.status,
      detail: [x.title, x.location].filter(Boolean).join(" · "),
    });
  }
  for (const d of input.testDays) {
    out.push({
      id: `test-${d.date}`, date: d.date, time: null, kind: "test", title: "Test results",
      fullTitle: "Performance testing", status: "Completed",
      detail: `${d.tests} test${d.tests === 1 ? "" : "s"} recorded.`,
    });
  }
  for (const r of input.reports) {
    const name = REPORT_NAME[r.type];
    out.push({
      id: `report-${r.id}`, date: r.date, time: null, kind: "report",
      title: name.charAt(0) + name.slice(1).toLowerCase(), fullTitle: name, status: "Published", detail: r.title,
    });
  }
  for (const f of input.film) {
    out.push({
      id: `film-sub-${f.id}`, date: f.submittedDate, time: null, kind: "film", title: "Film submitted",
      fullTitle: "Film Analysis · Footage submitted", status: "Submitted", detail: f.title,
    });
    if (f.reviewedDate) {
      out.push({
        id: `film-rev-${f.id}`, date: f.reviewedDate, time: null, kind: "film", title: `Film review ${f.number}`,
        fullTitle: `Film Analysis · Review ${f.number}`, status: "Reviewed", detail: f.title,
      });
    }
  }
  out.push(...onlineCalendarEvents(input.online));
  return sortCalendar(out);
}

/** DST Online lesson completions as calendar events (unsorted). */
export function onlineCalendarEvents(online: CalendarInput["online"]): CalendarEvent[] {
  return online.map((o) => ({
    id: `online-${o.number}`, date: o.date, time: null, kind: "online" as const, title: `DST Online · Lesson ${o.number}`,
    fullTitle: `DST Online · Lesson ${o.number}: ${o.title}`, status: "Completed", detail: o.title,
  }));
}

export function sortCalendar(events: CalendarEvent[]): CalendarEvent[] {
  return [...events].sort((a, b) => (a.date === b.date ? KIND_ORDER[a.kind] - KIND_ORDER[b.kind] : a.date < b.date ? -1 : 1));
}
