import { sendCover } from "@/lib/storage";
import { findPlayableTrack } from "@/lib/track-access";

export async function GET(_request: Request, { params }: RouteContext<"/api/tracks/[id]/cover">) {
  const { id } = await params;
  const track = await findPlayableTrack(id);
  if (!track?.coverPath) return new Response("Not found", { status: 404 });
  return sendCover(track.coverPath);
}
