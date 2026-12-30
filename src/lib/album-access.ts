import "server-only";
import { publicAlbums } from "./albums";
import { prisma } from "./db";
import { isAdmin } from "./permissions";
import { getViewer } from "./session";

const cover = { coverPath: true };

/** The file of the album's own cover, if this request may load it, else null. */
export async function findAlbumCover(id: string): Promise<string | null> {
  const album =
    (await prisma.album.findFirst({ where: { id, ...publicAlbums }, select: cover })) ?? (await findPrivateAlbum(id));
  return album?.coverPath ?? null;
}

/** A hidden album's cover shows only to its owner and to admins. */
async function findPrivateAlbum(id: string) {
  const viewer = await getViewer();
  if (!viewer) return null;
  return prisma.album.findFirst({
    where: { id, ...(isAdmin(viewer) ? {} : { producerId: viewer.id }) },
    select: cover,
  });
}
