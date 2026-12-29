import type { Metadata } from "next";
import Link from "next/link";
import { PlaylistList } from "@/components/library/playlist-list";
import { TrackList } from "@/components/library/track-list";
import { getFavorites, getPlaylists } from "@/lib/library";
import { requireViewer } from "@/lib/session";

export const metadata: Metadata = { title: "My library" };

const RECENT = 12;

export default async function LibraryPage() {
  const viewer = await requireViewer();
  const [playlists, favorites] = await Promise.all([getPlaylists(viewer.id), getFavorites(viewer.id, RECENT)]);

  return (
    <div className="grid grid-cols-1 gap-10">
      <section>
        <h1 className="mb-4 text-2xl font-semibold">My library</h1>
        <h2 className="mb-3 text-lg font-semibold">Playlists</h2>
        <PlaylistList playlists={playlists} />
      </section>

      <section>
        <div className="mb-3 flex items-center justify-between gap-4">
          <h2 className="text-lg font-semibold">Recent favorites</h2>
          <Link href="/library/favorites" className="text-sm text-brand hover:underline">
            All favorite tracks
          </Link>
        </div>
        <TrackList tracks={favorites.tracks} unavailable={favorites.unavailable} empty="No favorite tracks yet." />
      </section>
    </div>
  );
}
