import type { Metadata } from "next";
import Link from "next/link";
import { PlaylistList } from "@/components/library/playlist-list";
import { getPlaylists } from "@/lib/library";
import { requireViewer } from "@/lib/session";

export const metadata: Metadata = { title: "Playlists" };

export default async function PlaylistsPage() {
  const viewer = await requireViewer();
  const playlists = await getPlaylists(viewer.id);

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold">Playlists</h1>
        <Link href="/library/playlists/new" className="rounded-lg bg-brand px-4 py-2 font-semibold text-black hover:bg-brand-light">
          Create playlist
        </Link>
      </div>
      <PlaylistList playlists={playlists} />
    </div>
  );
}
