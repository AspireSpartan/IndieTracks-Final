import type { Metadata } from "next";
import { TrackList } from "@/components/library/track-list";
import { getFavorites } from "@/lib/library";
import { requireViewer } from "@/lib/session";

export const metadata: Metadata = { title: "Favorite tracks" };

export default async function FavoritesPage() {
  const viewer = await requireViewer();
  const favorites = await getFavorites(viewer.id);

  return (
    <div>
      <h1 className="mb-4 text-2xl font-semibold">Favorite tracks</h1>
      <TrackList
        tracks={favorites.tracks}
        unavailable={favorites.unavailable}
        empty="No favorite tracks yet. Tap the heart on a track to save it."
      />
    </div>
  );
}
