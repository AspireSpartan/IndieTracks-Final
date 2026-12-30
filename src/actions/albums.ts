"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { MAX_ALBUM_TITLE, MAX_ALBUM_TRACKS, MAX_ALBUMS } from "@/lib/album-rules";
import { prisma } from "@/lib/db";
import { rowId } from "@/lib/library-rules";
import { canUpload } from "@/lib/permissions";
import { requireProducer } from "@/lib/session";
import { deleteFile } from "@/lib/storage";

// Every write names the producer in its filter, so a request for someone else's album matches nothing.
// Nothing here writes to a track: a track's `updatedAt` orders Featured on Home.

const title = z.string().trim().min(1).max(MAX_ALBUM_TITLE);
const newAlbum = z.object({ title });
const rename = z.object({ albumId: rowId, title });
const albumChange = z.object({ albumId: rowId, change: z.enum(["publish", "unpublish", "delete"]) });
const trackChange = z.object({ albumId: rowId, trackId: rowId, change: z.enum(["add", "up", "down", "remove"]) });

const BAD_TITLE = `Enter a title of 1 to ${MAX_ALBUM_TITLE} characters.`;
const CANT_EDIT = "This album can't be edited.";
const TOO_MANY_ALBUMS = `You can have up to ${MAX_ALBUMS} albums.`;

// Thrown inside the publish transaction to roll it back.
class NoPublishedTrack extends Error {}

function refreshPages() {
  revalidatePath("/studio", "layout");
  revalidatePath("/(listener)", "layout");
}

export async function createAlbum(request: { title: string }): Promise<{ error?: string; id?: string }> {
  const viewer = await requireProducer();
  const parsed = newAlbum.safeParse(request);
  if (!parsed.success) return { error: BAD_TITLE };

  const made = await prisma.$transaction(async (tx) => {
    // There may be no album row to lock, so lock the user's: two requests can't both count 99.
    await tx.$queryRaw`SELECT 1 FROM "User" WHERE "id" = ${viewer.id} FOR NO KEY UPDATE`;
    if ((await tx.album.count({ where: { producerId: viewer.id } })) >= MAX_ALBUMS) return null;
    return tx.album.create({
      data: { title: parsed.data.title, artist: viewer.producerProfile!.artistName, producerId: viewer.id },
      select: { id: true },
    });
  });
  if (!made) return { error: TOO_MANY_ALBUMS };

  refreshPages();
  return { id: made.id };
}

export async function renameAlbum(request: { albumId: string; title: string }): Promise<{ error?: string }> {
  const viewer = await requireProducer();
  const parsed = rename.safeParse(request);
  if (!parsed.success) return { error: parsed.error.issues[0].path[0] === "title" ? BAD_TITLE : CANT_EDIT };

  // An album an admin removed stays locked.
  const { count } = await prisma.album.updateMany({
    where: { id: parsed.data.albumId, producerId: viewer.id, status: { not: "REMOVED" } },
    data: { title: parsed.data.title },
  });
  if (!count) return { error: CANT_EDIT };

  refreshPages();
  return {};
}

/** Publishes, unpublishes or deletes the producer's own album. Its tracks stay as they are. */
export async function changeAlbum(form: FormData): Promise<void> {
  const viewer = await requireProducer();
  const { albumId, change } = albumChange.parse(Object.fromEntries(form));
  const own = { id: albumId, producerId: viewer.id };

  // Like a change that no longer applies: the draft stays a draft, and the refresh shows it.
  if (change === "publish" && !canUpload(viewer)) {
    refreshPages();
    return;
  }

  // Each change names the one status it starts from, so a removed album is never touched.
  // A change that no longer applies matches no row, and the refresh shows where the album is now.
  let deleted = false;
  if (change === "publish") {
    try {
      await prisma.$transaction(async (tx) => {
        const { count } = await tx.album.updateMany({
          where: { ...own, status: "DRAFT" },
          data: { status: "PUBLISHED" },
        });
        // Counted after the update, which holds the row, so the last track can't be taken off in between.
        const published = { albumId, track: { status: "PUBLISHED" } } as const;
        if (count && !(await tx.albumItem.count({ where: published }))) throw new NoPublishedTrack();
      });
    } catch (error) {
      // The draft stays a draft.
      if (!(error instanceof NoPublishedTrack)) throw error;
    }
  } else if (change === "unpublish") {
    await prisma.album.updateMany({ where: { ...own, status: "PUBLISHED" }, data: { status: "DRAFT" } });
  } else {
    const gone = await prisma.$transaction(async (tx) => {
      const where = { ...own, status: "DRAFT" } as const;
      // This write comes first: it locks the draft, so no new cover can be saved after the path is read.
      const { count } = await tx.album.updateMany({ where, data: { updatedAt: new Date() } });
      if (!count) return null;
      const album = await tx.album.findFirst({ where, select: { coverPath: true } });
      await tx.album.deleteMany({ where });
      return album;
    });
    // The album's own cover goes only once the row is gone. The tracks keep their files.
    if (gone?.coverPath) await deleteFile(gone.coverPath);
    deleted = !!gone;
  }

  refreshPages();
  // The deleted album's page is gone.
  if (deleted) redirect("/studio/albums");
}

/** Adds a track to the producer's own album, moves it one place or takes it off. */
export async function changeAlbumTrack(form: FormData): Promise<void> {
  const viewer = await requireProducer();
  const { albumId, trackId, change } = trackChange.parse(Object.fromEntries(form));
  // A removed track stays where it is, for the producer too.
  const movable = { albumId, track: { status: { not: "REMOVED" } } } as const;

  try {
    await prisma.$transaction(async (tx) => {
      // This write comes first: it checks the owner and locks the album until the transaction ends,
      // so two requests for one album can't share a position or pass the limit.
      const { count } = await tx.album.updateMany({
        where: { id: albumId, producerId: viewer.id, status: { not: "REMOVED" } },
        data: { updatedAt: new Date() },
      });
      if (!count) return;

      if (change === "add") {
        const own = { id: trackId, producerId: viewer.id, status: { not: "REMOVED" } } as const;
        if (!(await tx.track.findFirst({ where: own, select: { id: true } }))) return;
        if ((await tx.albumItem.count({ where: { albumId } })) >= MAX_ALBUM_TRACKS) return;
        const last = await tx.albumItem.findFirst({
          where: { albumId },
          select: { position: true },
          orderBy: { position: "desc" },
        });
        // The track is the table's key, so one that is on any album, this one included, stays there.
        await tx.albumItem.createMany({
          data: [{ albumId, trackId, position: (last?.position ?? 0) + 1 }],
          skipDuplicates: true,
        });
        return;
      }
      if (change === "remove") {
        await tx.albumItem.deleteMany({ where: { ...movable, trackId } });
        return;
      }

      const item = await tx.albumItem.findFirst({ where: { ...movable, trackId }, select: { position: true } });
      if (!item) return;
      // The next track on that side that can move. Removed ones between them keep their places.
      const other = await tx.albumItem.findFirst({
        where: { ...movable, position: change === "up" ? { lt: item.position } : { gt: item.position } },
        select: { trackId: true, position: true },
        orderBy: { position: change === "up" ? "desc" : "asc" },
      });
      if (!other) return;
      await tx.albumItem.updateMany({ where: { albumId, trackId }, data: { position: other.position } });
      await tx.albumItem.updateMany({ where: { albumId, trackId: other.trackId }, data: { position: item.position } });
    });
  } catch (error) {
    // The track was deleted after the check above: there is nothing left to add.
    if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003")) throw error;
  }

  refreshPages();
}
