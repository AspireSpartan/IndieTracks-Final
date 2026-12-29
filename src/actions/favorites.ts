"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { rowId } from "@/lib/library-rules";
import { requireViewer } from "@/lib/session";
import { publicTracks } from "@/lib/tracks";

const change = z.object({ trackId: rowId, favorite: z.boolean() });

const NOT_AVAILABLE = "This track is not available.";

/** Saves a track to the viewer's favorites, or takes it out. Doing either one twice is fine. */
export async function setFavorite(request: { trackId: string; favorite: boolean }): Promise<{ error?: string }> {
  const viewer = await requireViewer();
  const parsed = change.safeParse(request);
  if (!parsed.success) return { error: NOT_AVAILABLE };
  const { trackId, favorite } = parsed.data;

  if (favorite) {
    const track = await prisma.track.findFirst({ where: { id: trackId, ...publicTracks }, select: { id: true } });
    if (!track) return { error: NOT_AVAILABLE };
    try {
      await prisma.favorite.createMany({ data: [{ userId: viewer.id, trackId }], skipDuplicates: true });
    } catch (error) {
      // The track was deleted after the check above.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003") {
        return { error: NOT_AVAILABLE };
      }
      throw error;
    }
  } else {
    // A track that is no longer public can still be taken out.
    await prisma.favorite.deleteMany({ where: { userId: viewer.id, trackId } });
  }

  revalidatePath("/(listener)", "layout");
  return {};
}
