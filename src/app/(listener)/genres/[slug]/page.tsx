import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { PageLinks } from "@/components/ui/page-links";
import { TrackCard } from "@/components/tracks/track-card";
import { parsePage } from "@/lib/discovery-rules";
import { findGenre } from "@/lib/genres";
import { getTrackPage } from "@/lib/tracks";

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ page?: string | string[] }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const genre = await findGenre((await params).slug);
  return { title: genre ? genre.name : "Genre" };
}

// Open to everyone, like Home. An unknown slug is a 404.
export default async function GenrePage({ params, searchParams }: Props) {
  await connection(); // Always read current tracks, never a copy saved at build time.
  const { slug } = await params;
  const genre = await findGenre(slug);
  if (!genre) notFound();

  const { page: pageParam } = await searchParams;
  const { tracks, page, pages } = await getTrackPage({ genres: { some: { id: genre.id } } }, parsePage(pageParam));

  return (
    <main className="mx-auto w-full max-w-350 p-4 sm:p-8">
      <Link href="/genres" className="text-dim hover:text-white">
        All genres
      </Link>
      <h1 className="mb-6 mt-2 text-2xl font-semibold">{genre.name}</h1>
      {tracks.length === 0 ? (
        <p className="rounded-lg bg-surface p-6 text-dim">No tracks in this genre yet.</p>
      ) : (
        <ul className="grid grid-cols-2 gap-4 sm:grid-cols-[repeat(auto-fill,minmax(180px,1fr))]">
          {tracks.map((track) => (
            <TrackCard key={track.id} track={track} queue={tracks} heading="h2" />
          ))}
        </ul>
      )}
      <PageLinks page={page} pages={pages} href={(n) => `/genres/${slug}?page=${n}`} />
    </main>
  );
}
