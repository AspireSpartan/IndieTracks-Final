import type { Metadata } from "next";
import { PlaylistNameForm } from "@/components/library/playlist-name-form";
import { requireViewer } from "@/lib/session";

export const metadata: Metadata = { title: "Create playlist" };

export default async function NewPlaylistPage() {
  await requireViewer();

  return (
    <div>
      <h1 className="mb-4 text-2xl font-semibold">Create playlist</h1>
      <p className="mb-6 text-dim">Name it, then add tracks with the add button on any track. Playlists are private until you share them.</p>
      <PlaylistNameForm />
    </div>
  );
}
