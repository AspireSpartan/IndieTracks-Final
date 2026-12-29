import { changeTrack } from "@/actions/admin";
import { ActionButton } from "@/components/ui/action-button";
import { DataTable, Status } from "@/components/ui/table";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/session";

export default async function TracksPage() {
  await requireAdmin();
  const tracks = await prisma.track.findMany({ orderBy: { createdAt: "desc" }, take: 100 });
  return (
    <DataTable title="Tracks" columns={["Title", "Artist", "Status", "Featured", "Actions"]} empty="No tracks yet.">
      {tracks.map((track) => (
        <tr key={track.id}>
          <td className="text-white">{track.title}</td>
          <td>{track.artist}</td>
          <td><Status value={track.status} /></td>
          <td>{track.isFeatured ? "Yes" : "No"}</td>
          <td>
            <div className="flex gap-2">
              {track.status === "PUBLISHED" && (
                <>
                  <ActionButton action={changeTrack} values={{ trackId: track.id, change: track.isFeatured ? "unfeature" : "feature" }}>
                    {track.isFeatured ? "Unfeature" : "Feature"}
                  </ActionButton>
                  <ActionButton action={changeTrack} values={{ trackId: track.id, change: "remove" }} danger>
                    Remove
                  </ActionButton>
                </>
              )}
              {track.status === "REMOVED" && (
                <ActionButton action={changeTrack} values={{ trackId: track.id, change: "restore" }}>
                  Restore
                </ActionButton>
              )}
            </div>
          </td>
        </tr>
      ))}
    </DataTable>
  );
}
