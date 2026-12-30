import "server-only";
import { createHmac } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "./db";
import { env } from "./env";
import { playDay } from "./play-rules";
import { publicTracks } from "./tracks";

export type Listener = { userId: string } | { browserId: string };

/**
 * Counts one play of a public track, at most once per listener and day. A play that adds nothing
 * (a repeat, or producers on their own track) is still "ok". The caller passes a viewer's own id.
 */
export async function countPlay(trackId: string, listener: Listener, now = new Date()): Promise<"ok" | "not-found"> {
  const track = await prisma.track.findFirst({ where: { ...publicTracks, id: trackId }, select: { producerId: true } });
  if (!track) return "not-found";
  if ("userId" in listener && listener.userId === track.producerId) return "ok";

  // The row's id is the same for the same listener, track and day, so the database refuses a second
  // one. It is keyed with a server secret, so the table does not say who listened.
  const day = playDay(now);
  const who = "userId" in listener ? `user:${listener.userId}` : `browser:${listener.browserId}`;
  const id = createHmac("sha256", env.BETTER_AUTH_SECRET).update(`play:${who}:${trackId}:${day}`).digest("base64url");

  try {
    await prisma.$transaction(async (tx) => {
      const { count } = await tx.play.createMany({ data: [{ id, trackId, day: new Date(day) }], skipDuplicates: true });
      // Raw SQL, because `track.update` would set `updatedAt`, and Home sorts Featured tracks by it.
      if (count > 0) await tx.$executeRaw`UPDATE "Track" SET "playCount" = "playCount" + 1 WHERE "id" = ${trackId}`;
    });
  } catch (error) {
    // The track was deleted after it was found.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003") return "not-found";
    throw error;
  }
  return "ok";
}
