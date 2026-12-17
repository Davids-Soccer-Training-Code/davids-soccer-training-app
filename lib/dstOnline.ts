import "server-only";
import { revalidateTag } from "next/cache";

import { parseDstState, type DstState } from "./dstOnlineParse";

const base = () => process.env.DST_ONLINE_URL?.replace(/\/$/, "");

async function call(
  path: string,
  init: RequestInit & { next?: { revalidate?: number; tags?: string[] } },
  timeoutMs = 4000,
) {
  const url = base();
  const secret = process.env.DST_PARTNER_SECRET;
  if (!url || !secret) return null;
  try {
    const headers = new Headers(init.headers);
    headers.set("authorization", `Bearer ${secret}`);
    return await fetch(`${url}/api/partner${path}`, { ...init, headers, signal: AbortSignal.timeout(timeoutMs) });
  } catch (e) {
    console.error("DST Online call failed", path, e);
    return null;
  }
}

/** Cached 60s per player. */
export async function getDstState(crmPlayerId: number): Promise<DstState | null> {
  const res = await call(`/players/${crmPlayerId}`, { next: { revalidate: 60, tags: [`dst-${crmPlayerId}`] } });
  if (!res?.ok) return null;
  return parseDstState(await res.json().catch(() => null));
}

const CODE_TTL_MS = 60_000;
const codeAttempts = new Map<number, { code: string | null; at: number }>();

/**
 * Asks DST Online to create (or return) the player's open code. Returns the code, or null if the
 * player is already linked or the call failed. At most one POST per player per minute: the result,
 * failures included, is remembered in-process.
 */
export async function ensureDstCode(crmPlayerId: number): Promise<string | null> {
  const now = Date.now();
  const prev = codeAttempts.get(crmPlayerId);
  if (prev && now - prev.at < CODE_TTL_MS) return prev.code;

  let code: string | null = null;
  const res = await call(`/players/${crmPlayerId}/code`, { method: "POST", cache: "no-store" }, 2000);
  if (res?.ok) {
    const j: unknown = await res.json().catch(() => null);
    if (typeof j === "object" && j !== null && (j as { linked?: unknown }).linked === false) {
      const c = (j as { code?: unknown }).code;
      if (typeof c === "string" && c) code = c;
    }
  }
  for (const [k, v] of codeAttempts) if (now - v.at >= CODE_TTL_MS) codeAttempts.delete(k);
  codeAttempts.set(crmPlayerId, { code, at: now });
  return code;
}

/** Lets the next render ask DST Online for a code again (used by "Check connection"). */
export function forgetDstCodeAttempt(crmPlayerId: number): void {
  codeAttempts.delete(crmPlayerId);
}

/** Drops the cached DST state so the next render fetches fresh. Server Functions / Route Handlers only. */
export function expireDstState(crmPlayerId: number): void {
  try {
    revalidateTag(`dst-${crmPlayerId}`, { expire: 0 });
  } catch (e) {
    console.error("DST Online revalidateTag failed", e);
  }
}

export async function unlinkDst(crmPlayerId: number): Promise<boolean> {
  const res = await call(`/players/${crmPlayerId}/link`, { method: "DELETE", cache: "no-store" });
  if (!res?.ok) return false;
  codeAttempts.delete(crmPlayerId);
  try {
    // Only legal in Server Functions / Route Handlers. { expire: 0 } expires immediately.
    revalidateTag(`dst-${crmPlayerId}`, { expire: 0 });
  } catch (e) {
    console.error("DST Online revalidateTag failed", e);
  }
  return true;
}
