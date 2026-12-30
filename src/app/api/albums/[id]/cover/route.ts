import { findAlbumCover } from "@/lib/album-access";
import { sendCover } from "@/lib/storage";

export async function GET(_request: Request, { params }: RouteContext<"/api/albums/[id]/cover">) {
  const { id } = await params;
  const coverPath = await findAlbumCover(id);
  if (!coverPath) return new Response("Not found", { status: 404 });
  return sendCover(coverPath);
}
