import { notFound } from "next/navigation";

import AdminPlayerClient from "@/app/admin/player/[playerId]/ui/AdminPlayerClient";
import { CRM_BASE_URL } from "@/lib/crmBridge";
import { loadPlayer } from "@/lib/playerIdentity";
import { parseCrmPlayerId } from "@/lib/playerIdentityRules";
import { requireStaffPage } from "@/lib/requireStaff";

export const dynamic = "force-dynamic";

export default async function AdminPlayerPage(props: {
  params: Promise<{ playerId: string }>;
}) {
  await requireStaffPage();
  const { playerId } = await props.params;
  const crmPlayerId = parseCrmPlayerId(playerId);
  if (crmPlayerId === null) notFound();
  const player = await loadPlayer(crmPlayerId);
  if (!player) notFound();

  return (
    <AdminPlayerClient
      params={props.params}
      crmContactUrl={`${CRM_BASE_URL}/contacts/${player.parentId}`}
    />
  );
}
