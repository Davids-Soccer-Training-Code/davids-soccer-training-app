import PrivateSessionsClient from "@/app/admin/private-sessions/ui/PrivateSessionsClient";
import { requireStaffPage } from "@/lib/requireStaff";

export const dynamic = "force-dynamic";

export default async function PrivateSessionsPage() {
  await requireStaffPage();
  return <PrivateSessionsClient />;
}
