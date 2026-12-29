import { decideProducer } from "@/actions/admin";
import { ActionButton } from "@/components/ui/action-button";
import { DataTable, Status } from "@/components/ui/table";
import { prisma } from "@/lib/db";
import { canManage } from "@/lib/permissions";
import { requireAdmin } from "@/lib/session";

export default async function ProducersPage() {
  const admin = await requireAdmin();
  // Enum order puts PENDING first, so applications to review are at the top.
  const profiles = await prisma.producerProfile.findMany({
    include: { user: true },
    orderBy: [{ status: "asc" }, { createdAt: "asc" }],
    take: 100,
  });
  return (
    <DataTable title="Producers" columns={["Artist", "Email", "Status", "Applied", "Actions"]} empty="No producer applications yet.">
      {profiles.map(({ id, userId, user, artistName, status, createdAt }) => (
        <tr key={id}>
          <td className="text-white">{artistName}</td>
          <td>{user.email}</td>
          <td><Status value={status} /></td>
          <td>{createdAt.toLocaleDateString("en")}</td>
          <td>
            {canManage(admin, user) && (
              <div className="flex gap-2">
                {status !== "APPROVED" && (
                  <ActionButton action={decideProducer} values={{ userId, decision: "APPROVED" }}>
                    Approve
                  </ActionButton>
                )}
                {status !== "REJECTED" && (
                  <ActionButton action={decideProducer} values={{ userId, decision: "REJECTED" }} danger>
                    {status === "APPROVED" ? "Revoke" : "Reject"}
                  </ActionButton>
                )}
              </div>
            )}
          </td>
        </tr>
      ))}
    </DataTable>
  );
}
