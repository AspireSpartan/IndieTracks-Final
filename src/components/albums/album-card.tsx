import Link from "next/link";
import { Cover } from "@/components/tracks/cover";
import type { AlbumCardData } from "@/lib/albums";

export function trackCountText(count: number): string {
  return count === 1 ? "1 track" : `${count} tracks`;
}

/** One album in a grid. The whole card links to the album; no play button, so the album page does the playing. */
export function AlbumCard({ album }: { album: AlbumCardData }) {
  return (
    <li className="overflow-hidden rounded-lg bg-surface shadow-lg transition-transform hover:-translate-y-1">
      <Link href={`/albums/${album.id}`} className="block">
        <div className="relative aspect-square">
          <Cover id={album.id} src={album.coverUrl} className="absolute inset-0" />
        </div>
        <div className="p-3">
          <h2 className="truncate text-sm font-semibold">{album.title}</h2>
          <p className="truncate text-sm text-dim">{album.artist}</p>
          <p className="mt-1 text-xs text-dim">{trackCountText(album.trackCount)}</p>
        </div>
      </Link>
    </li>
  );
}
