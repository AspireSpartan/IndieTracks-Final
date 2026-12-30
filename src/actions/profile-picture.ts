"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { canUpload, VERIFY_FIRST } from "@/lib/permissions";
import { requireProducer } from "@/lib/session";
import { deleteFile } from "@/lib/storage";
import { CHECK_FAILED, checkFile, FILE_ERRORS, ownUpload, refuse, UPLOAD_AGAIN } from "@/lib/uploads";

// The producer's own profile picture. It is uploaded like a track cover, with the profile's id in place of the track's.

const newPicture = z.object({ coverPath: z.string() });

function refreshPages() {
  revalidatePath("/studio", "layout");
  revalidatePath("/(listener)", "layout");
}

/** Saves the new picture path, or none, and gives back the one it replaced. */
function replacePicture(userId: string, picturePath: string | null) {
  const where = { userId };
  return prisma.$transaction(async (tx) => {
    // This write comes first: it locks the profile, so the path read next is the one replaced.
    await tx.producerProfile.update({ where, data: { updatedAt: new Date() } });
    const profile = await tx.producerProfile.findUnique({ where, select: { picturePath: true } });
    await tx.producerProfile.update({ where, data: { picturePath } });
    return profile?.picturePath;
  });
}

export async function setProfilePicture(request: { coverPath: string }): Promise<{ error?: string }> {
  const viewer = await requireProducer();
  if (!canUpload(viewer)) return { error: VERIFY_FIRST };
  const parsed = newPicture.safeParse(request);
  if (!parsed.success) return { error: UPLOAD_AGAIN };
  const { coverPath } = parsed.data;
  const profile = viewer.producerProfile!;
  // The current picture sent back is not a new one, so it is neither checked nor ever deleted here.
  if (coverPath === profile.picturePath) return {};
  const picture = ownUpload(coverPath, "cover", viewer.id);
  if (picture?.trackId !== profile.id) return { error: UPLOAD_AGAIN };
  const checked = await checkFile(picture);
  if (checked === "unread") return { error: CHECK_FAILED };
  if (checked === "bad") return refuse(FILE_ERRORS.cover, [picture]);

  const replaced = await replacePicture(viewer.id, coverPath);
  // Only now that the change is committed. Another request may have saved this same file first.
  if (replaced && replaced !== coverPath) await deleteFile(replaced);
  refreshPages();
  return {};
}

/** Removing needs no verified email: it publishes nothing. */
export async function removeProfilePicture(): Promise<void> {
  const viewer = await requireProducer();
  const replaced = await replacePicture(viewer.id, null);
  if (replaced) await deleteFile(replaced);
  refreshPages();
}
