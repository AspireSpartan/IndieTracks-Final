import type { Metadata } from "next";
import { connection } from "next/server";
import { AlbumCard } from "@/components/albums/album-card";
import { PageLinks } from "@/components/ui/page-links";
import { getAlbumPage } from "@/lib/albums";
import { parsePage } from "@/lib/discovery-rules";

export const metadata: Metadata = { title: "Albums" };

type Props = { searchParams: Promise<{ page?: string | string[] }> };

// Open to everyone. Newest albums first.
export default async function AlbumsPage({ searchParams }: Props) {
  await connection(); // Albums change as producers publish, so read them on each request.
  const { page: pageParam } = await searchParams;
  const { albums, page, pages } = await getAlbumPage(parsePage(pageParam));

  return (
    <main className="mx-auto w-full max-w-350 p-4 sm:p-8">
      <h1 className="mb-6 text-2xl font-semibold">Albums</h1>
      {albums.length === 0 ? (
        <p className="rounded-lg bg-surface p-6 text-dim">No albums yet.</p>
      ) : (
        <ul className="grid grid-cols-2 gap-4 sm:grid-cols-[repeat(auto-fill,minmax(180px,1fr))]">
          {albums.map((album) => (
            <AlbumCard key={album.id} album={album} />
          ))}
        </ul>
      )}
      <PageLinks page={page} pages={pages} href={(n) => `/albums?page=${n}`} />
    </main>
  );
}
