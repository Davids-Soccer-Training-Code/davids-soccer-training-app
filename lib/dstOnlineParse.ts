export type DstState = {
  link: { email: string; linkedAt: string } | null;
  code: string | null;
  course: { title: string; url: string; totalLessons: number };
  lessons: { number: number; title: string; completedAt: string }[];
  nextLesson: { number: number; title: string } | null;
  certificate: { serial: string; issuedAt: string; url: string } | null;
  /** All 12 lessons with module and one-line goal. Older DST Online versions omit it: then []. */
  outline: DstOutlineLesson[];
  /** Every published course with this player's status. Older DST Online versions omit it: then []. */
  courses: DstCourse[];
};

export type DstCourse = {
  slug: string;
  title: string;
  summary: string;
  category: string;
  lessonCount: number;
  isFree: boolean;
  priceCents: number;
  url: string;
  status: "active" | "completed" | "available";
  lessonsDone: number | null;
  lastActivity: string | null;
};

export type DstOutlineLesson = {
  number: number;
  title: string;
  objective: string;
  module: number;
  moduleTitle: string;
  url: string | null;
};

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === "string";
const isInt = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);

function safeUrl(v: unknown): v is string {
  if (!isStr(v)) return false;
  try {
    const u = new URL(v);
    return u.protocol === "https:" || (u.protocol === "http:" && u.hostname === "localhost");
  } catch {
    return false;
  }
}

/** Arizona (America/Phoenix) YYYY-MM-DD for a UTC ISO timestamp; null if unparseable. */
export function arizonaDate(iso: string): string | null {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Phoenix" }).format(d);
}

export function parseDstState(json: unknown): DstState | null {
  if (!isObj(json)) return null;

  let link: DstState["link"] = null;
  if (json.link !== null) {
    const l = json.link;
    if (!isObj(l) || !isStr(l.email) || !isStr(l.linkedAt)) return null;
    link = { email: l.email, linkedAt: l.linkedAt };
  }

  let code: string | null = null;
  if (json.code !== null) {
    if (!isStr(json.code)) return null;
    code = json.code;
  }

  const c = json.course;
  if (!isObj(c) || !isStr(c.title) || !safeUrl(c.url) || !isInt(c.totalLessons)) return null;

  if (!Array.isArray(json.lessons)) return null;
  const lessons: DstState["lessons"] = [];
  for (const x of json.lessons) {
    if (!isObj(x) || !isInt(x.number) || !isStr(x.title) || !isStr(x.completedAt)) return null;
    lessons.push({ number: x.number, title: x.title, completedAt: x.completedAt });
  }

  let nextLesson: DstState["nextLesson"] = null;
  if (json.nextLesson !== null) {
    const n = json.nextLesson;
    if (!isObj(n) || !isInt(n.number) || !isStr(n.title)) return null;
    nextLesson = { number: n.number, title: n.title };
  }

  let certificate: DstState["certificate"] = null;
  if (json.certificate !== null) {
    const k = json.certificate;
    if (!isObj(k) || !isStr(k.serial) || !isStr(k.issuedAt) || !safeUrl(k.url)) return null;
    certificate = { serial: k.serial, issuedAt: k.issuedAt, url: k.url };
  }

  return {
    link, code, course: { title: c.title, url: c.url, totalLessons: c.totalLessons }, lessons, nextLesson, certificate,
    outline: parseOutline(json.outline),
    courses: parseCourses(json.courses),
  };
}

/** Lenient: the outline is display-only, so a bad entry is skipped rather than failing the whole state. */
function parseOutline(v: unknown): DstOutlineLesson[] {
  if (!Array.isArray(v)) return [];
  const out: DstOutlineLesson[] = [];
  for (const x of v) {
    if (!isObj(x) || !isInt(x.number) || !isStr(x.title) || !isStr(x.objective) || !isInt(x.module) || !isStr(x.moduleTitle)) continue;
    out.push({
      number: x.number, title: x.title, objective: x.objective, module: x.module, moduleTitle: x.moduleTitle,
      url: safeUrl(x.url) ? x.url : null,
    });
  }
  return out.sort((a, b) => a.number - b.number);
}

export const PROGRAM_SLUG = "complete-player-program";
const COURSE_STATUS = new Set(["active", "completed", "available"]);

/** Lenient like the outline: a bad entry or unsafe URL drops that course only. */
function parseCourses(v: unknown): DstCourse[] {
  if (!Array.isArray(v)) return [];
  const out: DstCourse[] = [];
  for (const x of v) {
    if (
      !isObj(x) || !isStr(x.slug) || !isStr(x.title) || !isStr(x.summary) || !isStr(x.category) ||
      !isInt(x.lessonCount) || typeof x.isFree !== "boolean" || !isInt(x.priceCents) || !safeUrl(x.url) ||
      !isStr(x.status) || !COURSE_STATUS.has(x.status) ||
      !(x.lessonsDone === null || isInt(x.lessonsDone)) ||
      !(x.lastActivity === null || isStr(x.lastActivity))
    ) continue;
    out.push({
      slug: x.slug, title: x.title, summary: x.summary, category: x.category, lessonCount: x.lessonCount,
      isFree: x.isFree, priceCents: x.priceCents, url: x.url, status: x.status as DstCourse["status"],
      lessonsDone: x.lessonsDone as number | null, lastActivity: x.lastActivity as string | null,
    });
  }
  return out;
}

/** True when the linked account already has The Complete Player Program (active or completed). */
export function hasProgramCourse(state: DstState): boolean {
  return state.courses.some((c) => c.slug === PROGRAM_SLUG && c.status !== "available");
}

export function priceLabel(c: DstCourse): string {
  if (c.isFree) return "Free";
  if (c.priceCents <= 0) return "Included with a program";
  const d = c.priceCents / 100;
  return Number.isInteger(d) ? `$${d}` : `$${d.toFixed(2)}`;
}

export type DstSnapshot = { status: "unreachable" } | { status: "ok"; state: DstState };

export function resolveDst(state: DstState | null): DstSnapshot {
  return state ? { status: "ok", state } : { status: "unreachable" };
}

/** Completed DST Online lessons as dated calendar inputs (Arizona dates; undated ones are skipped). */
export function onlineLessonDates(dst: DstSnapshot): { number: number; title: string; date: string }[] {
  if (dst.status !== "ok") return [];
  return dst.state.lessons.flatMap((l) => {
    const date = arizonaDate(l.completedAt);
    return date ? [{ number: l.number, title: l.title, date }] : [];
  });
}

/**
 * The connect link to send the family to: always on our own DST Online address, carrying only the
 * one-time token from DST Online's reply. Null if the reply has no well-formed /connect/<token>.
 */
export function connectUrlFrom(reply: unknown, dstBase: string | undefined): string | null {
  if (typeof reply !== "string" || !dstBase) return null;
  let path: string;
  try {
    path = new URL(reply).pathname;
  } catch {
    return null;
  }
  const m = /^\/connect\/([A-Za-z0-9_-]{43})$/.exec(path);
  return m ? `${dstBase.replace(/\/+$/, "")}/connect/${m[1]}` : null;
}
