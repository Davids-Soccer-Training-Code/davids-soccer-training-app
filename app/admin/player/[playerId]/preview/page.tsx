import { redirect } from "next/navigation";
import { requireStaffPage } from "@/lib/requireStaff";

export const dynamic = "force-dynamic";

export default async function AdminPreviewPage(props: {
  params: Promise<{ playerId: string }>;
}) {
  await requireStaffPage();
  const { playerId } = await props.params;
  redirect(`/player/${playerId}`);
}
