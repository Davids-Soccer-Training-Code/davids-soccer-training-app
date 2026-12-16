import AdminParentClient from "@/app/admin/parent/[parentId]/ui/AdminParentClient";
import { requireStaffPage } from "@/lib/requireStaff";

export const dynamic = "force-dynamic";

export default async function AdminParentPage(props: {
  params: Promise<{ parentId: string }>;
}) {
  await requireStaffPage();
  return <AdminParentClient params={props.params} />;
}
