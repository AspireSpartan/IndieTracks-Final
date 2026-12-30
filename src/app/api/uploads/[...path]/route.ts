import { env } from "@/lib/env";
import { canPublish, canUpload, VERIFY_FIRST } from "@/lib/permissions";
import { getViewer } from "@/lib/session";
import { saveLocalUpload } from "@/lib/storage";
import { parseUploadPath, RULES } from "@/lib/upload-rules";

const reply = (message: string, status: number) => new Response(message, { status });

/** Receives a file when storage is local. With Supabase the browser uploads straight to Supabase. */
export async function PUT(request: Request, { params }: RouteContext<"/api/uploads/[...path]">) {
  if (env.STORAGE_DRIVER !== "local") return reply("Not found", 404);
  const viewer = await getViewer();
  if (!viewer) return reply("Sign in to upload files", 401);
  if (!canUpload(viewer)) return reply(canPublish(viewer) ? VERIFY_FIRST : "You can't upload files", 403);

  const path = (await params).path.join("/");
  const upload = parseUploadPath(path);
  if (!upload) return reply("That upload address is not valid", 400);
  if (upload.ownerId !== viewer.id) return reply("You can't upload files", 403);
  if (!request.body) return reply("No file was sent", 400);

  const result = await saveLocalUpload(path, request.body, RULES[upload.kind].maxBytes);
  if (result === "too-large") return reply("That file is too big", 413);
  if (result === "exists") return reply("That file was already uploaded", 409);
  return new Response(null, { status: 201 });
}
