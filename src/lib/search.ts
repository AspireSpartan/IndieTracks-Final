import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { literalContains, searchWords } from "@/lib/discovery-rules";
import { getTrackPage } from "@/lib/tracks";

/** Public tracks where every word matches a title, artist, label or genre name. Different words may match different fields. */
export async function searchTracks(query: string, page: number) {
  const words = searchWords(query);
  // No words means no search at all, never "every track".
  if (words.length === 0) return { tracks: [], total: 0, page: 1, pages: 1 };

  const AND = words.map((word): Prisma.TrackWhereInput => {
    const contains = { contains: literalContains(word), mode: "insensitive" as const };
    return {
      OR: [{ title: contains }, { artist: contains }, { label: contains }, { genres: { some: { name: contains } } }],
    };
  });
  return getTrackPage({ AND }, page);
}
