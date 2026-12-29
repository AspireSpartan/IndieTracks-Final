import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "./db";

/** What the public may see: published tracks from active, approved producers. */
export const publicTracks = {
  status: "PUBLISHED",
  producer: { status: "ACTIVE", producerProfile: { status: "APPROVED" } },
} satisfies Prisma.TrackWhereInput;

const cardFields = {
  id: true,
  title: true,
  artist: true,
  label: true,
  bpm: true,
  musicalKey: true,
  isExclusive: true,
} satisfies Prisma.TrackSelect;

export type TrackCardData = Prisma.TrackGetPayload<{ select: typeof cardFields }>;

export async function getHomeTracks() {
  const [featured, releases, top] = await Promise.all([
    prisma.track.findMany({ where: { ...publicTracks, isFeatured: true }, select: cardFields, orderBy: { updatedAt: "desc" }, take: 4 }),
    prisma.track.findMany({ where: publicTracks, select: cardFields, orderBy: { createdAt: "desc" }, take: 24 }),
    prisma.track.findMany({ where: publicTracks, select: cardFields, orderBy: { playCount: "desc" }, take: 10 }),
  ]);
  return { featured, releases, top };
}
