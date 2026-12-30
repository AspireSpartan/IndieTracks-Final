import "server-only";
import { cache } from "react";
import type { Prisma } from "@/generated/prisma/client";
import { albumCover } from "./cover-url";
import { prisma } from "./db";
import { cardFields, PAGE_SIZE, publicTracks, toCard, type TrackCardData } from "./tracks";

/** What the public may see: published albums from active, approved producers, with at least one public track. */
export const publicAlbums = {
  status: "PUBLISHED",
  producer: publicTracks.producer,
  items: { some: { track: publicTracks } },
} satisfies Prisma.AlbumWhereInput;

/** What an album card gets. The browser sees a cover address, never a storage path. */
export type AlbumCardData = { id: string; title: string; artist: string; artistId: string | null; trackCount: number; coverUrl: string | null };

// An album shows its public tracks only, in the producer's order. Drafts stay on it, unseen.
const publicItems = {
  where: { track: publicTracks },
  orderBy: [{ position: "asc" }, { trackId: "asc" }],
} satisfies Prisma.AlbumItemFindManyArgs;

// The fields an album card needs. Shared by every list of albums, so they all read the same way.
const albumCardSelect = {
  id: true,
  title: true,
  artist: true,
  coverPath: true,
  producer: { select: { producerProfile: { select: { id: true } } } },
  items: { ...publicItems, select: { track: { select: { id: true, coverPath: true } } } },
} satisfies Prisma.AlbumSelect;

function toAlbumCard({ items, coverPath, producer, ...album }: Prisma.AlbumGetPayload<{ select: typeof albumCardSelect }>): AlbumCardData {
  return {
    ...album,
    artistId: producer.producerProfile?.id ?? null,
    trackCount: items.length,
    coverUrl: albumCover({ id: album.id, coverPath }, items.map(({ track }) => track)),
  };
}

/** One page of public albums, newest first. A page past the end gives the last page. */
export async function getAlbumPage(page: number) {
  const total = await prisma.album.count({ where: publicAlbums });
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const current = Math.min(page, pages);
  const rows = await prisma.album.findMany({
    where: publicAlbums,
    select: albumCardSelect,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: (current - 1) * PAGE_SIZE,
    take: PAGE_SIZE,
  });
  return { albums: rows.map(toAlbumCard), total, page: current, pages };
}

/** All of one producer's public albums, newest first. `producerId` is the producer's user id. */
export async function getProducerAlbums(producerId: string): Promise<AlbumCardData[]> {
  const rows = await prisma.album.findMany({
    where: { ...publicAlbums, producerId },
    select: albumCardSelect,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  return rows.map(toAlbumCard);
}

/** The album if the public may see it, else null. Its owner and admins get no exception here. */
export const findAlbum = cache(async (id: string) => {
  const found = await prisma.album.findFirst({
    where: { id, ...publicAlbums },
    select: {
      id: true,
      title: true,
      artist: true,
      coverPath: true,
      producer: { select: { producerProfile: { select: { id: true } } } },
      items: { ...publicItems, select: { track: { select: cardFields } } },
    },
  });
  if (!found) return null;

  const { items, coverPath, producer, ...album } = found;
  const tracks: TrackCardData[] = items.map(({ track }) => toCard(track));
  const own = { id: album.id, coverPath };
  return {
    ...album,
    artistId: producer.producerProfile?.id ?? null,
    coverUrl: albumCover(own, items.map(({ track }) => track)),
    tracks,
  };
});
