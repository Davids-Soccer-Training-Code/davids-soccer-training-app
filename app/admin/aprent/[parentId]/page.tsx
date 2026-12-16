import { redirect } from "next/navigation";
import { requireStaffPage } from "@/lib/requireStaff";

export const dynamic = "force-dynamic";

export default async function MisspelledParentPage(props: {
  params: Promise<{ parentId: string }>;
}) {
  await requireStaffPage();
  const { parentId } = await props.params;
  redirect(`/admin/parent/${parentId}`);
}
