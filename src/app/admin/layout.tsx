import type { Metadata } from "next";
import { DashboardShell } from "@/components/shell/dashboard-shell";
import { requireAdmin } from "@/lib/session";

export const metadata: Metadata = { title: "Admin" };

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const admin = await requireAdmin();
  return (
    <DashboardShell area="admin" email={admin.email}>
      {children}
    </DashboardShell>
  );
}
