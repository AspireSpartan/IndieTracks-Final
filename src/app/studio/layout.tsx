import { DashboardShell } from "@/components/shell/dashboard-shell";
import { VerifyEmailNotice } from "@/components/auth/verify-email-notice";
import { isAdmin } from "@/lib/permissions";
import { requireViewer } from "@/lib/session";

export default async function StudioLayout({ children }: { children: React.ReactNode }) {
  const viewer = await requireViewer();
  return (
    <DashboardShell area="studio" email={viewer.email}>
      {!viewer.emailVerified && !isAdmin(viewer) && (
        <div className="mb-6">
          <VerifyEmailNotice email={viewer.email} />
        </div>
      )}
      {children}
    </DashboardShell>
  );
}
