import { parseYouTubeId, type Direction, type Scoring } from "./rules";

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const numOrNull = (v: unknown): number | null | undefined => {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : undefined; // undefined = invalid
};
const rec = (b: unknown): Record<string, unknown> => (b && typeof b === "object" ? (b as Record<string, unknown>) : {});

export type TestInput = { title: string; description: string | null; measure: string; unit: string; attempts: number; scoring: Scoring; direction: Direction; target: number | null };

export function parseTestInput(body: unknown): { ok: true; value: TestInput } | { ok: false; error: string } {
  const b = rec(body);
  const title = str(b.title, 80), measure = str(b.measure, 160), unit = str(b.unit, 16);
  const description = str(b.description, 1000) || null;
  const attempts = Number(b.attempts);
  const target = numOrNull(b.target);
  if (!title) return { ok: false, error: "Title is required" };
  if (!measure) return { ok: false, error: "Say what is being measured" };
  if (!unit) return { ok: false, error: "Unit is required" };
  if (!Number.isInteger(attempts) || attempts < 1 || attempts > 20) return { ok: false, error: "Attempts must be 1 to 20" };
  if (b.scoring !== "best" && b.scoring !== "average" && b.scoring !== "total") return { ok: false, error: "Scoring must be best, average or total" };
  if (b.direction !== "higher" && b.direction !== "lower") return { ok: false, error: "Pick whether higher or lower is better" };
  if (target === undefined) return { ok: false, error: "Target must be a number" };
  return { ok: true, value: { title, description, measure, unit, attempts, scoring: b.scoring, direction: b.direction, target } };
}

export function parseResultInput(body: unknown, attempts: number) {
  const b = rec(body);
  const date = str(b.date, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false as const, error: "Date must be YYYY-MM-DD" };
  const raw = Array.isArray(b.values) ? b.values : [];
  if (raw.length !== attempts) return { ok: false as const, error: `Enter all ${attempts} attempts` };
  const values = raw.map((v) => numOrNull(v));
  if (values.some((v) => v === null || v === undefined)) return { ok: false as const, error: "Every attempt needs a number" };
  return { ok: true as const, value: { date, values: values as number[], notes: str(b.notes, 1000) || null } };
}

export function parseFilmResponse(body: unknown, crmPlayerId: number) {
  const b = rec(body);
  const url = str(b.url, 2000);
  const notes = str(b.notes, 4000) || null;
  if (b.kind === "youtube") {
    return parseYouTubeId(url) ? { ok: true as const, value: { kind: "youtube" as const, url, notes } } : { ok: false as const, error: "Use a YouTube link" };
  }
  if (b.kind === "upload") {
    let u: URL;
    try { u = new URL(url); } catch { return { ok: false as const, error: "Bad upload URL" }; }
    const okHost = u.protocol === "https:" && u.hostname.endsWith(".public.blob.vercel-storage.com");
    if (!okHost || !u.pathname.startsWith(`/film-responses/${crmPlayerId}/`)) return { ok: false as const, error: "Bad upload URL" };
    return { ok: true as const, value: { kind: "upload" as const, url, notes } };
  }
  return { ok: false as const, error: "Response must be an upload or a YouTube link" };
}

export const isUuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
