import { moderateAlbum } from "@/actions/admin";
import { ActionButton } from "@/components/ui/action-button";
import { DataTable, Status } from "@/components/ui/table";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/session";

export default async function AlbumsPage() {
  await requireAdmin();
  const albums = await prisma.album.findMany({
    orderBy: { createdAt: "desc" },
    take: 100,
    include: { _count: { select: { items: true } } },
  });
  return (
    <DataTable title="Albums" columns={["Title", "Artist", "Status", "Tracks", "Actions"]} empty="No albums yet.">
      {albums.map((album) => (
        <tr key={album.id}>
          <td className="text-white">{album.title}</td>
          <td>{album.artist}</td>
          <td><Status value={album.status} /></td>
          <td>{album._count.items}</td>
          <td>
            {album.status === "PUBLISHED" && (
              <ActionButton action={moderateAlbum} values={{ albumId: album.id, change: "remove" }} danger>
                Remove
              </ActionButton>
            )}
            {album.status === "REMOVED" && (
              <ActionButton action={moderateAlbum} values={{ albumId: album.id, change: "restore" }}>
                Restore
              </ActionButton>
            )}
          </td>
        </tr>
      ))}
    </DataTable>
  );
}
