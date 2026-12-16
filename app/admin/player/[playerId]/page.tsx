import AdminPlayerClient from "@/app/admin/player/[playerId]/ui/AdminPlayerClient";
import { requireStaffPage } from "@/lib/requireStaff";

export const dynamic = "force-dynamic";

export default async function AdminPlayerPage(props: {
  params: Promise<{ playerId: string }>;
}) {
  await requireStaffPage();
  return <AdminPlayerClient params={props.params} />;
}
