import { sendAudio } from "@/lib/storage";
import { findPlayableTrack } from "@/lib/track-access";

export async function GET(request: Request, { params }: RouteContext<"/api/tracks/[id]/stream">) {
  const { id } = await params;
  const track = await findPlayableTrack(id);
  if (!track) return new Response("Not found", { status: 404 });
  return sendAudio(track.audioPath, request.headers.get("range"));
}
