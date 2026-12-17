// JSON fetch for the admin APIs. The staff session cookie authorises it
// (assertAdmin accepts staff viewers), so no security-code prompt is needed.
// Routes answer errors either as JSON {error} or as plain text; both become a
// readable Error message.
export async function adminFetch<T = unknown>(
  path: string,
  init: Omit<RequestInit, "headers"> & { headers?: Record<string, string> } = {},
): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { "content-type": "application/json", ...(init.headers ?? {}) },
    cache: "no-store",
  });
  if (!res.ok) throw new Error(await errorMessage(res));
  return (res.status === 204 ? null : await res.json().catch(() => null)) as T;
}

export async function errorMessage(res: Response): Promise<string> {
  const fallback = `Request failed (${res.status})`;
  const text = (await res.text().catch(() => "")).trim();
  if (!text) return fallback;
  try {
    const data = JSON.parse(text) as { error?: unknown };
    if (data && typeof data.error === "string" && data.error.trim()) return data.error.trim();
  } catch {
    // not JSON: fall through to the text itself
  }
  // An HTML error page is not a message anyone should read.
  if (text.startsWith("<")) return fallback;
  return text.slice(0, 300);
}
