"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { rowId } from "@/lib/library-rules";
import { requireProducer } from "@/lib/session";
import { deleteFile } from "@/lib/storage";
import { CHECK_FAILED, checkFile, FILE_ERRORS, ownUpload, refuse, UPLOAD_AGAIN } from "@/lib/uploads";

// An album's own cover. It is uploaded like a track cover, with the album's id in place of the track's.

const albumId = z.object({ albumId: rowId });
const newCover = z.object({ coverPath: z.string() });

const CANT_EDIT = "This album can't be edited.";

/** The producer's own album. One an admin removed stays locked. */
const editable = (id: string, producerId: string) =>
  ({ id, producerId, status: { not: "REMOVED" } }) as const;

function refreshPages() {
  revalidatePath("/studio", "layout");
  revalidatePath("/(listener)", "layout");
}

/** Saves the new cover path, or none, and gives back the one it replaced. Null if the album can't be edited. */
function replaceCover(where: ReturnType<typeof editable>, coverPath: string | null) {
  return prisma.$transaction(async (tx) => {
    // This write comes first: it checks the owner and locks the album, so the path read next is the one replaced.
    const { count } = await tx.album.updateMany({ where, data: { updatedAt: new Date() } });
    if (!count) return null;
    const album = await tx.album.findFirst({ where, select: { coverPath: true } });
    await tx.album.update({ where: { id: where.id }, data: { coverPath } });
    return { replaced: album?.coverPath };
  });
}

export async function setAlbumCover(request: { albumId: string; coverPath: string }): Promise<{ error?: string }> {
  const viewer = await requireProducer();
  const target = albumId.safeParse(request);
  if (!target.success) return { error: CANT_EDIT };
  const where = editable(target.data.albumId, viewer.id);
  const album = await prisma.album.findFirst({ where, select: { coverPath: true } });
  if (!album) return { error: CANT_EDIT };

  const parsed = newCover.safeParse(request);
  if (!parsed.success) return { error: UPLOAD_AGAIN };
  const { coverPath } = parsed.data;
  // The current cover sent back is not a new one, so it is neither checked nor ever deleted here.
  if (coverPath === album.coverPath) return {};
  const cover = ownUpload(coverPath, "cover", viewer.id);
  if (cover?.trackId !== where.id) return { error: UPLOAD_AGAIN };
  const checked = await checkFile(cover);
  if (checked === "unread") return { error: CHECK_FAILED };
  if (checked === "bad") return refuse(FILE_ERRORS.cover, [cover]);

  const saved = await replaceCover(where, coverPath);
  // The album was removed or deleted during the check. The new file is left in storage (D-009).
  if (!saved) return { error: CANT_EDIT };
  // Only now that the change is committed. Another request may have saved this same file first.
  if (saved.replaced && saved.replaced !== coverPath) await deleteFile(saved.replaced);
  refreshPages();
  return {};
}

export async function removeAlbumCover(form: FormData): Promise<void> {
  const viewer = await requireProducer();
  const target = albumId.parse(Object.fromEntries(form));
  const saved = await replaceCover(editable(target.albumId, viewer.id), null);
  if (saved?.replaced) await deleteFile(saved.replaced);
  refreshPages();
}
