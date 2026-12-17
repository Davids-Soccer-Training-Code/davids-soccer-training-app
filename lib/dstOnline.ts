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

const CODE_TTL_MS = 60_000;
type CodeAttempt = { code: string | null; linkedState: DstState | null; at: number };
const codeAttempts = new Map<number, CodeAttempt>();

export type DstCodeResult = { code: string | null; linkedState: DstState | null };

/**
 * Asks DST Online to create (or return) the player's open code. Returns the code, or null if the
 * call failed. If DST Online says the player is already linked (our cached state was stale, e.g.
 * just after a family redeemed), fetches the current state once, uncached, and returns it as
 * linkedState. At most one POST per player per minute: the result, failures included, is
 * remembered in-process.
 */
export async function ensureDstCode(crmPlayerId: number): Promise<DstCodeResult> {
  const now = Date.now();
  const prev = codeAttempts.get(crmPlayerId);
  if (prev && now - prev.at < CODE_TTL_MS) return { code: prev.code, linkedState: prev.linkedState };

  let code: string | null = null;
  let linkedState: DstState | null = null;
  const res = await call(`/players/${crmPlayerId}/code`, { method: "POST", cache: "no-store" }, 2000);
  if (res?.ok) {
    const j: unknown = await res.json().catch(() => null);
    const linked = typeof j === "object" && j !== null ? (j as { linked?: unknown }).linked : undefined;
    if (linked === false) {
      const c = (j as { code?: unknown }).code;
      if (typeof c === "string" && c) code = c;
    } else if (linked === true) {
      const fresh = await call(`/players/${crmPlayerId}`, { cache: "no-store" }, 2000);
      linkedState = fresh?.ok ? parseDstState(await fresh.json().catch(() => null)) : null;
    }
  }
  for (const [k, v] of codeAttempts) if (now - v.at >= CODE_TTL_MS) codeAttempts.delete(k);
  codeAttempts.set(crmPlayerId, { code, linkedState, at: now });
  return { code, linkedState };
}

/** Lets the next render ask DST Online for a code again (used by "Check connection"). */
export function forgetDstCodeAttempt(crmPlayerId: number): void {
  codeAttempts.delete(crmPlayerId);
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
  forgetDstCodeAttempt(crmPlayerId);
  expireDstState(crmPlayerId);
  return true;
}
