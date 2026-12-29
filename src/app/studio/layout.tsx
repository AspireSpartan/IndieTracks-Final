import { DashboardShell } from "@/components/shell/dashboard-shell";
import { requireViewer } from "@/lib/session";

export default async function StudioLayout({ children }: { children: React.ReactNode }) {
  const viewer = await requireViewer();
  return (
    <DashboardShell area="studio" email={viewer.email}>
      {children}
    </DashboardShell>
  );
}
