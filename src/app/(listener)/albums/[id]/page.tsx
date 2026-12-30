import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { ArtistLink } from "@/components/artists/artist-link";
import { trackCountText } from "@/components/albums/album-card";
import { TrackList } from "@/components/library/track-list";
import { Cover } from "@/components/tracks/cover";
import { findAlbum } from "@/lib/albums";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const album = await findAlbum((await params).id);
  return { title: album ? album.title : "Album" };
}

// Open to everyone. An album with no public track is a 404, as is a removed or draft one.
export default async function AlbumPage({ params }: Props) {
  await connection(); // Always read current tracks, never a copy saved at build time.
  const album = await findAlbum((await params).id);
  if (!album) notFound();

  return (
    <main className="mx-auto w-full max-w-350 p-4 sm:p-8">
      <Link href="/albums" className="text-dim hover:text-white">
        All albums
      </Link>
      <div className="mb-6 mt-2 flex flex-col gap-6 sm:flex-row sm:items-end">
        <div className="relative size-40 shrink-0 overflow-hidden rounded-lg shadow-lg">
          <Cover id={album.id} src={album.coverUrl} className="absolute inset-0" />
        </div>
        <div className="wrap-anywhere">
          <h1 className="text-2xl font-semibold">{album.title}</h1>
          <p className="mt-1 text-dim">
            By <ArtistLink id={album.artistId} name={album.artist} /> · {trackCountText(album.tracks.length)}
          </p>
        </div>
      </div>
      <TrackList ranked tracks={album.tracks} unavailable={0} empty="No tracks yet." />
    </main>
  );
}
