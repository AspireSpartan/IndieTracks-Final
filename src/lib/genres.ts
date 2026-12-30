import "server-only";
import { cache } from "react";
import { prisma } from "@/lib/db";
import { genreSlug } from "@/lib/discovery-rules";
import { publicTracks } from "@/lib/tracks";

// "Other" last, the rest in name order.
function byName<T extends { name: string }>(genres: T[]): T[] {
  return genres.sort((a, b) => {
    if (a.name === "Other") return 1;
    if (b.name === "Other") return -1;
    return a.name.localeCompare(b.name, "en");
  });
}

/** Every genre in name order, with "Other" last, for the producer's genre picker. */
export async function getGenres() {
  const genres = await prisma.genre.findMany({ select: { id: true, name: true } });
  return byName(genres);
}

/** Every genre with how many public tracks it has. Zeros stay in the list. */
export const getGenreCounts = cache(async () => {
  const genres = await prisma.genre.findMany({
    select: { id: true, name: true, _count: { select: { tracks: { where: publicTracks } } } },
  });
  return byName(genres.map(({ _count, ...genre }) => ({ ...genre, count: _count.tracks })));
});

/** The genre whose slug matches, or null. */
export const findGenre = cache(async (slug: string) => {
  const genres = await getGenres();
  return genres.find((genre) => genreSlug(genre.name) === slug) ?? null;
});
