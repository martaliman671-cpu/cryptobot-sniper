import { redirect } from "next/navigation";
import { getCurrentSessionUser } from "@/lib/rbac";
import { DashboardLayout } from "@/components/layout/DashboardLayout";

export default async function Layout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentSessionUser();
  if (!user) redirect("/login");
  return <DashboardLayout>{children}</DashboardLayout>;
}
