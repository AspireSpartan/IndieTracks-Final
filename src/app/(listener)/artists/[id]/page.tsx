import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { AlbumCard } from "@/components/albums/album-card";
import { TrackCard } from "@/components/tracks/track-card";
import { Cover } from "@/components/tracks/cover";
import { PageLinks } from "@/components/ui/page-links";
import { getProducerAlbums } from "@/lib/albums";
import { findArtist } from "@/lib/artists";
import { parsePage } from "@/lib/discovery-rules";
import { getTrackPage } from "@/lib/tracks";

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ page?: string | string[] }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const artist = await findArtist((await params).id);
  return { title: artist ? artist.name : "Artist" };
}

// Open to everyone. A hidden profile (not approved, revoked, suspended) is a 404, as are its picture and tracks.
export default async function ArtistPage({ params, searchParams }: Props) {
  await connection(); // Always read current profile and tracks, never a copy saved at build time.
  const artist = await findArtist((await params).id);
  if (!artist) notFound();

  const { page: pageParam } = await searchParams;
  const [albums, { tracks, page, pages }] = await Promise.all([
    getProducerAlbums(artist.producerId),
    getTrackPage({ producerId: artist.producerId }, parsePage(pageParam)),
  ]);

  return (
    <main className="mx-auto w-full max-w-350 p-4 sm:p-8">
      <div className="mb-8 flex flex-col gap-6 sm:flex-row sm:items-start">
        <div className="relative size-40 shrink-0 overflow-hidden rounded-lg shadow-lg">
          <Cover id={artist.id} src={artist.pictureUrl} className="absolute inset-0" />
        </div>
        <div className="min-w-0 wrap-anywhere">
          <h1 className="text-2xl font-semibold">{artist.name}</h1>
          {artist.roles.length > 0 && <p className="mt-1 text-dim">{artist.roles.join(" · ")}</p>}
          {artist.location && <p className="mt-1 text-dim">{artist.location}</p>}
          {artist.bio && <p className="mt-4 max-w-prose whitespace-pre-line wrap-anywhere">{artist.bio}</p>}
          {artist.links.length > 0 && (
            <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-2">
              {artist.links.map((link) => (
                <li key={link.label}>
                  <a
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="text-brand hover:underline"
                  >
                    {link.label}
                    <span className="sr-only"> (opens in a new tab)</span>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {albums.length > 0 && (
        <section className="mb-10">
          <h2 className="mb-4 text-xl font-semibold">Albums</h2>
          <ul className="grid grid-cols-2 gap-4 sm:grid-cols-[repeat(auto-fill,minmax(180px,1fr))]">
            {albums.map((album) => (
              <AlbumCard key={album.id} album={album} heading="h3" />
            ))}
          </ul>
        </section>
      )}

      <section>
        <h2 className="mb-4 text-xl font-semibold">Tracks</h2>
        {tracks.length === 0 ? (
          <p className="rounded-lg bg-surface p-6 text-dim">No tracks yet.</p>
        ) : (
          <ul className="grid grid-cols-2 gap-4 sm:grid-cols-[repeat(auto-fill,minmax(180px,1fr))]">
            {tracks.map((track) => (
              <TrackCard key={track.id} track={track} queue={tracks} />
            ))}
          </ul>
        )}
        <PageLinks page={page} pages={pages} href={(n) => `/artists/${artist.id}?page=${n}`} />
      </section>
    </main>
  );
}
