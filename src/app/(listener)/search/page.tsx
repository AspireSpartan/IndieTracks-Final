import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { PageLinks } from "@/components/ui/page-links";
import { TrackCard } from "@/components/tracks/track-card";
import { parsePage, parseQuery } from "@/lib/discovery-rules";
import { searchTracks } from "@/lib/search";

export const metadata: Metadata = { title: "Search" };

type Props = {
  searchParams: Promise<{ q?: string | string[]; page?: string | string[] }>;
};

// Open to everyone, like Home. A short or missing query shows a hint and runs no search.
export default async function SearchPage({ searchParams }: Props) {
  await connection(); // Results change as producers publish, so read them on each request.
  const { q, page: pageParam } = await searchParams;
  const query = parseQuery(q);

  if (query.length < 2) {
    return (
      <main className="mx-auto w-full max-w-350 p-4 sm:p-8">
        <h1 className="mb-6 text-2xl font-semibold">Search</h1>
        <p className="rounded-lg bg-surface p-6 text-dim">Type at least 2 characters to search.</p>
      </main>
    );
  }

  const { tracks, total, page, pages } = await searchTracks(query, parsePage(pageParam));
  const href = (n: number) => `/search?q=${encodeURIComponent(query)}&page=${n}`;

  return (
    <main className="mx-auto w-full max-w-350 p-4 sm:p-8">
      <h1 className="mb-2 text-2xl font-semibold">{`Results for "${query}"`}</h1>
      {total === 0 ? (
        <p className="rounded-lg bg-surface p-6 text-dim">
          {`No results for "${query}".`} <Link href="/genres" className="text-brand underline">Browse genres</Link>
        </p>
      ) : (
        <>
          <p className="mb-6 text-dim">{total === 1 ? "1 track" : `${total} tracks`}</p>
          <ul className="grid grid-cols-2 gap-4 sm:grid-cols-[repeat(auto-fill,minmax(180px,1fr))]">
            {tracks.map((track) => (
              <TrackCard key={track.id} track={track} queue={tracks} heading="h2" />
            ))}
          </ul>
          <PageLinks page={page} pages={pages} href={href} />
        </>
      )}
    </main>
  );
}
