import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "./db";
import { windowStart } from "./play-rules";
import { cardFields, publicTracks, toCard, type TrackCardData } from "./tracks";

export const CHART_SIZE = 50;

/** All time's order, and the order of equal plays in a window. */
const chartOrder = [{ playCount: "desc" }, { createdAt: "desc" }, { id: "desc" }] satisfies Prisma.TrackOrderByWithRelationInput[];

/** The most played public tracks ever. Tracks with no plays are left out. */
export async function getAllTimeChart(): Promise<TrackCardData[]> {
  const rows = await prisma.track.findMany({
    where: { ...publicTracks, playCount: { gt: 0 } },
    select: cardFields,
    orderBy: chartOrder,
    take: CHART_SIZE,
  });
  return rows.map(toCard);
}

/** The most played public tracks of the last `days` days in the Philippines, today included. */
export async function getRecentChart(days: number, now = new Date()): Promise<TrackCardData[]> {
  // The filter is here too, so a hidden track never takes one of the places. When equal counts
  // straddle place 50, the id decides who gets in.
  const counted = await prisma.play.groupBy({
    by: ["trackId"],
    where: { day: { gte: windowStart(now, days) }, track: publicTracks },
    _count: { trackId: true },
    orderBy: [{ _count: { trackId: "desc" } }, { trackId: "desc" }],
    take: CHART_SIZE,
  });
  const plays = new Map(counted.map((row) => [row.trackId, row._count.trackId]));

  // Checked again: a track can be hidden between the two queries.
  const rows = await prisma.track.findMany({
    where: { ...publicTracks, id: { in: [...plays.keys()] } },
    select: cardFields,
    orderBy: chartOrder,
  });
  // The sort is stable, so equal counts keep the order above.
  return rows.sort((a, b) => plays.get(b.id)! - plays.get(a.id)!).map(toCard);
}
