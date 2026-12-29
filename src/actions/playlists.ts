"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { MAX_NAME, MAX_PLAYLIST_TRACKS, MAX_PLAYLISTS, rowId } from "@/lib/library-rules";
import { requireViewer } from "@/lib/session";
import { publicTracks } from "@/lib/tracks";

// Every write names the owner in its filter, so a request for someone else's playlist matches nothing.
// Admins get no exception.

const name = z.string().trim().min(1).max(MAX_NAME);
const newPlaylist = z.object({ name });
const rename = z.object({ playlistId: rowId, name });
const addition = z.object({ playlistId: rowId, trackId: rowId });
const playlistChange = z.object({ playlistId: rowId, change: z.enum(["share", "unshare", "delete"]) });
const itemChange = z.object({ playlistId: rowId, trackId: rowId, change: z.enum(["up", "down", "remove"]) });

const BAD_NAME = `Enter a name of 1 to ${MAX_NAME} characters.`;
const NO_PLAYLIST = "This playlist is not available.";
const NO_TRACK = "This track is not available.";
const ALREADY_ADDED = "This track is already in the playlist.";
const TOO_MANY_PLAYLISTS = `You can have up to ${MAX_PLAYLISTS} playlists.`;
const PLAYLIST_FULL = `A playlist can hold up to ${MAX_PLAYLIST_TRACKS} tracks.`;

function refreshPages() {
  revalidatePath("/(listener)", "layout");
}

/**
 * Checks the owner and locks the playlist's row until the transaction ends. Two requests for one
 * playlist then take turns, so they can't add a track twice, share a position or pass the limit.
 */
async function lockOwnPlaylist(tx: Prisma.TransactionClient, id: string, ownerId: string) {
  const { count } = await tx.playlist.updateMany({ where: { id, ownerId }, data: { updatedAt: new Date() } });
  return count > 0;
}

export async function createPlaylist(request: { name: string }): Promise<{ error?: string; id?: string }> {
  const viewer = await requireViewer();
  const parsed = newPlaylist.safeParse(request);
  if (!parsed.success) return { error: BAD_NAME };

  const made = await prisma.$transaction(async (tx) => {
    // There may be no playlist row to lock, so lock the user's: two requests can't both count 99.
    await tx.$queryRaw`SELECT 1 FROM "User" WHERE "id" = ${viewer.id} FOR NO KEY UPDATE`;
    if ((await tx.playlist.count({ where: { ownerId: viewer.id } })) >= MAX_PLAYLISTS) return null;
    return tx.playlist.create({ data: { name: parsed.data.name, ownerId: viewer.id }, select: { id: true } });
  });
  if (!made) return { error: TOO_MANY_PLAYLISTS };

  refreshPages();
  return { id: made.id };
}

export async function renamePlaylist(request: { playlistId: string; name: string }): Promise<{ error?: string }> {
  const viewer = await requireViewer();
  const parsed = rename.safeParse(request);
  if (!parsed.success) return { error: parsed.error.issues[0].path[0] === "name" ? BAD_NAME : NO_PLAYLIST };

  const { count } = await prisma.playlist.updateMany({
    where: { id: parsed.data.playlistId, ownerId: viewer.id },
    data: { name: parsed.data.name },
  });
  if (!count) return { error: NO_PLAYLIST };

  refreshPages();
  return {};
}

/** Adds a public track to the end of the viewer's own playlist. */
export async function addToPlaylist(request: { playlistId: string; trackId: string }): Promise<{ error?: string }> {
  const viewer = await requireViewer();
  const parsed = addition.safeParse(request);
  if (!parsed.success) return { error: parsed.error.issues[0].path[0] === "trackId" ? NO_TRACK : NO_PLAYLIST };
  const { playlistId, trackId } = parsed.data;

  let refused: string | null;
  try {
    refused = await prisma.$transaction(async (tx) => {
      if (!(await lockOwnPlaylist(tx, playlistId, viewer.id))) return NO_PLAYLIST;
      const track = await tx.track.findFirst({ where: { id: trackId, ...publicTracks }, select: { id: true } });
      if (!track) return NO_TRACK;
      if (await tx.playlistItem.findFirst({ where: { playlistId, trackId }, select: { trackId: true } })) {
        return ALREADY_ADDED;
      }
      if ((await tx.playlistItem.count({ where: { playlistId } })) >= MAX_PLAYLIST_TRACKS) return PLAYLIST_FULL;
      const last = await tx.playlistItem.findFirst({
        where: { playlistId },
        select: { position: true },
        orderBy: { position: "desc" },
      });
      await tx.playlistItem.create({ data: { playlistId, trackId, position: (last?.position ?? 0) + 1 } });
      return null;
    });
  } catch (error) {
    // The track was deleted after the check above.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003") return { error: NO_TRACK };
    throw error;
  }
  if (refused) return { error: refused };

  refreshPages();
  return {};
}

/** Shares, stops sharing or deletes the viewer's own playlist. */
export async function changePlaylist(form: FormData): Promise<void> {
  const viewer = await requireViewer();
  const { playlistId, change } = playlistChange.parse(Object.fromEntries(form));
  const own = { id: playlistId, ownerId: viewer.id };

  if (change === "delete") await prisma.playlist.deleteMany({ where: own });
  else await prisma.playlist.updateMany({ where: own, data: { isPublic: change === "share" } });

  refreshPages();
  // The deleted playlist's page is gone.
  if (change === "delete") redirect("/library/playlists");
}

/**
 * Moves a track one place or takes it out of the viewer's own playlist. A track that is not public
 * now is not on the page, so it is never moved or removed: it comes back where it was.
 */
export async function changePlaylistTrack(form: FormData): Promise<void> {
  const viewer = await requireViewer();
  const { playlistId, trackId, change } = itemChange.parse(Object.fromEntries(form));
  const shown = { playlistId, track: publicTracks };

  await prisma.$transaction(async (tx) => {
    if (!(await lockOwnPlaylist(tx, playlistId, viewer.id))) return;
    if (change === "remove") {
      await tx.playlistItem.deleteMany({ where: { ...shown, trackId } });
      return;
    }

    const item = await tx.playlistItem.findFirst({ where: { ...shown, trackId }, select: { position: true } });
    if (!item) return;
    // The next track the owner can see on that side. Hidden ones between them keep their places.
    const other = await tx.playlistItem.findFirst({
      where: { ...shown, position: change === "up" ? { lt: item.position } : { gt: item.position } },
      select: { trackId: true, position: true },
      orderBy: { position: change === "up" ? "desc" : "asc" },
    });
    if (!other) return;
    await tx.playlistItem.updateMany({ where: { playlistId, trackId }, data: { position: other.position } });
    await tx.playlistItem.updateMany({ where: { playlistId, trackId: other.trackId }, data: { position: item.position } });
  });

  refreshPages();
}
