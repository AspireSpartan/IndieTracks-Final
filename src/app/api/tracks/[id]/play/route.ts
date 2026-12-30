import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { z } from "zod";
import { env } from "@/lib/env";
import { rowId } from "@/lib/library-rules";
import { countPlay, type Listener } from "@/lib/plays";
import { getViewer } from "@/lib/session";

const COOKIE = "indietracks-listener";
const ONE_YEAR = 60 * 60 * 24 * 365;

const answer = (status: number) => new Response(null, { status });

// A route handler and not a server action: setting a cookie in an action refreshes the page.
export async function POST(request: Request, { params }: RouteContext<"/api/tracks/[id]/play">) {
  // Browsers say where a request came from. Another site may not count plays for its visitors.
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return answer(403);

  const { id } = await params;
  if (!rowId.safeParse(id).success) return answer(404);

  const viewer = await getViewer();
  let listener: Listener;
  if (viewer) {
    listener = { userId: viewer.id };
  } else {
    const jar = await cookies();
    const known = z.uuid().safeParse(jar.get(COOKIE)?.value);
    if (!known.success) {
      jar.set(COOKIE, randomUUID(), {
        httpOnly: true,
        sameSite: "lax",
        path: "/api/tracks",
        maxAge: ONE_YEAR,
        secure: env.BETTER_AUTH_URL.startsWith("https://"),
      });
      // Nothing is counted until the browser sends the cookie back. One that blocks cookies would
      // otherwise be a new listener, and a new play, every time.
      return answer(202);
    }
    listener = { browserId: known.data };
  }

  return answer((await countPlay(id, listener)) === "ok" ? 204 : 404);
}
