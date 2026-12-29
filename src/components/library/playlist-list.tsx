import Link from "next/link";

export type PlaylistRow = { id: string; name: string; isPublic: boolean; trackCount: number };

/** The viewer's playlists as rows, each with its track count and visibility. */
export function PlaylistList({ playlists }: { playlists: PlaylistRow[] }) {
  if (playlists.length === 0) {
    return <p className="rounded-lg bg-surface p-6 text-dim">You have no playlists yet.</p>;
  }
  return (
    <ul className="divide-y divide-white/10 rounded-lg bg-surface px-4">
      {playlists.map((playlist) => (
        <li key={playlist.id}>
          <Link href={`/playlists/${playlist.id}`} className="flex items-center justify-between gap-4 py-3 hover:text-brand">
            <span className="min-w-0 truncate font-semibold">{playlist.name}</span>
            <span className="shrink-0 text-sm tabular-nums text-dim">
              {playlist.trackCount} {playlist.trackCount === 1 ? "track" : "tracks"} · {playlist.isPublic ? "Public" : "Private"}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
