import { clearProfile, decideProducer } from "@/actions/admin";
import { ArtistLink } from "@/components/artists/artist-link";
import { ActionButton } from "@/components/ui/action-button";
import { DataTable, Status } from "@/components/ui/table";
import { prisma } from "@/lib/db";
import { canManage } from "@/lib/permissions";
import { LINKS } from "@/lib/profile-rules";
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
      {profiles.map((profile) => {
        const { id, userId, user, artistName, status, createdAt, bio, city, country, picturePath, roles } = profile;
        // The same rule as the artist page: a hidden profile has no page to link to.
        const isPublic = status === "APPROVED" && user.status === "ACTIVE";
        const filled = [bio, city, country, picturePath, ...LINKS.map(({ name }) => profile[name])];
        const canClear = roles.length > 0 || filled.some(Boolean);
        return (
          <tr key={id}>
            <td className="text-white">
              <ArtistLink id={isPublic ? id : null} name={artistName} />
            </td>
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
                  {canClear && (
                    <ActionButton
                      action={clearProfile}
                      values={{ userId }}
                      danger
                      confirm="Clear this profile? It removes the picture, bio, location, roles and links. Tracks stay up."
                    >
                      Clear profile
                    </ActionButton>
                  )}
                </div>
              )}
            </td>
          </tr>
        );
      })}
    </DataTable>
  );
}
