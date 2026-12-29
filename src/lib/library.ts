import "server-only";
import { cache } from "react";
import { prisma } from "./db";
import { getViewer } from "./session";
import { cardFields, publicTracks, toCard, type TrackCardData } from "./tracks";

// The only place that decides which saved tracks and playlists a request may see. A saved track that
// is not public now is filtered out in the query and only counted, so its title and id are never sent.
// Where a function takes a userId, pass the signed-in viewer's own id.

export type TrackList = { tracks: TrackCardData[]; unavailable: number };

export async function getLibraryState(userId: string) {
  const [favorites, playlists] = await Promise.all([
    prisma.favorite.findMany({ where: { userId, track: publicTracks }, select: { trackId: true } }),
    prisma.playlist.findMany({
      where: { ownerId: userId },
      select: { id: true, name: true },
      orderBy: { updatedAt: "desc" },
    }),
  ]);
  return { favoriteIds: favorites.map(({ trackId }) => trackId), playlists };
}

/** Newest first. `take` limits the tracks returned, never the count of unavailable ones. */
export async function getFavorites(userId: string, take?: number): Promise<TrackList> {
  const visible = { userId, track: publicTracks };
  const [rows, total, shown] = await Promise.all([
    prisma.favorite.findMany({
      where: visible,
      select: { track: { select: cardFields } },
      orderBy: { createdAt: "desc" },
      take,
    }),
    prisma.favorite.count({ where: { userId } }),
    prisma.favorite.count({ where: visible }),
  ]);
  return { tracks: rows.map(({ track }) => toCard(track)), unavailable: total - shown };
}

export async function getPlaylists(userId: string) {
  const playlists = await prisma.playlist.findMany({
    where: { ownerId: userId },
    select: { id: true, name: true, isPublic: true, _count: { select: { items: { where: { track: publicTracks } } } } },
    orderBy: { updatedAt: "desc" },
  });
  return playlists.map(({ _count, ...playlist }) => ({ ...playlist, trackCount: _count.items }));
}

/**
 * The playlist if this request may see it, else null: the owner always, anyone else only while it is
 * public and the owner's account is active. Admins get no exception.
 */
export const findPlaylist = cache(async (id: string) => {
  const viewer = await getViewer();
  const found = await prisma.playlist.findFirst({
    where: {
      id,
      OR: [...(viewer ? [{ ownerId: viewer.id }] : []), { isPublic: true, owner: { status: "ACTIVE" } }],
    },
    select: {
      id: true,
      name: true,
      isPublic: true,
      ownerId: true,
      owner: { select: { name: true } },
      items: {
        where: { track: publicTracks },
        select: { track: { select: cardFields } },
        orderBy: [{ position: "asc" }, { addedAt: "asc" }, { trackId: "asc" }],
      },
      _count: { select: { items: true } },
    },
  });
  if (!found) return null;

  const { ownerId, owner, items, _count, ...playlist } = found;
  return {
    ...playlist,
    ownerName: owner.name,
    isOwner: ownerId === viewer?.id,
    tracks: items.map(({ track }) => toCard(track)),
    unavailable: _count.items - items.length,
  };
});
