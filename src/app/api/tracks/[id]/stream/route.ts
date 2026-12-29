import { prisma } from "@/lib/db";
import { isAdmin } from "@/lib/permissions";
import { getViewer } from "@/lib/session";
import { sendAudio } from "@/lib/storage";
import { publicTracks } from "@/lib/tracks";

export async function GET(request: Request, { params }: RouteContext<"/api/tracks/[id]/stream">) {
  const { id } = await params;
  const track =
    (await prisma.track.findFirst({ where: { id, ...publicTracks }, select: { audioPath: true } })) ??
    (await findPrivateTrack(id));
  if (!track) return new Response("Not found", { status: 404 });
  return sendAudio(track.audioPath, request.headers.get("range"));
}

/** Drafts and removed tracks play only for their owner and for admins. */
async function findPrivateTrack(id: string) {
  const viewer = await getViewer();
  if (!viewer) return null;
  return prisma.track.findFirst({
    where: { id, ...(isAdmin(viewer) ? {} : { producerId: viewer.id }) },
    select: { audioPath: true },
  });
}
