import "server-only";
import { prisma } from "./db";
import { isAdmin } from "./permissions";
import { getViewer } from "./session";
import { publicTracks } from "./tracks";

const files = { audioPath: true, coverPath: true };

/** The files of a track this request may load, or null. Every route that sends a track's file asks here. */
export async function findPlayableTrack(id: string) {
  return (
    (await prisma.track.findFirst({ where: { id, ...publicTracks }, select: files })) ?? (await findPrivateTrack(id))
  );
}

/** Drafts and removed tracks play only for their owner and for admins. */
async function findPrivateTrack(id: string) {
  const viewer = await getViewer();
  if (!viewer) return null;
  return prisma.track.findFirst({
    where: { id, ...(isAdmin(viewer) ? {} : { producerId: viewer.id }) },
    select: files,
  });
}
