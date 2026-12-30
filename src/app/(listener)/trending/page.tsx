import type { Metadata } from "next";
import { connection } from "next/server";
import { TrackList } from "@/components/library/track-list";
import { getRecentChart } from "@/lib/charts";

export const metadata: Metadata = { title: "Trending" };

// Open to everyone, like Top Charts.
export default async function TrendingPage() {
  await connection(); // Plays arrive all day, so read the list on each request.
  const tracks = await getRecentChart(7);

  return (
    <main className="mx-auto w-full max-w-350 p-4 sm:p-8">
      <h1 className="mb-2 text-2xl font-semibold">Trending</h1>
      <p className="mb-6 text-dim">The 50 most played tracks of the last 7 days.</p>
      <TrackList tracks={tracks} unavailable={0} ranked empty="No plays in the last 7 days." />
    </main>
  );
}
