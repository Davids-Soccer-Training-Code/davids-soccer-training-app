// Which form fields an AI answer changed, so the form can highlight them.
// Paths are dotted for nested objects (progress skills: "first_touch.rating").

export function flattenFields(fields: Record<string, unknown>, prefix = ""): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(fields)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (Array.isArray(value)) out[path] = value.map((v) => String(v ?? "")).join("\n");
    else if (value && typeof value === "object") Object.assign(out, flattenFields(value as Record<string, unknown>, path));
    else out[path] = value === null || value === undefined ? "" : String(value);
  }
  return out;
}

export function changedPaths(before: Record<string, unknown>, after: Record<string, unknown>): string[] {
  const a = flattenFields(before);
  const b = flattenFields(after);
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].filter((k) => (a[k] ?? "") !== (b[k] ?? "")).sort();
}
