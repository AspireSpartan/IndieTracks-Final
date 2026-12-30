import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { genreSlug } from "@/lib/discovery-rules";
import { getGenreCounts } from "@/lib/genres";

export const metadata: Metadata = { title: "Genres" };

// Open to everyone. Every genre is listed, including ones with no public tracks yet.
export default async function GenresPage() {
  await connection(); // Counts change as producers publish, so read them on each request.
  const genres = await getGenreCounts();

  return (
    <main className="mx-auto w-full max-w-350 p-4 sm:p-8">
      <h1 className="mb-6 text-2xl font-semibold">Genres</h1>
      <ul className="grid grid-cols-2 gap-4 sm:grid-cols-[repeat(auto-fill,minmax(180px,1fr))]">
        {genres.map((genre) => (
          <li key={genre.id}>
            <Link
              href={`/genres/${genreSlug(genre.name)}`}
              className="block rounded-lg bg-surface p-4 shadow-lg transition-transform hover:-translate-y-1 hover:text-brand"
            >
              <span className="block truncate font-semibold">{genre.name}</span>
              <span className="mt-1 block text-sm text-dim">{genre.count === 1 ? "1 track" : `${genre.count} tracks`}</span>
            </Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
