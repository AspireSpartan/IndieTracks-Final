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
  producer: { select: { producerProfile: { select: { id: true } } } },
} satisfies Prisma.TrackSelect;

type CardRow = Prisma.TrackGetPayload<{ select: typeof cardFields }>;

/** What a track card gets. The browser sees a cover address and the profile id, never the storage path or the user id. */
export type TrackCardData = Omit<CardRow, "coverPath" | "producer"> & { coverUrl: string | null; artistId: string | null };

export function toCard({ coverPath, producer, ...track }: CardRow): TrackCardData {
  return { ...track, coverUrl: coverUrl({ id: track.id, coverPath }), artistId: producer.producerProfile?.id ?? null };
}

export const PAGE_SIZE = 24;

/** One page of public tracks that match `filter`, newest upload first. A page past the end gives the last page. */
export async function getTrackPage(filter: Prisma.TrackWhereInput, page: number) {
  const where: Prisma.TrackWhereInput = { AND: [publicTracks, filter] };
  const total = await prisma.track.count({ where });
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const current = Math.min(page, pages);
  const rows = await prisma.track.findMany({
    where,
    select: cardFields,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: (current - 1) * PAGE_SIZE,
    take: PAGE_SIZE,
  });
  return { tracks: rows.map(toCard), total, page: current, pages };
}

export async function getHomeTracks() {
  const [featured, releases, top] = await Promise.all([
    prisma.track.findMany({ where: { ...publicTracks, isFeatured: true }, select: cardFields, orderBy: { updatedAt: "desc" }, take: 4 }),
    prisma.track.findMany({ where: publicTracks, select: cardFields, orderBy: { createdAt: "desc" }, take: 24 }),
    prisma.track.findMany({ where: publicTracks, select: cardFields, orderBy: { playCount: "desc" }, take: 10 }),
  ]);
  return { featured: featured.map(toCard), releases: releases.map(toCard), top: top.map(toCard) };
}
