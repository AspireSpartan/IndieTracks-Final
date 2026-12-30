import { findArtistPicture } from "@/lib/artists";
import { sendCover } from "@/lib/storage";

export async function GET(_request: Request, { params }: RouteContext<"/api/artists/[id]/picture">) {
  const { id } = await params;
  const picturePath = await findArtistPicture(id);
  if (!picturePath) return new Response("Not found", { status: 404 });
  return sendCover(picturePath);
}
