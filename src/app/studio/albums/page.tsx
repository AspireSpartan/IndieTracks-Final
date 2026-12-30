import type { Metadata } from "next";
import Link from "next/link";
import { AlbumTitleForm } from "@/components/albums/album-title-form";
import { Button } from "@/components/ui/button";
import { DataTable, Status } from "@/components/ui/table";
import { prisma } from "@/lib/db";
import { requireProducer } from "@/lib/session";

export const metadata: Metadata = { title: "My albums" };

export default async function StudioAlbumsPage() {
  const viewer = await requireProducer();
  const albums = await prisma.album.findMany({
    where: { producerId: viewer.id },
    orderBy: { createdAt: "desc" },
    include: { items: { select: { track: { select: { status: true } } } } },
  });

  return (
    <div className="space-y-6">
      <section className="rounded-lg bg-surface p-6 shadow-md">
        <h2 className="mb-4 text-lg font-semibold text-white">New album</h2>
        <AlbumTitleForm />
      </section>

      <DataTable title="My albums" columns={["Title", "Status", "Tracks", "Actions"]} empty="You have no albums yet.">
        {albums.map((album) => {
          const published = album.items.filter((item) => item.track.status === "PUBLISHED").length;
          return (
            <tr key={album.id}>
              <td className="text-white">{album.title}</td>
              <td>
                <Status value={album.status} />
              </td>
              <td>{`${published} of ${album.items.length} published`}</td>
              <td>
                {album.status === "REMOVED" ? (
                  <span className="text-dim">Removed by an admin</span>
                ) : (
                  <Button asChild size="sm" variant="secondary">
                    <Link href={`/studio/albums/${album.id}`} aria-label={`Edit ${album.title}`}>
                      Edit
                    </Link>
                  </Button>
                )}
              </td>
            </tr>
          );
        })}
      </DataTable>
    </div>
  );
}
