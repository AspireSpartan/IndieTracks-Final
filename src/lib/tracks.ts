import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { coverUrl } from "./cover-url";
import { prisma } from "./db";

/** What the public may see: published tracks from active, approved producers. */
export const publicTracks = {
  status: "PUBLISHED",
  producer: { status: "ACTIVE", producerProfile: { status: "APPROVED" } },
} satisfies Prisma.TrackWhereInput;

export const cardFields = {
  id: true,
  title: true,
  artist: true,
  label: true,
  bpm: true,
  musicalKey: true,
  isExclusive: true,
  coverPath: true,
} satisfies Prisma.TrackSelect;

type CardRow = Prisma.TrackGetPayload<{ select: typeof cardFields }>;

/** What a track card gets. The browser sees a cover address, never the storage path. */
export type TrackCardData = Omit<CardRow, "coverPath"> & { coverUrl: string | null };

export function toCard({ coverPath, ...track }: CardRow): TrackCardData {
  return { ...track, coverUrl: coverUrl({ id: track.id, coverPath }) };
}

export async function getHomeTracks() {
  const [featured, releases, top] = await Promise.all([
    prisma.track.findMany({ where: { ...publicTracks, isFeatured: true }, select: cardFields, orderBy: { updatedAt: "desc" }, take: 4 }),
    prisma.track.findMany({ where: publicTracks, select: cardFields, orderBy: { createdAt: "desc" }, take: 24 }),
    prisma.track.findMany({ where: publicTracks, select: cardFields, orderBy: { playCount: "desc" }, take: 10 }),
  ]);
  return { featured: featured.map(toCard), releases: releases.map(toCard), top: top.map(toCard) };
}
