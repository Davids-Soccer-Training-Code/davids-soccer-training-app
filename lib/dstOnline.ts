import "server-only";
import { revalidateTag } from "next/cache";

import { parseDstState, type DstState } from "./dstOnlineParse";

const base = () => process.env.DST_ONLINE_URL?.replace(/\/$/, "");

async function call(path: string, init: RequestInit & { next?: { revalidate?: number; tags?: string[] } }) {
  const url = base();
  const secret = process.env.DST_PARTNER_SECRET;
  if (!url || !secret) return null;
  try {
    return await fetch(`${url}/api/partner${path}`, {
      ...init,
      headers: { authorization: `Bearer ${secret}`, ...(init.headers ?? {}) },
      signal: AbortSignal.timeout(4000),
    });
  } catch (e) {
    console.error("DST Online call failed", path, e);
    return null;
  }
}

/** Cached 60s per player. Pass `fresh` to bypass the cache (e.g. right after creating a code). */
export async function getDstState(crmPlayerId: number, opts: { fresh?: boolean } = {}): Promise<DstState | null> {
  const res = await call(
    `/players/${crmPlayerId}`,
    opts.fresh ? { cache: "no-store" } : { next: { revalidate: 60, tags: [`dst-${crmPlayerId}`] } },
  );
  if (!res?.ok) return null;
  return parseDstState(await res.json().catch(() => null));
}

export async function ensureDstCode(crmPlayerId: number): Promise<void> {
  await call(`/players/${crmPlayerId}/code`, { method: "POST", cache: "no-store" });
}

export async function unlinkDst(crmPlayerId: number): Promise<boolean> {
  const res = await call(`/players/${crmPlayerId}/link`, { method: "DELETE", cache: "no-store" });
  // Only callable from Server Functions / Route Handlers. { expire: 0 } expires immediately.
  revalidateTag(`dst-${crmPlayerId}`, { expire: 0 });
  return !!res?.ok;
}
