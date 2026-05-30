import { redirect } from "next/navigation";
import { getCurrentSessionUser } from "@/lib/rbac";
import { DashboardPage } from "@/components/dashboard/DashboardPage";

export default async function Page() {
  const user = await getCurrentSessionUser();
  if (!user) redirect("/login");
  if (user.role === "SUPER_ADMIN") redirect("/admin");
  return <DashboardPage />;
}
