import "server-only";
import { revalidateTag } from "next/cache";

import { parseDstState, type DstState } from "./dstOnlineParse";

const base = () => process.env.DST_ONLINE_URL?.replace(/\/$/, "");

let warnedConfig = false;

async function call(
  path: string,
  init: RequestInit & { next?: { revalidate?: number; tags?: string[] } },
  timeoutMs = 4000,
) {
  const url = base();
  const secret = process.env.DST_PARTNER_SECRET;
  if (!url || !secret) {
    if (!warnedConfig) {
      warnedConfig = true;
      const missing = [!url && "DST_ONLINE_URL", !secret && "DST_PARTNER_SECRET"].filter(Boolean).join(" and ");
      console.warn(`DST Online is not configured: ${missing} not set. DST Online features will show as unreachable.`);
    }
    return null;
  }
  try {
    const headers = new Headers(init.headers);
    headers.set("authorization", `Bearer ${secret}`);
    const res = await fetch(`${url}/api/partner${path}`, { ...init, headers, signal: AbortSignal.timeout(timeoutMs) });
    // Status only: never the URL's secret, headers or body.
    if (!res.ok) console.warn(`DST Online returned HTTP ${res.status} for ${init.method ?? "GET"} ${path}`);
    return res;
  } catch (e) {
    console.error("DST Online call failed", path, e);
    return null;
  }
}

const FAILURE_TTL_MS = 30_000;
const MAX_FAILURES = 500;
const stateFailures = new Map<number, number>();

function rememberStateFailure(crmPlayerId: number): void {
  const now = Date.now();
  for (const [k, at] of stateFailures) if (now - at >= FAILURE_TTL_MS) stateFailures.delete(k);
  // Bounded: drop the oldest entries (Map keeps insertion order).
  while (stateFailures.size >= MAX_FAILURES) {
    const oldest = stateFailures.keys().next().value;
    if (oldest === undefined) break;
    stateFailures.delete(oldest);
  }
  stateFailures.delete(crmPlayerId);
  stateFailures.set(crmPlayerId, now);
}

/**
 * Always fresh, so a page refresh shows the current course status (the partner GET is a few small
 * queries). A failure is remembered in-process for 30s per player, so a hung DST Online costs at most
 * one 4s wait per player per 30s instead of one per page view.
 */
export async function getDstState(crmPlayerId: number): Promise<DstState | null> {
  const failedAt = stateFailures.get(crmPlayerId);
  if (failedAt !== undefined && Date.now() - failedAt < FAILURE_TTL_MS) return null;

  const res = await call(`/players/${crmPlayerId}`, { cache: "no-store" });
  const state = res?.ok ? parseDstState(await res.json().catch(() => null)) : null;
  if (!state) rememberStateFailure(crmPlayerId);
  return state;
}

/**
 * Asks DST Online for a one-time connect link. Returns the URL (only if it is on the configured
 * DST Online origin), linked: true if the player is already connected, or null on failure.
 */
export async function startDstConnect(
  crmPlayerId: number,
  firstName: string,
  program: boolean,
): Promise<{ url: string } | { linked: true } | null> {
  const res = await call(`/players/${crmPlayerId}/connect`, {
    method: "POST",
    cache: "no-store",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ firstName, program }),
  });
  if (!res) return null;
  if (res.status === 409) return { linked: true };
  if (!res.ok) return null;
  const j: unknown = await res.json().catch(() => null);
  const url = typeof j === "object" && j !== null ? (j as { url?: unknown }).url : undefined;
  const allowed = base();
  if (typeof url !== "string" || !allowed) return null;
  try {
    return new URL(url).origin === new URL(allowed).origin ? { url } : null;
  } catch {
    return null;
  }
}

const GRANT_TTL_MS = 60_000;
const grantAttempts = new Map<number, { state: DstState | null; at: number }>();

/**
 * Unlocks The Complete Player Program for a linked player. At most one call per player per minute;
 * the result (fresh state, or null) is remembered for that minute.
 */
export async function grantDstProgram(crmPlayerId: number): Promise<DstState | null> {
  const now = Date.now();
  const prev = grantAttempts.get(crmPlayerId);
  if (prev && now - prev.at < GRANT_TTL_MS) return prev.state;
  const res = await call(`/players/${crmPlayerId}/program`, { method: "POST", cache: "no-store" }, 2000);
  const state = res?.ok ? parseDstState(await res.json().catch(() => null)) : null;
  for (const [k, v] of grantAttempts) if (now - v.at >= GRANT_TTL_MS) grantAttempts.delete(k);
  grantAttempts.set(crmPlayerId, { state, at: now });
  return state;
}

/** Lets the next render retry the program unlock and state fetch (used by "Try again"). */
export function forgetDstGrant(crmPlayerId: number): void {
  grantAttempts.delete(crmPlayerId);
  stateFailures.delete(crmPlayerId);
}

/** Drops the cached DST state so the next render fetches fresh. Server Functions / Route Handlers only. */
export function expireDstState(crmPlayerId: number): void {
  stateFailures.delete(crmPlayerId);
  try {
    revalidateTag(`dst-${crmPlayerId}`, { expire: 0 });
  } catch (e) {
    console.error("DST Online revalidateTag failed", e);
  }
}

export async function unlinkDst(crmPlayerId: number): Promise<boolean> {
  const res = await call(`/players/${crmPlayerId}/link`, { method: "DELETE", cache: "no-store" });
  if (!res?.ok) return false;
  grantAttempts.delete(crmPlayerId);
  stateFailures.delete(crmPlayerId);
  expireDstState(crmPlayerId);
  return true;
}
