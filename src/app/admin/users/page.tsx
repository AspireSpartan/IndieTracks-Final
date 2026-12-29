import { setUserStatus } from "@/actions/admin";
import { ActionButton } from "@/components/ui/action-button";
import { DataTable, Status } from "@/components/ui/table";
import { prisma } from "@/lib/db";
import { canManage } from "@/lib/permissions";
import { requireAdmin } from "@/lib/session";

export default async function UsersPage() {
  const admin = await requireAdmin();
  const users = await prisma.user.findMany({ orderBy: { createdAt: "desc" }, take: 100 });
  return (
    <DataTable title="Users" columns={["Name", "Email", "Role", "Status", "Actions"]} empty="No users yet.">
      {users.map((user) => (
        <tr key={user.id}>
          <td className="text-white">{user.name}</td>
          <td>{user.email}</td>
          <td><Status value={user.role} /></td>
          <td><Status value={user.status} /></td>
          <td>
            {canManage(admin, user) &&
              (user.status === "ACTIVE" ? (
                <ActionButton action={setUserStatus} values={{ userId: user.id, status: "SUSPENDED" }} danger>
                  Suspend
                </ActionButton>
              ) : (
                <ActionButton action={setUserStatus} values={{ userId: user.id, status: "ACTIVE" }}>
                  Reactivate
                </ActionButton>
              ))}
          </td>
        </tr>
      ))}
    </DataTable>
  );
}
