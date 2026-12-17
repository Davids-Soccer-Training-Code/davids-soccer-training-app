import { notFound, redirect } from "next/navigation";

import { loadPlayer } from "@/lib/playerIdentity";
import { parseCrmPlayerId } from "@/lib/playerIdentityRules";
import { requireStaffPage } from "@/lib/requireStaff";

export const dynamic = "force-dynamic";

export default async function AdminPreviewPage(props: {
  params: Promise<{ playerId: string }>;
}) {
  await requireStaffPage();
  const { playerId } = await props.params;
  const crmPlayerId = parseCrmPlayerId(playerId);
  if (crmPlayerId === null) notFound();
  if (!(await loadPlayer(crmPlayerId))) notFound();
  redirect(`/player/${crmPlayerId}`);
}
