// Pure rules for CRM-id players. No database access; unit-tested.

export const MAX_INT4 = 2147483647;

export function parseCrmPlayerId(param: string | null | undefined): number | null {
  if (typeof param !== "string" || !/^[1-9][0-9]{0,9}$/.test(param)) return null;
  const id = Number(param);
  return id <= MAX_INT4 ? id : null;
}

// The CRM owns the birthday; the app's own copy only fills a CRM blank.
export function effectiveBirthdate(
  crmBirthday: string | null,
  detailsBirthdate: string | null,
): string | null {
  return crmBirthday ?? detailsBirthdate ?? null;
}

export type PlayerViewer = { kind: "parent"; crmParentId: number } | { kind: "staff" };

export function canViewPlayer(
  viewer: PlayerViewer,
  player: { parentId: number; parentAppEnabled: boolean },
): boolean {
  if (viewer.kind === "staff") return true;
  return player.parentAppEnabled && player.parentId === viewer.crmParentId;
}
